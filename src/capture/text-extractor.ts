export type ExtractedOpenId = {
  openid: string;
  source: string;
  confidence: 'high' | 'medium';
};

const TARGET_ENDPOINT_HINT = 'getOpenidByJsCode';

// General candidate shape: 20..64 URL-safe word characters (letters, digits, _, -)
const GENERAL_OPENID_RE = /^[A-Za-z0-9_-]{20,64}$/;
// Classic WeChat Mini Program OpenID: starts with 'o', 28 chars, mixed alphanumeric/_/-
const WECHAT_OPENID_RE = /^o[A-Za-z0-9_-]{27}$/;

const PURE_HEX_HASH_RE = /^[0-9a-fA-F]{24,64}$/;
const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const PURE_DIGITS_RE = /^\d+$/;
const PURE_LETTERS_HYPHEN_RE = /^[A-Za-z_-]+$/;

const BLACKLIST_SUBSTRINGS = [
  'getopenidbyjscode',
  'flysource-base',
  'application',
  'authorization',
  'content-type',
  'cache-control',
  'accept-encoding',
  'accept-language',
  'user-agent',
  'x-forwarded',
  'sec-fetch',
  'sec-ch-ua',
  'multipart',
  'urlencoded',
  'javascript',
  'undefined',
  'localhost',
  'csuft',
];

function safeDecodeURIComponent(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function isPlausibleOpenId(candidate: string, strictHeuristic: boolean): boolean {
  const value = candidate.trim();
  if (!GENERAL_OPENID_RE.test(value)) {
    return false;
  }
  if (PURE_DIGITS_RE.test(value) || UUID_RE.test(value)) {
    return false;
  }
  const lower = value.toLowerCase();
  for (const blocked of BLACKLIST_SUBSTRINGS) {
    if (lower.includes(blocked)) {
      return false;
    }
  }
  if (strictHeuristic) {
    // Reject pure hex hashes (MD5/SHA1/SHA256) and pure English/kebab-case identifiers in noisy text
    if (PURE_HEX_HASH_RE.test(value) && !value.startsWith('o')) {
      return false;
    }
    if (PURE_LETTERS_HYPHEN_RE.test(value)) {
      return false;
    }
    const hasLetter = /[A-Za-z]/.test(value);
    const hasDigit = /\d/.test(value);
    const hasUpper = /[A-Z]/.test(value);
    const hasLower = /[a-z]/.test(value);
    if (!hasLetter) return false;
    // Require digit or mixed-case entropy for unlabelled tokens
    if (!hasDigit && !(hasUpper && hasLower)) {
      return false;
    }
  }
  return true;
}

class CandidateCollector {
  private readonly map = new Map<string, ExtractedOpenId>();

  add(rawValue: string, source: string, confidence: 'high' | 'medium', strictHeuristic = false): void {
    const value = safeDecodeURIComponent(rawValue.trim()).replace(/^['"`]+|['"`]+$/g, '');
    if (!isPlausibleOpenId(value, strictHeuristic)) {
      return;
    }
    const existing = this.map.get(value);
    if (!existing) {
      this.map.set(value, { openid: value, source, confidence });
      return;
    }
    // Upgrade medium -> high if a stronger structured source finds the same OpenID
    if (existing.confidence === 'medium' && confidence === 'high') {
      this.map.set(value, { openid: value, source, confidence });
    }
  }

  toSortedArray(): ExtractedOpenId[] {
    const all = Array.from(this.map.values());
    const high = all.filter((item) => item.confidence === 'high');
    const medium = all.filter((item) => item.confidence === 'medium');
    return [...high, ...medium];
  }
}

/* -------------------------------------------------------------------------- */
/*  Layer 1 & 2: HAR JSON & Arbitrary / Embedded JSON Inspection              */
/* -------------------------------------------------------------------------- */

function tryParseJson(input: string): unknown | undefined {
  try {
    return JSON.parse(input);
  } catch {
    return undefined;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function looksLikeApiEnvelope(obj: Record<string, unknown>): boolean {
  const keys = Object.keys(obj).map((k) => k.toLowerCase());
  const envelopeSignals = ['code', 'status', 'success', 'msg', 'message', 'errcode', 'errmsg'];
  return envelopeSignals.some((sig) => keys.includes(sig));
}

function walkJsonForOpenIds(
  node: unknown,
  collector: CandidateCollector,
  sourcePrefix: string,
  allowEnvelopeData: boolean,
  depth = 0,
): void {
  if (depth > 10 || node === null || node === undefined) {
    return;
  }

  if (typeof node === 'string') {
    const trimmed = node.trim();
    if (
      (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
      (trimmed.startsWith('[') && trimmed.endsWith(']'))
    ) {
      const nested = tryParseJson(trimmed);
      if (nested !== undefined) {
        walkJsonForOpenIds(nested, collector, sourcePrefix, allowEnvelopeData, depth + 1);
      }
    }
    return;
  }

  if (Array.isArray(node)) {
    for (const item of node) {
      walkJsonForOpenIds(item, collector, sourcePrefix, allowEnvelopeData, depth + 1);
    }
    return;
  }

  if (!isRecord(node)) {
    return;
  }

  const isEnvelope = allowEnvelopeData || looksLikeApiEnvelope(node);

  for (const [key, val] of Object.entries(node)) {
    const lowerKey = key.toLowerCase();

    if (typeof val === 'string') {
      if (lowerKey === 'openid' || lowerKey === 'open_id' || lowerKey === 'wxopenid' || lowerKey === 'wx_openid') {
        collector.add(val, `${sourcePrefix} (${key})`, 'high', false);
        continue;
      }
      if (lowerKey === 'data' && isEnvelope) {
        const trimmed = val.trim();
        if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
          walkJsonForOpenIds(trimmed, collector, sourcePrefix, true, depth + 1);
        } else {
          collector.add(
            trimmed,
            `${sourcePrefix} (data)`,
            WECHAT_OPENID_RE.test(trimmed) || allowEnvelopeData ? 'high' : 'medium',
            !allowEnvelopeData,
          );
        }
        continue;
      }
      if (val.length >= 20 && (val.includes('openid=') || val.includes('openId=') || val.includes('open_id='))) {
        extractFromUrlOrQuery(val, collector, `${sourcePrefix} URL`);
      }
    } else if (typeof val === 'object' && val !== null) {
      walkJsonForOpenIds(val, collector, sourcePrefix, allowEnvelopeData, depth + 1);
    }
  }
}

function tryExtractHar(parsed: unknown, collector: CandidateCollector): boolean {
  if (!isRecord(parsed) || !isRecord(parsed['log']) || !Array.isArray(parsed['log']['entries'])) {
    return false;
  }

  const entries = parsed['log']['entries'] as unknown[];
  for (const entry of entries) {
    if (!isRecord(entry)) continue;

    const req = isRecord(entry['request']) ? entry['request'] : undefined;
    const res = isRecord(entry['response']) ? entry['response'] : undefined;
    const url = typeof req?.['url'] === 'string' ? req['url'] : '';
    const isTargetEndpoint = url.includes(TARGET_ENDPOINT_HINT);

    // 1. Request URL & QueryString
    if (url) {
      extractFromUrlOrQuery(url, collector, 'HAR · 请求 URL');
    }
    if (Array.isArray(req?.['queryString'])) {
      for (const param of req['queryString']) {
        if (isRecord(param) && typeof param['name'] === 'string' && typeof param['value'] === 'string') {
          const nameLower = param['name'].toLowerCase();
          if (nameLower === 'openid' || nameLower === 'open_id') {
            collector.add(param['value'], 'HAR · 请求参数', 'high', false);
          }
        }
      }
    }

    // 2. Request postData
    if (isRecord(req?.['postData'])) {
      const postText = req['postData']['text'];
      if (typeof postText === 'string' && postText.trim()) {
        const postJson = tryParseJson(postText);
        if (postJson !== undefined) {
          walkJsonForOpenIds(postJson, collector, 'HAR · 请求体 JSON', false);
        } else {
          extractFromUrlOrQuery(postText, collector, 'HAR · 请求体');
        }
      }
    }

    // 3. Response content
    if (isRecord(res?.['content']) && typeof res['content']['text'] === 'string') {
      let bodyText = res['content']['text'];
      if (res['content']['encoding'] === 'base64') {
        try {
          bodyText = Buffer.from(bodyText, 'base64').toString('utf8');
        } catch {
          // Keep raw string if base64 decode fails
        }
      }

      const bodyJson = tryParseJson(bodyText);
      if (bodyJson !== undefined) {
        if (isTargetEndpoint && isRecord(bodyJson) && typeof bodyJson['data'] === 'string') {
          collector.add(bodyJson['data'], `HAR · ${TARGET_ENDPOINT_HINT} 响应`, 'high', false);
        }
        walkJsonForOpenIds(
          bodyJson,
          collector,
          isTargetEndpoint ? `HAR · ${TARGET_ENDPOINT_HINT} 响应` : 'HAR · 响应体 JSON',
          isTargetEndpoint,
        );
      } else if (isTargetEndpoint) {
        extractFromJsonSnippets(bodyText, collector, `HAR · ${TARGET_ENDPOINT_HINT} 响应`, true);
      }
    }
  }

  return true;
}

/**
 * Scan raw text (e.g. HTTP response dump with headers) for balanced JSON objects.
 */
function extractEmbeddedJsonObjects(rawText: string, collector: CandidateCollector): void {
  const hasEndpointHint = rawText.includes(TARGET_ENDPOINT_HINT);
  let startIdx = -1;
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = 0; i < rawText.length; i++) {
    const ch = rawText[i]!;
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      continue;
    }

    if (ch === '{') {
      if (depth === 0) startIdx = i;
      depth++;
    } else if (ch === '}' && depth > 0) {
      depth--;
      if (depth === 0 && startIdx !== -1) {
        const snippet = rawText.slice(startIdx, i + 1);
        if (snippet.length <= 200_000) {
          const parsed = tryParseJson(snippet);
          if (parsed !== undefined) {
            walkJsonForOpenIds(parsed, collector, 'JSON 响应体', hasEndpointHint);
          }
        }
        startIdx = -1;
      }
    }
  }
}

/* -------------------------------------------------------------------------- */
/*  Layer 3: URL / Query / Form / cURL / Partial JSON Regex Extraction        */
/* -------------------------------------------------------------------------- */

function extractFromUrlOrQuery(text: string, collector: CandidateCollector, source: string): void {
  // Match query/form/header/cURL key=value forms: openid=..., openId=..., open_id=...
  const kvRe = /(?:^|[?&;\s'"`])(?:wx_?)?open_?id\s*[:=]\s*['"]?([A-Za-z0-9_%-]{20,80})['"]?/gi;
  let match: RegExpExecArray | null;
  while ((match = kvRe.exec(text)) !== null) {
    if (match[1]) {
      collector.add(match[1], source, 'high', false);
    }
  }
}

function extractFromJsonSnippets(
  text: string,
  collector: CandidateCollector,
  source: string,
  hasEndpointHint: boolean,
): void {
  // Partial / broken JSON snippets containing "openid": "..."
  const openidFieldRe = /["'](?:wx_?)?open_?id["']\s*:\s*["']([A-Za-z0-9_-]{20,64})["']/gi;
  let match: RegExpExecArray | null;
  while ((match = openidFieldRe.exec(text)) !== null) {
    if (match[1]) {
      collector.add(match[1], `${source} (openid)`, 'high', false);
    }
  }

  // Partial JSON snippet containing "data": "o..."
  const dataFieldRe = /["']data["']\s*:\s*["']([A-Za-z0-9_-]{20,64})["']/gi;
  while ((match = dataFieldRe.exec(text)) !== null) {
    const val = match[1];
    if (!val) continue;
    const isStrong = hasEndpointHint || WECHAT_OPENID_RE.test(val);
    collector.add(val, `${source} (data)`, isStrong ? 'high' : 'medium', !hasEndpointHint);
  }
}

/* -------------------------------------------------------------------------- */
/*  Layer 4: Plain Text / Multi-line / Delimited Fallback                     */
/* -------------------------------------------------------------------------- */

function extractFromPlainText(rawText: string, collector: CandidateCollector): void {
  const trimmed = rawText.trim();
  // Single standalone OpenID pasted directly by user
  if (WECHAT_OPENID_RE.test(trimmed)) {
    collector.add(trimmed, '纯文本 OpenID', 'high', false);
    return;
  }

  // Strip URLs before tokenizing so path segments / query tokens aren't misread as standalone lines
  const withoutUrls = rawText.replace(/https?:\/\/\S+/gi, ' ');
  const tokens = withoutUrls.split(/[\s,;，；|"'`()[\]{}<>]+/);

  for (const rawToken of tokens) {
    const token = rawToken.trim();
    if (token.length < 20 || token.length > 64) continue;
    // Skip tokens containing '=' or ':' (already handled by structured KV layer)
    if (token.includes('=') || token.includes(':') || token.includes('/') || token.includes('.')) {
      continue;
    }

    if (WECHAT_OPENID_RE.test(token)) {
      collector.add(token, '文本提取 (微信 OpenID 格式)', 'medium', true);
    } else if (isPlausibleOpenId(token, true)) {
      collector.add(token, '纯文本候选提取', 'medium', true);
    }
  }
}

/* -------------------------------------------------------------------------- */
/*  Public Entrypoint                                                         */
/* -------------------------------------------------------------------------- */

export function extractOpenIdsFromText(rawText: string): ExtractedOpenId[] {
  if (!rawText || !rawText.trim()) {
    return [];
  }

  const collector = new CandidateCollector();
  const trimmed = rawText.trim();
  const hasEndpointHint = trimmed.includes(TARGET_ENDPOINT_HINT);

  // 1. Whole-document JSON (HAR or direct API response JSON)
  const wholeJson = tryParseJson(trimmed);
  if (wholeJson !== undefined) {
    const isHar = tryExtractHar(wholeJson, collector);
    if (!isHar) {
      walkJsonForOpenIds(wholeJson, collector, 'JSON 响应体', hasEndpointHint);
    }
    return collector.toSortedArray();
  }

  // 2. Embedded JSON objects inside HTTP/cURL/Charles/Reqable dumps
  if (trimmed.includes('{') && trimmed.includes('}')) {
    extractEmbeddedJsonObjects(trimmed, collector);
  }

  // 3. URL / Query / Form / cURL / partial JSON key-value extraction
  const isCurl = /^\s*curl\b/im.test(trimmed);
  extractFromUrlOrQuery(trimmed, collector, isCurl ? 'cURL 命令' : 'URL / 表单参数');
  extractFromJsonSnippets(trimmed, collector, '抓包片段', hasEndpointHint);

  // 4. Plain-text multi-line / comma-delimited fallback
  extractFromPlainText(trimmed, collector);

  return collector.toSortedArray();
}
