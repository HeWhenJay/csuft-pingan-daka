import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';

export type CertBundle = {
  certPem: string;
  keyPem: string;
  certDer: Buffer;
  ski: Buffer;
  fingerprintSha256: string;
  commonName: string;
  notAfter: string;
};

export type CaSigningInput = {
  certPem?: string;
  keyPem: string;
  ski: Buffer;
  commonName: string;
};

export type LocalCertsResult = {
  ca: CertBundle;
  leaf: CertBundle;
  caPemPath: string;
  caCerPath: string;
  caKeyPath: string;
};

export type MobileConfigOptions = {
  commonName?: string;
  lanHost?: string;
  proxyPort?: number;
};

const DEFAULT_CA_CN = 'CSUFT Pingan Daka Local CA';
const DEFAULT_ORG = 'CSUFT Pingan Daka';
const DEFAULT_TARGET_HOST = 'simp.csuft.edu.cn';

// OIDs (RFC 5280 / RFC 5758)
const OID_ECDSA_WITH_SHA256 = '1.2.840.10045.4.3.2';
const OID_COMMON_NAME = '2.5.4.3';
const OID_ORGANIZATION_NAME = '2.5.4.10';
const OID_SUBJECT_KEY_IDENTIFIER = '2.5.29.14';
const OID_KEY_USAGE = '2.5.29.15';
const OID_SUBJECT_ALT_NAME = '2.5.29.17';
const OID_BASIC_CONSTRAINTS = '2.5.29.19';
const OID_AUTHORITY_KEY_IDENTIFIER = '2.5.29.35';
const OID_EXT_KEY_USAGE = '2.5.29.37';
const OID_KP_SERVER_AUTH = '1.3.6.1.5.5.7.3.1';

const DAY_MS = 24 * 60 * 60 * 1000;

/* -------------------------------------------------------------------------- */
/*  ASN.1 DER Primitive & Constructed Encoders                                */
/* -------------------------------------------------------------------------- */

function derLength(length: number): Buffer {
  if (length < 0x80) {
    return Buffer.from([length]);
  }
  const bytes: number[] = [];
  let n = length;
  while (n > 0) {
    bytes.unshift(n & 0xff);
    n >>>= 8;
  }
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}

function derTag(tag: number, content: Buffer): Buffer {
  return Buffer.concat([Buffer.from([tag]), derLength(content.length), content]);
}

function derSequence(items: Buffer[]): Buffer {
  return derTag(0x30, Buffer.concat(items));
}

function derSet(items: Buffer[]): Buffer {
  return derTag(0x31, Buffer.concat(items));
}

function derBoolean(value: boolean): Buffer {
  return derTag(0x01, Buffer.from([value ? 0xff : 0x00]));
}

function derIntegerFromBuffer(raw: Buffer): Buffer {
  let start = 0;
  while (start < raw.length - 1 && raw[start] === 0x00) {
    start++;
  }
  const trimmed = raw.subarray(start);
  const firstByte = trimmed[0] ?? 0;
  // ASN.1 DER positive INTEGER must prepend 0x00 if MSB is 1
  if ((firstByte & 0x80) !== 0) {
    return derTag(0x02, Buffer.concat([Buffer.from([0x00]), trimmed]));
  }
  return derTag(0x02, trimmed);
}

function derSmallPositiveInteger(value: number): Buffer {
  if (value === 0) {
    return derTag(0x02, Buffer.from([0x00]));
  }
  const bytes: number[] = [];
  let n = value;
  while (n > 0) {
    bytes.unshift(n & 0xff);
    n >>>= 8;
  }
  return derIntegerFromBuffer(Buffer.from(bytes));
}

function derBitString(content: Buffer, unusedBits = 0): Buffer {
  return derTag(0x03, Buffer.concat([Buffer.from([unusedBits]), content]));
}

function derNamedBitString(bitPositions: number[]): Buffer {
  if (bitPositions.length === 0) {
    return derBitString(Buffer.alloc(0), 0);
  }
  const maxBit = Math.max(...bitPositions);
  const byteLen = Math.floor(maxBit / 8) + 1;
  const buf = Buffer.alloc(byteLen, 0);
  for (const bit of bitPositions) {
    const byteIdx = Math.floor(bit / 8);
    const bitInByte = 7 - (bit % 8);
    buf[byteIdx] = (buf[byteIdx] ?? 0) | (1 << bitInByte);
  }
  // Strip trailing zero bytes per DER canonical rule
  let end = buf.length;
  while (end > 1 && buf[end - 1] === 0) {
    end--;
  }
  const trimmed = buf.subarray(0, end);
  const lastByte = trimmed[trimmed.length - 1] ?? 0;
  let unusedBits = 0;
  if (lastByte !== 0) {
    for (let i = 0; i < 8; i++) {
      if ((lastByte & (1 << i)) !== 0) {
        break;
      }
      unusedBits++;
    }
  }
  return derBitString(trimmed, unusedBits);
}

function derOctetString(content: Buffer): Buffer {
  return derTag(0x04, content);
}

function derUtf8String(value: string): Buffer {
  return derTag(0x0c, Buffer.from(value, 'utf8'));
}

function derOid(oid: string): Buffer {
  const parts = oid.split('.').map((p) => Number.parseInt(p, 10));
  if (parts.length < 2 || parts.some((n) => !Number.isInteger(n) || n < 0)) {
    throw new Error(`Invalid OID: ${oid}`);
  }
  const first = parts[0]!;
  const second = parts[1]!;
  const out: number[] = [40 * first + second];
  for (let i = 2; i < parts.length; i++) {
    let n = parts[i]!;
    if (n === 0) {
      out.push(0);
      continue;
    }
    const base128: number[] = [];
    while (n > 0) {
      base128.unshift(n & 0x7f);
      n >>>= 7;
    }
    for (let j = 0; j < base128.length; j++) {
      const b = base128[j]!;
      out.push(j < base128.length - 1 ? b | 0x80 : b);
    }
  }
  return derTag(0x06, Buffer.from(out));
}

function derContextExplicit(tagNumber: number, content: Buffer): Buffer {
  return derTag(0xa0 | tagNumber, content);
}

function derContextImplicitPrimitive(tagNumber: number, content: Buffer): Buffer {
  return derTag(0x80 | tagNumber, content);
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function derTime(date: Date): Buffer {
  const year = date.getUTCFullYear();
  const month = pad2(date.getUTCMonth() + 1);
  const day = pad2(date.getUTCDate());
  const hours = pad2(date.getUTCHours());
  const minutes = pad2(date.getUTCMinutes());
  const seconds = pad2(date.getUTCSeconds());

  // RFC 5280 §4.1.2.5: 1950..2049 MUST use UTCTime, >=2050 MUST use GeneralizedTime
  if (year >= 1950 && year <= 2049) {
    const yy = pad2(year % 100);
    return derTag(0x17, Buffer.from(`${yy}${month}${day}${hours}${minutes}${seconds}Z`, 'ascii'));
  }
  const yyyy = String(year).padStart(4, '0');
  return derTag(0x18, Buffer.from(`${yyyy}${month}${day}${hours}${minutes}${seconds}Z`, 'ascii'));
}

/* -------------------------------------------------------------------------- */
/*  Minimal DER TLV Reader (for SPKI BitString & CA Subject Extraction)       */
/* -------------------------------------------------------------------------- */

type DerElement = {
  tag: number;
  headerLength: number;
  contentLength: number;
  start: number;
  end: number;
  content: Buffer;
  raw: Buffer;
};

function readDerElement(buf: Buffer, offset = 0): DerElement {
  if (offset >= buf.length) {
    throw new Error('Unexpected end of DER buffer');
  }
  const tag = buf[offset]!;
  const lenByte = buf[offset + 1];
  if (lenByte === undefined) {
    throw new Error('Truncated DER length');
  }
  let contentLength = 0;
  let headerLength = 2;
  if ((lenByte & 0x80) === 0) {
    contentLength = lenByte;
  } else {
    const numOctets = lenByte & 0x7f;
    if (numOctets === 0 || numOctets > 4 || offset + 2 + numOctets > buf.length) {
      throw new Error('Invalid DER long-form length');
    }
    headerLength = 2 + numOctets;
    for (let i = 0; i < numOctets; i++) {
      contentLength = (contentLength << 8) | buf[offset + 2 + i]!;
    }
  }
  const start = offset;
  const contentStart = offset + headerLength;
  const end = contentStart + contentLength;
  if (end > buf.length) {
    throw new Error('DER element exceeds buffer length');
  }
  return {
    tag,
    headerLength,
    contentLength,
    start,
    end,
    content: buf.subarray(contentStart, end),
    raw: buf.subarray(start, end),
  };
}

function readDerChildren(container: Buffer): DerElement[] {
  const children: DerElement[] = [];
  let offset = 0;
  while (offset < container.length) {
    const el = readDerElement(container, offset);
    children.push(el);
    offset = el.end;
  }
  return children;
}

/**
 * Extract raw subjectPublicKey bit string bytes from SPKI DER and compute
 * RFC 5280 §4.2.1.2 (1) SHA-1 Subject Key Identifier.
 */
function computeSkiFromSpkiDer(spkiDer: Buffer): Buffer {
  const spki = readDerElement(spkiDer, 0);
  if (spki.tag !== 0x30) {
    throw new Error('Invalid SPKI DER: expected SEQUENCE');
  }
  const children = readDerChildren(spki.content);
  const bitString = children[1];
  if (!bitString || bitString.tag !== 0x03 || bitString.content.length < 2) {
    throw new Error('Invalid SPKI DER: missing subjectPublicKey BIT STRING');
  }
  // Skip first byte (number of unused bits, 0x00 for EC point)
  const publicKeyBits = bitString.content.subarray(1);
  return crypto.createHash('sha1').update(publicKeyBits).digest();
}

/**
 * Extract exact Subject Name DER TLV from an existing PEM certificate so that
 * leaf Issuer Name matches CA Subject Name byte-for-byte.
 */
function extractSubjectDerFromCertPem(certPem: string): Buffer | null {
  try {
    const x509 = new crypto.X509Certificate(certPem);
    const cert = readDerElement(x509.raw, 0);
    const certChildren = readDerChildren(cert.content);
    const tbs = certChildren[0];
    if (!tbs || tbs.tag !== 0x30) {
      return null;
    }
    const tbsFields = readDerChildren(tbs.content);
    const hasExplicitVersion = tbsFields[0]?.tag === 0xa0;
    const subjectIndex = hasExplicitVersion ? 5 : 4;
    const subject = tbsFields[subjectIndex];
    if (!subject || subject.tag !== 0x30) {
      return null;
    }
    return Buffer.from(subject.raw);
  } catch {
    return null;
  }
}

/* -------------------------------------------------------------------------- */
/*  X.509 v3 Structures & Helpers                                             */
/* -------------------------------------------------------------------------- */

function buildEcdsaSha256AlgorithmId(): Buffer {
  // RFC 5758 §3.2: ECDSA AlgorithmIdentifier parameters MUST be omitted (no NULL)
  return derSequence([derOid(OID_ECDSA_WITH_SHA256)]);
}

function buildX509Name(commonName: string, organization = DEFAULT_ORG): Buffer {
  const rdnOrg = derSet([
    derSequence([derOid(OID_ORGANIZATION_NAME), derUtf8String(organization)]),
  ]);
  const rdnCn = derSet([
    derSequence([derOid(OID_COMMON_NAME), derUtf8String(commonName)]),
  ]);
  return derSequence([rdnOrg, rdnCn]);
}

function buildExtension(oid: string, critical: boolean, extnValueDer: Buffer): Buffer {
  const items: Buffer[] = [derOid(oid)];
  if (critical) {
    items.push(derBoolean(true));
  }
  items.push(derOctetString(extnValueDer));
  return derSequence(items);
}

function buildBasicConstraintsExt(isCa: boolean): Buffer {
  // RFC 5280 §4.2.1.9 + DER default omission: CA:FALSE is empty SEQUENCE {}
  const val = isCa ? derSequence([derBoolean(true)]) : derSequence([]);
  return buildExtension(OID_BASIC_CONSTRAINTS, true, val);
}

function buildKeyUsageExt(bits: number[]): Buffer {
  return buildExtension(OID_KEY_USAGE, true, derNamedBitString(bits));
}

function buildSkiExt(ski: Buffer): Buffer {
  return buildExtension(OID_SUBJECT_KEY_IDENTIFIER, false, derOctetString(ski));
}

function buildAkiExt(authoritySki: Buffer): Buffer {
  const akiSeq = derSequence([derContextImplicitPrimitive(0, authoritySki)]);
  return buildExtension(OID_AUTHORITY_KEY_IDENTIFIER, false, akiSeq);
}

function buildServerAuthEkuExt(): Buffer {
  const ekuSeq = derSequence([derOid(OID_KP_SERVER_AUTH)]);
  return buildExtension(OID_EXT_KEY_USAGE, false, ekuSeq);
}

function buildSanExt(hostname: string): Buffer {
  let generalName: Buffer;
  if (net.isIPv4(hostname)) {
    const octets = hostname.split('.').map((part) => Number.parseInt(part, 10));
    generalName = derContextImplicitPrimitive(7, Buffer.from(octets));
  } else {
    generalName = derContextImplicitPrimitive(2, Buffer.from(hostname, 'ascii'));
  }
  return buildExtension(OID_SUBJECT_ALT_NAME, false, derSequence([generalName]));
}

function generatePositiveSerial(): Buffer {
  const buf = crypto.randomBytes(16);
  // Guarantee positive, non-zero MSB so DER integer is always valid RFC 5280 serial (<=20 octets)
  buf[0] = (buf[0]! & 0x7f) || 0x01;
  return derIntegerFromBuffer(buf);
}

function derToPem(der: Buffer, label: string): string {
  const b64 = der.toString('base64');
  const lines: string[] = [];
  for (let i = 0; i < b64.length; i += 64) {
    lines.push(b64.slice(i, i + 64));
  }
  return `-----BEGIN ${label}-----\n${lines.join('\n')}\n-----END ${label}-----\n`;
}

function sha256Fingerprint(certDer: Buffer): string {
  const hex = crypto.createHash('sha256').update(certDer).digest('hex').toUpperCase();
  const pairs: string[] = [];
  for (let i = 0; i < hex.length; i += 2) {
    pairs.push(hex.slice(i, i + 2));
  }
  return pairs.join(':');
}

function generateP256KeyPair(): {
  publicKey: crypto.KeyObject;
  privateKey: crypto.KeyObject;
  spkiDer: Buffer;
  keyPem: string;
} {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', {
    namedCurve: 'prime256v1',
  });
  const spkiDer = publicKey.export({ type: 'spki', format: 'der' }) as Buffer;
  const keyPem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  return { publicKey, privateKey, spkiDer, keyPem };
}

function signX509Certificate(params: {
  issuerNameDer: Buffer;
  subjectNameDer: Buffer;
  spkiDer: Buffer;
  notBefore: Date;
  notAfter: Date;
  extensions: Buffer[];
  signingKey: crypto.KeyObject;
}): Buffer {
  const sigAlg = buildEcdsaSha256AlgorithmId();
  const tbsCert = derSequence([
    derContextExplicit(0, derSmallPositiveInteger(2)), // v3 = 2
    generatePositiveSerial(),
    sigAlg,
    params.issuerNameDer,
    derSequence([derTime(params.notBefore), derTime(params.notAfter)]),
    params.subjectNameDer,
    params.spkiDer,
    derContextExplicit(3, derSequence(params.extensions)),
  ]);

  // Node crypto.sign('sha256', ...) outputs DER-encoded ECDSA-Sig-Value by default
  const signatureDer = crypto.sign('sha256', tbsCert, params.signingKey);
  return derSequence([tbsCert, sigAlg, derBitString(signatureDer, 0)]);
}

/* -------------------------------------------------------------------------- */
/*  Public Certificate Generators                                             */
/* -------------------------------------------------------------------------- */

export function generateRootCA(commonName = DEFAULT_CA_CN): CertBundle {
  const { privateKey, spkiDer, keyPem } = generateP256KeyPair();
  const ski = computeSkiFromSpkiDer(spkiDer);
  const now = Date.now();
  const notBefore = new Date(now - DAY_MS);
  const notAfter = new Date(now + 1825 * DAY_MS);
  const nameDer = buildX509Name(commonName);

  const certDer = signX509Certificate({
    issuerNameDer: nameDer,
    subjectNameDer: nameDer,
    spkiDer,
    notBefore,
    notAfter,
    extensions: [
      buildBasicConstraintsExt(true),
      buildKeyUsageExt([5, 6]), // keyCertSign (bit 5) | cRLSign (bit 6)
      buildSkiExt(ski),
    ],
    signingKey: privateKey,
  });

  return {
    certPem: derToPem(certDer, 'CERTIFICATE'),
    keyPem,
    certDer,
    ski,
    fingerprintSha256: sha256Fingerprint(certDer),
    commonName,
    notAfter: notAfter.toISOString(),
  };
}

export function generateLeafCert(hostname: string, ca: CaSigningInput): CertBundle {
  const trimmedHost = hostname.trim();
  if (!trimmedHost) {
    throw new Error('Leaf certificate hostname cannot be empty');
  }

  const { spkiDer, keyPem } = generateP256KeyPair();
  const ski = computeSkiFromSpkiDer(spkiDer);
  const caPrivateKey = crypto.createPrivateKey(ca.keyPem);

  const now = Date.now();
  const notBefore = new Date(now - DAY_MS);
  // Total lifetime 366 days (notBefore -1d to notAfter +365d), strictly <= 398 days for Apple TLS policy
  const notAfter = new Date(now + 365 * DAY_MS);

  const issuerNameDer =
    (ca.certPem ? extractSubjectDerFromCertPem(ca.certPem) : null) ??
    buildX509Name(ca.commonName);
  const subjectNameDer = buildX509Name(trimmedHost);

  const certDer = signX509Certificate({
    issuerNameDer,
    subjectNameDer,
    spkiDer,
    notBefore,
    notAfter,
    extensions: [
      buildBasicConstraintsExt(false),
      buildKeyUsageExt([0]), // digitalSignature (bit 0)
      buildServerAuthEkuExt(),
      buildSanExt(trimmedHost),
      buildSkiExt(ski),
      buildAkiExt(ca.ski),
    ],
    signingKey: caPrivateKey,
  });

  return {
    certPem: derToPem(certDer, 'CERTIFICATE'),
    keyPem,
    certDer,
    ski,
    fingerprintSha256: sha256Fingerprint(certDer),
    commonName: trimmedHost,
    notAfter: notAfter.toISOString(),
  };
}

/* -------------------------------------------------------------------------- */
/*  Persistent Local Certificate Management                                   */
/* -------------------------------------------------------------------------- */

function parseCommonNameFromSubject(subject: string, fallback: string): string {
  for (const line of subject.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed.startsWith('CN=')) {
      const val = trimmed.slice(3).trim();
      if (val) return val;
    }
  }
  return fallback;
}

async function writeFileRestricted(filePath: string, data: string | Buffer, mode: number): Promise<void> {
  await fs.writeFile(filePath, data, { mode });
  try {
    await fs.chmod(filePath, mode);
  } catch {
    // Ignore chmod limitations on Windows
  }
}

async function tryLoadExistingBundle(
  certPemPath: string,
  keyPemPath: string,
  minRemainingDays: number,
  fallbackCn: string,
  verifyWithCaPem?: string,
  expectedHost?: string,
): Promise<CertBundle | null> {
  try {
    const [certPem, keyPem] = await Promise.all([
      fs.readFile(certPemPath, 'utf8'),
      fs.readFile(keyPemPath, 'utf8'),
    ]);
    const x509 = new crypto.X509Certificate(certPem);
    const privKey = crypto.createPrivateKey(keyPem);

    if (!x509.checkPrivateKey(privKey)) {
      return null;
    }

    const notBeforeMs = Date.parse(x509.validFrom);
    const notAfterMs = Date.parse(x509.validTo);
    const now = Date.now();
    if (
      Number.isNaN(notBeforeMs) ||
      Number.isNaN(notAfterMs) ||
      notBeforeMs > now ||
      notAfterMs - now < minRemainingDays * DAY_MS
    ) {
      return null;
    }

    if (verifyWithCaPem) {
      const caX509 = new crypto.X509Certificate(verifyWithCaPem);
      if (!x509.verify(caX509.publicKey)) {
        return null;
      }
    }

    if (expectedHost) {
      if (net.isIP(expectedHost)) {
        if (x509.checkIP(expectedHost) === undefined) return null;
      } else if (x509.checkHost(expectedHost) === undefined) {
        return null;
      }
    }

    const certDer = Buffer.from(x509.raw);
    const spkiDer = x509.publicKey.export({ type: 'spki', format: 'der' }) as Buffer;
    const ski = computeSkiFromSpkiDer(spkiDer);

    return {
      certPem,
      keyPem,
      certDer,
      ski,
      fingerprintSha256: sha256Fingerprint(certDer),
      commonName: parseCommonNameFromSubject(x509.subject, fallbackCn),
      notAfter: new Date(notAfterMs).toISOString(),
    };
  } catch {
    return null;
  }
}

function sanitizeHostForFilename(host: string): string {
  return host.replace(/[^a-zA-Z0-9.-]/g, '_');
}

export async function ensureLocalCerts(
  certsDir: string,
  targetHost = DEFAULT_TARGET_HOST,
): Promise<LocalCertsResult> {
  await fs.mkdir(certsDir, { recursive: true, mode: 0o700 });

  const caPemPath = path.join(certsDir, 'root-ca.pem');
  const caCerPath = path.join(certsDir, 'root-ca.cer');
  const caKeyPath = path.join(certsDir, 'root-ca-key.pem');

  let ca = await tryLoadExistingBundle(caPemPath, caKeyPath, 30, DEFAULT_CA_CN);
  if (!ca) {
    ca = generateRootCA(DEFAULT_CA_CN);
    await Promise.all([
      writeFileRestricted(caPemPath, ca.certPem, 0o600),
      writeFileRestricted(caCerPath, ca.certDer, 0o644),
      writeFileRestricted(caKeyPath, ca.keyPem, 0o600),
    ]);
  } else {
    // Ensure DER .cer file exists and matches current root CA
    let needsCerWrite = true;
    try {
      const existingDer = await fs.readFile(caCerPath);
      if (existingDer.equals(ca.certDer)) {
        needsCerWrite = false;
      }
    } catch {
      needsCerWrite = true;
    }
    if (needsCerWrite) {
      await writeFileRestricted(caCerPath, ca.certDer, 0o644);
    }
  }

  const safeHost = sanitizeHostForFilename(targetHost);
  const leafPemPath = path.join(certsDir, `leaf-${safeHost}.pem`);
  const leafKeyPath = path.join(certsDir, `leaf-${safeHost}-key.pem`);

  let leaf = await tryLoadExistingBundle(
    leafPemPath,
    leafKeyPath,
    14,
    targetHost,
    ca.certPem,
    targetHost,
  );
  if (!leaf) {
    leaf = generateLeafCert(targetHost, ca);
    await Promise.all([
      writeFileRestricted(leafPemPath, leaf.certPem, 0o600),
      writeFileRestricted(leafKeyPath, leaf.keyPem, 0o600),
    ]);
  }

  return {
    ca,
    leaf,
    caPemPath,
    caCerPath,
    caKeyPath,
  };
}

/* -------------------------------------------------------------------------- */
/*  Apple iOS / iPadOS .mobileconfig Generator                                */
/* -------------------------------------------------------------------------- */

function escapeXml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function deterministicUuid(seed: Buffer | string): string {
  const hash = crypto.createHash('sha256').update(seed).digest();
  // Format as RFC 4122 v4-compatible uppercase UUID
  hash[6] = (hash[6]! & 0x0f) | 0x40;
  hash[8] = (hash[8]! & 0x3f) | 0x80;
  const hex = hash.subarray(0, 16).toString('hex').toUpperCase();
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

function wrapBase64(b64: string, indent: string): string {
  const lines: string[] = [];
  for (let i = 0; i < b64.length; i += 64) {
    lines.push(`${indent}${b64.slice(i, i + 64)}`);
  }
  return lines.join('\n');
}

export function buildIosMobileConfig(
  caCertDer: Buffer,
  options?: MobileConfigOptions,
): string {
  const commonName = options?.commonName?.trim() || DEFAULT_CA_CN;
  const proxyHint =
    options?.lanHost && options?.proxyPort
      ? `（配合 Wi-Fi HTTP 代理 ${options.lanHost}:${options.proxyPort} 使用）`
      : '';

  const certUuid = deterministicUuid(Buffer.concat([Buffer.from('cert:'), caCertDer]));
  const profileUuid = deterministicUuid(Buffer.concat([Buffer.from('profile:'), caCertDer]));
  const certBase64 = wrapBase64(caCertDer.toString('base64'), '        ');

  const profileDesc = escapeXml(
    `仅用于本地抓取平安打卡 OpenID${proxyHint}。安装后请前往「设置 → 通用 → 关于本机 → 证书信任设置」开启完全信任，抓包完成后可随时删除。`,
  );
  const certDesc = escapeXml(
    'CSUFT 平安打卡本地自签名根证书（仅解密 simp.csuft.edu.cn，其余流量透明透传）',
  );
  const escapedCn = escapeXml(commonName);

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>PayloadContent</key>
  <array>
    <dict>
      <key>PayloadCertificateFileName</key>
      <string>csuft-pingan-daka-ca.cer</string>
      <key>PayloadContent</key>
      <data>
${certBase64}
      </data>
      <key>PayloadDescription</key>
      <string>${certDesc}</string>
      <key>PayloadDisplayName</key>
      <string>${escapedCn}</string>
      <key>PayloadIdentifier</key>
      <string>edu.csuft.pingandaka.localca.cert</string>
      <key>PayloadType</key>
      <string>com.apple.security.root</string>
      <key>PayloadUUID</key>
      <string>${certUuid}</string>
      <key>PayloadVersion</key>
      <integer>1</integer>
    </dict>
  </array>
  <key>PayloadDescription</key>
  <string>${profileDesc}</string>
  <key>PayloadDisplayName</key>
  <string>${escapedCn}</string>
  <key>PayloadIdentifier</key>
  <string>edu.csuft.pingandaka.localca.profile</string>
  <key>PayloadOrganization</key>
  <string>${escapeXml(DEFAULT_ORG)}</string>
  <key>PayloadRemovalDisallowed</key>
  <false/>
  <key>PayloadType</key>
  <string>Configuration</string>
  <key>PayloadUUID</key>
  <string>${profileUuid}</string>
  <key>PayloadVersion</key>
  <integer>1</integer>
</dict>
</plist>
`;
}
