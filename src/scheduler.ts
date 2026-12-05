import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';

// 定时任务配置只负责“何时触发”，真正是否执行签到仍由运行脚本结合当天规则判断。
export type ScheduleMode = 'daily' | 'weekdays' | 'dates';
export type ScheduleResult = 'success' | 'failure' | 'skipped' | null;

export class ScheduleConfigError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'ScheduleConfigError';
    }
}

export type ScheduleConfig = {
    enabled: boolean;
    mode: ScheduleMode;
    time: string;
    dates: string[];
    timezone: string;
    lastAttemptDate: string | null;
    lastAttemptAt: string | null;
    lastSuccessDate: string | null;
    lastSuccessAt: string | null;
    lastResult: ScheduleResult;
    lastMessage: string | null;
    nextRunAt: string | null;
};

const ROOT = process.cwd();
export const TOOL_HOME = path.join(ROOT, '.codex-tools');
export const SCHEDULE_PATH = path.join(TOOL_HOME, 'schedule.json');

const DATE_FORMATTER = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
});

const WEEKDAY_FORMATTER = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Shanghai',
    weekday: 'short',
});

function normalizeDate(value: string) {
    return value.trim().slice(0, 10);
}

export function defaultScheduleConfig(): ScheduleConfig {
    return {
        enabled: false,
        mode: 'daily',
        time: '21:05',
        dates: [],
        timezone: 'Asia/Shanghai',
        lastAttemptDate: null,
        lastAttemptAt: null,
        lastSuccessDate: null,
        lastSuccessAt: null,
        lastResult: null,
        lastMessage: null,
        nextRunAt: null,
    };
}

export function getShanghaiDate(date = new Date()) {
    return DATE_FORMATTER.format(date);
}

export function getShanghaiWeekday(date = new Date()) {
    return WEEKDAY_FORMATTER.format(date);
}

export function isValidTime(value: string) {
    return /^\d{2}:\d{2}$/.test(value) && Number(value.slice(0, 2)) < 24 && Number(value.slice(3, 5)) < 60;
}

export function isValidDate(value: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        return false;
    }

    const parsed = new Date(`${value}T00:00:00+08:00`);
    return !Number.isNaN(parsed.getTime()) && getShanghaiDate(parsed) === value;
}

export function matchesScheduleOnDate(config: ScheduleConfig, dateString: string) {
    if (config.mode === 'daily') {
        return true;
    }

    if (config.mode === 'weekdays') {
        const weekday = getShanghaiWeekday(new Date(`${dateString}T00:00:00+08:00`));
        return weekday !== 'Sat' && weekday !== 'Sun';
    }

    return config.dates.includes(dateString);
}

export function computeNextRunAt(config: ScheduleConfig, from = new Date()) {
    // 这里按上海时区推导下一次触发时间，和 node-cron 的每日触发规则保持一致。
    if (!config.enabled || !isValidTime(config.time)) {
        return null;
    }

    for (let offset = 0; offset < 400; offset++) {
        const probe = new Date(from.getTime() + offset * 24 * 60 * 60 * 1000);
        const dateString = getShanghaiDate(probe);
        if (!matchesScheduleOnDate(config, dateString)) {
            continue;
        }

        const candidate = new Date(`${dateString}T${config.time}:00+08:00`);
        if (candidate.getTime() > from.getTime()) {
            return candidate.toISOString();
        }
    }

    return null;
}

export function sanitizeScheduleConfig(input: Partial<ScheduleConfig>): ScheduleConfig {
    const config = defaultScheduleConfig();
    const candidate = input as unknown;

    if (candidate === null || typeof candidate !== 'object' || Array.isArray(candidate)) {
        throw new ScheduleConfigError('定时任务配置必须是一个对象。');
    }

    if (input.enabled !== undefined && typeof input.enabled !== 'boolean') {
        throw new ScheduleConfigError('启用状态必须为布尔值。');
    }

    const mode = input.mode ?? config.mode;
    if (mode !== 'daily' && mode !== 'weekdays' && mode !== 'dates') {
        throw new ScheduleConfigError('执行频率必须是每天、工作日或指定日期。');
    }

    const time = typeof input.time === 'string' ? input.time : config.time;
    if (!isValidTime(time)) {
        throw new ScheduleConfigError('执行时间必须使用 HH:mm 格式。');
    }

    if (input.dates !== undefined && !Array.isArray(input.dates)) {
        throw new ScheduleConfigError('指定日期必须是一个数组。');
    }

    const dates = Array.from(new Set((input.dates ?? []).map((value) => {
        if (typeof value !== 'string') {
            throw new ScheduleConfigError('指定日期中只能包含日期字符串。');
        }

        return normalizeDate(value);
    }))).sort();

    if (dates.some((value) => !isValidDate(value))) {
        throw new ScheduleConfigError('指定日期必须使用 YYYY-MM-DD 格式，并且是有效日期。');
    }

    config.enabled = input.enabled ?? config.enabled;
    config.mode = mode;
    config.time = time;
    config.dates = dates;
    config.timezone = 'Asia/Shanghai';
    config.lastAttemptDate = typeof input.lastAttemptDate === 'string' ? input.lastAttemptDate : null;
    config.lastAttemptAt = typeof input.lastAttemptAt === 'string' ? input.lastAttemptAt : null;
    config.lastSuccessDate = typeof input.lastSuccessDate === 'string' ? input.lastSuccessDate : null;
    config.lastSuccessAt = typeof input.lastSuccessAt === 'string' ? input.lastSuccessAt : null;
    config.lastResult = input.lastResult === 'success' || input.lastResult === 'failure' || input.lastResult === 'skipped'
        ? input.lastResult
        : null;
    config.lastMessage = typeof input.lastMessage === 'string' ? input.lastMessage : null;
    config.nextRunAt = computeNextRunAt(config);
    return config;
}

export async function loadScheduleConfig() {
    if (!existsSync(SCHEDULE_PATH)) {
        return sanitizeScheduleConfig(defaultScheduleConfig());
    }

    const raw = await readFile(SCHEDULE_PATH, 'utf8');
    return sanitizeScheduleConfig(JSON.parse(raw) as Partial<ScheduleConfig>);
}

export async function saveScheduleConfig(input: Partial<ScheduleConfig>) {
    const merged = sanitizeScheduleConfig(input);
    const temporaryPath = `${SCHEDULE_PATH}.${process.pid}.${Date.now()}.tmp`;

    await mkdir(TOOL_HOME, { recursive: true });

    try {
        await writeFile(temporaryPath, `${JSON.stringify(merged, null, 2)}\n`, 'utf8');
        await rename(temporaryPath, SCHEDULE_PATH);
        return merged;
    }
    catch (error) {
        await unlink(temporaryPath).catch(() => undefined);
        throw error;
    }
}
