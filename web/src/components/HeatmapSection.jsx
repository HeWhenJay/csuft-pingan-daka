import { useMemo, useState } from 'react';
import {
  CalendarDays,
  CheckCircle2,
  CircleAlert,
  FileText,
  Flame,
  LoaderCircle,
  RefreshCw,
  X,
} from 'lucide-react';

function formatDateKey(dateObj) {
  const year = dateObj.getFullYear();
  const month = String(dateObj.getMonth() + 1).padStart(2, '0');
  const day = String(dateObj.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getDayFinalResult(day) {
  if (!day || !day.total) return null;
  if (day.finalResult) return day.finalResult;
  if (Array.isArray(day.entries) && day.entries.length > 0) {
    const latestEffective = day.entries.find((entry) => entry?.result && entry.result !== 'skipped');
    if (latestEffective) return latestEffective.result;
    return day.entries[0]?.result || null;
  }
  if (day.success > 0) return 'success';
  if (day.failure > 0) return 'failure';
  if (day.skipped > 0) return 'skipped';
  return null;
}

function getDayLevel(day) {
  const finalResult = getDayFinalResult(day);
  if (finalResult === 'success') return 'level-success';
  if (finalResult === 'failure') return 'level-failure';
  if (finalResult === 'skipped') return 'level-skipped';
  return 'level-empty';
}

function getResultTone(result) {
  const normalized = String(result || '').toLowerCase();
  if (normalized === 'success' || normalized === 'ok' || normalized === 'passed') {
    return 'tone-success';
  }
  if (normalized === 'failure' || normalized === 'failed' || normalized === 'error') {
    return 'tone-error';
  }
  if (normalized === 'skipped' || normalized === 'skip') {
    return 'tone-warning';
  }
  return 'tone-neutral';
}

function buildDayTitle(day) {
  if (!day.total) {
    return `${day.date} · 无执行记录`;
  }
  const finalResult = getDayFinalResult(day);
  const finalLabel = finalResult === 'success'
    ? '最终成功'
    : finalResult === 'failure'
      ? '最终失败'
      : '仅跳过';
  const parts = [];
  if (day.success > 0) parts.push(`成功 ${day.success}`);
  if (day.failure > 0) parts.push(`失败 ${day.failure}`);
  if (day.skipped > 0) parts.push(`跳过 ${day.skipped}`);
  return `${day.date} · ${finalLabel} · 共 ${day.total} 次（${parts.join('，')}）`;
}

export default function HeatmapSection({ history, loading, onRefresh, onReadLogFile }) {
  const [selectedDate, setSelectedDate] = useState(null);
  const [activeLog, setActiveLog] = useState(null);
  const [logLoading, setLogLoading] = useState(false);
  const [logError, setLogError] = useState('');

  const stats = history?.stats || {
    totalRuns: 0,
    successRuns: 0,
    failureRuns: 0,
    skippedRuns: 0,
    successDays: 0,
    streakDays: 0,
  };

  const recentEntries = useMemo(
    () => (Array.isArray(history?.recent) ? history.recent.slice(0, 6) : []),
    [history]
  );

  const { cells, dayMap } = useMemo(() => {
    const rawDays = Array.isArray(history?.days) ? history.days : [];
    const map = new Map();
    rawDays.forEach((day) => {
      if (day?.date) {
        map.set(day.date, day);
      }
    });

    let orderedDays = [];
    if (rawDays.length >= 90) {
      orderedDays = rawDays.slice(-90);
    } else {
      const anchor =
        rawDays.length > 0 && rawDays[rawDays.length - 1]?.date
          ? new Date(`${rawDays[rawDays.length - 1].date}T00:00:00`)
          : new Date();
      for (let offset = 89; offset >= 0; offset -= 1) {
        const d = new Date(anchor);
        d.setDate(anchor.getDate() - offset);
        const key = formatDateKey(d);
        orderedDays.push(
          map.get(key) || {
            date: key,
            total: 0,
            success: 0,
            failure: 0,
            skipped: 0,
            finalResult: null,
            entries: [],
          }
        );
      }
    }

    const firstDate = orderedDays[0]?.date ? new Date(`${orderedDays[0].date}T00:00:00`) : new Date();
    const leadingBlanks = Number.isNaN(firstDate.getTime()) ? 0 : firstDate.getDay();
    const gridCells = [];

    for (let i = 0; i < leadingBlanks; i += 1) {
      gridCells.push({ placeholder: true, key: `blank-${i}` });
    }
    orderedDays.forEach((day) => {
      gridCells.push({ placeholder: false, key: day.date, day });
    });

    return { cells: gridCells, dayMap: map };
  }, [history]);

  const selectedDay = selectedDate ? dayMap.get(selectedDate) || null : null;

  async function handleOpenLog(entry) {
    if (!entry?.relPath || !onReadLogFile) return;
    setLogLoading(true);
    setLogError('');
    setActiveLog({
      entry,
      content: '',
    });
    try {
      const result = await onReadLogFile(entry.relPath);
      const text =
        typeof result === 'string'
          ? result
          : result?.content ?? result?.text ?? result?.log ?? JSON.stringify(result, null, 2);
      setActiveLog({
        entry,
        content: text || '(日志内容为空)',
      });
    } catch (error) {
      setLogError(error?.message || '读取日志详情失败，请稍后重试。');
    } finally {
      setLogLoading(false);
    }
  }

  return (
    <section className="panel" aria-label="90 天打卡热力图">
      <div className="panel-header">
        <div>
          <h2>
            <CalendarDays size={18} />
            90 天打卡热力图
          </h2>
          <p>按自然周追踪自动打卡执行情况，点击格子或下方记录查看已脱敏日志</p>
        </div>

        <button
          type="button"
          className="icon-button"
          title="刷新热力图与历史记录"
          disabled={loading}
          onClick={() => onRefresh?.()}
        >
          <RefreshCw size={15} className={loading ? 'spin' : ''} />
        </button>
      </div>

      <div className="heatmap-kpi-row">
        <div className="heatmap-kpi">
          <CheckCircle2 size={14} />
          <span>成功天数</span>
          <strong>{stats.successDays ?? 0} 天</strong>
        </div>
        <div className="heatmap-kpi is-streak">
          <Flame size={14} />
          <span>连续打卡</span>
          <strong>{stats.streakDays ?? 0} 天</strong>
        </div>
        <div className="heatmap-kpi">
          <FileText size={14} />
          <span>累计执行</span>
          <strong>{stats.totalRuns ?? 0} 次</strong>
        </div>
      </div>

      <div className="heatmap-scroll">
        <div className="heatmap-grid" role="grid" aria-label="近 90 天打卡贡献矩阵">
          {cells.map((cell) => {
            if (cell.placeholder) {
              return <span key={cell.key} className="heatmap-cell is-placeholder" aria-hidden="true" />;
            }
            const { day } = cell;
            const levelClass = getDayLevel(day);
            const hasRecords = Boolean(day.total > 0);
            const isSelected = selectedDate === day.date;

            return (
              <button
                key={day.date}
                type="button"
                className={`heatmap-cell ${levelClass}${isSelected ? ' is-selected' : ''}`}
                title={buildDayTitle(day)}
                aria-label={buildDayTitle(day)}
                disabled={!hasRecords}
                onClick={() => setSelectedDate((prev) => (prev === day.date ? null : day.date))}
              />
            );
          })}
        </div>
      </div>

      <div className="heatmap-legend">
        <span>状态图例</span>
        <div className="heatmap-legend-items">
          <span>
            <i className="heatmap-cell level-empty" />
            无记录
          </span>
          <span>
            <i className="heatmap-cell level-success" />
            成功
          </span>
          <span>
            <i className="heatmap-cell level-failure" />
            失败
          </span>
          <span>
            <i className="heatmap-cell level-skipped" />
            仅跳过
          </span>
        </div>
      </div>

      {selectedDay && selectedDay.entries?.length > 0 && (
        <div className="selected-day-box">
          <div className="selected-day-header">
            <strong>{selectedDay.date} 当日日志（{selectedDay.entries.length} 条）</strong>
            <button
              type="button"
              className="icon-button"
              title="关闭当日筛选"
              onClick={() => setSelectedDate(null)}
            >
              <X size={14} />
            </button>
          </div>
          <div className="recent-runs-list">
            {selectedDay.entries.map((entry, idx) => (
              <button
                key={`${entry.relPath || idx}`}
                type="button"
                className={`recent-run-row${activeLog?.entry?.relPath === entry.relPath ? ' is-active' : ''}`}
                onClick={() => handleOpenLog(entry)}
              >
                <span className={`panel-status ${getResultTone(entry.result)}`}>
                  {entry.resultLabel || entry.result || '记录'}
                </span>
                <span className="recent-run-time">{entry.time || '--:--'}</span>
                <span className="recent-run-summary">{entry.summary || entry.relPath}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="recent-runs-block">
        <div className="recent-runs-header">
          <h3>最近自动打卡记录</h3>
          <span className="count-badge">{recentEntries.length}</span>
        </div>

        {recentEntries.length === 0 ? (
          <div className="inline-feedback tone-neutral">
            <span>暂无自动打卡执行记录，完成首次打卡后将自动汇入热力图。</span>
          </div>
        ) : (
          <div className="recent-runs-list">
            {recentEntries.map((entry, idx) => (
              <button
                key={`${entry.relPath || entry.date}-${idx}`}
                type="button"
                className={`recent-run-row${activeLog?.entry?.relPath === entry.relPath ? ' is-active' : ''}`}
                onClick={() => handleOpenLog(entry)}
              >
                <span className={`panel-status ${getResultTone(entry.result)}`}>
                  {entry.resultLabel || entry.result || '记录'}
                </span>
                <span className="recent-run-time">
                  {entry.date} {entry.time}
                </span>
                <span className="recent-run-summary">{entry.summary || entry.relPath}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {activeLog && (
        <div className="log-viewer-drawer" role="region" aria-label="脱敏日志详情">
          <div className="log-viewer-header">
            <div className="log-viewer-title">
              <FileText size={15} />
              <span>
                {activeLog.entry.date} {activeLog.entry.time} ·{' '}
                <code>{activeLog.entry.relPath}</code>
              </span>
            </div>
            <button
              type="button"
              className="icon-button"
              title="关闭日志详情"
              onClick={() => {
                setActiveLog(null);
                setLogError('');
              }}
            >
              <X size={15} />
            </button>
          </div>

          {logLoading ? (
            <div className="log-viewer-state">
              <LoaderCircle size={16} className="spin" />
              <span>正在加载脱敏日志...</span>
            </div>
          ) : logError ? (
            <div className="inline-feedback tone-error">
              <CircleAlert size={15} />
              <span>{logError}</span>
            </div>
          ) : (
            <pre className="log-viewer-pre">{activeLog.content}</pre>
          )}
        </div>
      )}
    </section>
  );
}
