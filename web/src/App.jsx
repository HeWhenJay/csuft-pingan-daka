import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
    Activity,
    BadgeCheck,
    CalendarDays,
    CalendarRange,
    Check,
    CheckCircle2,
    CircleAlert,
    Clock3,
    Copy,
    Eye,
    EyeOff,
    KeyRound,
    LoaderCircle,
    Moon,
    Palette,
    Plus,
    Radar,
    RotateCcw,
    Save,
    Send,
    ShieldAlert,
    ShieldCheck,
    Sparkles,
    Sun,
    Terminal,
    Trash2,
    UserRound,
} from 'lucide-react';
import CaptureSection from './components/CaptureSection.jsx';
import HeatmapSection from './components/HeatmapSection.jsx';
import {
    buildDemoHistory,
    buildDemoLogContent,
    DEMO_ACCOUNTS,
} from './demoData.js';

const appearanceAccents = [
    { id: 'teal', label: '青绿', value: '#0f766e' },
    { id: 'blue', label: '蓝色', value: '#2563eb' },
    { id: 'rose', label: '玫红', value: '#be185d' },
];

function getStoredAppearance() {
    try {
        const stored = JSON.parse(window.localStorage.getItem('csuft-appearance') || '{}');
        const theme = stored.theme === 'dark' || stored.theme === 'light'
            ? stored.theme
            : window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
        const accent = appearanceAccents.some((option) => option.id === stored.accent) ? stored.accent : 'teal';
        return { theme, accent };
    }
    catch {
        return { theme: 'light', accent: 'teal' };
    }
}

function isDemoModeUrl() {
    try {
        const params = new URLSearchParams(window.location.search);
        return params.get('demo') === '1' || params.get('demo') === 'true';
    }
    catch {
        return false;
    }
}

const initialSummary = {
    loginSuccess: false,
    withinTimeWindow: null,
    signStatus: null,
    signedSuccess: false,
    alreadySigned: false,
    onLeave: false,
    account: null,
    task: null,
    error: null,
    startedAt: null,
    completedAt: null,
};

const initialCaptureSummary = {
    startedAt: null,
    completedAt: null,
    mode: 'pc',
    engine: 'builtin',
    openid: null,
    saved: false,
    cancelled: false,
    matchedUrl: null,
    bypassedConnections: 0,
    error: null,
};

const initialCaptureTelemetry = {
    bypassedConnections: 0,
    targetConnections: 0,
    targetRequests: 0,
    remainingSec: 120,
};

const initialSchedule = {
    enabled: false,
    mode: 'daily',
    time: '21:05',
    dates: [],
    timezone: 'Asia/Shanghai',
    lastAttemptDate: null,
    lastAttemptAt: null,
    lastResult: null,
    lastMessage: null,
    nextRunAt: null,
};

const initialScheduleMeta = {
    runtimeActive: false,
    durable: false,
    driver: 'node-cron',
    cronPattern: '',
    timezone: 'Asia/Shanghai',
    lastTriggeredAt: null,
    taskName: null,
    location: null,
    runtimeError: null,
};

function maskOpenId(value) {
    const trimmed = String(value ?? '').trim();
    if (trimmed.length <= 10) {
        return `${trimmed.slice(0, 2)}****${trimmed.slice(-2)}`;
    }
    return `${trimmed.slice(0, 4)}••••••••${trimmed.slice(-4)}`;
}

function formatClock(value) {
    return new Intl.DateTimeFormat('zh-CN', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
    }).format(value);
}

function formatDateTime(value) {
    if (!value) return '未开始';
    return new Intl.DateTimeFormat('zh-CN', {
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
    }).format(new Date(value));
}

function formatDateTimeVerbose(value) {
    if (!value) return '未设置';
    return new Intl.DateTimeFormat('zh-CN', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
    }).format(new Date(value));
}

function formatCountdown(targetIso, nowDate) {
    if (!targetIso) return '未开启';
    const diffMs = Date.parse(targetIso) - nowDate.getTime();
    if (Number.isNaN(diffMs) || diffMs <= 0) return '即将执行';
    const totalSec = Math.floor(diffMs / 1000);
    const hours = Math.floor(totalSec / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function createLog(message, tone = 'neutral') {
    return {
        id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
        message,
        tone,
        time: formatClock(new Date()),
    };
}

function statusTone(summary) {
    if (summary.error) return 'error';
    if (summary.signedSuccess || summary.alreadySigned || summary.onLeave) return 'success';
    if (summary.withinTimeWindow === false) return 'warning';
    return 'neutral';
}

function parseOpenIds(value) {
    return Array.from(
        new Set(
            (Array.isArray(value) ? value : String(value ?? '').split(','))
                .map((item) => item.trim())
                .filter(Boolean),
        ),
    );
}

function joinOpenIds(openids) {
    return parseOpenIds(openids).join(',');
}

export default function App() {
    const isDemo = useMemo(() => isDemoModeUrl(), []);
    const [appearance, setAppearance] = useState(getStoredAppearance);
    const [clock, setClock] = useState(() => new Date());
    const [openidInput, setOpenidInput] = useState('');
    const [openidList, setOpenidList] = useState(() => (isDemo ? DEMO_ACCOUNTS.map((a) => a.openid) : []));
    const [savedOpenidList, setSavedOpenidList] = useState(() => (isDemo ? DEMO_ACCOUNTS.map((a) => a.openid) : []));
    const [accountLabels, setAccountLabels] = useState(() => (
        isDemo ? Object.fromEntries(DEMO_ACCOUNTS.map((a) => [a.openid, a.label])) : {}
    ));
    const [verifyMap, setVerifyMap] = useState(() => (
        isDemo ? Object.fromEntries(DEMO_ACCOUNTS.map((a) => [a.openid, a.lastVerify])) : {}
    ));
    const [verifyingIds, setVerifyingIds] = useState({});
    const [revealedIds, setRevealedIds] = useState({});
    const [copiedId, setCopiedId] = useState('');

    const [configMeta, setConfigMeta] = useState({
        version: '2.0.0',
        platform: 'darwin',
        proxyPort: 8866,
        targetHost: 'simp.csuft.edu.cn',
        lanIps: ['192.168.1.42'],
        certTrusted: isDemo,
        certExists: isDemo,
        proxyBackupPending: false,
        startupProxyHealedNotice: null,
    });
    const [lanInfo, setLanInfo] = useState(null);

    const [logs, setLogs] = useState(() => [
        createLog(
            isDemo
                ? '已进入脱敏演示模式：当前所有账号、热力图与捕获动画均为合成演示数据。'
                : '控制台已连接，内置零依赖单域名捕获引擎就绪。',
            isDemo ? 'success' : 'neutral',
        ),
    ]);
    const [summary, setSummary] = useState(initialSummary);

    // 捕获相关状态
    const [captureMode, setCaptureMode] = useState('pc');
    const [captureEngine, setCaptureEngine] = useState('builtin');
    const [captureSummary, setCaptureSummary] = useState(initialCaptureSummary);
    const [captureStatus, setCaptureStatus] = useState('单域名精准捕获就绪（仅监听 simp.csuft.edu.cn，零 Python 依赖）。');
    const [captureStage, setCaptureStage] = useState('idle');
    const [captureTelemetry, setCaptureTelemetry] = useState(initialCaptureTelemetry);
    const captureSourceRef = useRef(null);
    const demoTimersRef = useRef([]);

    // 定时任务与历史热力图
    const [schedule, setSchedule] = useState(() => (
        isDemo
            ? {
                ...initialSchedule,
                enabled: true,
                mode: 'daily',
                time: '21:05',
                lastResult: 'success',
                lastAttemptAt: new Date(Date.now() - 5 * 3600 * 1000).toISOString(),
                nextRunAt: new Date(Date.now() + 18 * 3600 * 1000 + 42 * 60 * 1000).toISOString(),
            }
            : initialSchedule
    ));
    const [scheduleMeta, setScheduleMeta] = useState(() => (
        isDemo
            ? {
                ...initialScheduleMeta,
                runtimeActive: true,
                durable: true,
                driver: 'launchd',
                taskName: 'com.csuft.pingan-daka.schedule',
                location: '~/Library/LaunchAgents/com.csuft.pingan-daka.schedule.plist',
            }
            : initialScheduleMeta
    ));
    const [scheduleDateInput, setScheduleDateInput] = useState('');
    const [logHistory, setLogHistory] = useState(() => (isDemo ? buildDemoHistory() : null));
    const [isLoadingHistory, setIsLoadingHistory] = useState(false);

    const [isSaving, setIsSaving] = useState(false);
    const [isSavingSchedule, setIsSavingSchedule] = useState(false);
    const [isRunning, setIsRunning] = useState(false);
    const [isCapturing, setIsCapturing] = useState(false);
    const [inlineError, setInlineError] = useState('');
    const [inlineSuccess, setInlineSuccess] = useState('');
    const [serverReady, setServerReady] = useState(isDemo);

    const appendLog = useCallback((message, tone = 'neutral') => {
        setLogs((current) => [createLog(message, tone), ...current.slice(0, 149)]);
    }, []);

    useLayoutEffect(() => {
        document.documentElement.dataset.theme = appearance.theme;
        document.documentElement.dataset.accent = appearance.accent;
        window.localStorage.setItem('csuft-appearance', JSON.stringify(appearance));
    }, [appearance]);

    useEffect(() => {
        const timer = window.setInterval(() => setClock(new Date()), 1000);
        return () => window.clearInterval(timer);
    }, []);

    useEffect(() => () => {
        for (const id of demoTimersRef.current) {
            window.clearTimeout(id);
            window.clearInterval(id);
        }
        captureSourceRef.current?.close();
    }, []);

    const refreshLanInfo = useCallback(async () => {
        try {
            const res = await fetch('/api/capture/lan-info');
            if (res.ok) {
                const data = await res.json();
                setLanInfo(data);
            }
        }
        catch {
            // ignore in offline/demo fallback
        }
    }, []);

    const refreshLogHistory = useCallback(async () => {
        if (isDemo) {
            setLogHistory(buildDemoHistory());
            return;
        }
        setIsLoadingHistory(true);
        try {
            const res = await fetch('/api/logs/history?days=90');
            if (res.ok) {
                const data = await res.json();
                setLogHistory(data);
            }
        }
        catch {
            // keep previous state
        }
        finally {
            setIsLoadingHistory(false);
        }
    }, [isDemo]);

    const applyConfigPayload = useCallback((config) => {
        const accounts = Array.isArray(config.accounts) ? config.accounts : [];
        const nextOpenids = parseOpenIds(config.openids ?? config.openid ?? '');
        setOpenidList(nextOpenids);
        setSavedOpenidList(nextOpenids);

        const nextLabels = {};
        const nextVerify = {};
        for (const acc of accounts) {
            if (acc.label) nextLabels[acc.openid] = acc.label;
            if (acc.lastVerify) nextVerify[acc.openid] = acc.lastVerify;
        }
        setAccountLabels(nextLabels);
        setVerifyMap((prev) => ({ ...prev, ...nextVerify }));

        setConfigMeta({
            version: config.version ?? '2.0.0',
            platform: config.platform ?? 'darwin',
            proxyPort: config.proxyPort ?? 8866,
            targetHost: config.targetHost ?? 'simp.csuft.edu.cn',
            lanIps: config.lanIps ?? [],
            certTrusted: Boolean(config.certTrusted),
            certExists: Boolean(config.certExists),
            proxyBackupPending: Boolean(config.proxyBackupPending),
            startupProxyHealedNotice: config.startupProxyHealedNotice ?? null,
        });
    }, []);

    useEffect(() => {
        if (isDemo) {
            refreshLanInfo();
            return;
        }

        let cancelled = false;
        async function loadInitialData() {
            try {
                const [configRes, scheduleRes, historyRes] = await Promise.all([
                    fetch('/api/config'),
                    fetch('/api/schedule'),
                    fetch('/api/logs/history?days=90'),
                ]);
                const config = await configRes.json();
                const scheduleData = await scheduleRes.json();
                const historyData = historyRes.ok ? await historyRes.json() : null;

                if (!cancelled) {
                    applyConfigPayload(config);
                    setSchedule(scheduleData.config ?? initialSchedule);
                    setScheduleMeta({
                        runtimeActive: scheduleData.runtimeActive ?? false,
                        durable: scheduleData.durable ?? false,
                        driver: scheduleData.driver ?? 'node-cron',
                        cronPattern: scheduleData.cronPattern ?? '',
                        timezone: scheduleData.timezone ?? 'Asia/Shanghai',
                        lastTriggeredAt: scheduleData.lastTriggeredAt ?? null,
                        taskName: scheduleData.taskName ?? null,
                        location: scheduleData.location ?? null,
                        runtimeError: scheduleData.runtimeError ?? null,
                    });
                    if (historyData) setLogHistory(historyData);
                    setServerReady(true);
                    refreshLanInfo();
                }
            }
            catch (error) {
                if (!cancelled) {
                    setInlineError(error instanceof Error ? error.message : '无法连接本地服务，请确认服务已启动。');
                }
            }
        }

        loadInitialData();
        return () => { cancelled = true; };
    }, [applyConfigPayload, isDemo, refreshLanInfo]);

    const pendingChanges = joinOpenIds(openidList) !== joinOpenIds(savedOpenidList);
    const runAccountCount = parseOpenIds([...openidList, ...parseOpenIds(openidInput)]).length;

    const validAccountCount = useMemo(
        () => openidList.filter((id) => verifyMap[id]?.valid).length,
        [openidList, verifyMap],
    );

    const headline = useMemo(() => {
        if (summary.error) {
            return (summary.signedSuccess || summary.alreadySigned || summary.onLeave) ? '部分账号打卡失败' : '打卡失败';
        }
        if (summary.signedSuccess) return summary.onLeave ? '打卡成功（含请假）' : '打卡成功';
        if (summary.alreadySigned) return summary.onLeave ? '今日已完成（含请假）' : '今日已完成打卡';
        if (summary.onLeave) return '已请假（无需打卡）';
        if (summary.withinTimeWindow === false) return '当前不在打卡时段';
        if (isRunning) return '正在执行打卡';
        if (isCapturing) return '正在精准监听 OpenID';
        return '系统就绪 · 等待执行';
    }, [isCapturing, isRunning, summary]);

    function addOpenId(candidate = openidInput) {
        const normalized = parseOpenIds(candidate);
        if (normalized.length === 0) return false;
        setOpenidList((current) => Array.from(new Set([...current, ...normalized])));
        setOpenidInput('');
        setInlineError('');
        return true;
    }

    function removeOpenId(target) {
        setOpenidList((current) => current.filter((item) => item !== target));
    }

    async function copyToClipboard(text, key) {
        try {
            await navigator.clipboard.writeText(text);
            setCopiedId(key);
            window.setTimeout(() => setCopiedId((cur) => (cur === key ? '' : cur)), 1600);
        }
        catch {
            // ignore clipboard failure
        }
    }

    async function handleSave() {
        const normalizedList = parseOpenIds([...openidList, ...parseOpenIds(openidInput)]);
        if (normalizedList.length === 0) {
            setInlineError('请先添加至少一个 OpenID。');
            return;
        }
        setOpenidList(normalizedList);
        setIsSaving(true);
        setInlineError('');
        setInlineSuccess('');

        if (isDemo) {
            window.setTimeout(() => {
                setSavedOpenidList(normalizedList);
                setOpenidInput('');
                setIsSaving(false);
                setInlineSuccess('演示模式：账号与备注已保存。');
                appendLog(`已保存 ${normalizedList.length} 个打卡账号与备注。`, 'success');
            }, 300);
            return;
        }

        try {
            const response = await fetch('/api/config', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ openids: normalizedList, labels: accountLabels }),
            });
            const data = await response.json();
            if (!response.ok) throw new Error(data.error ?? '保存账号失败。');
            applyConfigPayload(data);
            setOpenidInput('');
            setInlineSuccess('账号列表与备注已写入本地配置。');
            appendLog(`已保存 ${normalizedList.length} 个打卡账号。`, 'success');
        }
        catch (error) {
            setInlineError(error instanceof Error ? error.message : '保存账号失败。');
        }
        finally {
            setIsSaving(false);
        }
    }

    async function handleVerifyAccount(openid) {
        setVerifyingIds((prev) => ({ ...prev, [openid]: true }));
        appendLog(`正在只读校验账号 ${maskOpenId(openid)} 连通性（不触发实际打卡）...`);

        if (isDemo) {
            window.setTimeout(() => {
                const existing = DEMO_ACCOUNTS.find((a) => a.openid === openid)?.lastVerify;
                const snapshot = existing ?? {
                    valid: true,
                    checkedAt: new Date().toISOString(),
                    latencyMs: 78,
                    userName: '新捕获账号',
                    schoolName: '中南林业科技大学',
                    accountNo: '2024****0199',
                    taskName: '2026春季晚归平安打卡',
                    signStatusName: '未签到',
                    alreadySigned: false,
                    signStartTime: '20:30:00',
                    signEndTime: '23:00:00',
                    error: null,
                };
                setVerifyMap((prev) => ({ ...prev, [openid]: snapshot }));
                setVerifyingIds((prev) => ({ ...prev, [openid]: false }));
                appendLog(`连通性通过：${snapshot.userName}（${snapshot.latencyMs}ms · ${snapshot.signStatusName}）`, 'success');
            }, 520);
            return;
        }

        try {
            const res = await fetch('/api/accounts/verify', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ openid }),
            });
            const data = await res.json();
            setVerifyMap((prev) => ({ ...prev, [openid]: data }));
            if (data.valid) {
                if (data.userName && !accountLabels[openid]) {
                    setAccountLabels((prev) => ({ ...prev, [openid]: data.userName }));
                }
                appendLog(
                    `校验通过：${data.userName || maskOpenId(openid)}（${data.latencyMs}ms · ${data.signStatusName || '已登录'}）`,
                    'success',
                );
            }
            else {
                appendLog(`校验失败（${maskOpenId(openid)}）：${data.error || 'OpenID 无效'}`, 'error');
            }
        }
        catch (error) {
            appendLog(`校验请求失败：${error instanceof Error ? error.message : String(error)}`, 'error');
        }
        finally {
            setVerifyingIds((prev) => ({ ...prev, [openid]: false }));
        }
    }

    async function handleVerifyAll() {
        for (const id of openidList) {
            await handleVerifyAccount(id);
        }
    }

    function addScheduleDate() {
        if (!scheduleDateInput) return;
        setSchedule((current) => ({
            ...current,
            dates: Array.from(new Set([...current.dates, scheduleDateInput])).sort(),
        }));
        setScheduleDateInput('');
    }

    function removeScheduleDate(value) {
        setSchedule((current) => ({
            ...current,
            dates: current.dates.filter((item) => item !== value),
        }));
    }

    async function handleSaveSchedule() {
        setIsSavingSchedule(true);
        setInlineError('');
        setInlineSuccess('');

        if (isDemo) {
            window.setTimeout(() => {
                setIsSavingSchedule(false);
                setScheduleMeta((prev) => ({ ...prev, runtimeActive: schedule.enabled, durable: schedule.enabled }));
                setInlineSuccess(schedule.enabled ? '演示模式：系统级定时任务已更新。' : '演示模式：定时任务已关闭。');
                appendLog(schedule.enabled ? `已保存系统定时任务（每日 ${schedule.time}）。` : '已关闭定时任务。', 'success');
            }, 350);
            return;
        }

        try {
            const response = await fetch('/api/schedule', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(schedule),
            });
            const data = await response.json();
            if (!response.ok) throw new Error(data.error ?? '保存定时任务失败。');
            setSchedule(data.config ?? initialSchedule);
            setScheduleMeta({
                runtimeActive: data.runtimeActive ?? false,
                durable: data.durable ?? false,
                driver: data.driver ?? 'node-cron',
                cronPattern: data.cronPattern ?? '',
                timezone: data.timezone ?? 'Asia/Shanghai',
                lastTriggeredAt: data.lastTriggeredAt ?? null,
                taskName: data.taskName ?? null,
                location: data.location ?? null,
                runtimeError: data.runtimeError ?? null,
            });
            appendLog(
                data.config?.enabled
                    ? `定时任务已保存，下次运行：${formatDateTimeVerbose(data.config?.nextRunAt)}`
                    : '定时任务已关闭。',
                'success',
            );
        }
        catch (error) {
            setInlineError(error instanceof Error ? error.message : '保存定时任务失败。');
        }
        finally {
            setIsSavingSchedule(false);
        }
    }

    function handleCapture(modeOverride) {
        const mode = modeOverride ?? (captureMode === 'lan' ? 'lan' : 'pc');
        setCaptureSummary({ ...initialCaptureSummary, mode, engine: captureEngine });
        setCaptureTelemetry({ bypassedConnections: 0, targetConnections: 0, targetRequests: 0, remainingSec: mode === 'lan' ? 240 : 120 });
        setCaptureStage('cert');
        setCaptureStatus('正在准备本地单域名自签名证书...');
        setIsCapturing(true);
        setInlineError('');
        appendLog(`启动 OpenID 捕获（模式：${mode === 'lan' ? 'iPhone 局域网扫码' : '本机单域名零依赖'}）。`);

        if (isDemo) {
            const timers = [];
            timers.push(window.setTimeout(() => {
                setCaptureStage('proxy');
                setCaptureStatus('本地根证书已受信任，正在启用 127.0.0.1:8866 精准代理并保存系统代理快照...');
                appendLog('已识别活跃网卡 Wi-Fi 并同步启用 HTTP/HTTPS 单域名代理。');
            }, 700));
            timers.push(window.setTimeout(() => {
                setCaptureStage('ready');
                setCaptureStatus('监听中：请删除并重开微信「中南林业科技大学学生工作部」小程序点击登录。');
                setCaptureTelemetry({ bypassedConnections: 14, targetConnections: 0, targetRequests: 0, remainingSec: 118 });
            }, 1450));
            timers.push(window.setTimeout(() => {
                setCaptureTelemetry({ bypassedConnections: 31, targetConnections: 1, targetRequests: 2, remainingSec: 116 });
                setCaptureStage('matched');
                setCaptureStatus('已命中 simp.csuft.edu.cn/api/.../getOpenidByJsCode，正在提取 OpenID...');
                appendLog('命中目标接口 getOpenidByJsCode，其它 31 个非目标连接均已透明透传。');
            }, 2600));
            timers.push(window.setTimeout(() => {
                const newId = 'oDemo7vKm4pQr9sTu2wXy6zAbCd3';
                setCaptureStage('done');
                setCaptureStatus('捕获成功！已自动保存账号并还原系统代理。');
                setCaptureTelemetry({ bypassedConnections: 37, targetConnections: 1, targetRequests: 3, remainingSec: 115 });
                setCaptureSummary({
                    startedAt: new Date(Date.now() - 3600).toISOString(),
                    completedAt: new Date().toISOString(),
                    mode,
                    engine: 'builtin',
                    openid: newId,
                    saved: true,
                    cancelled: false,
                    matchedUrl: 'https://simp.csuft.edu.cn/api/flySource-base/openApi/getOpenidByJsCode?jsCode=***',
                    bypassedConnections: 37,
                    error: null,
                });
                setOpenidList((cur) => Array.from(new Set([...cur, newId])));
                setSavedOpenidList((cur) => Array.from(new Set([...cur, newId])));
                setAccountLabels((prev) => ({ ...prev, [newId]: '刚捕获 · 新账号' }));
                setIsCapturing(false);
                appendLog(`已自动捕获并保存 OpenID（${maskOpenId(newId)}），系统代理已完整复原。`, 'success');
            }, 3700));
            demoTimersRef.current.push(...timers);
            return;
        }

        const qs = new URLSearchParams({ mode, engine: captureEngine });
        const source = new EventSource(`/api/openid/capture/stream?${qs.toString()}`);
        captureSourceRef.current = source;

        source.addEventListener('status', (event) => {
            const payload = JSON.parse(event.data);
            setCaptureStatus(payload.message);
            if (payload.stage) setCaptureStage(payload.stage);
            appendLog(payload.message);
        });

        source.addEventListener('lan_info', (event) => {
            setLanInfo(JSON.parse(event.data));
        });

        source.addEventListener('telemetry', (event) => {
            setCaptureTelemetry(JSON.parse(event.data));
        });

        source.addEventListener('found', (event) => {
            const payload = JSON.parse(event.data);
            setOpenidList((cur) => Array.from(new Set([...cur, payload.openid])));
            setSavedOpenidList((cur) => Array.from(new Set([...cur, payload.openid])));
            setCaptureStage('done');
            setCaptureStatus(`已捕获并自动保存 OpenID（${payload.masked}），正在复原系统代理。`);
            appendLog(`捕获成功：${payload.masked}（透明放行其他连接 ${payload.bypassedConnections ?? 0} 次）。`, 'success');
            handleVerifyAccount(payload.openid);
        });

        source.addEventListener('error', (event) => {
            if (!event.data) return;
            const payload = JSON.parse(event.data);
            setCaptureStatus(payload.message);
            setCaptureStage(payload.cancelled ? 'idle' : 'error');
            setCaptureSummary((cur) => ({ ...cur, error: payload.message, cancelled: Boolean(payload.cancelled) }));
            appendLog(payload.message, payload.cancelled ? 'warning' : 'error');
        });

        source.addEventListener('summary', (event) => {
            const payload = JSON.parse(event.data);
            setCaptureSummary(payload);
            setIsCapturing(false);
            if (payload.openid) {
                setCaptureStage('done');
                setCaptureStatus('捕获完成，OpenID 已保存且系统代理已自动还原。');
                setConfigMeta((prev) => ({ ...prev, certTrusted: true, certExists: true, proxyBackupPending: false }));
            }
            else if (payload.cancelled) {
                setCaptureStage('idle');
            }
            else if (payload.error) {
                setCaptureStage('error');
            }
            source.close();
            captureSourceRef.current = null;
        });

        source.onerror = () => {
            source.close();
            captureSourceRef.current = null;
            setIsCapturing(false);
        };
    }

    async function handleCancelCapture() {
        for (const id of demoTimersRef.current) window.clearTimeout(id);
        demoTimersRef.current = [];

        if (isDemo) {
            setIsCapturing(false);
            setCaptureStage('idle');
            setCaptureStatus('已取消捕获并还原系统代理。');
            appendLog('已手动取消捕获，系统代理已恢复直连。', 'warning');
            return;
        }

        try {
            const res = await fetch('/api/capture/cancel', { method: 'POST' });
            const data = await res.json();
            captureSourceRef.current?.close();
            captureSourceRef.current = null;
            setIsCapturing(false);
            setCaptureStage('idle');
            setCaptureStatus(data.message || '已取消捕获并恢复系统代理。');
            setConfigMeta((prev) => ({ ...prev, proxyBackupPending: false }));
            appendLog(data.message || '已取消捕获并恢复系统代理。', 'warning');
        }
        catch (error) {
            appendLog(`取消失败：${error instanceof Error ? error.message : String(error)}`, 'error');
        }
    }

    async function handleRestoreProxy() {
        if (isDemo) {
            setConfigMeta((prev) => ({ ...prev, proxyBackupPending: false }));
            setInlineSuccess('演示模式：系统代理状态正常（直连）。');
            appendLog('已检查并确认系统代理处于正常直连状态。', 'success');
            return;
        }
        try {
            const res = await fetch('/api/capture/restore-proxy', { method: 'POST' });
            const data = await res.json();
            setConfigMeta((prev) => ({ ...prev, proxyBackupPending: false, startupProxyHealedNotice: null }));
            setInlineSuccess(data.detail || '系统代理检查完成。');
            appendLog(data.detail || '系统代理已恢复。', 'success');
        }
        catch (error) {
            setInlineError(error instanceof Error ? error.message : '恢复系统代理失败。');
        }
    }

    async function handleUninstallCert() {
        if (isDemo) {
            setConfigMeta((prev) => ({ ...prev, certTrusted: false, certExists: false }));
            setInlineSuccess('演示模式：已模拟从系统信任库卸载本地根证书。');
            appendLog('已一键卸载本地自签名根 CA 证书。', 'warning');
            return;
        }
        try {
            const res = await fetch('/api/capture/cert', { method: 'DELETE' });
            const data = await res.json();
            setConfigMeta((prev) => ({ ...prev, certTrusted: false, certExists: false }));
            setInlineSuccess(data.detail || '已卸载本地根证书。');
            appendLog(data.detail || '已卸载本地根证书。', 'warning');
        }
        catch (error) {
            setInlineError(error instanceof Error ? error.message : '卸载根证书失败。');
        }
    }

    async function handleParseText(rawText) {
        const res = await fetch('/api/capture/parse', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ rawText }),
        });
        const data = await res.json();
        return data.candidates ?? [];
    }

    async function handleImportCandidates(ids) {
        const merged = Array.from(new Set([...openidList, ...ids]));
        setOpenidList(merged);
        if (!isDemo) {
            const res = await fetch('/api/config', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ openids: merged, labels: accountLabels }),
            });
            if (res.ok) applyConfigPayload(await res.json());
        }
        else {
            setSavedOpenidList(merged);
        }
        setInlineSuccess(`已成功导入 ${ids.length} 个 OpenID。`);
        appendLog(`智能提取并导入 ${ids.length} 个 OpenID。`, 'success');
    }

    async function handleReadLogFile(relPath) {
        if (isDemo) {
            return buildDemoLogContent(relPath);
        }
        const res = await fetch(`/api/logs/file?rel=${encodeURIComponent(relPath)}`);
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || '读取日志失败');
        return data.content;
    }

    function handleRun() {
        const normalizedList = parseOpenIds([...openidList, ...parseOpenIds(openidInput)]);
        if (normalizedList.length === 0) {
            setInlineError('请先添加或获取至少一个 OpenID。');
            return;
        }

        setOpenidList(normalizedList);
        setInlineError('');
        setInlineSuccess('');
        setIsRunning(true);
        setSummary({ ...initialSummary, startedAt: new Date().toISOString() });
        setLogs([createLog(`开始打卡，共 ${normalizedList.length} 个账号。`)]);

        if (isDemo) {
            const timers = [];
            timers.push(window.setTimeout(() => {
                appendLog('正在登录账号：oDem••••••••cDe1...');
                setSummary((cur) => ({
                    ...cur,
                    loginSuccess: true,
                    account: { userName: '林同学', schoolName: '中南林业科技大学', accountNo: '2024****0108' },
                }));
                appendLog('登录成功：林同学（2024****0108）', 'success');
            }, 650));
            timers.push(window.setTimeout(() => {
                setSummary((cur) => ({
                    ...cur,
                    withinTimeWindow: true,
                    task: { taskName: '2026春季晚归平安打卡', signStartTime: '20:30:00', signEndTime: '23:00:00' },
                    signStatus: '已签到',
                }));
                appendLog('任务时段 20:30:00 ~ 23:00:00，宿舍围栏距离校验 12.6m 通过。');
            }, 1400));
            timers.push(window.setTimeout(() => {
                setSummary((cur) => ({
                    ...cur,
                    signedSuccess: true,
                    completedAt: new Date().toISOString(),
                }));
                setIsRunning(false);
                appendLog('全部账号平安打卡提交成功！服务端已确认状态。', 'success');
            }, 2200));
            demoTimersRef.current.push(...timers);
            return;
        }

        const source = new EventSource(`/api/sign-in/stream?openid=${encodeURIComponent(normalizedList.join(','))}`);
        source.addEventListener('start', (event) => {
            const payload = JSON.parse(event.data);
            appendLog(`正在处理账号：${payload.openid}`);
            setSummary((cur) => ({ ...cur, startedAt: payload.at }));
        });
        source.addEventListener('wait', (event) => {
            const payload = JSON.parse(event.data);
            appendLog(`风控间隔等待 ${(payload.durationMs / 1000).toFixed(1)} 秒...`);
        });
        source.addEventListener('log', (event) => {
            appendLog(JSON.parse(event.data).message);
        });
        source.addEventListener('signInResult', (event) => {
            const payload = JSON.parse(event.data);
            appendLog(`登录成功：${payload.userName}（${payload.accountNo}）`, 'success');
            setSummary((cur) => ({ ...cur, loginSuccess: true, account: payload }));
        });
        source.addEventListener('taskDetail', (event) => {
            const payload = JSON.parse(event.data);
            appendLog(`打卡时段：${payload.signStartTime} 至 ${payload.signEndTime}`);
            setSummary((cur) => ({ ...cur, withinTimeWindow: true, task: payload }));
        });
        source.addEventListener('signTimeInvalid', (event) => {
            const payload = JSON.parse(event.data);
            appendLog(payload.message, 'warning');
            setSummary((cur) => ({ ...cur, withinTimeWindow: false }));
        });
        source.addEventListener('recordStatus', (event) => {
            const payload = JSON.parse(event.data);
            const isOnLeave = Boolean(payload.isOnLeave);
            appendLog(
                isOnLeave
                    ? `当前打卡状态：${payload.signStatusName || '请假'}（无需签到）`
                    : `当前打卡状态：${payload.signStatusName}`,
                isOnLeave ? 'success' : 'neutral',
            );
            setSummary((cur) => ({
                ...cur,
                signStatus: payload.signStatusName,
                alreadySigned: cur.alreadySigned || payload.signStatus === 0,
                onLeave: cur.onLeave || isOnLeave,
            }));
        });
        source.addEventListener('signRecordResponse', (event) => {
            const payload = JSON.parse(event.data);
            appendLog(payload.signedSuccess ? '打卡提交成功。' : '打卡提交失败。', payload.signedSuccess ? 'success' : 'warning');
            setSummary((cur) => ({ ...cur, signedSuccess: cur.signedSuccess || payload.signedSuccess }));
        });
        source.addEventListener('error', (event) => {
            if (!event.data) return;
            const payload = JSON.parse(event.data);
            appendLog(payload.message, 'error');
            setSummary((cur) => ({ ...cur, error: payload.message }));
        });
        source.addEventListener('summary', (event) => {
            const payload = JSON.parse(event.data);
            setSummary(payload);
            setIsRunning(false);
            const doneMessage = payload.error
                ?? (payload.signedSuccess
                    ? (payload.onLeave ? '本次打卡已完成（含请假账号）。' : '本次打卡已完成。')
                    : payload.alreadySigned
                        ? (payload.onLeave ? '今日已完成打卡（含请假账号）。' : '今日已完成打卡。')
                        : payload.onLeave
                            ? '当前处于请假状态，无需签到。'
                            : '本次任务已结束。');
            appendLog(doneMessage, payload.error ? 'error' : 'success');
            source.close();
            refreshLogHistory();
        });
        source.onerror = () => {
            source.close();
            setIsRunning(false);
        };
    }

    const driverLabel = scheduleMeta.driver === 'launchd'
        ? 'macOS launchd'
        : scheduleMeta.driver === 'schtasks'
            ? 'Windows 计划任务'
            : 'Node 进程内调度';

    return (
        <main className="app-shell">
            {isDemo ? (
                <div className="demo-banner" role="status">
                    <Sparkles size={15} aria-hidden="true" />
                    <span>当前为 <strong>交互式脱敏演示模式</strong>（所有账号、热力图与捕获均为合成模拟数据，不读取真实配置）。</span>
                </div>
            ) : null}

            {configMeta.startupProxyHealedNotice ? (
                <div className="inline-feedback tone-warning" role="status" style={{ marginBottom: 12 }}>
                    <ShieldAlert size={16} />
                    <span>{configMeta.startupProxyHealedNotice}</span>
                </div>
            ) : null}

            <header className="app-header">
                <div className="brand-lockup">
                    <span className="brand-mark" aria-hidden="true">
                        <ShieldCheck size={22} />
                    </span>
                    <div>
                        <span className="brand-kicker">CSUFT · ZERO-DEPENDENCY EDITION</span>
                        <div className="brand-title-row">
                            <h1>平安打卡控制台</h1>
                            <span className="version-pill">v{configMeta.version}</span>
                        </div>
                    </div>
                </div>
                <div className="header-meta">
                    <div className="appearance-controls" aria-label="界面外观设置">
                        <button
                            type="button"
                            className="theme-toggle"
                            aria-label={appearance.theme === 'dark' ? '切换到浅色模式' : '切换到深色模式'}
                            title={appearance.theme === 'dark' ? '切换到浅色模式' : '切换到深色模式'}
                            aria-pressed={appearance.theme === 'dark'}
                            onClick={() => setAppearance((cur) => ({ ...cur, theme: cur.theme === 'dark' ? 'light' : 'dark' }))}
                        >
                            {appearance.theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
                        </button>
                        <span className="appearance-divider" aria-hidden="true" />
                        <Palette size={15} aria-hidden="true" />
                        <div className="accent-picker" role="group" aria-label="主题颜色">
                            {appearanceAccents.map((option) => (
                                <button
                                    key={option.id}
                                    type="button"
                                    className={`accent-swatch ${appearance.accent === option.id ? 'is-selected' : ''}`}
                                    style={{ '--swatch-color': option.value }}
                                    aria-label={`使用${option.label}主题`}
                                    title={`使用${option.label}主题`}
                                    aria-pressed={appearance.accent === option.id}
                                    onClick={() => setAppearance((cur) => ({ ...cur, accent: option.id }))}
                                >
                                    <span aria-hidden="true" />
                                </button>
                            ))}
                        </div>
                    </div>
                    <span className={serverReady ? 'service-indicator is-online' : 'service-indicator is-connecting'}>
                        <span className="status-dot" aria-hidden="true" />
                        {serverReady ? '本地服务在线' : '连接中'}
                    </span>
                    <time dateTime={clock.toISOString()}>{formatClock(clock)}</time>
                </div>
            </header>

            <section className="telemetry-strip" aria-label="系统实时状态遥测">
                <div className={`telemetry-card ${scheduleMeta.runtimeActive ? (scheduleMeta.durable ? 'tone-success' : 'tone-warning') : 'tone-neutral'}`}>
                    <span className="telemetry-icon"><Activity size={17} /></span>
                    <div>
                        <small>调度引擎</small>
                        <strong>{scheduleMeta.runtimeActive ? `${driverLabel} · 运行中` : '定时未启用'}</strong>
                    </div>
                </div>

                <div className="telemetry-card tone-neutral">
                    <span className="telemetry-icon"><Clock3 size={17} /></span>
                    <div>
                        <small>下次自动打卡</small>
                        <strong>{schedule.enabled ? formatCountdown(schedule.nextRunAt, clock) : '未开启'}</strong>
                    </div>
                </div>

                <div className={`telemetry-card ${validAccountCount > 0 ? 'tone-success' : 'tone-neutral'}`}>
                    <span className="telemetry-icon"><KeyRound size={17} /></span>
                    <div>
                        <small>账号健康度</small>
                        <strong>
                            {openidList.length === 0
                                ? '0 个账号'
                                : validAccountCount > 0
                                    ? `${validAccountCount} / ${openidList.length} 已验通`
                                    : `${openidList.length} 个待检验`}
                        </strong>
                    </div>
                    {openidList.length > 0 ? (
                        <button
                            type="button"
                            className="telemetry-action-btn"
                            onClick={handleVerifyAll}
                            disabled={isRunning || isCapturing}
                            title="只读验证全部账号有效性（不触发实际打卡）"
                        >
                            全量探活
                        </button>
                    ) : null}
                </div>

                <div className={`telemetry-card ${isCapturing ? 'tone-warning is-capturing-pulse' : configMeta.proxyBackupPending ? 'tone-error' : 'tone-success'}`}>
                    <span className="telemetry-icon"><Radar size={17} /></span>
                    <div>
                        <small>网络代理安全态</small>
                        <strong>
                            {isCapturing
                                ? `精准监听 · 透传 ${captureTelemetry.bypassedConnections}`
                                : configMeta.proxyBackupPending
                                    ? '检测到代理快照残留'
                                    : '系统直连 · 正常'}
                        </strong>
                    </div>
                    {(isCapturing || configMeta.proxyBackupPending) ? (
                        <button
                            type="button"
                            className="telemetry-action-btn"
                            onClick={isCapturing ? handleCancelCapture : handleRestoreProxy}
                        >
                            <RotateCcw size={12} />
                            <span>恢复代理</span>
                        </button>
                    ) : null}
                </div>
            </section>

            <div className="console-grid">
                <div className="console-col console-col-main">
                <section className="panel accounts-panel" aria-labelledby="accounts-title">
                    <header className="panel-header">
                        <div>
                            <h2 id="accounts-title">打卡账号与隐私保护</h2>
                            <p>默认打码展示 OpenID，支持备注标签、只读连通性测试与一键手动打卡。</p>
                        </div>
                        <span className="count-badge">{openidList.length} 个账号</span>
                    </header>

                    <div className="field-group">
                        <label className="field-label" htmlFor="openid-input">快速添加 OpenID</label>
                        <div className="input-action-row">
                            <div className="field-input">
                                <KeyRound size={18} aria-hidden="true" />
                                <input
                                    id="openid-input"
                                    type="text"
                                    value={openidInput}
                                    onChange={(event) => setOpenidInput(event.target.value)}
                                    onKeyDown={(event) => {
                                        if (event.key === 'Enter') {
                                            event.preventDefault();
                                            addOpenId();
                                        }
                                    }}
                                    placeholder="粘贴单个或多个逗号分隔的 OpenID"
                                />
                            </div>
                            <button
                                type="button"
                                className="secondary-button add-button"
                                onClick={() => addOpenId()}
                                disabled={isSaving || isRunning || isCapturing || !openidInput.trim()}
                            >
                                <Plus size={17} />
                                <span>添加</span>
                            </button>
                        </div>
                    </div>

                    <div className="account-list" aria-label="打卡账号列表">
                        {openidList.length > 0 ? openidList.map((item, idx) => {
                            const verify = verifyMap[item];
                            const isVerifying = Boolean(verifyingIds[item]);
                            const revealed = Boolean(revealedIds[item]);
                            return (
                                <div key={item} className="account-card">
                                    <div className="account-card-top">
                                        <input
                                            type="text"
                                            className="account-label-input"
                                            value={accountLabels[item] ?? ''}
                                            onChange={(e) => setAccountLabels((prev) => ({ ...prev, [item]: e.target.value }))}
                                            placeholder={`账号 ${idx + 1} 备注（如 主号）`}
                                            aria-label={`账号 ${idx + 1} 备注`}
                                        />
                                        {verify ? (
                                            <span className={`account-verify-pill ${verify.valid ? 'tone-success' : 'tone-error'}`}>
                                                {verify.valid ? <CheckCircle2 size={13} /> : <CircleAlert size={13} />}
                                                <span>
                                                    {verify.valid
                                                        ? `${verify.userName || '有效'} · ${verify.latencyMs}ms · ${verify.signStatusName || '已就绪'}`
                                                        : '凭证无效'}
                                                </span>
                                            </span>
                                        ) : null}
                                    </div>
                                    <div className="account-openid-row">
                                        <code title="OpenID 默认脱敏显示，点击右侧眼睛切换明文">
                                            {revealed ? item : maskOpenId(item)}
                                        </code>
                                        <div className="account-card-actions">
                                            <button
                                                type="button"
                                                className="ghost-button"
                                                onClick={() => handleVerifyAccount(item)}
                                                disabled={isVerifying || isRunning || isCapturing}
                                                title="只读检测账号是否有效及今日是否已签（不会提交签到）"
                                            >
                                                {isVerifying ? <LoaderCircle className="spin" size={14} /> : <ShieldCheck size={14} />}
                                                <span>{isVerifying ? '测试中' : '测试'}</span>
                                            </button>
                                            <button
                                                type="button"
                                                className="icon-button"
                                                onClick={() => setRevealedIds((prev) => ({ ...prev, [item]: !prev[item] }))}
                                                aria-label={revealed ? '隐藏 OpenID' : '显示 OpenID'}
                                                title={revealed ? '隐藏明文' : '显示明文'}
                                            >
                                                {revealed ? <EyeOff size={15} /> : <Eye size={15} />}
                                            </button>
                                            <button
                                                type="button"
                                                className="icon-button"
                                                onClick={() => copyToClipboard(item, item)}
                                                aria-label="复制 OpenID"
                                                title="复制 OpenID"
                                            >
                                                {copiedId === item ? <Check size={15} /> : <Copy size={15} />}
                                            </button>
                                            <button
                                                type="button"
                                                className="icon-button danger-button"
                                                onClick={() => removeOpenId(item)}
                                                disabled={isSaving || isRunning || isCapturing}
                                                aria-label="移除账号"
                                                title="移除账号"
                                            >
                                                <Trash2 size={15} />
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            );
                        }) : (
                            <div className="onboarding-card">
                                <strong>3 步开启全自动平安打卡</strong>
                                <ol className="onboarding-steps">
                                    <li>在下方「获取 OpenID」中一键完成零依赖单域名捕获（或粘贴 HAR / 抓包响应）。</li>
                                    <li>点击账号「测试」确认凭证与今日状态正常，再点击「开始打卡」实测一次。</li>
                                    <li>开启「系统级定时打卡」（macOS `launchd` / Windows 计划任务），关闭窗口也能每天准时打卡。</li>
                                </ol>
                                <a className="primary-button" href="#openid-capture">前往获取 OpenID</a>
                            </div>
                        )}
                    </div>

                    <div className="action-row">
                        <button
                            type="button"
                            className="secondary-button"
                            onClick={handleSave}
                            disabled={isSaving || isRunning || isCapturing || runAccountCount === 0}
                        >
                            <Save size={17} />
                            <span>{isSaving ? '保存中...' : '保存账号'}</span>
                        </button>
                        <button
                            type="button"
                            className="primary-button"
                            onClick={handleRun}
                            disabled={isRunning || isCapturing || runAccountCount === 0}
                        >
                            {isRunning ? <LoaderCircle className="spin" size={17} /> : <Send size={17} />}
                            <span>{isRunning ? '正在打卡...' : `立即打卡（${runAccountCount} 个账号）`}</span>
                        </button>
                    </div>

                    {inlineError ? (
                        <div className="inline-feedback tone-error" role="alert">
                            <CircleAlert size={16} />
                            <span>{inlineError}</span>
                        </div>
                    ) : null}

                    {inlineSuccess ? (
                        <div className="inline-feedback tone-success" role="status">
                            <CheckCircle2 size={16} />
                            <span>{inlineSuccess}</span>
                        </div>
                    ) : null}

                    {pendingChanges ? (
                        <div className="inline-feedback tone-warning" role="status">
                            <CircleAlert size={16} />
                            <span>账号变更尚未保存到 `.env`，请点击「保存账号」。</span>
                        </div>
                    ) : null}
                </section>

                <CaptureSection
                    platform={configMeta.platform}
                    proxyPort={configMeta.proxyPort}
                    targetHost={configMeta.targetHost}
                    certTrusted={configMeta.certTrusted}
                    certExists={configMeta.certExists}
                    lanInfo={lanInfo}
                    isCapturing={isCapturing}
                    isRunning={isRunning}
                    captureMode={captureMode}
                    onCaptureModeChange={setCaptureMode}
                    captureEngine={captureEngine}
                    onCaptureEngineChange={setCaptureEngine}
                    captureStatus={captureStatus}
                    captureStage={captureStage}
                    captureTelemetry={captureTelemetry}
                    captureSummary={captureSummary}
                    onStartCapture={handleCapture}
                    onCancelCapture={handleCancelCapture}
                    onRestoreProxy={handleRestoreProxy}
                    onUninstallCert={handleUninstallCert}
                    onParseText={handleParseText}
                    onImportCandidates={handleImportCandidates}
                    isDemo={isDemo}
                />

                <section className="panel schedule-panel" aria-labelledby="schedule-title">
                    <header className="panel-header">
                        <div>
                            <h2 id="schedule-title">系统级定时打卡</h2>
                            <p>
                                {scheduleMeta.runtimeActive
                                    ? (scheduleMeta.durable
                                        ? `由 ${driverLabel} 托管，关闭浏览器与终端仍会准时自动打卡。`
                                        : '当前为应用内调度，请保持本地服务进程运行。')
                                    : '支持 macOS LaunchAgent 与 Windows 任务计划程序原生托管。'}
                            </p>
                        </div>
                        <span className={scheduleMeta.runtimeActive ? (scheduleMeta.durable ? 'panel-status tone-success' : 'panel-status tone-warning') : 'panel-status tone-neutral'}>
                            {scheduleMeta.runtimeActive ? (scheduleMeta.durable ? '系统原生托管' : '进程内运行') : '未启用'}
                        </span>
                    </header>

                    {scheduleMeta.runtimeError ? (
                        <div className="inline-feedback tone-error" role="alert">
                            <CircleAlert size={16} />
                            <span>{scheduleMeta.runtimeError}</span>
                        </div>
                    ) : null}

                    <label className="switch-row" htmlFor="schedule-enabled">
                        <span>
                            <strong>启用自动定时打卡</strong>
                            <small>{schedule.enabled ? '每日按设定时间自动唤醒执行，已签自动跳过' : '已暂停自动执行'}</small>
                        </span>
                        <span className="switch-control">
                            <input
                                id="schedule-enabled"
                                type="checkbox"
                                checked={schedule.enabled}
                                onChange={(e) => setSchedule((cur) => ({ ...cur, enabled: e.target.checked }))}
                            />
                            <span className="switch-track" aria-hidden="true"><span /></span>
                        </span>
                    </label>

                    <div className="mode-grid" role="group" aria-label="执行频率">
                        <button
                            type="button"
                            className={schedule.mode === 'daily' ? 'mode-button active' : 'mode-button'}
                            aria-pressed={schedule.mode === 'daily'}
                            onClick={() => setSchedule((cur) => ({ ...cur, mode: 'daily' }))}
                        >
                            <CalendarDays size={16} aria-hidden="true" />
                            <span>每天</span>
                        </button>
                        <button
                            type="button"
                            className={schedule.mode === 'weekdays' ? 'mode-button active' : 'mode-button'}
                            aria-pressed={schedule.mode === 'weekdays'}
                            onClick={() => setSchedule((cur) => ({ ...cur, mode: 'weekdays' }))}
                        >
                            <BadgeCheck size={16} aria-hidden="true" />
                            <span>工作日</span>
                        </button>
                        <button
                            type="button"
                            className={schedule.mode === 'dates' ? 'mode-button active' : 'mode-button'}
                            aria-pressed={schedule.mode === 'dates'}
                            onClick={() => setSchedule((cur) => ({ ...cur, mode: 'dates' }))}
                        >
                            <CalendarRange size={16} aria-hidden="true" />
                            <span>指定日期</span>
                        </button>
                    </div>

                    <div className={schedule.mode === 'dates' ? 'schedule-form-grid' : 'schedule-form-grid is-single'}>
                        <label className="field" htmlFor="schedule-time">
                            <span className="field-label">执行时间（北京时间）</span>
                            <div className="field-input">
                                <input
                                    id="schedule-time"
                                    type="time"
                                    value={schedule.time}
                                    onChange={(e) => setSchedule((cur) => ({ ...cur, time: e.target.value }))}
                                />
                            </div>
                        </label>

                        {schedule.mode === 'dates' ? (
                            <div className="field">
                                <span className="field-label">添加指定日期</span>
                                <div className="date-entry">
                                    <div className="field-input schedule-date-field">
                                        <input
                                            id="schedule-date"
                                            aria-label="选择打卡日期"
                                            type="date"
                                            value={scheduleDateInput}
                                            onChange={(e) => setScheduleDateInput(e.target.value)}
                                        />
                                    </div>
                                    <button type="button" className="secondary-button compact-button" onClick={addScheduleDate} disabled={!scheduleDateInput}>
                                        <Plus size={15} aria-hidden="true" />
                                        <span>添加</span>
                                    </button>
                                </div>
                            </div>
                        ) : null}
                    </div>

                    {schedule.mode === 'dates' ? (
                        <div className="date-token-list" aria-label="已选日期">
                            {schedule.dates.length > 0 ? schedule.dates.map((value) => (
                                <div key={value} className="date-token">
                                    <span>{value}</span>
                                    <button type="button" className="icon-button" onClick={() => removeScheduleDate(value)} aria-label={`移除日期 ${value}`}>
                                        <Trash2 size={14} />
                                    </button>
                                </div>
                            )) : <span className="helper-text">尚未选择日期。</span>}
                        </div>
                    ) : null}

                    <dl className="metadata-grid">
                        <div>
                            <dt>下次运行</dt>
                            <dd>{formatDateTimeVerbose(schedule.nextRunAt)}</dd>
                        </div>
                        <div>
                            <dt>最近触发</dt>
                            <dd>{formatDateTimeVerbose(schedule.lastAttemptAt ?? scheduleMeta.lastTriggeredAt)}</dd>
                        </div>
                        <div>
                            <dt>调度时区</dt>
                            <dd>{scheduleMeta.timezone}</dd>
                        </div>
                    </dl>

                    <button
                        type="button"
                        className="primary-button full-width-button"
                        onClick={handleSaveSchedule}
                        disabled={isSavingSchedule || isRunning || isCapturing}
                    >
                        {isSavingSchedule ? <LoaderCircle className="spin" size={17} /> : <CalendarDays size={17} />}
                        <span>{isSavingSchedule ? '正在同步系统任务...' : '保存定时任务'}</span>
                    </button>

                    <details className="advanced-details">
                        <summary>系统任务详情</summary>
                        <div className="advanced-body">
                            <dl>
                                <div>
                                    <dt>底层驱动</dt>
                                    <dd><code>{scheduleMeta.driver}</code> {scheduleMeta.durable ? '（系统级持久任务）' : '（应用内兜底）'}</dd>
                                </div>
                                {scheduleMeta.taskName ? (
                                    <div>
                                        <dt>任务标识</dt>
                                        <dd><code>{scheduleMeta.taskName}</code></dd>
                                    </div>
                                ) : null}
                                {scheduleMeta.location ? (
                                    <div>
                                        <dt>安装路径</dt>
                                        <dd><code className="break-path">{scheduleMeta.location}</code></dd>
                                    </div>
                                ) : null}
                            </dl>
                        </div>
                    </details>
                </section>
                </div>

                <div className="console-col console-col-side">
                <section className="panel result-panel" aria-labelledby="result-title">
                    <header className="panel-header">
                        <div>
                            <h2 id="result-title">最近一次手动打卡</h2>
                            <p>实时跟踪登录态、窗口校验与提交回执。</p>
                        </div>
                        <span className={`panel-status tone-${statusTone(summary)}`}>{headline}</span>
                    </header>

                    <div className="result-grid">
                        <div>
                            <span>登录状态</span>
                            <strong>{summary.loginSuccess ? '登录成功' : '待执行'}</strong>
                        </div>
                        <div>
                            <span>打卡时段</span>
                            <strong>
                                {summary.withinTimeWindow === null
                                    ? '待校验'
                                    : summary.withinTimeWindow ? '在时段内' : '不在时段内'}
                            </strong>
                        </div>
                        <div>
                            <span>任务名称</span>
                            <strong>{summary.task?.taskName ?? '尚未获取'}</strong>
                        </div>
                        <div>
                            <span>执行结果</span>
                            <strong>
                                {summary.error
                                    ? ((summary.signedSuccess || summary.alreadySigned || summary.onLeave) ? '部分失败' : '打卡失败')
                                    : summary.signedSuccess
                                        ? (summary.onLeave ? '打卡成功（含请假）' : '打卡成功')
                                        : summary.alreadySigned
                                            ? (summary.onLeave ? '今日已打卡（含请假）' : '今日已打卡')
                                            : summary.onLeave
                                                ? (summary.signStatus || '请假')
                                                : '尚未开始'}
                            </strong>
                        </div>
                    </div>

                    <dl className="detail-list">
                        <div className="detail-row">
                            <UserRound size={17} aria-hidden="true" />
                            <div>
                                <dt>当前账号</dt>
                                <dd>{summary.account ? `${summary.account.userName} · ${summary.account.accountNo}` : '尚未获取'}</dd>
                            </div>
                        </div>
                        <div className="detail-row">
                            <Clock3 size={17} aria-hidden="true" />
                            <div>
                                <dt>签到时段 / 耗时</dt>
                                <dd>
                                    {summary.task
                                        ? `${summary.task.signStartTime} 至 ${summary.task.signEndTime}（${formatDateTime(summary.completedAt)}）`
                                        : '尚未获取'}
                                </dd>
                            </div>
                        </div>
                        <div className="detail-row">
                            <ShieldCheck size={17} aria-hidden="true" />
                            <div>
                                <dt>异常信息</dt>
                                <dd>{summary.error ?? '暂无异常'}</dd>
                            </div>
                        </div>
                    </dl>
                </section>

                <HeatmapSection
                    history={logHistory}
                    loading={isLoadingHistory}
                    onRefresh={refreshLogHistory}
                    onReadLogFile={handleReadLogFile}
                />

                <section className="panel logs-panel" aria-labelledby="logs-title">
                    <header className="panel-header">
                        <div>
                            <h2 id="logs-title">实时操作流</h2>
                            <p>最新动态置顶显示。</p>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <span className="count-badge">{logs.length} 条</span>
                            <button
                                type="button"
                                className="icon-button"
                                onClick={() => setLogs([createLog('日志流已清空。')])}
                                title="清空实时日志"
                                aria-label="清空实时日志"
                            >
                                <Terminal size={15} />
                            </button>
                        </div>
                    </header>

                    <div className="log-list" role="log" aria-live="polite" aria-relevant="additions">
                        {logs.map((log) => (
                            <div key={log.id} className={`log-row tone-${log.tone}`}>
                                <time>{log.time}</time>
                                <span className="log-marker" aria-hidden="true" />
                                <p>{log.message}</p>
                            </div>
                        ))}
                    </div>
                </section>
                </div>
            </div>
        </main>
    );
}
