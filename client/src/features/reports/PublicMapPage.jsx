import { useState } from 'react';
import MapView from '../../components/MapView.jsx';
import { CategoryTag, Empty, ErrorState, Loading, StatusBadge, UrgencyBadge } from '../../components/ui.jsx';
import { api } from '../../lib/api.js';
import { timeAgo } from '../../lib/format.js';
import { useApi, useDebounced, useSocketEvent } from '../../lib/hooks.js';

export default function PublicMapPage() {
  const [view, setView] = useState('map');
  const { data, loading, error, reload } = useApi((signal) => api.get('/reports?limit=50&status=VERIFIED,ASSIGNED,RESOLVED', { signal }), []);
  const refresh = useDebounced(() => reload({ quiet: true }));
  useSocketEvent(['report:updated', 'demo:reset'], refresh);
  const items = data?.items ?? [];

  return (
    <div className="page">
      <h1>Live map of verified reports</h1>
      <p className="muted">
        Only reports verified by a coordinator are shown. Locations are approximate (about 1 km) to protect privacy. The map shows where help was
        requested — it does not show safe routes or road conditions.
      </p>
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={view === 'map'} className={view === 'map' ? 'active' : ''} onClick={() => setView('map')}>
          🗺 Map
        </button>
        <button role="tab" aria-selected={view === 'list'} className={view === 'list' ? 'active' : ''} onClick={() => setView('list')}>
          ☰ List
        </button>
      </div>
      {loading && !data && <Loading />}
      <ErrorState error={error} onRetry={reload} />
      {view === 'map' ? (
        <MapView items={items} height={480} />
      ) : !items.length ? (
        <Empty title="No verified reports right now." />
      ) : (
        <ul className="list">
          {items.map((r) => (
            <li key={r.id} className="card report-card compact">
              <div className="row between wrap">
                <strong>{r.title}</strong>
                <StatusBadge status={r.status} />
              </div>
              <div className="row wrap">
                <CategoryTag category={r.category} />
                <UrgencyBadge urgency={r.urgency} />
                <span className="muted small">Verified {timeAgo(r.verifiedAt)}</span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
