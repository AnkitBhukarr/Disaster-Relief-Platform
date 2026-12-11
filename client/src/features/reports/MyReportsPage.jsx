import { Link } from 'react-router-dom';
import { CategoryTag, Empty, ErrorState, Loading, StatusBadge, TrustLabel, UrgencyBadge } from '../../components/ui.jsx';
import { api } from '../../lib/api.js';
import { dateTime, timeAgo } from '../../lib/format.js';
import { useApi, useSocketEvent } from '../../lib/hooks.js';

export default function MyReportsPage() {
  const { data, loading, error, reload } = useApi((signal) => api.get('/reports?scope=mine&limit=50', { signal }), []);
  useSocketEvent('report:updated', () => reload({ quiet: true }));

  return (
    <div className="page">
      <div className="row between wrap">
        <h1>My reports</h1>
        <Link to="/report" className="btn">
          + New report
        </Link>
      </div>
      {loading && !data && <Loading />}
      <ErrorState error={error} onRetry={reload} />
      {data && !data.items.length && <Empty title="You have not submitted any reports yet." />}
      <div className="list">
        {data?.items.map((r) => (
          <article key={r.id} className="card report-card">
            <div className="row between wrap">
              <span className="refcode small">{r.referenceCode}</span>
              <StatusBadge status={r.status} long />
            </div>
            <h3>{r.title}</h3>
            <div className="row wrap">
              <CategoryTag category={r.category} />
              <UrgencyBadge urgency={r.urgency} />
              <TrustLabel report={r} />
            </div>
            {r.reviewReason && <p className="note">Coordinator note: {r.reviewReason}</p>}
            {r.hasResponder && r.status === 'ASSIGNED' && <p>A responder has been assigned.</p>}
            <p className="muted small">
              Reported {dateTime(r.createdAt)} · Updated {timeAgo(r.updatedAt)}
            </p>
          </article>
        ))}
      </div>
    </div>
  );
}
