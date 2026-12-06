import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ChevronDown,
  CircleAlert,
  Copy,
  FileCode2,
  LoaderCircle,
  Monitor,
  Radar,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';

const MODE_TABS = [
  { id: 'pc', label: '本机零依赖捕获', icon: Monitor },
  { id: 'lan', label: 'iPhone 扫码抓包', icon: Smartphone },
  { id: 'paste', label: '文本 / HAR 智能提取', icon: FileCode2 },
];

const PC_STEPS = [
  { key: 'cert', index: 1, title: '根证书就绪', hint: '本地签发并信任 CA' },
  { key: 'proxy', index: 2, title: '精准代理开启', hint: '仅拦截目标域名' },
  { key: 'ready', index: 3, title: '重开微信打卡登录', hint: '删除小程序后重进' },
  { key: 'done', index: 4, title: '捕获成功并还原代理', hint: '自动恢复系统网络' },
];

const DEMO_SAMPLE_TEXT = `curl 'https://simp.csuft.edu.cn/api/v2/auth/wechat-login' \\
  -H 'content-type: application/json' \\
  --data-raw '{"openid":"oCSUFT_Demo_8f92a1c4e7b3d605","client":"wxapp"}'

// 响应示例
{
  "code": 200,
  "msg": "ok",
  "data": {
    "openid": "oCSUFT_Demo_8f92a1c4e7b3d605",
    "studentName": "演示同学"
  }
}`;

function maskOpenId(value) {
  if (!value || typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (trimmed.length <= 10) {
    return `${trimmed.slice(0, 2)}••••${trimmed.slice(-2)}`;
  }
  return `${trimmed.slice(0, 6)}••••••${trimmed.slice(-4)}`;
}

function getStepState(stepKey, captureStage, certTrusted) {
  const order = {
    idle: -1,
    cert: 0,
    proxy: 1,
    ready: 2,
    matched: 2,
    restored: 3,
    done: 4,
    error: -2,
  };
  const current = order[captureStage] ?? -1;

  if (stepKey === 'cert') {
    if (captureStage === 'cert') return 'active';
    if (current > 0 || (captureStage === 'idle' && certTrusted)) return 'done';
    return 'pending';
  }
  if (stepKey === 'proxy') {
    if (captureStage === 'proxy') return 'active';
    if (current > 1) return 'done';
    return 'pending';
  }
  if (stepKey === 'ready') {
    if (captureStage === 'ready' || captureStage === 'matched') return 'active';
    if (current > 2) return 'done';
    return 'pending';
  }
  if (stepKey === 'done') {
    if (captureStage === 'restored') return 'active';
    if (captureStage === 'done') return 'done';
    return 'pending';
  }
  return 'pending';
}

function normalizeConfidence(confidence) {
  const val = String(confidence || '').toLowerCase();
  if (val === 'high' || val === '高' || Number(confidence) >= 0.85) {
    return { label: '高置信度', tone: 'tone-success' };
  }
  return { label: '中置信度', tone: 'tone-warning' };
}

export default function CaptureSection({
  platform,
  proxyPort,
  targetHost,
  certTrusted,
  certExists,
  lanInfo,
  isCapturing,
  isRunning,
  captureMode = 'pc',
  onCaptureModeChange,
  captureEngine = 'builtin',
  onCaptureEngineChange,
  captureStatus,
  captureStage = 'idle',
  captureTelemetry,
  captureSummary,
  onStartCapture,
  onCancelCapture,
  onRestoreProxy,
  onUninstallCert,
  onParseText,
  onImportCandidates,
  isDemo,
}) {
  const [copiedKey, setCopiedKey] = useState('');
  const [rawText, setRawText] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [parseFeedback, setParseFeedback] = useState(null);
  const [candidates, setCandidates] = useState([]);
  const [selectedOpenIds, setSelectedOpenIds] = useState([]);
  const [importing, setImporting] = useState(false);
  const [maintenanceBusy, setMaintenanceBusy] = useState('');
  const fileInputRef = useRef(null);

  const telemetry = {
    bypassedConnections: captureTelemetry?.bypassedConnections ?? 0,
    targetConnections: captureTelemetry?.targetConnections ?? 0,
    targetRequests: captureTelemetry?.targetRequests ?? 0,
    remainingSec: captureTelemetry?.remainingSec ?? 0,
  };

  const resolvedProxyPort = lanInfo?.proxyPort || proxyPort || 8899;
  const lanAddress = lanInfo?.primaryLanIp
    ? `${lanInfo.primaryLanIp}:${resolvedProxyPort}`
    : `192.168.x.x:${resolvedProxyPort}`;
  const setupUrl =
    lanInfo?.setupUrl ||
    (lanInfo?.primaryLanIp ? `http://${lanInfo.primaryLanIp}:${resolvedProxyPort}/setup` : '');

  const summaryInfo = useMemo(() => {
    if (!captureSummary) return null;
    if (typeof captureSummary === 'string') {
      return {
        tone: captureStage === 'error' ? 'tone-error' : 'tone-success',
        message: captureSummary,
        openids: [],
      };
    }
    const list = Array.isArray(captureSummary.openids)
      ? captureSummary.openids
      : captureSummary.openid
        ? [captureSummary.openid]
        : [];
    const isError =
      captureStage === 'error' ||
      Boolean(captureSummary.error) ||
      captureSummary.ok === false;
    return {
      tone: isError ? 'tone-error' : list.length > 0 ? 'tone-success' : 'tone-neutral',
      message:
        captureSummary.error ||
        captureSummary.message ||
        (list.length > 0 ? `已捕获 ${list.length} 个 OpenID 并自动脱敏显示` : ''),
      openids: list,
    };
  }, [captureSummary, captureStage]);

  useEffect(() => {
    if (!copiedKey) return undefined;
    const timer = window.setTimeout(() => setCopiedKey(''), 1800);
    return () => window.clearTimeout(timer);
  }, [copiedKey]);

  async function handleCopy(key, text) {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
      setCopiedKey(key);
    }
  }

  async function handleSafeRestoreProxy() {
    if (!onRestoreProxy || maintenanceBusy) return;
    setMaintenanceBusy('restore');
    try {
      await onRestoreProxy();
    } finally {
      setMaintenanceBusy('');
    }
  }

  async function handleSafeUninstallCert() {
    if (!onUninstallCert || maintenanceBusy) return;
    setMaintenanceBusy('uninstall');
    try {
      await onUninstallCert();
    } finally {
      setMaintenanceBusy('');
    }
  }

  function handleReadFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      setRawText(content);
      setParseFeedback({
        tone: 'tone-neutral',
        text: `已载入文件 ${file.name}（${(file.size / 1024).toFixed(1)} KB），点击下方按钮开始提取。`,
      });
    };
    reader.onerror = () => {
      setParseFeedback({
        tone: 'tone-error',
        text: `读取文件 ${file.name} 失败，请确认文件为文本或 HAR 格式。`,
      });
    };
    reader.readAsText(file);
  }

  function handleDrop(event) {
    event.preventDefault();
    setIsDragging(false);
    const file = event.dataTransfer?.files?.[0];
    if (file) {
      handleReadFile(file);
    }
  }

  async function handleParse() {
    const trimmed = rawText.trim();
    if (!trimmed) {
      setParseFeedback({ tone: 'tone-warning', text: '请先粘贴抓包文本或拖入 .har / .txt / .json 文件。' });
      return;
    }
    if (!onParseText) return;
    setParsing(true);
    setParseFeedback(null);
    try {
      const result = await onParseText(trimmed);
      const list = Array.isArray(result)
        ? result
        : Array.isArray(result?.candidates)
          ? result.candidates
          : [];
      setCandidates(list);
      setSelectedOpenIds(list.map((item) => item.openid).filter(Boolean));
      if (list.length === 0) {
        setParseFeedback({
          tone: 'tone-warning',
          text: '未在输入内容中识别到有效的微信 OpenID，请确认包含平安打卡登录响应或请求参数。',
        });
      } else {
        setParseFeedback({
          tone: 'tone-success',
          text: `共识别到 ${list.length} 个候选 OpenID，已默认勾选，可直接导入到打卡账号。`,
        });
      }
    } catch (error) {
      setParseFeedback({
        tone: 'tone-error',
        text: error?.message || '文本解析失败，请检查输入格式后重试。',
      });
    } finally {
      setParsing(false);
    }
  }

  function toggleCandidate(openid) {
    setSelectedOpenIds((prev) =>
      prev.includes(openid) ? prev.filter((item) => item !== openid) : [...prev, openid]
    );
  }

  async function handleImport(openidsToImport) {
    const uniqueIds = Array.from(new Set((openidsToImport || []).filter(Boolean)));
    if (uniqueIds.length === 0 || !onImportCandidates) return;
    setImporting(true);
    try {
      await onImportCandidates(uniqueIds);
      setParseFeedback({
        tone: 'tone-success',
        text: `已将 ${uniqueIds.length} 个 OpenID 导入到打卡账号列表。`,
      });
    } catch (error) {
      setParseFeedback({
        tone: 'tone-error',
        text: error?.message || '导入失败，请稍后重试。',
      });
    } finally {
      setImporting(false);
    }
  }

  const panelTone =
    captureStage === 'error'
      ? 'tone-error'
      : isCapturing
        ? 'tone-warning'
        : captureStage === 'done'
          ? 'tone-success'
          : 'tone-neutral';

  const panelStatusText =
    captureStage === 'error'
      ? '捕获异常'
      : isCapturing
        ? captureMode === 'lan'
          ? '局域网监听中'
          : '精准监听中'
        : captureStage === 'done'
          ? '捕获成功'
          : certTrusted
            ? '零依赖就绪'
            : certExists
              ? '待信任证书'
              : '零依赖就绪';

  return (
    <section id="openid-capture" className="panel capture-panel" aria-label="OpenID 获取与捕获">
      <div className="panel-header">
        <div>
          <h2>
            <Radar size={18} />
            OpenID 捕获中心
          </h2>
          <p>支持本机零依赖抓包、iPhone 扫码与 HAR 智能提取</p>
        </div>
        <span className={`panel-status ${panelTone}`}>{panelStatusText}</span>
      </div>

      <div className="segmented-control" role="tablist" aria-label="捕获模式切换">
        {MODE_TABS.map((tab) => {
          const Icon = tab.icon;
          const active = captureMode === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              className={`segment-btn${active ? ' is-active' : ''}`}
              disabled={isCapturing && !active}
              onClick={() => onCaptureModeChange?.(tab.id)}
            >
              <Icon size={15} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {captureMode === 'pc' && (
        <div className="capture-mode-body">
          <ol className="capture-stepper" aria-label="本机捕获进度">
            {PC_STEPS.map((step) => {
              const state = getStepState(step.key, captureStage, certTrusted);
              return (
                <li key={step.key} className={`stepper-item is-${state}`}>
                  <span className="stepper-badge">
                    {state === 'done' ? (
                      <Check size={13} />
                    ) : state === 'active' ? (
                      <LoaderCircle size={13} className="spin" />
                    ) : (
                      step.index
                    )}
                  </span>
                  <div className="stepper-copy">
                    <strong>{step.title}</strong>
                    <span>{step.hint}</span>
                  </div>
                </li>
              );
            })}
          </ol>

          <div className="privacy-telemetry-bar">
            <div className="privacy-telemetry-left">
              <ShieldCheck size={15} />
              <span>
                已透明放行其他连接 <strong>{telemetry.bypassedConnections}</strong> 次 · 仅监听{' '}
                <code>{targetHost || 'simp.csuft.edu.cn'}</code>
              </span>
            </div>
            <div className="privacy-telemetry-right">
              {isCapturing ? (
                <>
                  <span className="telemetry-pulse" aria-hidden="true" />
                  <span className="countdown-text">
                    {telemetry.remainingSec > 0 ? `${telemetry.remainingSec}s` : '监听中'}
                  </span>
                </>
              ) : (
                <span className="telemetry-idle-meta">
                  端口 :{resolvedProxyPort} · {platform || 'Desktop'}
                </span>
              )}
            </div>
          </div>

          <div className="action-row action-row--single">
            {isCapturing ? (
              <button
                type="button"
                className="danger-solid-button"
                onClick={() => onCancelCapture?.()}
              >
                <ShieldAlert size={16} />
                <span>取消并恢复系统代理</span>
              </button>
            ) : (
              <button
                type="button"
                className="primary-button"
                disabled={isRunning}
                onClick={() => onStartCapture?.()}
              >
                <Radar size={16} />
                <span>开始本机捕获</span>
              </button>
            )}
          </div>

          {summaryInfo && (summaryInfo.message || summaryInfo.openids.length > 0) && (
            <div className={`inline-feedback ${summaryInfo.tone}`}>
              {summaryInfo.tone === 'tone-error' ? (
                <CircleAlert size={16} />
              ) : (
                <CheckCircle2 size={16} />
              )}
              <div className="feedback-body">
                {summaryInfo.message && <p>{summaryInfo.message}</p>}
                {summaryInfo.openids.length > 0 && (
                  <div className="masked-id-list">
                    {summaryInfo.openids.map((id) => (
                      <code key={id} className="masked-id-chip">
                        {maskOpenId(id)}
                      </code>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          <details className="advanced-details">
            <summary>
              <span>安全自愈与高级设置</span>
              <ChevronDown size={15} />
            </summary>
            <div className="advanced-body">
              <div className="field-group">
                <label htmlFor="capture-engine-select">捕获代理引擎</label>
                <select
                  id="capture-engine-select"
                  className="field-input"
                  value={captureEngine}
                  disabled={isCapturing}
                  onChange={(event) => onCaptureEngineChange?.(event.target.value)}
                >
                  <option value="builtin">内置单域名零依赖代理 (推荐)</option>
                  <option value="mitmproxy">备用 mitmproxy</option>
                </select>
              </div>

              <div className="detail-list">
                <div className="detail-row">
                  <span>根证书状态</span>
                  <strong>
                    {certTrusted ? '已安装并受信任' : certExists ? '已生成（待信任）' : '尚未生成'}
                  </strong>
                </div>
                {lanInfo?.certCommonName && (
                  <div className="detail-row">
                    <span>证书名称</span>
                    <code>{lanInfo.certCommonName}</code>
                  </div>
                )}
                <div className="detail-row">
                  <span>目标域名命中</span>
                  <strong>
                    {telemetry.targetConnections} 连接 / {telemetry.targetRequests} 请求
                  </strong>
                </div>
              </div>

              <div className="action-row action-row--balanced">
                <button
                  type="button"
                  className="secondary-button"
                  disabled={Boolean(maintenanceBusy)}
                  onClick={handleSafeRestoreProxy}
                >
                  {maintenanceBusy === 'restore' ? (
                    <LoaderCircle size={15} className="spin" />
                  ) : (
                    <RotateCcw size={15} />
                  )}
                  <span>紧急恢复系统代理</span>
                </button>
                <button
                  type="button"
                  className="ghost-button secondary-outline-btn"
                  disabled={Boolean(maintenanceBusy) || (!certExists && !certTrusted)}
                  onClick={handleSafeUninstallCert}
                >
                  {maintenanceBusy === 'uninstall' ? (
                    <LoaderCircle size={15} className="spin" />
                  ) : (
                    <Trash2 size={15} />
                  )}
                  <span>卸载本地根证书</span>
                </button>
              </div>
            </div>
          </details>
        </div>
      )}

      {captureMode === 'lan' && (
        <div className="capture-mode-body">
          <div className="lan-grid">
            <div className="lan-qr-column">
              <div className="qr-box" aria-label="iPhone 证书引导二维码">
                {lanInfo?.qrSvg ? (
                  <div
                    className="qr-svg-frame"
                    dangerouslySetInnerHTML={{ __html: lanInfo.qrSvg }}
                  />
                ) : (
                  <div className="qr-placeholder">
                    <Smartphone size={28} />
                    <span>启动后生成局域网二维码</span>
                  </div>
                )}
              </div>

              <div className="lan-copy-row">
                <div className="lan-copy-meta">
                  <span>局域网代理地址</span>
                  <code>{lanAddress}</code>
                </div>
                <button
                  type="button"
                  className="icon-button"
                  title="复制代理地址"
                  onClick={() => handleCopy('lanAddress', lanAddress)}
                >
                  {copiedKey === 'lanAddress' ? <Check size={15} /> : <Copy size={15} />}
                </button>
              </div>

              {setupUrl && (
                <div className="lan-copy-row">
                  <div className="lan-copy-meta">
                    <span>Safari 引导页</span>
                    <a href={setupUrl} target="_blank" rel="noreferrer">
                      {setupUrl}
                    </a>
                  </div>
                  <button
                    type="button"
                    className="icon-button"
                    title="复制引导页链接"
                    onClick={() => handleCopy('setupUrl', setupUrl)}
                  >
                    {copiedKey === 'setupUrl' ? <Check size={15} /> : <Copy size={15} />}
                  </button>
                </div>
              )}
            </div>

            <div className="lan-guide-column">
              <ol className="onboarding-steps">
                <li>
                  <strong>扫码安装描述文件</strong>
                  <span>
                    iPhone 与电脑连入同一局域网，用系统相机扫码并在 Safari 中下载安装{' '}
                    <code>.mobileconfig</code>。
                  </span>
                </li>
                <li>
                  <strong>开启根证书完全信任</strong>
                  <span>
                    打开 iPhone「设置 → 通用 → 关于本机 → 证书信任设置」，开启本地 CA 的完全信任开关。
                  </span>
                </li>
                <li>
                  <strong>配置代理并重开小程序</strong>
                  <span>
                    在当前 Wi-Fi「配置代理 → 手动」填入左侧地址，删除并重开微信「平安打卡」小程序登录，完成后关闭手机代理。
                  </span>
                </li>
              </ol>

              <div className="platform-callout">
                <ShieldAlert size={16} />
                <div>
                  <strong>注意事项</strong>
                  <p>
                    必须使用 Safari 下载 <code>.mobileconfig</code> 并在「关于本机 →
                    证书信任设置」开启完全信任；若校园网存在 AP 隔离无法互通，请用手机开热点供电脑连接；Android
                    非 Root 设备不支持系统级信任用户证书，请改用「本机零依赖捕获」或「文本 / HAR 智能提取」。
                  </p>
                </div>
              </div>
            </div>
          </div>

          <div className="privacy-telemetry-bar">
            <div className="privacy-telemetry-left">
              <ShieldCheck size={15} />
              <span>
                实时透传 <strong>{telemetry.bypassedConnections}</strong> 次 · 目标域名连接{' '}
                <strong>{telemetry.targetConnections}</strong> 次
              </span>
            </div>
            <div className="privacy-telemetry-right">
              {isCapturing ? (
                <>
                  <span className="telemetry-pulse" aria-hidden="true" />
                  <span className="countdown-text">
                    {telemetry.remainingSec > 0 ? `${telemetry.remainingSec}s` : '局域网监听中'}
                  </span>
                </>
              ) : (
                <span className="telemetry-idle-meta">仅监听 {targetHost || 'simp.csuft.edu.cn'}</span>
              )}
            </div>
          </div>

          <div className="action-row action-row--single">
            {isCapturing ? (
              <button
                type="button"
                className="danger-solid-button"
                onClick={() => onCancelCapture?.()}
              >
                <ShieldAlert size={16} />
                <span>停止局域网监听</span>
              </button>
            ) : (
              <button
                type="button"
                className="primary-button"
                disabled={isRunning}
                onClick={() => onStartCapture?.()}
              >
                <Smartphone size={16} />
                <span>启动局域网监听</span>
              </button>
            )}
          </div>

          {summaryInfo && (summaryInfo.message || summaryInfo.openids.length > 0) && (
            <div className={`inline-feedback ${summaryInfo.tone}`}>
              {summaryInfo.tone === 'tone-error' ? (
                <CircleAlert size={16} />
              ) : (
                <CheckCircle2 size={16} />
              )}
              <div className="feedback-body">
                {summaryInfo.message && <p>{summaryInfo.message}</p>}
                {summaryInfo.openids.length > 0 && (
                  <div className="masked-id-list">
                    {summaryInfo.openids.map((id) => (
                      <code key={id} className="masked-id-chip">
                        {maskOpenId(id)}
                      </code>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {captureMode === 'paste' && (
        <div className="capture-mode-body">
          <div
            className={`paste-dropzone${isDragging ? ' is-dragging' : ''}`}
            onDragOver={(event) => {
              event.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
          >
            <div className="paste-dropzone-header">
              <span>支持拖拽 .har / .txt / .json 文件，或粘贴 cURL / URL / Reqable / Stream 抓包内容</span>
              <div className="paste-dropzone-tools">
                {isDemo && (
                  <button
                    type="button"
                    className="ghost-button"
                    onClick={() => {
                      setRawText(DEMO_SAMPLE_TEXT);
                      setParseFeedback(null);
                    }}
                  >
                    <Sparkles size={14} />
                    <span>填入示例响应</span>
                  </button>
                )}
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Upload size={14} />
                  <span>选择文件</span>
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".har,.txt,.json,.log"
                  hidden
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) handleReadFile(file);
                    event.target.value = '';
                  }}
                />
              </div>
            </div>

            <textarea
              className="field-input paste-textarea"
              rows={6}
              placeholder="在此粘贴任意抓包响应体、cURL 命令、带 openid 的 URL，或将 .har 文件拖入此区域..."
              value={rawText}
              onChange={(event) => setRawText(event.target.value)}
            />
          </div>

          <div className="action-row action-row--balanced">
            <button
              type="button"
              className="primary-button"
              disabled={parsing || !rawText.trim()}
              onClick={handleParse}
            >
              {parsing ? <LoaderCircle size={16} className="spin" /> : <Sparkles size={16} />}
              <span>智能提取 OpenID</span>
            </button>
            {rawText && (
              <button
                type="button"
                className="secondary-button"
                disabled={parsing}
                onClick={() => {
                  setRawText('');
                  setCandidates([]);
                  setSelectedOpenIds([]);
                  setParseFeedback(null);
                }}
              >
                清空输入
              </button>
            )}
          </div>

          {parseFeedback && (
            <div className={`inline-feedback ${parseFeedback.tone}`}>
              {parseFeedback.tone === 'tone-error' ? (
                <CircleAlert size={16} />
              ) : (
                <CheckCircle2 size={16} />
              )}
              <span>{parseFeedback.text}</span>
            </div>
          )}

          {candidates.length > 0 && (
            <div className="candidate-section">
              <div className="candidate-list">
                {candidates.map((item) => {
                  const checked = selectedOpenIds.includes(item.openid);
                  const conf = normalizeConfidence(item.confidence);
                  return (
                    <label
                      key={item.openid}
                      className={`candidate-card${checked ? ' is-selected' : ''}`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleCandidate(item.openid)}
                      />
                      <div className="candidate-main">
                        <code>{maskOpenId(item.openid)}</code>
                        <div className="candidate-badges">
                          <span className="count-badge">{item.source || '文本提取'}</span>
                          <span className={`panel-status ${conf.tone}`}>{conf.label}</span>
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>

              <div className="action-row action-row--balanced">
                <button
                  type="button"
                  className="primary-button"
                  disabled={importing || candidates.length === 0}
                  onClick={() => handleImport(candidates.map((item) => item.openid))}
                >
                  {importing ? <LoaderCircle size={15} className="spin" /> : <Check size={15} />}
                  <span>全部导入到打卡账号 ({candidates.length})</span>
                </button>
                {selectedOpenIds.length > 0 && selectedOpenIds.length < candidates.length && (
                  <button
                    type="button"
                    className="secondary-button"
                    disabled={importing}
                    onClick={() => handleImport(selectedOpenIds)}
                  >
                    导入已选 ({selectedOpenIds.length})
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
