import { useState } from 'react';
import { useAuth } from '../../app/AuthContext.jsx';
import { ErrorState, Field, Loading } from '../../components/ui.jsx';
import { api, qs } from '../../lib/api.js';
import { ROLE_LABEL } from '../../lib/constants.js';
import { dateTime } from '../../lib/format.js';
import { useApi } from '../../lib/hooks.js';

const ROLES = Object.keys(ROLE_LABEL);

export default function AdminPage() {
  const { user: me } = useAuth();
  const [tab, setTab] = useState('users');
  return (
    <div className="page wide">
      <h1>Administration</h1>
      <div className="tabs" role="tablist">
        {['users', 'audit', 'system'].map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>
            {t === 'users' ? 'Users & roles' : t === 'audit' ? 'Audit log' : 'Demo & system'}
          </button>
        ))}
      </div>
      {tab === 'users' && <Users me={me} />}
      {tab === 'audit' && <Audit />}
      {tab === 'system' && <System />}
    </div>
  );
}

function Users({ me }) {
  const [q, setQ] = useState('');
  const users = useApi((signal) => api.get(`/users${qs({ q, limit: 50 })}`, { signal }), [q]);
  const orgs = useApi((signal) => api.get('/users/organizations', { signal }), []);
  const [error, setError] = useState(null);
  const [form, setForm] = useState({ name: '', email: '', password: '', role: 'RESPONDER', organizationId: '' });

  const update = async (id, body) => {
    setError(null);
    try {
      await api.patch(`/users/${id}`, body);
      users.reload({ quiet: true });
    } catch (e) {
      setError(e);
    }
  };

  return (
    <>
      <div className="row wrap">
        <label className="grow">
          Search users
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
      </div>
      <ErrorState error={error || users.error} />
      {users.loading && !users.data && <Loading />}
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Email</th>
              <th>Role</th>
              <th>Organisation</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {users.data?.items.map((u) => (
              <tr key={u.id}>
                <td>{u.name}</td>
                <td className="small">{u.email}</td>
                <td>
                  <select aria-label={`Role for ${u.name}`} value={u.role} disabled={u.id === me.id} onChange={(e) => update(u.id, { role: e.target.value })}>
                    {ROLES.map((r) => (
                      <option key={r} value={r}>
                        {ROLE_LABEL[r]}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <select aria-label={`Organisation for ${u.name}`} value={u.organizationId ?? ''} onChange={(e) => update(u.id, { organizationId: e.target.value || null })}>
                    <option value="">None</option>
                    {orgs.data?.items.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <button type="button" className={`btn btn-small ${u.isActive ? 'btn-ghost' : ''}`} disabled={u.id === me.id} onClick={() => update(u.id, { isActive: !u.isActive })}>
                    {u.isActive ? '● Active — deactivate' : '○ Inactive — activate'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <form
        className="card form"
        onSubmit={async (e) => {
          e.preventDefault();
          setError(null);
          try {
            await api.post('/users', { ...form, organizationId: form.organizationId || undefined });
            setForm({ name: '', email: '', password: '', role: 'RESPONDER', organizationId: '' });
            users.reload({ quiet: true });
          } catch (err) {
            setError(err);
          }
        }}
      >
        <h2>Add account</h2>
        <div className="row wrap">
          <Field label="Name" id="nu-name">
            <input id="nu-name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </Field>
          <Field label="Email" id="nu-email">
            <input id="nu-email" type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </Field>
          <Field label="Temporary password (min 8)" id="nu-pw">
            <input id="nu-pw" type="password" minLength={8} required value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
          </Field>
          <Field label="Role" id="nu-role">
            <select id="nu-role" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABEL[r]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Organisation" id="nu-org">
            <select id="nu-org" value={form.organizationId} onChange={(e) => setForm({ ...form, organizationId: e.target.value })}>
              <option value="">None</option>
              {orgs.data?.items.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <button className="btn">Create account</button>
      </form>
    </>
  );
}

function Audit() {
  const [page, setPage] = useState(1);
  const [entityType, setEntityType] = useState('');
  const { data, loading, error, reload } = useApi((signal) => api.get(`/audit${qs({ page, entityType, limit: 30 })}`, { signal }), [page, entityType]);
  return (
    <>
      <label>
        Entity
        <select value={entityType} onChange={(e) => { setEntityType(e.target.value); setPage(1); }}>
          <option value="">All</option>
          {['Report', 'Task', 'Resource', 'ResourceRequest', 'Allocation', 'User'].map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
      </label>
      <ErrorState error={error} onRetry={reload} />
      {loading && !data && <Loading />}
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>When</th>
              <th>Actor</th>
              <th>Action</th>
              <th>Summary</th>
            </tr>
          </thead>
          <tbody>
            {data?.items.map((e) => (
              <tr key={e.id}>
                <td className="small">{dateTime(e.createdAt)}</td>
                <td className="small">
                  {e.actor.name}
                  <br />
                  <span className="muted">{ROLE_LABEL[e.actor.role] ?? e.actor.role}</span>
                </td>
                <td className="small">{e.action}</td>
                <td>{e.summary}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {data && (
        <div className="row">
          <button type="button" className="btn btn-small btn-ghost" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
            ← Newer
          </button>
          <span className="small">
            Page {data.page} of {data.pages}
          </span>
          <button type="button" className="btn btn-small btn-ghost" disabled={page >= data.pages} onClick={() => setPage((p) => p + 1)}>
            Older →
          </button>
        </div>
      )}
    </>
  );
}

function System() {
  const sys = useApi((signal) => api.get('/admin/system', { signal }), []);
  const [msg, setMsg] = useState(null);
  const [error, setError] = useState(null);
  return (
    <div className="card">
      <h2>Demo reset</h2>
      <p>Wipes all data and restores the seeded demo accounts, reports and resources. Only enabled when the server sets ALLOW_DEMO_RESET=true.</p>
      <p className="small">
        Server: {sys.data?.nodeEnv ?? '…'} · Demo reset {sys.data?.demoResetEnabled ? 'enabled' : 'disabled'}
      </p>
      <ErrorState error={error} />
      {msg && <p role="status">{msg}</p>}
      <button
        type="button"
        className="btn btn-danger"
        disabled={!sys.data?.demoResetEnabled}
        onClick={async () => {
          if (!window.confirm('Reset all demo data? This cannot be undone.')) return;
          setError(null);
          try {
            const d = await api.post('/admin/reset-demo');
            setMsg(`Reset complete: ${d.reports} reports, ${d.tasks} tasks, ${d.resources} resources. Sign in again.`);
          } catch (e) {
            setError(e);
          }
        }}
      >
        Reset demo data
      </button>
    </div>
  );
}
