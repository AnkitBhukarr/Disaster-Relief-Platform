import { ErrorState, Kpi, Loading } from '../../components/ui.jsx';
import { api } from '../../lib/api.js';
import { REPORT_STATUS, ROLE_LABEL, TASK_STATUS, URGENCY, categoryOf } from '../../lib/constants.js';
import { dateTime, timeAgo } from '../../lib/format.js';
import { useApi, useDebounced, useSocketEvent } from '../../lib/hooks.js';

function Bars({ data, labelFor, title }) {
  const entries = Object.entries(data ?? {});
  const max = Math.max(1, ...entries.map(([, v]) => v));
  return (
    <section className="card">
      <h3>{title}</h3>
      <table className="bars-table">
        <tbody>
          {entries.map(([k, v]) => (
            <tr key={k}>
              <th scope="row">{labelFor(k)}</th>
              <td>
                <div className="bar" style={{ width: `${(v / max) * 100}%` }} aria-hidden="true" />
              </td>
              <td className="num">{v}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

export default function DashboardPage() {
  const { data, loading, error, reload } = useApi((signal) => api.get('/dashboard/summary', { signal }), []);
  const refresh = useDebounced(() => reload({ quiet: true }), 400);
  useSocketEvent(['report:created', 'report:updated', 'task:statusChanged', 'task:assigned', 'resource:updated', 'activity:new', 'demo:reset'], refresh);

  if (loading && !data) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  const k = data.kpis;

  return (
    <div className="page wide">
      <div className="row between wrap">
        <h1>Dashboard</h1>
        <span className="muted small">Live from the database · generated {dateTime(data.generatedAt)}</span>
      </div>
      <div className="kpis">
        <Kpi icon="📥" label="Reports received" value={k.reportsReceived} hint={`${k.reportsLast24h} in last 24 h`} />
        <Kpi icon="⏳" label="Awaiting review" value={k.pendingReview} hint="Unverified" />
        <Kpi icon="✔" label="Verified" value={k.verified} hint="Incl. assigned and resolved" />
        <Kpi icon="👥" label="Assigned" value={k.assigned} />
        <Kpi icon="✅" label="Resolved" value={k.resolved} />
        <Kpi icon="🧑‍🚒" label="Active responders" value={k.activeResponders} hint="With an accepted task" />
        <Kpi icon="📦" label="Open supply requests" value={k.openSupplyRequests} />
      </div>
      <div className="grid-3">
        <Bars title="Reports by status" data={data.reportsByStatus} labelFor={(s) => `${REPORT_STATUS[s]?.icon ?? ''} ${REPORT_STATUS[s]?.short ?? s}`} />
        <Bars title="Tasks by status" data={data.tasksByStatus} labelFor={(s) => `${TASK_STATUS[s]?.icon ?? ''} ${TASK_STATUS[s]?.short ?? s}`} />
        <Bars title="Open reports by urgency" data={data.openReportsByUrgency} labelFor={(u) => URGENCY.find((x) => x.value === u)?.label ?? u} />
        <Bars title="Reports by category" data={data.reportsByCategory} labelFor={(c) => `${categoryOf(c).icon} ${categoryOf(c).label}`} />
        <section className="card">
          <h3>Resource summary</h3>
          <p className="hint">Quantities as reported by organisations — not independently confirmed.</p>
          <table className="table">
            <thead>
              <tr>
                <th>Item</th>
                <th className="num">Qty</th>
                <th>Last confirmed</th>
              </tr>
            </thead>
            <tbody>
              {data.resources.map((r) => (
                <tr key={r.itemName + r.unit}>
                  <td>{r.itemName}</td>
                  <td className="num">
                    {r.quantity} {r.unit}
                  </td>
                  <td className="small">{timeAgo(r.lastConfirmedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        <section className="card">
          <h3>Recent activity</h3>
          <ol className="timeline">
            {data.recentActivity.map((e) => (
              <li key={e.id}>
                <span className="muted small">{timeAgo(e.createdAt)}</span>
                <div>{e.summary}</div>
                <div className="muted small">
                  {e.actor.name} · {ROLE_LABEL[e.actor.role] ?? e.actor.role}
                </div>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </div>
  );
}
