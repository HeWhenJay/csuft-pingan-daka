import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import https from 'node:https';
import net from 'node:net';
import tls from 'node:tls';
import zlib from 'node:zlib';
import type { CertBundle } from './cert-asn1.js';
import { buildIosMobileConfig } from './cert-asn1.js';

export const TARGET_SIGN_HOST = 'simp.csuft.edu.cn';
export const TARGET_OPENID_PATH_KEYWORD = 'getOpenidByJsCode';

export type MitmCaptureTelemetry = {
    bypassedConnections: number;
    targetConnections: number;
    targetRequests: number;
    remainingSec: number;
};

export type MitmCaptureHit = {
    openid: string;
    matchedUrl: string;
    bypassedConnections: number;
    targetConnections: number;
};

export type MitmProxyOptions = {
    listenHost: string;
    listenPort: number;
    targetHost?: string;
    ca: CertBundle;
    leaf: CertBundle;
    lanHost?: string;
    timeoutMs: number;
    signal?: AbortSignal;
    onStatus?: (message: string, stage: string) => void;
    onTelemetry?: (telemetry: MitmCaptureTelemetry) => void;
};

function decodeBody(raw: Buffer, contentEncoding: string | undefined): Buffer {
    const enc = (contentEncoding ?? '').toLowerCase();
    try {
        if (enc.includes('gzip')) return zlib.gunzipSync(raw);
        if (enc.includes('deflate')) return zlib.inflateSync(raw);
        if (enc.includes('br')) return zlib.brotliDecompressSync(raw);
    }
    catch {
        // fall through to raw buffer
    }
    return raw;
}

export function buildMobileSetupHtml(options: {
    lanHost: string;
    proxyPort: number;
    commonName: string;
}): string {
    const safeHost = options.lanHost.replace(/[<>&"]/g, '');
    const safeCn = options.commonName.replace(/[<>&"]/g, '');
    return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>平安打卡 · 手机 OpenID 捕获引导</title>
<style>
  :root { color-scheme: light dark; }
  body { font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif; margin: 0; padding: 20px 16px 40px; background: #f3f6f8; color: #16222c; line-height: 1.55; }
  @media (prefers-color-scheme: dark) { body { background: #10171d; color: #ebf2f6; } .card { background: #19242d !important; border-color: #2c3d4a !important; } .chip { background: #22313d !important; } }
  .wrap { max-width: 520px; margin: 0 auto; display: grid; gap: 14px; }
  .card { background: #fff; border: 1px solid #d8e2e8; border-radius: 12px; padding: 18px; }
  h1 { margin: 0 0 6px; font-size: 1.2rem; }
  .sub { margin: 0; font-size: 0.9rem; opacity: 0.78; }
  .btn { display: block; text-align: center; text-decoration: none; background: #0f766e; color: #fff; font-weight: 600; padding: 13px 16px; border-radius: 9px; margin-top: 12px; }
  .btn.secondary { background: transparent; color: #0f766e; border: 1px solid #0f766e; margin-top: 8px; }
  .chip { display: inline-block; font-family: ui-monospace, monospace; background: #eef4f7; padding: 4px 8px; border-radius: 6px; font-weight: 600; }
  ol { margin: 8px 0 0; padding-left: 20px; display: grid; gap: 10px; font-size: 0.92rem; }
  .warn { background: #fff6de; color: #7a5200; border: 1px solid #f0d084; border-radius: 9px; padding: 12px; font-size: 0.86rem; }
</style>
</head>
<body>
<div class="wrap">
  <div class="card">
    <h1>📱 平安打卡 · 手机 OpenID 捕获</h1>
    <p class="sub">仅解密 <code>simp.csuft.edu.cn</code> 单域名，微信聊天、支付等其它所有流量纯 TCP 透明透传。</p>
    <a class="btn" href="/ca.mobileconfig">1. 下载并安装 iOS 证书描述文件 (.mobileconfig)</a>
    <a class="btn secondary" href="/ca.cer">备用：下载标准 DER 证书 (.cer)</a>
  </div>

  <div class="warn">
    <strong>重要提醒：</strong>请务必使用 <strong>Safari 浏览器</strong> 打开本页（微信内置浏览器会拦截描述文件安装）。Android 非 Root 设备受系统限制无法抓取微信 HTTPS，建议使用电脑端或 Reqable 导入。
  </div>

  <div class="card">
    <strong>iPhone / iPad 3 步操作</strong>
    <ol>
      <li>点击上方绿色按钮下载描述文件，前往 <strong>设置 → 通用 → VPN 与设备管理</strong> 安装 <code>${safeCn}</code>。</li>
      <li>前往 <strong>设置 → 通用 → 关于本机 → 证书信任设置</strong>，打开该根证书的<strong>完全信任开关</strong>（漏掉此步必失败）。</li>
      <li>前往 <strong>设置 → 无线局域网 → 当前 Wi-Fi (i) → 配置代理 → 手动</strong>：<br>
          服务器：<span class="chip">${safeHost}</span> &nbsp; 端口：<span class="chip">${options.proxyPort}</span></li>
      <li>回到微信，下拉「最近使用」<strong>删除平安打卡小程序</strong>后重新搜索打开，进入「我的」点击登录，电脑控制台即刻自动捕获！捕获完成后记得将手机 Wi-Fi 代理改回「关闭」。</li>
    </ol>
  </div>
</div>
</body>
</html>`;
}

/**
 * 零依赖纯 Node.js 单域名精准 HTTPS MITM 代理：
 * - 仅对 targetHost (默认 simp.csuft.edu.cn) 进行 TLS 终结与响应体解析；
 * - 其它所有域名走纯 TCP CONNECT 透传（零解密、零隐私接触）；
 * - 复用 Node.js 内置 http.Server (llhttp) 解析解密后的 HTTP/1.1 报文；
 * - 支持 AbortSignal 秒级取消并清理全部活跃连接。
 */
export async function runSingleDomainMitmCapture(options: MitmProxyOptions): Promise<MitmCaptureHit> {
    const targetHost = (options.targetHost ?? TARGET_SIGN_HOST).toLowerCase();
    const activeSockets = new Set<net.Socket>();
    const stats = {
        bypassedConnections: 0,
        targetConnections: 0,
        targetRequests: 0,
    };

    const startedAt = Date.now();

    return await new Promise<MitmCaptureHit>((resolve, reject) => {
        let settled = false;
        let telemetryTimer: NodeJS.Timeout | null = null;
        let timeoutTimer: NodeJS.Timeout | null = null;

        const cleanup = () => {
            if (telemetryTimer) {
                clearInterval(telemetryTimer);
                telemetryTimer = null;
            }
            if (timeoutTimer) {
                clearTimeout(timeoutTimer);
                timeoutTimer = null;
            }
            for (const sock of activeSockets) {
                try {
                    sock.destroy();
                }
                catch {
                    // ignore
                }
            }
            activeSockets.clear();
            try {
                mitmHttpServer.close();
            }
            catch {
                // ignore
            }
            try {
                proxyServer.close();
            }
            catch {
                // ignore
            }
        };

        const finish = (hit: MitmCaptureHit) => {
            if (settled) return;
            settled = true;
            cleanup();
            resolve(hit);
        };

        const fail = (error: Error) => {
            if (settled) return;
            settled = true;
            cleanup();
            reject(error);
        };

        const emitTelemetry = () => {
            if (!options.onTelemetry || settled) return;
            const elapsed = Date.now() - startedAt;
            const remainingSec = Math.max(0, Math.ceil((options.timeoutMs - elapsed) / 1000));
            options.onTelemetry({
                bypassedConnections: stats.bypassedConnections,
                targetConnections: stats.targetConnections,
                targetRequests: stats.targetRequests,
                remainingSec,
            });
        };

        const trackSocket = (socket: net.Socket) => {
            activeSockets.add(socket);
            socket.once('close', () => activeSockets.delete(socket));
        };

        // 解密后的单域名虚拟 HTTP Server
        const mitmHttpServer = http.createServer((clientReq: IncomingMessage, clientRes: ServerResponse) => {
            const urlStr = clientReq.url ?? '/';
            stats.targetRequests++;
            const isTargetEndpoint = urlStr.includes(TARGET_OPENID_PATH_KEYWORD);

            const forwardHeaders: http.OutgoingHttpHeaders = { ...clientReq.headers };
            delete forwardHeaders['proxy-connection'];
            delete forwardHeaders['proxy-authorization'];
            if (isTargetEndpoint) {
                forwardHeaders['accept-encoding'] = 'gzip, deflate, identity';
            }

            const upstreamReq = https.request(
                {
                    hostname: targetHost,
                    port: 443,
                    path: urlStr,
                    method: clientReq.method,
                    headers: forwardHeaders,
                    servername: targetHost,
                    agent: false,
                },
                (upstreamRes) => {
                    clientRes.writeHead(upstreamRes.statusCode ?? 502, upstreamRes.headers);

                    if (!isTargetEndpoint) {
                        upstreamRes.pipe(clientRes);
                        return;
                    }

                    options.onStatus?.('已命中目标接口 getOpenidByJsCode，正在解析响应。', 'matched');
                    const chunks: Buffer[] = [];
                    let totalBytes = 0;

                    upstreamRes.on('data', (chunk: Buffer) => {
                        if (totalBytes < 128 * 1024) {
                            chunks.push(chunk);
                            totalBytes += chunk.length;
                        }
                        clientRes.write(chunk);
                    });

                    upstreamRes.on('end', () => {
                        clientRes.end();
                        try {
                            const raw = Buffer.concat(chunks);
                            const decoded = decodeBody(raw, upstreamRes.headers['content-encoding']);
                            const parsed = JSON.parse(decoded.toString('utf8')) as { data?: unknown };
                            const openid = typeof parsed?.data === 'string' ? parsed.data.trim() : '';
                            if (openid.length >= 10) {
                                finish({
                                    openid,
                                    matchedUrl: `https://${targetHost}${urlStr}`,
                                    bypassedConnections: stats.bypassedConnections,
                                    targetConnections: stats.targetConnections,
                                });
                            }
                        }
                        catch {
                            // wait for next valid request
                        }
                    });
                },
            );

            upstreamReq.on('error', () => {
                if (!clientRes.headersSent) {
                    clientRes.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' });
                }
                clientRes.end('Upstream connection failed');
            });

            clientReq.pipe(upstreamReq);
        });

        // 顶层 HTTP 代理服务器（也顺带提供 /cert-setup、/ca.cer、/ca.mobileconfig 方便手机访问）
        const proxyServer = http.createServer((req, res) => {
            const rawUrl = req.url ?? '/';
            // 直接访问代理端口（手机扫码或下载证书）
            if (rawUrl.startsWith('/')) {
                const pathname = rawUrl.split('?')[0];
                if (pathname === '/ca.cer' || pathname === '/ca.crt') {
                    res.writeHead(200, {
                        'Content-Type': 'application/pkix-cert',
                        'Content-Disposition': 'attachment; filename="csuft-pingan-ca.cer"',
                    });
                    res.end(options.ca.certDer);
                    return;
                }
                if (pathname === '/ca.mobileconfig') {
                    const mobileConfig = buildIosMobileConfig(options.ca.certDer, {
                        commonName: options.ca.commonName,
                        lanHost: options.lanHost,
                        proxyPort: options.listenPort,
                    });
                    res.writeHead(200, {
                        'Content-Type': 'application/x-apple-aspen-config',
                        'Content-Disposition': 'attachment; filename="csuft-pingan-ca.mobileconfig"',
                    });
                    res.end(mobileConfig);
                    return;
                }
                res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
                res.end(buildMobileSetupHtml({
                    lanHost: options.lanHost || '127.0.0.1',
                    proxyPort: options.listenPort,
                    commonName: options.ca.commonName,
                }));
                return;
            }

            // 普通明文 HTTP 代理请求：纯透明转发
            try {
                const parsedUrl = new URL(rawUrl);
                stats.bypassedConnections++;
                const headers = { ...req.headers };
                delete headers['proxy-connection'];
                const forwardReq = http.request(
                    {
                        hostname: parsedUrl.hostname,
                        port: parsedUrl.port ? Number(parsedUrl.port) : 80,
                        path: `${parsedUrl.pathname}${parsedUrl.search}`,
                        method: req.method,
                        headers,
                        agent: false,
                    },
                    (forwardRes) => {
                        res.writeHead(forwardRes.statusCode ?? 502, forwardRes.headers);
                        forwardRes.pipe(res);
                    },
                );
                forwardReq.on('error', () => {
                    if (!res.headersSent) res.writeHead(502);
                    res.end();
                });
                req.pipe(forwardReq);
            }
            catch {
                res.writeHead(400);
                res.end('Bad Request');
            }
        });

        proxyServer.on('connection', (socket) => trackSocket(socket));

        proxyServer.on('connect', (req, clientSocket: net.Socket, head: Buffer) => {
            trackSocket(clientSocket);
            const authority = req.url ?? '';
            const lastColon = authority.lastIndexOf(':');
            const host = (lastColon > 0 ? authority.slice(0, lastColon) : authority).replace(/^\[|\]$/g, '').toLowerCase();
            const port = lastColon > 0 ? (Number(authority.slice(lastColon + 1)) || 443) : 443;

            // 非目标域名：100% 纯 TCP 透明透传，绝不解密！
            if (host !== targetHost) {
                stats.bypassedConnections++;
                const upstream = net.connect(port, host, () => {
                    clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
                    if (head.length > 0) {
                        upstream.write(head);
                    }
                    upstream.pipe(clientSocket);
                    clientSocket.pipe(upstream);
                });
                trackSocket(upstream);
                upstream.on('error', () => clientSocket.destroy());
                clientSocket.on('error', () => upstream.destroy());
                return;
            }

            // 命中目标域名 simp.csuft.edu.cn：进入单域名 TLS 终结
            stats.targetConnections++;
            clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
            const tlsSocket = new tls.TLSSocket(clientSocket, {
                isServer: true,
                key: options.leaf.keyPem,
                cert: options.leaf.certPem,
            });
            trackSocket(tlsSocket);
            if (head.length > 0) {
                clientSocket.unshift(head);
            }
            tlsSocket.on('error', () => tlsSocket.destroy());
            mitmHttpServer.emit('connection', tlsSocket);
        });

        proxyServer.on('error', (error) => {
            fail(new Error(`本地精准代理启动失败（端口 ${options.listenPort} 可能被占用）：${error.message}`));
        });

        if (options.signal) {
            if (options.signal.aborted) {
                fail(new Error('OpenID 捕获已取消。'));
                return;
            }
            options.signal.addEventListener('abort', () => {
                fail(new Error('OpenID 捕获已由用户手动取消。'));
            }, { once: true });
        }

        proxyServer.listen(options.listenPort, options.listenHost, () => {
            options.onStatus?.(
                `单域名精准捕获代理已就绪（${options.listenHost}:${options.listenPort}），仅监听 ${targetHost}，其余连接透明透传。`,
                'ready',
            );
            emitTelemetry();
            telemetryTimer = setInterval(emitTelemetry, 1000);
            timeoutTimer = setTimeout(() => {
                fail(new Error(`等待捕获超时（${Math.round(options.timeoutMs / 1000)} 秒）。请确认已在微信中删除并重新打开小程序，并点击「我的 → 重新登录」。`));
            }, options.timeoutMs);
        });
    });
}
