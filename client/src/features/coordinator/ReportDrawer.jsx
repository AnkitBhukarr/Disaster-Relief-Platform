import { useEffect, useState } from 'react';
import { CategoryTag, ErrorState, Loading, StatusBadge, TrustLabel, UrgencyBadge } from '../../components/ui.jsx';
import { api, assetUrl } from '../../lib/api.js';
import { ROLE_LABEL, TASK_STATUS } from '../../lib/constants.js';
import { dateTime, timeAgo, titleCase } from '../../lib/format.js';
import { useApi, useSocketEvent } from '../../lib/hooks.js';
import { getSocket } from '../../lib/socket.js';

const CRITERIA = [
  ['threatToLife', 'Immediate threat to life'],
  ['timeSensitive', 'Time sensitive'],
  ['vulnerablePeople', 'Vulnerable people involved (children, elderly, disabled, ill)'],
  ['resourceNeed', 'Needs supplies or equipment'],
];

const REVIEW_ACTIONS = {
  PENDING_REVIEW: ['VERIFIED', 'NEEDS_INFO', 'REJECTED', 'DUPLICATE'],
  NEEDS_INFO: ['VERIFIED', 'PENDING_REVIEW', 'REJECTED', 'DUPLICATE'],
  VERIFIED: ['NEEDS_INFO', 'DUPLICATE', 'REJECTED'],
  REJECTED: ['PENDING_REVIEW'],
  DUPLICATE: ['PENDING_REVIEW'],
};
const ACTION_LABEL = {
  VERIFIED: '✔ Verify',
  NEEDS_INFO: '❓ Needs info',
  REJECTED: '✖ Reject',
  DUPLICATE: '⧉ Mark duplicate',
  PENDING_REVIEW: '↺ Reopen for review',
};
const NEEDS_REASON = ['NEEDS_INFO', 'REJECTED', 'DUPLICATE'];

export default function ReportDrawer({ reportId, onClose, otherReports = [] }) {
  const detail = useApi((signal) => api.get(`/reports/${reportId}`, { signal }), [reportId]);
  const history = useApi((signal) => api.get(`/reports/${reportId}/history`, { signal }), [reportId]);
  const [actionError, setActionError] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const s = getSocket();
    s.emit('report:subscribe', { reportId });
    return () => s.emit('report:unsubscribe', { reportId });
  }, [reportId]);

  useSocketEvent(['report:updated', 'task:statusChanged', 'task:assigned'], (p) => {
    if (p?.reconnect || p?.id === reportId || p?.reportId === reportId) {
      detail.reload({ quiet: true });
      history.reload({ quiet: true });
    }
  });

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const run = async (fn) => {
    setBusy(true);
    setActionError(null);
    try {
      await fn();
      await Promise.all([detail.reload({ quiet: true }), history.reload({ quiet: true })]);
      return true;
    } catch (err) {
      setActionError(err);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const r = detail.data?.report;
  const task = detail.data?.activeTask;

  return (
    <aside className="drawer" role="dialog" aria-modal="false" aria-label="Report details">
      <div className="drawer-head">
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close details">
          ✕
        </button>
        {r && <span className="refcode">{r.referenceCode}</span>}
      </div>
      {detail.loading && !r && <Loading />}
      <ErrorState error={detail.error} onRetry={detail.reload} />
      {r && (
        <div className="drawer-body">
          <div className="row wrap">
            <StatusBadge status={r.status} long />
            <UrgencyBadge urgency={r.urgency} />
            <CategoryTag category={r.category} />
          </div>
          <h2>{r.title}</h2>
          <TrustLabel report={r} />
          {r.verifiedAt && <div className="muted small">Verified {dateTime(r.verifiedAt)}</div>}
          <p className="description">{r.description}</p>
          <dl className="meta">
            <div>
              <dt>Location</dt>
              <dd>
                {r.locationLabel || '—'}{' '}
                <span className="muted small">
                  ({r.location.coordinates[1].toFixed(4)}, {r.location.coordinates[0].toFixed(4)})
                </span>
              </dd>
            </div>
            <div>
              <dt>People affected</dt>
              <dd>{r.peopleAffected ?? 'Not stated'}</dd>
            </div>
            <div>
              <dt>Reported</dt>
              <dd>
                {dateTime(r.createdAt)} by {r.isAnonymous ? 'anonymous public reporter' : r.createdBy?.name}
              </dd>
            </div>
            <div>
              <dt>Last updated</dt>
              <dd>{timeAgo(r.updatedAt)}</dd>
            </div>
            <div>
              <dt>Contact</dt>
              <dd>
                {r.contact?.name || r.contact?.phone ? (
                  <>
                    {r.contact.name} {r.contact.phone && <a href={`tel:${r.contact.phone}`}>{r.contact.phone}</a>}
                    <div className="muted small">Visible to: {titleCase(r.contactVisibility)}</div>
                  </>
                ) : (
                  <span className="muted">Not shared</span>
                )}
              </dd>
            </div>
          </dl>
          {r.images?.length > 0 && (
            <div className="images">
              {r.images.map((src) => (
                <a key={src} href={assetUrl(src)} target="_blank" rel="noreferrer">
                  <img src={assetUrl(src)} alt="Photo attached to the report (unverified)" />
                </a>
              ))}
            </div>
          )}
          {r.reviewReason && <p className="note">Review note to reporter: {r.reviewReason}</p>}

          <ErrorState error={actionError} />

          <ReviewPanel report={r} busy={busy} run={run} otherReports={otherReports.filter((o) => o.id !== r.id)} />
          <PriorityPanel key={`${r.id}-${r.priorityScore}`} report={r} busy={busy} run={run} />
          {r.status === 'VERIFIED' && <AssignPanel report={r} busy={busy} run={run} />}
          {task && <TaskPanel task={task} busy={busy} run={run} />}
          <NotesPanel report={r} busy={busy} run={run} />

          <section className="panel">
            <h3>Activity history</h3>
            {history.loading && !history.data && <Loading />}
            <ol className="timeline">
              {history.data?.items.map((e) => (
                <li key={e.id}>
                  <span className="muted small">{dateTime(e.createdAt)}</span>
                  <div>{e.summary}</div>
                  <div className="muted small">
                    {e.actor.name} · {ROLE_LABEL[e.actor.role] ?? e.actor.role}
                  </div>
                </li>
              ))}
            </ol>
          </section>
        </div>
      )}
    </aside>
  );
}

function ReviewPanel({ report, busy, run, otherReports }) {
  const [pending, setPending] = useState(null);
  const [reason, setReason] = useState('');
  const [dupOf, setDupOf] = useState('');
  const actions = REVIEW_ACTIONS[report.status] ?? [];
  if (!actions.length) return null;

  const submit = async (status) => {
    const body = { status };
    if (NEEDS_REASON.includes(status)) body.reason = reason.trim();
    if (status === 'DUPLICATE') body.duplicateOf = dupOf;
    const ok = await run(() => api.patch(`/reports/${report.id}/review`, body));
    if (ok) {
      setPending(null);
      setReason('');
      setDupOf('');
    }
  };

  return (
    <section className="panel">
      <h3>Review</h3>
      <p className="hint">Check the location, description, timestamp and any photo before verifying. Verification is a human decision.</p>
      <div className="row wrap">
        {actions.map((s) => (
          <button
            key={s}
            type="button"
            className={`btn btn-small ${s === 'VERIFIED' ? '' : 'btn-secondary'}`}
            disabled={busy}
            onClick={() => (NEEDS_REASON.includes(s) ? setPending(s) : submit(s))}
          >
            {ACTION_LABEL[s]}
          </button>
        ))}
      </div>
      {pending && (
        <div className="subform">
          {pending === 'DUPLICATE' && (
            <label>
              Duplicate of
              <select value={dupOf} onChange={(e) => setDupOf(e.target.value)}>
                <option value="">Choose the original report…</option>
                {otherReports.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.referenceCode} — {o.title}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            Reason (shown to the reporter)
            <textarea rows={2} value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} />
          </label>
          <div className="row">
            <button type="button" className="btn btn-small" disabled={busy || !reason.trim() || (pending === 'DUPLICATE' && !dupOf)} onClick={() => submit(pending)}>
              Confirm: {ACTION_LABEL[pending]}
            </button>
            <button type="button" className="btn btn-small btn-ghost" onClick={() => setPending(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

function PriorityPanel({ report, busy, run }) {
  const initial = report.priorityCriteria ?? { threatToLife: false, peopleAtRisk: report.peopleAffected ?? 0, timeSensitive: false, vulnerablePeople: false, resourceNeed: false };
  const [c, setC] = useState(initial);
  const [open, setOpen] = useState(false);
  if (['REJECTED', 'DUPLICATE', 'RESOLVED'].includes(report.status)) return null;

  return (
    <section className="panel">
      <div className="row between">
        <h3>
          Priority {report.priorityScore != null ? <span className="score">{report.priorityScore}/100</span> : <span className="muted small">not set</span>}
        </h3>
        <button type="button" className="link-btn" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          {open ? 'Close' : 'Set criteria'}
        </button>
      </div>
      {report.priorityBreakdown && !open && (
        <p className="muted small">
          {Object.entries(report.priorityBreakdown)
            .filter(([, v]) => v > 0)
            .map(([k, v]) => `${titleCase(k.replace(/([A-Z])/g, '_$1'))} +${v}`)
            .join(' · ')}
        </p>
      )}
      {open && (
        <form
          className="subform"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await run(() => api.patch(`/reports/${report.id}/review`, { priorityCriteria: { ...c, peopleAtRisk: Number(c.peopleAtRisk) || 0 } }))) setOpen(false);
          }}
        >
          <p className="hint">Transparent criteria. The score supports, but never replaces, coordinator judgement.</p>
          {CRITERIA.map(([k, label]) => (
            <label key={k} className="check">
              <input type="checkbox" checked={!!c[k]} onChange={(e) => setC({ ...c, [k]: e.target.checked })} /> {label}
            </label>
          ))}
          <label>
            People at risk
            <input type="number" min={0} value={c.peopleAtRisk} onChange={(e) => setC({ ...c, peopleAtRisk: e.target.value })} />
          </label>
          <button className="btn btn-small" disabled={busy}>
            Save priority
          </button>
        </form>
      )}
    </section>
  );
}

function AssignPanel({ report, busy, run }) {
  const people = useApi((signal) => api.get('/users/assignable', { signal }), []);
  const [choice, setChoice] = useState('');
  const [note, setNote] = useState('');
  return (
    <section className="panel highlight">
      <h3>Assign</h3>
      {people.loading && <Loading />}
      <form
        className="subform"
        onSubmit={async (e) => {
          e.preventDefault();
          const body = choice === 'OPEN' ? { openToAll: true } : { responderId: choice };
          if (note.trim()) body.note = note.trim();
          if (await run(() => api.patch(`/reports/${report.id}/assign`, body))) {
            setChoice('');
            setNote('');
          }
        }}
      >
        <label>
          Responder or organisation
          <select value={choice} onChange={(e) => setChoice(e.target.value)} required>
            <option value="">Choose…</option>
            <option value="OPEN">Open to any available responder (first to accept)</option>
            {people.data?.items.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} — {ROLE_LABEL[p.role]}
                {p.organization ? ` (${p.organization.name})` : ''} · {p.activeTasks} active
              </option>
            ))}
          </select>
        </label>
        <label>
          Briefing note (optional)
          <textarea rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Safety info, what to bring, who to meet" />
        </label>
        <button className="btn" disabled={busy || !choice}>
          Assign task
        </button>
      </form>
    </section>
  );
}

function TaskPanel({ task, busy, run }) {
  const [note, setNote] = useState('');
  const canResolve = task.status === 'ON_SCENE';
  const set = (status) => run(() => api.patch(`/tasks/${task.id}/status`, { status, ...(note.trim() ? { note: note.trim() } : {}) })).then((ok) => ok && setNote(''));
  return (
    <section className="panel">
      <h3>Task</h3>
      <div className="row wrap">
        <StatusBadge status={task.status} kind="task" long />
        <span>{task.assignedTo ? `Assigned to ${task.assignedTo.name}` : 'Open — waiting for a responder to accept'}</span>
      </div>
      <div className="muted small">Updated {timeAgo(task.updatedAt)}</div>
      {!['RESOLVED', 'CANCELLED'].includes(task.status) && (
        <div className="subform">
          <label>
            Note (optional; required context for cancelling)
            <input value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} />
          </label>
          <div className="row wrap">
            {canResolve && (
              <button type="button" className="btn btn-small" disabled={busy} onClick={() => set('RESOLVED')}>
                ✅ Mark resolved
              </button>
            )}
            <button type="button" className="btn btn-small btn-danger" disabled={busy} onClick={() => set('CANCELLED')}>
              Cancel task (report returns to verified)
            </button>
          </div>
          {!canResolve && <p className="hint">Can be marked resolved once the responder is {TASK_STATUS.ON_SCENE.label.toLowerCase()}.</p>}
        </div>
      )}
    </section>
  );
}

function NotesPanel({ report, busy, run }) {
  const [text, setText] = useState('');
  return (
    <section className="panel">
      <h3>Internal notes</h3>
      <p className="hint">Visible to coordinators and admins only.</p>
      <ul className="notes">
        {report.internalNotes.map((n, i) => (
          <li key={i}>
            <div>{n.text}</div>
            <div className="muted small">
              {n.author?.name} · {timeAgo(n.createdAt)}
            </div>
          </li>
        ))}
      </ul>
      <form
        className="row"
        onSubmit={async (e) => {
          e.preventDefault();
          if (text.trim() && (await run(() => api.post(`/reports/${report.id}/notes`, { text: text.trim() })))) setText('');
        }}
      >
        <input aria-label="Add internal note" value={text} maxLength={1000} onChange={(e) => setText(e.target.value)} placeholder="Add a note…" />
        <button className="btn btn-small" disabled={busy || !text.trim()}>
          Add
        </button>
      </form>
    </section>
  );
}
