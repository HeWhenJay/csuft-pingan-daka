import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import tls from 'node:tls';
import { buildIosMobileConfig, ensureLocalCerts, generateLeafCert, generateRootCA } from '../capture/cert-asn1.js';
import { decodeCommandOutput } from '../capture/cert-trust.js';
import { runSingleDomainMitmCapture } from '../capture/mitm-proxy.js';
import { generateQrSvg } from '../capture/qr-svg.js';
import { extractOpenIdsFromText } from '../capture/text-extractor.js';
import { isLeaveRecordStatus } from '../index.js';
import { loadLogHistory, maskOpenId, readScheduleLogFile, redactLogText } from '../logs-history.js';

test('pure Node.js X.509 v3 Root CA and SAN Leaf cert pass TLS handshake and OpenSSL verify', async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'csuft-certs-'));
    try {
        const first = await ensureLocalCerts(tmpDir, 'simp.csuft.edu.cn');
        const second = await ensureLocalCerts(tmpDir, 'simp.csuft.edu.cn');
        assert.equal(first.ca.fingerprintSha256, second.ca.fingerprintSha256, 'Root CA should be persisted and reused');

        // Verify lifetime of leaf cert is <= 398 days for Apple compliance
        const remainingDays = (Date.parse(first.leaf.notAfter) - Date.now()) / (24 * 60 * 60 * 1000);
        assert.ok(remainingDays > 350 && remainingDays <= 397, `Leaf lifetime ${remainingDays}d must comply with <=398d`);

        // Real TLS handshake verified against our generated Root CA
        const server = tls.createServer({ key: first.leaf.keyPem, cert: first.leaf.certPem }, (sock) => {
            sock.end('TLS_VERIFIED_OK');
        });
        await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
        const addr = server.address() as net.AddressInfo;

        const payload = await new Promise<string>((resolve, reject) => {
            const client = tls.connect(
                { host: '127.0.0.1', port: addr.port, servername: 'simp.csuft.edu.cn', ca: first.ca.certPem },
                () => {
                    let data = '';
                    client.on('data', (chunk) => { data += chunk.toString('utf8'); });
                    client.on('end', () => resolve(data));
                },
            );
            client.on('error', reject);
        });
        server.close();
        assert.equal(payload, 'TLS_VERIFIED_OK');

        // Also verify with system openssl if available
        try {
            const leafPath = path.join(tmpDir, 'leaf-simp.csuft.edu.cn.pem');
            const out = execFileSync('openssl', ['verify', '-CAfile', first.caPemPath, leafPath], { encoding: 'utf8' });
            assert.match(out, /: OK/);
        }
        catch (err) {
            if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
                throw err;
            }
        }

        const mobileConfig = buildIosMobileConfig(first.ca.certDer, { lanHost: '192.168.1.8', proxyPort: 8866 });
        assert.match(mobileConfig, /com\.apple\.security\.root/);
        assert.match(mobileConfig, /192\.168\.1\.8:8866/);
    }
    finally {
        await rm(tmpDir, { recursive: true, force: true });
    }
});

test('pure TS QR SVG encoder builds crisp valid SVGs across payload lengths', () => {
    const shortSvg = generateQrSvg('http://10.0.0.2:8866/cert-setup');
    const longSvg = generateQrSvg('http://192.168.123.234:8866/cert-setup?source=csuft-pingan-daka-v2');
    assert.ok(shortSvg.startsWith('<svg '));
    assert.ok(shortSvg.includes('viewBox="0 0 '));
    assert.ok(shortSvg.includes('<path d="M'));
    assert.ok(longSvg.startsWith('<svg '));
    assert.ok(longSvg.length > shortSvg.length);
});

test('smart OpenID text extractor handles HAR, JSON, cURL, and filters false positives', () => {
    const sampleId1 = 'oAbCdEfGhIjKlMnOpQrStUvWxYz1';
    const sampleId2 = 'o1234567890AbCdEfGhIjKlMnOp2';

    // 1. HAR JSON
    const har = JSON.stringify({
        log: {
            entries: [
                {
                    request: { url: 'https://simp.csuft.edu.cn/api/flySource-base/openApi/getOpenidByJsCode?jsCode=abc123' },
                    response: { content: { text: JSON.stringify({ code: 200, success: true, data: sampleId1 }) } },
                },
            ],
        },
    });
    const fromHar = extractOpenIdsFromText(har);
    assert.equal(fromHar.length, 1);
    assert.equal(fromHar[0].openid, sampleId1);
    assert.equal(fromHar[0].confidence, 'high');

    // 2. cURL & query string
    const curl = `curl 'https://simp.csuft.edu.cn/api/flySource-auth/oauth/token' --data-raw 'grant_type=wxapp&openid=${sampleId2}&tenantId=000000'`;
    const fromCurl = extractOpenIdsFromText(curl);
    assert.equal(fromCurl.length, 1);
    assert.equal(fromCurl[0].openid, sampleId2);

    // 3. Rejects UUIDs and pure MD5 hashes
    const noisy = '550e8400-e29b-41d4-a716-446655440000 d41d8cd98f00b204e9800998ecf8427e https://example.com/getOpenidByJsCode';
    assert.equal(extractOpenIdsFromText(noisy).length, 0);
});

test('single-domain MITM proxy transparently bypasses non-target hosts and supports instant AbortSignal cancel', async () => {
    const ca = generateRootCA('Test Bypass CA');
    const leaf = generateLeafCert('simp.csuft.edu.cn', ca);

    // Local dummy TCP echo server acting as a non-target host
    const dummyServer = net.createServer((sock) => {
        sock.once('data', (data) => {
            const buf = typeof data === 'string' ? Buffer.from(data, 'utf8') : data;
            sock.end(Buffer.concat([Buffer.from('BYPASS:'), buf]));
        });
    });
    await new Promise<void>((resolve) => dummyServer.listen(0, '127.0.0.1', resolve));
    const dummyPort = (dummyServer.address() as net.AddressInfo).port;

    // Pick a free port for the proxy
    const probe = net.createServer();
    await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', resolve));
    const proxyPort = (probe.address() as net.AddressInfo).port;
    probe.close();

    const controller = new AbortController();
    let readyResolve!: () => void;
    const readyPromise = new Promise<void>((r) => { readyResolve = r; });

    const capturePromise = runSingleDomainMitmCapture({
        listenHost: '127.0.0.1',
        listenPort: proxyPort,
        targetHost: 'simp.csuft.edu.cn',
        ca,
        leaf,
        timeoutMs: 10000,
        signal: controller.signal,
        onStatus: (_msg, stage) => {
            if (stage === 'ready') readyResolve();
        },
    });

    await readyPromise;

    // Connect to proxy requesting CONNECT to 127.0.0.1:<dummyPort> (NOT simp.csuft.edu.cn!)
    const bypassedReply = await new Promise<string>((resolve, reject) => {
        const client = net.connect(proxyPort, '127.0.0.1', () => {
            client.write(`CONNECT 127.0.0.1:${dummyPort} HTTP/1.1\r\nHost: 127.0.0.1:${dummyPort}\r\n\r\n`);
        });
        let established = false;
        let buf = '';
        client.on('data', (chunk) => {
            buf += chunk.toString('utf8');
            if (!established && buf.includes('\r\n\r\n')) {
                established = true;
                buf = buf.split('\r\n\r\n')[1] ?? '';
                client.write('PRIVATE_CHAT_DATA');
            }
        });
        client.on('end', () => resolve(buf));
        client.on('error', reject);
    });

    assert.equal(bypassedReply, 'BYPASS:PRIVATE_CHAT_DATA');

    controller.abort();
    await assert.rejects(capturePromise, /手动取消/);
    dummyServer.close();
});

test('log history aggregates heatmap, redacts OpenIDs, and blocks path traversal', async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'csuft-logs-'));
    try {
        const today = new Intl.DateTimeFormat('en-CA', {
            timeZone: 'Asia/Shanghai',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
        }).format(new Date());
        const logDir = path.join(tmpDir, '总日志', '2026年日志', '12月日志', '第1周日志');
        await mkdir(logDir, { recursive: true });
        const sampleId = 'oAbCdEfGhIjKlMnOpQrStUvWxYz9';
        const fileName = `${today}-21-05-03成功.log`;
        await writeFile(
            path.join(logDir, fileName),
            `自动签到触发时间：${today} 21:05:03\n正在登录... openId: ${sampleId}\n自动签到统计：成功 1，跳过 0，失败 0。\n`,
            'utf8',
        );

        const history = await loadLogHistory(tmpDir, 30);
        assert.equal(history.stats.successRuns, 1);
        assert.equal(history.stats.streakDays, 1);
        assert.equal(history.recent.length, 1);

        const content = await readScheduleLogFile(tmpDir, history.recent[0].relPath, true);
        assert.equal(content.includes(sampleId), false, 'OpenID should be redacted in log viewer');
        assert.ok(content.includes(maskOpenId(sampleId)));
        assert.equal(redactLogText(`openid=${sampleId}`).includes(sampleId), false);

        await assert.rejects(readScheduleLogFile(tmpDir, '../../.env', true), /非法/);
    }
    finally {
        await rm(tmpDir, { recursive: true, force: true });
    }
});

test('decodeCommandOutput decodes UTF-8, Windows GBK/GB18030, strings, and empty values', () => {
    assert.equal(decodeCommandOutput(undefined), '');
    assert.equal(decodeCommandOutput(Buffer.alloc(0)), '');
    assert.equal(decodeCommandOutput('  already text  \r\n'), 'already text');

    const utf8Buf = Buffer.from('Root "trusted" OK\n', 'utf8');
    assert.equal(decodeCommandOutput(utf8Buf), 'Root "trusted" OK');

    // "受信任的根证书颁发机构" in GBK / GB18030
    const gbkBytes = Buffer.from([
        0x52, 0x6f, 0x6f, 0x74, 0x20, 0x22,
        0xca, 0xdc, 0xd0, 0xc5, 0xc8, 0xce, 0xb5, 0xc4, 0xb8, 0xf9,
        0xd6, 0xa4, 0xca, 0xe9, 0xb0, 0xe4, 0xb7, 0xa2, 0xbb, 0xfa, 0xb9, 0xb9,
        0x22,
    ]);
    assert.equal(decodeCommandOutput(gbkBytes), 'Root "受信任的根证书颁发机构"');
});

test('Windows batch launchers use CRLF and macOS shell launcher uses LF', async () => {
    const projectRoot = path.resolve(import.meta.dirname, '..', '..');
    for (const batchFile of ['一键启动.bat', 'run-csuft-unsafe-dorm.cmd']) {
        const raw = await readFile(path.join(projectRoot, batchFile));
        const crlfCount = raw.toString('latin1').split('\r\n').length - 1;
        assert.ok(crlfCount > 0, `${batchFile} must contain CRLF line endings`);
        for (let i = 0; i < raw.length; i++) {
            assert.notEqual(
                raw[i] === 0x0a && (i === 0 || raw[i - 1] !== 0x0d),
                true,
                `${batchFile} must not contain bare LF line endings (byte offset ${i})`,
            );
        }
    }

    const macScript = await readFile(path.join(projectRoot, '一键启动.command'));
    assert.equal(macScript.includes(0x0d), false, '一键启动.command must use LF line endings');
});

test('isLeaveRecordStatus detects leave status without misclassifying signed or unsigned accounts', () => {
    assert.equal(isLeaveRecordStatus({ signStatus: 2, signStatusName: '请假' }, { leaveFlag: true }), true);
    assert.equal(isLeaveRecordStatus({ signStatus: 2, signStatusName: '' }, { leaveFlag: false }), true);
    assert.equal(isLeaveRecordStatus({ signStatus: 3, signStatusName: '已请假' }, { leaveFlag: false }), true);
    assert.equal(isLeaveRecordStatus({ signStatus: 3, signStatusName: '未签' }, { leaveFlag: true }), true);
    assert.equal(isLeaveRecordStatus({ signStatus: 0, signStatusName: '正常' }, { leaveFlag: true }), false);
    assert.equal(isLeaveRecordStatus({ signStatus: 3, signStatusName: '未签' }, { leaveFlag: false }), false);
    assert.equal(isLeaveRecordStatus(null, { leaveFlag: true }), true);
    assert.equal(isLeaveRecordStatus(null, { leaveFlag: false }), false);
});

test('log history treats leave-only legacy failures as normal while preserving real failures', async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'csuft-leave-logs-'));
    try {
        const now = Date.now();
        const formatDay = (offsetDays: number) => new Intl.DateTimeFormat('en-CA', {
            timeZone: 'Asia/Shanghai',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
        }).format(new Date(now - offsetDays * 24 * 60 * 60 * 1000));

        const day0 = formatDay(0);
        const day1 = formatDay(1);
        const day2 = formatDay(2);
        const logDir = path.join(tmpDir, '总日志', '2026年日志', '12月日志', '第2周日志');
        await mkdir(logDir, { recursive: true });

        // 1. 新版日志：3 成功 + 1 请假，直接记录为成功
        await writeFile(
            path.join(logDir, `${day0}-21-05-10成功.log`),
            [
                `自动签到触发时间：${day0} 21:05:10`,
                '开始处理 openid: oTestUserLeaveAccount0000001',
                '获取签到状态成功！当前签到状态: 请假',
                '当前处于请假状态，无需签到，继续下一个 openid（如果有）。',
                '处理结束 openid: oTestUserLeaveAccount0000001',
                '自动签到统计：成功 3，请假 1，跳过 0，失败 0。',
            ].join('\n'),
            'utf8',
        );

        // 2. 旧版历史日志：仅因请假误提交导致 1 次失败，应归为正常成功
        await writeFile(
            path.join(logDir, `${day1}-21-05-57失败.log`),
            [
                `自动签到触发时间：${day1} 21:05:06`,
                '开始处理 openid: oTestUserNormalAccount000001',
                '获取签到状态成功！当前签到状态: 正常',
                '处理结束 openid: oTestUserNormalAccount000001',
                '开始处理 openid: oTestUserLeaveAccount0000002',
                '获取签到状态成功！当前签到状态: 请假',
                '发生错误: Error: Failed to sign record, message: [object Object]',
                '尝试失败！请检查 openid 是否正确，或者当前是否允许签到/补签。',
                '处理结束 openid: oTestUserLeaveAccount0000002',
                '自动签到统计：成功 3，跳过 0，失败 1。',
            ].join('\n'),
            'utf8',
        );

        // 3. 混合失败日志：1 个请假误判 + 1 个真实失败，仍必须保持失败
        await writeFile(
            path.join(logDir, `${day2}-21-05-59失败.log`),
            [
                `自动签到触发时间：${day2} 21:05:06`,
                '开始处理 openid: oTestUserLeaveAccount0000003',
                '获取签到状态成功！当前签到状态: 请假',
                '发生错误: Error: Failed to sign record, message: [object Object]',
                '尝试失败！请检查 openid 是否正确，或者当前是否允许签到/补签。',
                '处理结束 openid: oTestUserLeaveAccount0000003',
                '开始处理 openid: oTestUserBrokenAccount000004',
                '获取签到状态成功！当前签到状态: 未签',
                '发生错误: Error: connect ETIMEDOUT',
                '尝试失败！请检查 openid 是否正确，或者当前是否允许签到/补签。',
                '处理结束 openid: oTestUserBrokenAccount000004',
                '自动签到统计：成功 2，跳过 0，失败 2。',
            ].join('\n'),
            'utf8',
        );

        const history = await loadLogHistory(tmpDir, 30);
        assert.equal(history.stats.successRuns, 2);
        assert.equal(history.stats.failureRuns, 1);
        assert.equal(history.stats.streakDays, 2);

        const legacyFixed = history.recent.find((item) => item.date === day1);
        assert.ok(legacyFixed);
        assert.equal(legacyFixed.result, 'success');
        assert.equal(legacyFixed.resultLabel, '成功');
        assert.equal(legacyFixed.summary, '自动签到统计：成功 3，请假 1，跳过 0，失败 0。');

        const mixedFailure = history.recent.find((item) => item.date === day2);
        assert.ok(mixedFailure);
        assert.equal(mixedFailure.result, 'failure');
        assert.equal(mixedFailure.resultLabel, '失败');
        assert.equal(mixedFailure.summary, '自动签到统计：成功 2，请假 1，跳过 0，失败 1。');
    }
    finally {
        await rm(tmpDir, { recursive: true, force: true });
    }
});

test('heatmap finalResult marks retried-then-succeeded days green and only truly failed days red', async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'csuft-final-result-'));
    try {
        const now = Date.now();
        const formatDay = (offsetDays: number) => new Intl.DateTimeFormat('en-CA', {
            timeZone: 'Asia/Shanghai',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
        }).format(new Date(now - offsetDays * 24 * 60 * 60 * 1000));

        const day0 = formatDay(0);
        const day1 = formatDay(1);
        const day2 = formatDay(2);
        const logDir = path.join(tmpDir, '总日志', '2026年日志', '12月日志', '第2周日志');
        await mkdir(logDir, { recursive: true });

        // day0: 先失败，后补跑成功，随后再次触发因已签跳过 -> 最终仍为 success
        await writeFile(path.join(logDir, `${day0}-21-05-00失败.log`), '自动签到统计：成功 0，跳过 0，失败 2。\n', 'utf8');
        await writeFile(path.join(logDir, `${day0}-21-15-00成功.log`), '自动签到统计：成功 2，跳过 0，失败 0。\n', 'utf8');
        await writeFile(path.join(logDir, `${day0}-21-20-00跳过.log`), `今天（${day0}）已经自动签到成功过，本次不再重复执行。\n`, 'utf8');

        // day1: 先失败，后补跑成功 -> 最终为 success
        await writeFile(path.join(logDir, `${day1}-21-05-00失败.log`), '自动签到统计：成功 0，跳过 0，失败 4。\n', 'utf8');
        await writeFile(path.join(logDir, `${day1}-21-30-00成功.log`), '自动签到统计：成功 4，跳过 0，失败 0。\n', 'utf8');

        // day2: 仅有失败，没有后续成功 -> 最终为 failure
        await writeFile(path.join(logDir, `${day2}-21-05-00失败.log`), '自动签到统计：成功 0，跳过 0，失败 4。\n', 'utf8');

        const history = await loadLogHistory(tmpDir, 14);
        const byDate = new Map(history.days.map((d) => [d.date, d]));

        assert.equal(byDate.get(day0)?.finalResult, 'success');
        assert.equal(byDate.get(day1)?.finalResult, 'success');
        assert.equal(byDate.get(day2)?.finalResult, 'failure');
        assert.equal(history.stats.successDays, 2);
        assert.equal(history.stats.streakDays, 2);
    }
    finally {
        await rm(tmpDir, { recursive: true, force: true });
    }
});
