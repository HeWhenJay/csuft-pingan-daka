// 100% 合成脱敏演示数据（仅 URL 含 ?demo=1 时激活，不触碰任何真实账号、文件或网络）
export function buildDemoHistory() {
    const days = [];
    const today = new Date();
    const recent = [];

    for (let offset = 89; offset >= 0; offset--) {
        const d = new Date(today.getTime() - offset * 24 * 60 * 60 * 1000);
        const dateKey = new Intl.DateTimeFormat('en-CA', {
            timeZone: 'Asia/Shanghai',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
        }).format(d);

        // 构造真实感 90 天打卡趋势：近 36 天连续成功，早期偶发跳过/单次重试成功
        let result = 'success';
        let resultLabel = '成功';
        let total = 1;
        let success = 1;
        let failure = 0;
        let skipped = 0;

        if (offset > 76) {
            total = 0;
            success = 0;
        }
        else if (offset === 55 || offset === 41) {
            result = 'skipped';
            resultLabel = '跳过';
            success = 0;
            skipped = 1;
        }
        else if (offset === 63) {
            result = 'failure';
            resultLabel = '失败';
            success = 0;
            failure = 1;
        }

        const entry = total > 0 ? {
            relPath: `2026年日志/演示日志/${dateKey}-21-05-12${resultLabel}.log`,
            date: dateKey,
            time: '21:05:12',
            result,
            resultLabel,
            summary: result === 'success'
                ? '自动签到统计：成功 2，跳过 0，失败 0。'
                : result === 'skipped'
                    ? '今天不在已配置的工作日规则内，已跳过。'
                    : '网络连接超时，已由系统任务在 5 分钟后自动重试成功。',
        } : null;

        days.push({
            date: dateKey,
            total,
            success,
            failure,
            skipped,
            finalResult: total > 0 ? result : null,
            entries: entry ? [entry] : [],
        });

        if (entry) {
            recent.unshift(entry);
        }
    }

    return {
        days,
        recent: recent.slice(0, 12),
        stats: {
            totalRuns: days.reduce((sum, item) => sum + item.total, 0),
            successRuns: days.reduce((sum, item) => sum + item.success, 0),
            failureRuns: days.reduce((sum, item) => sum + item.failure, 0),
            skippedRuns: days.reduce((sum, item) => sum + item.skipped, 0),
            successDays: days.filter((item) => item.success > 0).length,
            streakDays: 41,
        },
    };
}

export const DEMO_ACCOUNTS = [
    {
        openid: 'oDemo9xKp2mNq7vRt4wYz8aBcDe1',
        masked: 'oDem••••••••cDe1',
        label: '主号 · 林同学',
        lastVerify: {
            valid: true,
            checkedAt: new Date().toISOString(),
            latencyMs: 84,
            userName: '林同学',
            schoolName: '中南林业科技大学',
            accountNo: '2024****0108',
            taskName: '2026春季晚归平安打卡',
            signStatusName: '已签到',
            alreadySigned: true,
            signStartTime: '20:30:00',
            signEndTime: '23:00:00',
            error: null,
        },
    },
    {
        openid: 'oDemo3hFj6sLu9cWx1eZa5bCdEf2',
        masked: 'oDem••••••••dEf2',
        label: '室友号 · 陈同学',
        lastVerify: {
            valid: true,
            checkedAt: new Date().toISOString(),
            latencyMs: 92,
            userName: '陈同学',
            schoolName: '中南林业科技大学',
            accountNo: '2024****0112',
            taskName: '2026春季晚归平安打卡',
            signStatusName: '未签到',
            alreadySigned: false,
            signStartTime: '20:30:00',
            signEndTime: '23:00:00',
            error: null,
        },
    },
];

export const DEMO_PASTE_SAMPLE = JSON.stringify({
    code: 200,
    success: true,
    msg: '操作成功',
    data: 'oDemo7vKm4pQr9sTu2wXy6zAbCd3',
}, null, 2);

export function buildDemoLogContent(relPath) {
    return [
        `自动签到触发时间：2026/12/05 21:05:12`,
        `[演示模式脱敏日志] 文件：${relPath}`,
        `开始处理 openid: oDem••••••••cDe1`,
        `登录成功！林同学 @ 中南林业科技大学 # 2024****0108`,
        `获取任务详情成功！可签到时间: 20:30:00 ~ 23:00:00`,
        `定位距离宿舍楼校验通过：14.2m (< 150m)`,
        `提交签到信息成功！服务端确认状态：已签到`,
        `开始处理 openid: oDem••••••••dEf2`,
        `登录成功！陈同学 @ 中南林业科技大学 # 2024****0112`,
        `提交签到信息成功！服务端确认状态：已签到`,
        `自动签到统计：成功 2，跳过 0，失败 0。`,
        `自动签到结果：成功`,
    ].join('\n');
}
