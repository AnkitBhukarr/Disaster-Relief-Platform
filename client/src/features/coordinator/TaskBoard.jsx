import { StatusBadge, UrgencyBadge, Empty } from '../../components/ui.jsx';
import { TASK_STATUS } from '../../lib/constants.js';
import { timeAgo } from '../../lib/format.js';

const COLUMNS = ['ASSIGNED', 'ACCEPTED', 'EN_ROUTE', 'ON_SCENE', 'BLOCKED', 'RESOLVED'];

export default function TaskBoard({ tasks = [], onOpenReport }) {
  if (!tasks.length) return <Empty title="No tasks yet." />;
  return (
    <div className="board" role="list">
      {COLUMNS.map((col) => {
        const items = tasks.filter((t) => t.status === col);
        return (
          <section key={col} className="board-col" role="listitem" aria-label={`${TASK_STATUS[col].label}: ${items.length}`}>
            <h3>
              {TASK_STATUS[col].icon} {TASK_STATUS[col].short} <span className="count-pill">{items.length}</span>
            </h3>
            {items.map((t) => (
              <button key={t.id} type="button" className="board-card" onClick={() => onOpenReport?.(t.report?.id)}>
                <strong>{t.report?.title ?? 'Report'}</strong>
                <span className="row wrap">
                  {t.report && <UrgencyBadge urgency={t.report.urgency} />}
                  <StatusBadge status={t.status} kind="task" />
                </span>
                <span className="muted small">
                  {t.assignedTo ? t.assignedTo.name : 'Open to all'} · {timeAgo(t.updatedAt)}
                </span>
              </button>
            ))}
          </section>
        );
      })}
    </div>
  );
}
