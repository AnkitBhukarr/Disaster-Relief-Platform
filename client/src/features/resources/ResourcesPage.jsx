import { useState } from 'react';
import { useAuth } from '../../app/AuthContext.jsx';
import LocationPicker from '../../components/LocationPicker.jsx';
import MapView from '../../components/MapView.jsx';
import { Empty, ErrorState, Field, Loading, UrgencyBadge } from '../../components/ui.jsx';
import { api } from '../../lib/api.js';
import { URGENCY } from '../../lib/constants.js';
import { timeAgo, titleCase, toPoint } from '../../lib/format.js';
import { useApi, useDebounced, useSocketEvent } from '../../lib/hooks.js';

const STATUS_ICON = { AVAILABLE: '●', LOW: '◐', DEPLETED: '○', UNAVAILABLE: '✖', OPEN: '○', PARTIALLY_FULFILLED: '◐', FULFILLED: '●', CANCELLED: '✖', RESERVED: '🔒', DISPATCHED: '🚚', RECEIVED: '✅' };
const Pill = ({ s }) => (
  <span className={`badge st-${s.toLowerCase()}`}>
    <span aria-hidden="true">{STATUS_ICON[s]}</span> {titleCase(s)}
  </span>
);

export default function ResourcesPage() {
  const { user } = useAuth();
  const [tab, setTab] = useState('stock');
  const resources = useApi((signal) => api.get('/resources?limit=50', { signal }), []);
  const requests = useApi((signal) => api.get('/resource-requests?limit=50', { signal }), []);
  const allocations = useApi((signal) => api.get('/allocations', { signal }), []);
  const orgs = useApi((signal) => api.get('/users/organizations', { signal }), []);

  const reloadAll = useDebounced(() => {
    resources.reload({ quiet: true });
    requests.reload({ quiet: true });
    allocations.reload({ quiet: true });
  }, 200);
  useSocketEvent(['resource:updated', 'demo:reset'], reloadAll);

  const isStaff = ['COORDINATOR', 'ADMIN'].includes(user.role);

  return (
    <div className="page wide">
      <h1>Relief resources</h1>
      <p className="muted">
        Stock levels are reported by organisations and show when they were last confirmed. They are not a guarantee that supplies are physically
        present.
      </p>
      <div className="tabs" role="tablist">
        {[
          ['stock', 'Stock'],
          ['requests', 'Supply requests'],
          ['allocations', 'Allocations'],
        ].map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'active' : ''} onClick={() => setTab(k)}>
            {l}
          </button>
        ))}
      </div>
      {tab === 'stock' && <Stock resources={resources} orgs={orgs.data?.items ?? []} isStaff={isStaff} onChange={reloadAll} />}
      {tab === 'requests' && <Requests requests={requests} resources={resources.data?.items ?? []} onChange={reloadAll} />}
      {tab === 'allocations' && <Allocations allocations={allocations} user={user} isStaff={isStaff} onChange={reloadAll} />}
    </div>
  );
}

function Stock({ resources, orgs, isStaff, onChange }) {
  const [adding, setAdding] = useState(false);
  const items = resources.data?.items ?? [];
  return (
    <>
      {resources.loading && !resources.data && <Loading />}
      <ErrorState error={resources.error} onRetry={resources.reload} />
      <div className="row between wrap">
        <span className="muted small">{items.length} listings</span>
        <button type="button" className="btn btn-small" onClick={() => setAdding((a) => !a)}>
          {adding ? 'Close' : '+ Add listing'}
        </button>
      </div>
      {adding && <AddResource orgs={orgs} isStaff={isStaff} onDone={() => { setAdding(false); onChange(); }} />}
      {resources.data && !items.length && <Empty title="No resources listed yet." />}
      {items.length > 0 && (
        <MapView
          height={260}
          label="Map of resource locations"
          items={items.map((r) => ({ ...r, kind: 'resource', title: r.itemName, popup: <span><strong>{r.itemName}</strong><br />{r.quantityAvailable} {r.unit} · {r.organization?.name}</span> }))}
        />
      )}
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Item</th>
              <th className="num">Available</th>
              <th>Status</th>
              <th>Organisation</th>
              <th>Location</th>
              <th>Stock confirmed</th>
              <th>Update</th>
            </tr>
          </thead>
          <tbody>
            {items.map((r) => (
              <ResourceRow key={r.id} r={r} onChange={onChange} />
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function ResourceRow({ r, onChange }) {
  const [qty, setQty] = useState(r.quantityAvailable);
  const [error, setError] = useState(null);
  const dirty = Number(qty) !== r.quantityAvailable;
  const save = async (body) => {
    setError(null);
    try {
      await api.patch(`/resources/${r.id}`, { ...body, expectedQuantity: r.quantityAvailable });
      onChange();
    } catch (e) {
      setError(e);
    }
  };
  return (
    <tr>
      <td>
        <strong>{r.itemName}</strong>
      </td>
      <td className="num">
        {r.quantityAvailable} {r.unit}
      </td>
      <td>
        <Pill s={r.status} />
      </td>
      <td>
        {r.organization?.name} {r.organization?.isVerified ? <span title="Organisation identity reviewed">✔</span> : <span className="muted small">(unreviewed org)</span>}
      </td>
      <td className="small">{r.locationLabel ?? 'Approximate area'}</td>
      <td className="small">{timeAgo(r.stockConfirmedAt)}</td>
      <td>
        {r.canManage ? (
          <div className="row nowrap">
            <input aria-label={`New quantity for ${r.itemName}`} type="number" min={0} className="qty" value={qty} onChange={(e) => setQty(e.target.value)} />
            <button type="button" className="btn btn-small" onClick={() => save({ quantityAvailable: Number(qty) })}>
              {dirty ? 'Save' : 'Confirm'}
            </button>
            {error && <span className="field-error small">{error.message}</span>}
          </div>
        ) : (
          <span className="muted small">—</span>
        )}
      </td>
    </tr>
  );
}

function AddResource({ orgs, isStaff, onDone }) {
  const [f, setF] = useState({ itemName: '', quantityAvailable: '', unit: '', locationLabel: '', organizationId: '', pin: null });
  const [error, setError] = useState(null);
  return (
    <form
      className="card form"
      onSubmit={async (e) => {
        e.preventDefault();
        setError(null);
        if (!f.pin) return setError({ message: 'Place the stock location on the map' });
        try {
          await api.post('/resources', {
            itemName: f.itemName.trim(),
            quantityAvailable: Number(f.quantityAvailable),
            unit: f.unit.trim(),
            location: toPoint(f.pin.lat, f.pin.lng),
            ...(f.locationLabel.trim() ? { locationLabel: f.locationLabel.trim() } : {}),
            ...(isStaff ? { organizationId: f.organizationId } : {}),
          });
          onDone();
        } catch (err) {
          setError(err);
        }
      }}
    >
      <h2>New resource listing</h2>
      <div className="row wrap">
        <Field label="Item" id="r-item">
          <input id="r-item" required value={f.itemName} onChange={(e) => setF({ ...f, itemName: e.target.value })} placeholder="Drinking water" />
        </Field>
        <Field label="Quantity" id="r-qty">
          <input id="r-qty" type="number" min={0} required value={f.quantityAvailable} onChange={(e) => setF({ ...f, quantityAvailable: e.target.value })} />
        </Field>
        <Field label="Unit" id="r-unit">
          <input id="r-unit" required value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value })} placeholder="litres, kits, pieces" />
        </Field>
        {isStaff && (
          <Field label="Organisation" id="r-org">
            <select id="r-org" required value={f.organizationId} onChange={(e) => setF({ ...f, organizationId: e.target.value })}>
              <option value="">Choose…</option>
              {orgs.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          </Field>
        )}
      </div>
      <Field label="Location label" id="r-loc">
        <input id="r-loc" value={f.locationLabel} onChange={(e) => setF({ ...f, locationLabel: e.target.value })} placeholder="Warehouse name" />
      </Field>
      <LocationPicker value={f.pin} onChange={(pin) => setF({ ...f, pin })} />
      <ErrorState error={error} />
      <button className="btn">Save listing</button>
    </form>
  );
}

function Requests({ requests, resources, onChange }) {
  const [adding, setAdding] = useState(false);
  const items = requests.data?.items ?? [];
  return (
    <>
      {requests.loading && !requests.data && <Loading />}
      <ErrorState error={requests.error} onRetry={requests.reload} />
      <div className="row between wrap">
        <span className="muted small">{items.length} requests</span>
        <button type="button" className="btn btn-small" onClick={() => setAdding((a) => !a)}>
          {adding ? 'Close' : '+ New supply request'}
        </button>
      </div>
      {adding && <AddRequest onDone={() => { setAdding(false); onChange(); }} />}
      {requests.data && !items.length && <Empty title="No supply requests." />}
      <div className="list">
        {items.map((r) => (
          <RequestCard key={r.id} r={r} resources={resources} onChange={onChange} />
        ))}
      </div>
    </>
  );
}

function RequestCard({ r, resources, onChange }) {
  const matches = resources.filter((x) => x.canManage && x.unit.toLowerCase() === r.unit.toLowerCase() && x.quantityAvailable > 0);
  const [resourceId, setResourceId] = useState('');
  const [qty, setQty] = useState('');
  const [error, setError] = useState(null);
  const active = ['OPEN', 'PARTIALLY_FULFILLED'].includes(r.status);
  return (
    <article className="card compact">
      <div className="row between wrap">
        <strong>
          {r.quantityNeeded} {r.unit} of {r.itemName}
        </strong>
        <span className="row">
          <UrgencyBadge urgency={r.urgency} />
          <Pill s={r.status} />
        </span>
      </div>
      <div className="small">
        To: {r.destinationLabel ?? 'see map'} · requested by {r.requestedBy?.name} {timeAgo(r.createdAt)}
      </div>
      <div className="progress" aria-label={`${r.quantityReceived} received, ${r.quantityAllocated} allocated of ${r.quantityNeeded}`}>
        <div className="progress-alloc" style={{ width: `${(r.quantityAllocated / r.quantityNeeded) * 100}%` }} />
        <div className="progress-recv" style={{ width: `${(r.quantityReceived / r.quantityNeeded) * 100}%` }} />
      </div>
      <div className="small muted">
        Allocated {r.quantityAllocated} · Received {r.quantityReceived} · Remaining to allocate {r.remaining}
      </div>
      {active && r.remaining > 0 && matches.length > 0 && (
        <form
          className="row wrap"
          onSubmit={async (e) => {
            e.preventDefault();
            setError(null);
            try {
              await api.post('/allocations', { resourceId, requestId: r.id, quantity: Number(qty) });
              setQty('');
              onChange();
            } catch (err) {
              setError(err);
            }
          }}
        >
          <select aria-label="Allocate from" required value={resourceId} onChange={(e) => setResourceId(e.target.value)}>
            <option value="">Allocate from…</option>
            {matches.map((m) => (
              <option key={m.id} value={m.id}>
                {m.itemName} — {m.quantityAvailable} {m.unit} ({m.organization?.name})
              </option>
            ))}
          </select>
          <input aria-label="Quantity to allocate" type="number" min={1} max={r.remaining} required className="qty" value={qty} onChange={(e) => setQty(e.target.value)} />
          <button className="btn btn-small">Reserve</button>
        </form>
      )}
      <ErrorState error={error} />
    </article>
  );
}

function AddRequest({ onDone }) {
  const [f, setF] = useState({ itemName: '', quantityNeeded: '', unit: '', urgency: 'MEDIUM', destinationLabel: '', pin: null });
  const [error, setError] = useState(null);
  return (
    <form
      className="card form"
      onSubmit={async (e) => {
        e.preventDefault();
        setError(null);
        if (!f.pin) return setError({ message: 'Place the delivery destination on the map' });
        try {
          await api.post('/resource-requests', {
            itemName: f.itemName.trim(),
            quantityNeeded: Number(f.quantityNeeded),
            unit: f.unit.trim(),
            urgency: f.urgency,
            destination: toPoint(f.pin.lat, f.pin.lng),
            ...(f.destinationLabel.trim() ? { destinationLabel: f.destinationLabel.trim() } : {}),
          });
          onDone();
        } catch (err) {
          setError(err);
        }
      }}
    >
      <h2>New supply request</h2>
      <div className="row wrap">
        <Field label="Item" id="q-item">
          <input id="q-item" required value={f.itemName} onChange={(e) => setF({ ...f, itemName: e.target.value })} />
        </Field>
        <Field label="Quantity" id="q-qty">
          <input id="q-qty" type="number" min={1} required value={f.quantityNeeded} onChange={(e) => setF({ ...f, quantityNeeded: e.target.value })} />
        </Field>
        <Field label="Unit" id="q-unit">
          <input id="q-unit" required value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value })} />
        </Field>
        <Field label="Urgency" id="q-urg">
          <select id="q-urg" value={f.urgency} onChange={(e) => setF({ ...f, urgency: e.target.value })}>
            {URGENCY.map((u) => (
              <option key={u.value} value={u.value}>
                {u.label}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Field label="Destination label" id="q-dest">
        <input id="q-dest" value={f.destinationLabel} onChange={(e) => setF({ ...f, destinationLabel: e.target.value })} />
      </Field>
      <LocationPicker value={f.pin} onChange={(pin) => setF({ ...f, pin })} />
      <ErrorState error={error} />
      <button className="btn">Create request</button>
    </form>
  );
}

function Allocations({ allocations, user, isStaff, onChange }) {
  const [error, setError] = useState(null);
  const items = allocations.data?.items ?? [];
  const move = async (id, status) => {
    setError(null);
    try {
      await api.patch(`/allocations/${id}/status`, { status });
      onChange();
    } catch (e) {
      setError(e);
    }
  };
  return (
    <>
      {allocations.loading && !allocations.data && <Loading />}
      <ErrorState error={error || allocations.error} />
      {allocations.data && !items.length && <Empty title="No allocations yet." />}
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Item</th>
              <th className="num">Qty</th>
              <th>Destination</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {items.map((a) => {
              const isRequester = a.request?.requestedBy === user.id;
              return (
                <tr key={a.id}>
                  <td>{a.resource?.itemName}</td>
                  <td className="num">
                    {a.quantity} {a.resource?.unit}
                  </td>
                  <td className="small">{a.request?.destinationLabel ?? '—'}</td>
                  <td>
                    <Pill s={a.status} />
                  </td>
                  <td>
                    <div className="row wrap">
                      {a.status === 'RESERVED' && (
                        <button type="button" className="btn btn-small" onClick={() => move(a.id, 'DISPATCHED')}>
                          🚚 Dispatched
                        </button>
                      )}
                      {a.status === 'DISPATCHED' && (isStaff || isRequester) && (
                        <button type="button" className="btn btn-small btn-success" onClick={() => move(a.id, 'RECEIVED')}>
                          ✅ Confirm received
                        </button>
                      )}
                      {['RESERVED', 'DISPATCHED'].includes(a.status) && (
                        <button type="button" className="btn btn-small btn-ghost" onClick={() => move(a.id, 'CANCELLED')}>
                          Cancel
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
