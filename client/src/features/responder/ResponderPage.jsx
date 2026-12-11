import { useState } from 'react';
import MapView from '../../components/MapView.jsx';
import { CategoryTag, Empty, ErrorState, Loading, StatusBadge, TrustLabel, UrgencyBadge } from '../../components/ui.jsx';
import { api } from '../../lib/api.js';
import { RESPONDER_NEXT, TASK_STATUS } from '../../lib/constants.js';
import { dateTime, timeAgo } from '../../lib/format.js';
import { useApi, useDebounced, useSocketEvent } from '../../lib/hooks.js';

const ACTIVE = ['ASSIGNED', 'ACCEPTED', 'EN_ROUTE', 'ON_SCENE', 'BLOCKED'];
const NEXT_LABEL = { EN_ROUTE: '➜ On my way', ON_SCENE: '📍 Arrived on scene', RESOLVED: '✅ Mark resolved', BLOCKED: '⛔ Blocked', ACCEPTED: '↺ Resume (accepted)' };

export default function ResponderPage() {
  const mine = useApi((signal) => api.get('/tasks/my?limit=50', { signal }), []);
  const open = useApi((signal) => api.get('/tasks/open', { signal }), []);
  const [arrived, setArrived] = useState(null);
  const [showDone, setShowDone] = useState(false);

  const refresh = useDebounced(() => {
    mine.reload({ quiet: true });
    open.reload({ quiet: true });
  }, 200);
  useSocketEvent(['task:assigned', 'task:statusChanged', 'report:updated', 'demo:reset'], (p) => {
    refresh();
    if (p?.taskId && p.status === 'ASSIGNED') {
      setArrived(p.open ? `New open task available: ${p.referenceCode}` : `New task assigned to you: ${p.referenceCode}`);
      setTimeout(() => setArrived(null), 8000);
    }
  });

  const tasks = mine.data?.items ?? [];
  const active = tasks.filter((t) => ACTIVE.includes(t.status));
  const done = tasks.filter((t) => !ACTIVE.includes(t.status));

  return (
    <div className="page">
      <h1>My tasks</h1>
      <aside className="safety" role="note">
        <strong>🦺 Safety first.</strong> Do not enter flood water, fire zones or damaged buildings unless you are trained, equipped and authorised.
        Routes on this map are not verified as safe. If you find someone in immediate danger, contact emergency services first.
      </aside>
      {arrived && (
        <div className="live-flash big" role="status" aria-live="assertive">
          🔔 {arrived}
        </div>
      )}

      {mine.loading && !mine.data && <Loading />}
      <ErrorState error={mine.error} onRetry={mine.reload} />
      {mine.data && !active.length && <Empty title="No active tasks.">New assignments appear here automatically.</Empty>}
      <div className="list">
        {active.map((t) => (
          <TaskCard key={t.id} task={t} onChanged={refresh} />
        ))}
      </div>

      <section>
        <h2>Open tasks you can accept</h2>
        <ErrorState error={open.error} onRetry={open.reload} />
        {open.data && !open.data.items.length && <Empty title="No open tasks right now." />}
        <div className="list">
          {open.data?.items.map((t) => (
            <OpenTaskCard key={t.id} task={t} onChanged={refresh} />
          ))}
        </div>
      </section>

      {done.length > 0 && (
        <section>
          <button type="button" className="link-btn" aria-expanded={showDone} onClick={() => setShowDone((s) => !s)}>
            {showDone ? 'Hide' : 'Show'} completed and cancelled tasks ({done.length})
          </button>
          {showDone && (
            <ul className="list">
              {done.map((t) => (
                <li key={t.id} className="card compact">
                  <div className="row between wrap">
                    <strong>{t.report?.title}</strong>
                    <StatusBadge status={t.status} kind="task" />
                  </div>
                  <div className="muted small">{dateTime(t.completedAt ?? t.updatedAt)}</div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}

function TaskCard({ task, onChanged }) {
  const [note, setNote] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const r = task.report;

  const act = async (fn) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      setNote('');
      onChanged();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };
  const next = RESPONDER_NEXT[task.status] ?? [];

  return (
    <article className={`card task-card status-${task.status.toLowerCase()}`}>
      <div className="row between wrap">
        <StatusBadge status={task.status} kind="task" long />
        <span className="refcode small">{r?.referenceCode}</span>
      </div>
      <h3>{r?.title}</h3>
      <div className="row wrap">
        {r && <CategoryTag category={r.category} />}
        {r && <UrgencyBadge urgency={r.urgency} />}
        {r && <TrustLabel report={r} />}
      </div>
      {r?.description && <p>{r.description}</p>}
      <dl className="meta">
        <div>
          <dt>Location</dt>
          <dd>
            {r?.locationLabel || 'See map'}{' '}
            {r?.location && (
              <span className="muted small">
                ({r.location.coordinates[1].toFixed(4)}, {r.location.coordinates[0].toFixed(4)})
              </span>
            )}
          </dd>
        </div>
        {r?.peopleAffected != null && (
          <div>
            <dt>People</dt>
            <dd>{r.peopleAffected}</dd>
          </div>
        )}
        <div>
          <dt>Contact</dt>
          <dd>
            {r?.contact?.phone || r?.contact?.name ? (
              <>
                {r.contact.name} {r.contact.phone && <a href={`tel:${r.contact.phone}`}>{r.contact.phone}</a>}
              </>
            ) : (
              <span className="muted">{task.status === 'ASSIGNED' ? 'Shown after you accept, if the reporter allowed it' : 'Not shared — coordinate via your coordinator'}</span>
            )}
          </dd>
        </div>
        <div>
          <dt>Assigned by</dt>
          <dd>
            {task.assignedBy?.name} · {timeAgo(task.createdAt)}
          </dd>
        </div>
      </dl>
      {r?.location && <MapView items={[{ ...r, id: r.id }]} height={180} />}

      {task.notes?.length > 0 && (
        <details>
          <summary>Updates ({task.notes.length})</summary>
          <ol className="timeline">
            {task.notes.map((n, i) => (
              <li key={i}>
                <span className="muted small">{dateTime(n.createdAt)}</span> {n.status && <StatusBadge status={n.status} kind="task" />}
                {n.text && <div>{n.text}</div>}
                <div className="muted small">{n.author?.name}</div>
              </li>
            ))}
          </ol>
        </details>
      )}

      <ErrorState error={error} />
      {task.status === 'ASSIGNED' ? (
        <button type="button" className="btn btn-large btn-block" disabled={busy} onClick={() => act(() => api.post(`/tasks/${task.id}/accept`))}>
          👍 Accept task
        </button>
      ) : (
        <div className="subform">
          <label>
            Update note {task.status !== 'BLOCKED' && next.includes('BLOCKED') ? '(required if blocked)' : '(optional)'}
            <textarea rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What happened? What is needed?" />
          </label>
          <div className="row wrap">
            {next.map((s) => (
              <button
                key={s}
                type="button"
                className={`btn ${s === 'BLOCKED' ? 'btn-danger' : ''} ${s === 'RESOLVED' ? 'btn-success' : ''}`}
                disabled={busy || (s === 'BLOCKED' && !note.trim())}
                onClick={() => act(() => api.patch(`/tasks/${task.id}/status`, { status: s, ...(note.trim() ? { note: note.trim() } : {}) }))}
              >
                {NEXT_LABEL[s] ?? TASK_STATUS[s].label}
              </button>
            ))}
            <button type="button" className="btn btn-ghost" disabled={busy || !note.trim()} onClick={() => act(() => api.post(`/tasks/${task.id}/notes`, { text: note.trim() }))}>
              Add note only
            </button>
          </div>
        </div>
      )}
    </article>
  );
}

function OpenTaskCard({ task, onChanged }) {
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const r = task.report;
  return (
    <article className="card compact">
      <div className="row between wrap">
        <strong>{r?.title}</strong>
        <UrgencyBadge urgency={r?.urgency} />
      </div>
      <div className="row wrap">
        <CategoryTag category={r?.category} />
        <span className="muted small">Approximate area shown until accepted · posted {timeAgo(task.createdAt)}</span>
      </div>
      <ErrorState error={error} />
      <button
        type="button"
        className="btn"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          try {
            await api.post(`/tasks/${task.id}/accept`);
            onChanged();
          } catch (err) {
            setError(err);
            onChanged();
          } finally {
            setBusy(false);
          }
        }}
      >
        Accept this task
      </button>
    </article>
  );
}
