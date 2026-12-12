import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

export type LogResultType = 'success' | 'failure' | 'skipped';

export type LogEntrySummary = {
    relPath: string;
    date: string;
    time: string;
    result: LogResultType;
    resultLabel: '成功' | '失败' | '跳过';
    summary: string;
};

export type HeatmapDay = {
    date: string;
    total: number;
    success: number;
    failure: number;
    skipped: number;
    finalResult: LogResultType | null;
    entries: LogEntrySummary[];
};

export type LogHistoryResponse = {
    days: HeatmapDay[];
    recent: LogEntrySummary[];
    stats: {
        totalRuns: number;
        successRuns: number;
        failureRuns: number;
        skippedRuns: number;
        successDays: number;
        streakDays: number;
    };
};

const LOG_FILENAME_PATTERN = /^(\d{4}-\d{2}-\d{2})-(\d{2})-(\d{2})-(\d{2})(成功|失败|跳过)\.log$/;

function mapResult(label: '成功' | '失败' | '跳过'): LogResultType {
    if (label === '成功') return 'success';
    if (label === '失败') return 'failure';
    return 'skipped';
}

export function maskOpenId(value: string): string {
    const trimmed = value.trim();
    if (trimmed.length <= 10) {
        return `${trimmed.slice(0, 2)}****${trimmed.slice(-2)}`;
    }
    return `${trimmed.slice(0, 4)}••••••••${trimmed.slice(-4)}`;
}

export function redactLogText(content: string): string {
    return content
        .replace(/(openid\s*[:=]\s*)([A-Za-z0-9_-]{12,64})/gi, (_m, prefix: string, id: string) => `${prefix}${maskOpenId(id)}`)
        .replace(/(\bo[A-Za-z0-9_-]{24,36}\b)/g, (id) => maskOpenId(id));
}

async function collectLogFiles(rootDir: string, currentDir: string, acc: string[]): Promise<void> {
    const entries = await readdir(currentDir, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
        const fullPath = path.join(currentDir, entry.name);
        if (entry.isDirectory()) {
            await collectLogFiles(rootDir, fullPath, acc);
        }
        else if (entry.isFile() && entry.name.endsWith('.log')) {
            acc.push(path.relative(rootDir, fullPath));
        }
    }
}

function formatShanghaiDate(date: Date): string {
    return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Shanghai',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).format(date);
}

const STAT_LINE_PATTERN = /自动签到统计：成功\s*(\d+)[，,]\s*(?:请假\s*(\d+)[，,]\s*)?跳过\s*(\d+)[，,]\s*失败\s*(\d+)/;

function extractSummaryLine(raw: string): string {
    const lines = raw.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    const statLine = lines.find((line) => line.includes('自动签到统计：') || line.includes('已跳过') || line.includes('执行失败'));
    return redactLogText(statLine ?? lines[1] ?? lines[0] ?? '自动打卡记录');
}

function countLegacyLeaveFailures(raw: string): number {
    const blocks = raw.split(/开始处理\s*openid:/).slice(1);
    let count = 0;
    for (const block of blocks) {
        const hasLeaveStatus = /当前签到状态:\s*[^\r\n]*请假/.test(block);
        const hasSignFailure = block.includes('尝试失败！') || block.includes('Failed to sign record');
        if (hasLeaveStatus && hasSignFailure) {
            count++;
        }
    }
    return count;
}

function resolveLogOutcome(
    raw: string,
    rawResultLabel: '成功' | '失败' | '跳过',
): { resultLabel: '成功' | '失败' | '跳过'; summary: string } {
    const summary = extractSummaryLine(raw);
    if (rawResultLabel !== '失败') {
        return { resultLabel: rawResultLabel, summary };
    }

    const legacyLeaveFailures = countLegacyLeaveFailures(raw);
    if (legacyLeaveFailures === 0) {
        return { resultLabel: rawResultLabel, summary };
    }

    const statMatch = raw.match(STAT_LINE_PATTERN);
    if (!statMatch) {
        return { resultLabel: rawResultLabel, summary };
    }

    const successCount = Number(statMatch[1]);
    const existingLeaveCount = statMatch[2] ? Number(statMatch[2]) : 0;
    const skippedCount = Number(statMatch[3]);
    const failureCount = Number(statMatch[4]);
    const adjustedFailures = Math.max(0, failureCount - legacyLeaveFailures);
    const totalLeaveCount = existingLeaveCount + Math.min(failureCount, legacyLeaveFailures);
    const adjustedSummary = `自动签到统计：成功 ${successCount}，请假 ${totalLeaveCount}，跳过 ${skippedCount}，失败 ${adjustedFailures}。`;

    if (adjustedFailures === 0 && (successCount > 0 || totalLeaveCount > 0)) {
        return { resultLabel: '成功', summary: adjustedSummary };
    }

    return { resultLabel: rawResultLabel, summary: adjustedSummary };
}

function resolveDayFinalResult(entries: LogEntrySummary[]): LogResultType | null {
    if (entries.length === 0) {
        return null;
    }
    const latestEffective = entries.find((entry) => entry.result !== 'skipped');
    return latestEffective ? latestEffective.result : 'skipped';
}

export async function loadLogHistory(projectRoot: string, rangeDays = 90): Promise<LogHistoryResponse> {
    const logRoot = path.join(projectRoot, '总日志');
    const clampedDays = Math.min(Math.max(Number(rangeDays) || 90, 7), 365);

    const today = new Date();
    const dayMap = new Map<string, HeatmapDay>();
    const orderedDates: string[] = [];

    for (let offset = clampedDays - 1; offset >= 0; offset--) {
        const d = new Date(today.getTime() - offset * 24 * 60 * 60 * 1000);
        const dateKey = formatShanghaiDate(d);
        if (!dayMap.has(dateKey)) {
            orderedDates.push(dateKey);
            dayMap.set(dateKey, {
                date: dateKey,
                total: 0,
                success: 0,
                failure: 0,
                skipped: 0,
                finalResult: null,
                entries: [],
            });
        }
    }

    const allEntries: LogEntrySummary[] = [];
    if (existsSync(logRoot)) {
        const relFiles: string[] = [];
        await collectLogFiles(logRoot, logRoot, relFiles);

        // 只解析匹配命名规范的日志文件，按文件名倒序读取最近 240 条避免大目录卡顿
        const parsedFiles = relFiles
            .map((relPath) => {
                const base = path.basename(relPath);
                const match = base.match(LOG_FILENAME_PATTERN);
                if (!match) return null;
                return {
                    relPath: relPath.split(path.sep).join('/'),
                    date: match[1],
                    time: `${match[2]}:${match[3]}:${match[4]}`,
                    resultLabel: match[5] as '成功' | '失败' | '跳过',
                    sortKey: `${match[1]}T${match[2]}:${match[3]}:${match[4]}`,
                };
            })
            .filter((item): item is NonNullable<typeof item> => item !== null)
            .sort((a, b) => b.sortKey.localeCompare(a.sortKey))
            .slice(0, 240);

        for (const item of parsedFiles) {
            const fullPath = path.join(logRoot, item.relPath);
            let resultLabel = item.resultLabel;
            let summary = `${item.date} ${item.time} ${item.resultLabel}`;
            try {
                const raw = await readFile(fullPath, 'utf8');
                const resolved = resolveLogOutcome(raw, item.resultLabel);
                resultLabel = resolved.resultLabel;
                summary = resolved.summary;
            }
            catch {
                // ignore individual unreadable file
            }

            const result = mapResult(resultLabel);
            const entry: LogEntrySummary = {
                relPath: item.relPath,
                date: item.date,
                time: item.time,
                result,
                resultLabel,
                summary,
            };
            allEntries.push(entry);

            const bucket = dayMap.get(item.date);
            if (bucket) {
                bucket.total++;
                bucket[result]++;
                bucket.entries.push(entry);
            }
        }
    }

    const days = orderedDates.map((date) => dayMap.get(date)!);
    let totalRuns = 0;
    let successRuns = 0;
    let failureRuns = 0;
    let skippedRuns = 0;
    let successDays = 0;

    for (const day of days) {
        day.finalResult = resolveDayFinalResult(day.entries);
        totalRuns += day.total;
        successRuns += day.success;
        failureRuns += day.failure;
        skippedRuns += day.skipped;
        if (day.finalResult === 'success') {
            successDays++;
        }
    }

    // 计算当前连续成功打卡天数（若今天尚未到打卡时间，允许从昨天起算）
    let streakDays = 0;
    for (let i = days.length - 1; i >= 0; i--) {
        const day = days[i];
        if (day.finalResult === 'success') {
            streakDays++;
        }
        else if (i === days.length - 1 && day.total === 0) {
            continue;
        }
        else {
            break;
        }
    }

    return {
        days,
        recent: allEntries.slice(0, 30),
        stats: {
            totalRuns,
            successRuns,
            failureRuns,
            skippedRuns,
            successDays,
            streakDays,
        },
    };
}

export async function readScheduleLogFile(projectRoot: string, relPath: string, redact = true): Promise<string> {
    const logRoot = path.resolve(projectRoot, '总日志');
    const resolved = path.resolve(logRoot, relPath);
    if (!resolved.startsWith(`${logRoot}${path.sep}`)) {
        throw new Error('非法的日志路径。');
    }
    const content = await readFile(resolved, 'utf8');
    return redact ? redactLogText(content) : content;
}
