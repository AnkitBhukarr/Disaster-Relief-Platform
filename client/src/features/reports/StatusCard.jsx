import { useEffect } from 'react';
import { CategoryTag, ErrorState, Loading, StatusBadge, TrustLabel } from '../../components/ui.jsx';
import { api } from '../../lib/api.js';
import { TASK_STATUS } from '../../lib/constants.js';
import { dateTime, timeAgo } from '../../lib/format.js';
import { useApi, useSocketEvent } from '../../lib/hooks.js';
import { getSocket } from '../../lib/socket.js';

const NEXT_STEPS = {
  PENDING_REVIEW: 'A coordinator will review your report. It stays marked unverified until then. This page updates automatically.',
  NEEDS_INFO: 'A coordinator needs more information. If you can, submit a new report with the extra details and mention this reference code.',
  VERIFIED: 'Your report has been verified and is waiting to be assigned to a volunteer or organisation.',
  ASSIGNED: 'Your report has been assigned to a responder. Response is not guaranteed — if anyone is in immediate danger, contact emergency services.',
  RESOLVED: 'This report has been marked resolved. If help is still needed, please submit a new report.',
  REJECTED: 'This report was not accepted. See the reason below. You can submit a new report if the situation has changed.',
  DUPLICATE: 'This matches another report that is already being handled.',
};

export default function StatusCard({ code }) {
  const { data, loading, error, reload } = useApi((signal) => api.get(`/reports/lookup/${encodeURIComponent(code)}`, { signal }), [code]);

  useEffect(() => {
    const socket = getSocket();
    const watch = () => socket.emit('report:watch', { referenceCode: code });
    watch();
    socket.on('connect', watch);
    return () => socket.off('connect', watch);
  }, [code]);
  useSocketEvent('report:updated', (p) => {
    if (p?.reconnect || p?.referenceCode === code) reload({ quiet: true });
  });

  if (loading && !data) return <Loading label="Looking up your report…" />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  const r = data.report;
  return (
    <div className="card status-card" aria-live="polite">
      <div className="row between wrap">
        <div>
          <div className="muted small">Reference code</div>
          <div className="refcode">{r.referenceCode}</div>
        </div>
        <StatusBadge status={r.status} long />
      </div>
      <h2>{r.title}</h2>
      <div className="row wrap">
        <CategoryTag category={r.category} />
        <TrustLabel report={r} />
      </div>
      {r.taskStatus && (
        <p>
          <strong>Response progress:</strong> {TASK_STATUS[r.taskStatus]?.label ?? r.taskStatus}
        </p>
      )}
      {r.reviewReason && (
        <p className="note">
          <strong>Coordinator note:</strong> {r.reviewReason}
        </p>
      )}
      <p>{NEXT_STEPS[r.status]}</p>
      <dl className="meta">
        <div>
          <dt>Reported</dt>
          <dd>{dateTime(r.createdAt)}</dd>
        </div>
        <div>
          <dt>Last updated</dt>
          <dd>
            {dateTime(r.updatedAt)} ({timeAgo(r.updatedAt)})
          </dd>
        </div>
      </dl>
    </div>
  );
}
