import { REPORT_STATUS, TASK_STATUS, URGENCY, categoryOf } from '../lib/constants.js';

export function StatusBadge({ status, kind = 'report', long = false }) {
  const meta = (kind === 'task' ? TASK_STATUS : REPORT_STATUS)[status] ?? { label: status, short: status, icon: '•', tone: 'muted' };
  return (
    <span className={`badge tone-${meta.tone}`}>
      <span aria-hidden="true">{meta.icon}</span> {long ? meta.label : meta.short}
    </span>
  );
}

export function UrgencyBadge({ urgency }) {
  const label = URGENCY.find((u) => u.value === urgency)?.label ?? urgency;
  const bars = { LOW: '▂', MEDIUM: '▂▄', HIGH: '▂▄▆', CRITICAL: '▂▄▆█' }[urgency] ?? '';
  return (
    <span className={`badge urgency-${urgency?.toLowerCase()}`}>
      <span aria-hidden="true" className="bars">{bars}</span> {label}
    </span>
  );
}

export function CategoryTag({ category }) {
  const c = categoryOf(category);
  return (
    <span className="tag">
      <span aria-hidden="true">{c.icon}</span> {c.label}
    </span>
  );
}

// Trust label: always text + icon, never colour alone.
export function TrustLabel({ report }) {
  if (report.isVerified) {
    return (
      <span className="trust trust-verified" title={report.verifiedAt ? `Verified ${new Date(report.verifiedAt).toLocaleString()}` : undefined}>
        ✔ Verified{report.verifiedBy?.name ? ` by ${report.verifiedBy.name}` : ' by a coordinator'}
      </span>
    );
  }
  return <span className="trust trust-unverified">⚠ UNVERIFIED — not yet reviewed</span>;
}

export function Loading({ label = 'Loading…' }) {
  return (
    <div className="state state-loading" role="status" aria-live="polite">
      <span className="spinner" aria-hidden="true" /> {label}
    </div>
  );
}

export function Empty({ title = 'Nothing here yet', children }) {
  return (
    <div className="state state-empty">
      <strong>{title}</strong>
      {children && <div>{children}</div>}
    </div>
  );
}

export function ErrorState({ error, onRetry }) {
  if (!error) return null;
  return (
    <div className="state state-error" role="alert">
      <strong>⚠ {error.message || 'Something went wrong'}</strong>
      {error.details?.length > 0 && (
        <ul>
          {error.details.map((d) => (
            <li key={d.path + d.message}>{d.message}</li>
          ))}
        </ul>
      )}
      {onRetry && (
        <button type="button" className="btn btn-small" onClick={() => onRetry()}>
          Try again
        </button>
      )}
    </div>
  );
}

export function Kpi({ label, value, hint, icon }) {
  return (
    <div className="kpi">
      <div className="kpi-label">
        {icon && <span aria-hidden="true">{icon} </span>}
        {label}
      </div>
      <div className="kpi-value">{value ?? '—'}</div>
      {hint && <div className="kpi-hint">{hint}</div>}
    </div>
  );
}

export function Field({ label, hint, error, children, id }) {
  return (
    <div className={`field ${error ? 'has-error' : ''}`}>
      <label htmlFor={id}>{label}</label>
      {children}
      {hint && <div className="hint">{hint}</div>}
      {error && <div className="field-error">{error}</div>}
    </div>
  );
}
