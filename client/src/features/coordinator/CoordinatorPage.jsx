import { useState } from 'react';
import MapView from '../../components/MapView.jsx';
import { CategoryTag, Empty, ErrorState, Kpi, Loading, StatusBadge, TrustLabel, UrgencyBadge } from '../../components/ui.jsx';
import { api, qs } from '../../lib/api.js';
import { CATEGORIES, REPORT_STATUS, URGENCY } from '../../lib/constants.js';
import { timeAgo } from '../../lib/format.js';
import { useApi, useDebounced, useSocketEvent } from '../../lib/hooks.js';
import ReportDrawer from './ReportDrawer.jsx';
import TaskBoard from './TaskBoard.jsx';

const DEFAULT_STATUSES = ['PENDING_REVIEW', 'NEEDS_INFO', 'VERIFIED', 'ASSIGNED'];

export default function CoordinatorPage() {
  const [filters, setFilters] = useState({ status: DEFAULT_STATUSES, category: '', urgency: '', q: '', sort: 'priority' });
  const [selected, setSelected] = useState(null);
  const [tab, setTab] = useState('queue');
  const [view, setView] = useState('split');
  const [flash, setFlash] = useState(null);

  const query = qs({ ...filters, limit: 50 });
  const reports = useApi((signal) => api.get(`/reports${query}`, { signal }), [query]);
  const summary = useApi((signal) => api.get('/dashboard/summary', { signal }), []);
  const tasks = useApi((signal) => api.get('/tasks?active=false&limit=50', { signal }), []);

  const refresh = useDebounced(() => {
    reports.reload({ quiet: true });
    summary.reload({ quiet: true });
    tasks.reload({ quiet: true });
  }, 250);

  useSocketEvent(['report:created', 'report:updated', 'task:assigned', 'task:statusChanged', 'demo:reset'], (p) => {
    refresh();
    if (p?.referenceCode && p.status) {
      setFlash(`${p.referenceCode}: ${REPORT_STATUS[p.status]?.short ?? p.status}${p.taskStatus ? ` · task ${p.taskStatus.toLowerCase().replace('_', ' ')}` : ''}`);
      setTimeout(() => setFlash(null), 5000);
    }
  });

  const items = reports.data?.items ?? [];
  const k = summary.data?.kpis;
  const toggleStatus = (s) =>
    setFilters((f) => ({ ...f, status: f.status.includes(s) ? f.status.filter((x) => x !== s) : [...f.status, s] }));

  return (
    <div className="page wide">
      <div className="row between wrap">
        <h1>Operations</h1>
        {flash && (
          <div className="live-flash" role="status" aria-live="polite">
            ● Live: {flash}
          </div>
        )}
      </div>

      <div className="kpis">
        <Kpi icon="⏳" label="Awaiting review" value={k?.pendingReview} />
        <Kpi icon="✔" label="Verified (all time)" value={k?.verified} />
        <Kpi icon="👥" label="Assigned now" value={k?.assigned} />
        <Kpi icon="✅" label="Resolved" value={k?.resolved} />
        <Kpi icon="🧑‍🚒" label="Active responders" value={k?.activeResponders} />
      </div>

      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'queue'} className={tab === 'queue' ? 'active' : ''} onClick={() => setTab('queue')}>
          Report queue
        </button>
        <button role="tab" aria-selected={tab === 'board'} className={tab === 'board' ? 'active' : ''} onClick={() => setTab('board')}>
          Task board
        </button>
      </div>

      {tab === 'board' ? (
        <>
          {tasks.loading && !tasks.data && <Loading />}
          <ErrorState error={tasks.error} onRetry={tasks.reload} />
          <TaskBoard tasks={tasks.data?.items} onOpenReport={setSelected} />
        </>
      ) : (
        <>
          <form className="filters card" onSubmit={(e) => e.preventDefault()} aria-label="Filter reports">
            <fieldset className="status-filter">
              <legend>Status</legend>
              {Object.entries(REPORT_STATUS).map(([s, m]) => (
                <label key={s} className={`chip ${filters.status.includes(s) ? 'on' : ''}`}>
                  <input type="checkbox" checked={filters.status.includes(s)} onChange={() => toggleStatus(s)} /> {m.icon} {m.short}
                </label>
              ))}
            </fieldset>
            <div className="row wrap">
              <label>
                Category
                <select value={filters.category} onChange={(e) => setFilters({ ...filters, category: e.target.value })}>
                  <option value="">All</option>
                  {CATEGORIES.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Urgency
                <select value={filters.urgency} onChange={(e) => setFilters({ ...filters, urgency: e.target.value })}>
                  <option value="">All</option>
                  {URGENCY.map((u) => (
                    <option key={u.value} value={u.value}>
                      {u.label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Sort
                <select value={filters.sort} onChange={(e) => setFilters({ ...filters, sort: e.target.value })}>
                  <option value="priority">Priority, then urgency</option>
                  <option value="urgency">Urgency</option>
                  <option value="newest">Newest first</option>
                  <option value="oldest">Oldest first</option>
                </select>
              </label>
              <label className="grow">
                Search
                <input type="search" placeholder="Title, description, reference…" value={filters.q} onChange={(e) => setFilters({ ...filters, q: e.target.value })} />
              </label>
              <div className="seg" role="group" aria-label="Layout">
                <button type="button" className={view === 'split' ? 'on' : ''} onClick={() => setView('split')}>
                  Map + list
                </button>
                <button type="button" className={view === 'list' ? 'on' : ''} onClick={() => setView('list')}>
                  List only
                </button>
              </div>
            </div>
          </form>

          <ErrorState error={reports.error} onRetry={reports.reload} />
          <div className={`ops ${view}`}>
            {view === 'split' && <MapView items={items} selectedId={selected} onSelect={setSelected} height={520} />}
            <div className="queue" aria-busy={reports.loading}>
              <div className="muted small">
                {reports.data ? `${reports.data.total} report${reports.data.total === 1 ? '' : 's'}` : ''}
                {reports.loading && ' · refreshing…'}
              </div>
              {reports.loading && !reports.data && <Loading />}
              {reports.data && !items.length && <Empty title="No reports match these filters." />}
              <ul className="list">
                {items.map((r) => (
                  <li key={r.id}>
                    <button type="button" className={`queue-item ${selected === r.id ? 'selected' : ''} ${!r.isVerified ? 'is-unverified' : ''}`} onClick={() => setSelected(r.id)}>
                      <span className="row between wrap">
                        <strong>{r.title}</strong>
                        {r.priorityScore != null && <span className="score" title="Priority score">P{r.priorityScore}</span>}
                      </span>
                      <span className="row wrap">
                        <StatusBadge status={r.status} />
                        <UrgencyBadge urgency={r.urgency} />
                        <CategoryTag category={r.category} />
                      </span>
                      <span className="row between wrap small">
                        <TrustLabel report={r} />
                        <span className="muted">
                          {r.referenceCode} · {timeAgo(r.createdAt)}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </>
      )}

      {selected && <ReportDrawer key={selected} reportId={selected} onClose={() => setSelected(null)} otherReports={items} />}
    </div>
  );
}
