import cron, { type ScheduledTask } from 'node-cron';
import { defaultScheduleConfig, type ScheduleConfig } from './scheduler.js';
import { runScheduledSignIn } from './scripts/schedule-runner.js';
import {
    getNativeSchedulerDriver,
    installNativeSchedule,
    uninstallNativeSchedule,
    type NativeSchedulerDriver,
} from './native-scheduler.js';

export type RuntimeScheduleDriver = NativeSchedulerDriver | 'node-cron';

export type RuntimeScheduleStatus = {
    active: boolean;
    durable: boolean;
    driver: RuntimeScheduleDriver;
    pattern: string | null;
    timezone: string;
    lastTriggeredAt: string | null;
    taskName: string | null;
    location: string | null;
    error: string | null;
};

let activeTask: ScheduledTask | null = null;
let applyQueue: Promise<void> = Promise.resolve();
let runtimeStatus: RuntimeScheduleStatus = {
    active: false,
    durable: false,
    driver: 'node-cron',
    pattern: null,
    timezone: defaultScheduleConfig().timezone,
    lastTriggeredAt: null,
    taskName: null,
    location: null,
    error: null,
};

function buildCronPattern(time: string) {
    const [hours, minutes] = time.split(':').map(Number);
    return `${minutes} ${hours} * * *`;
}

function serializeError(error: unknown) {
    return error instanceof Error ? error.message : String(error);
}

function stopCronTask() {
    if (!activeTask) {
        return;
    }

    activeTask.stop();
    activeTask.destroy();
    activeTask = null;
}

function startCronFallback(config: ScheduleConfig, error: string | null) {
    const pattern = buildCronPattern(config.time);
    activeTask = cron.schedule(
        pattern,
        async () => {
            runtimeStatus.lastTriggeredAt = new Date().toISOString();
            try {
                await runScheduledSignIn();
            }
            catch (runError) {
                console.error('Scheduled cron run failed:', runError);
            }
        },
        {
            timezone: config.timezone,
        },
    );

    runtimeStatus = {
        active: true,
        durable: false,
        driver: 'node-cron',
        pattern,
        timezone: config.timezone,
        lastTriggeredAt: runtimeStatus.lastTriggeredAt,
        taskName: null,
        location: null,
        error,
    };
}

export function getRuntimeScheduleStatus(): RuntimeScheduleStatus {
    return { ...runtimeStatus };
}

async function applyRuntimeScheduleInternal(config: ScheduleConfig) {
    stopCronTask();

    runtimeStatus = {
        active: false,
        durable: false,
        driver: 'node-cron',
        pattern: null,
        timezone: config.timezone,
        lastTriggeredAt: runtimeStatus.lastTriggeredAt,
        taskName: null,
        location: null,
        error: null,
    };

    const nativeDriver = getNativeSchedulerDriver();

    if (!config.enabled) {
        try {
            await uninstallNativeSchedule();
        }
        catch (error) {
            runtimeStatus.error = `无法移除旧的系统定时任务：${serializeError(error)}`;
            console.error(runtimeStatus.error);
        }

        return getRuntimeScheduleStatus();
    }

    if (nativeDriver) {
        try {
            const installation = await installNativeSchedule(config);
            runtimeStatus = {
                active: true,
                durable: true,
                driver: installation.driver,
                pattern: null,
                timezone: config.timezone,
                lastTriggeredAt: runtimeStatus.lastTriggeredAt,
                taskName: installation.label,
                location: installation.location,
                error: null,
            };
            return getRuntimeScheduleStatus();
        }
        catch (error) {
            const nativeError = `系统级定时任务安装失败：${serializeError(error)}`;
            console.error(nativeError);
            try {
                await uninstallNativeSchedule();
            }
            catch (cleanupError) {
                runtimeStatus.error = `${nativeError} 清理旧任务也失败，为避免重复执行，应用内调度未启动：${serializeError(cleanupError)}`;
                return getRuntimeScheduleStatus();
            }
            startCronFallback(config, nativeError);
            return getRuntimeScheduleStatus();
        }
    }

    startCronFallback(config, null);
    return getRuntimeScheduleStatus();
}

export function applyRuntimeSchedule(config: ScheduleConfig) {
    const operation = applyQueue.then(async () => await applyRuntimeScheduleInternal(config));
    applyQueue = operation.then(() => undefined, () => undefined);
    return operation;
}
