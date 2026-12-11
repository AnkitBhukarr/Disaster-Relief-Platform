import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { homePathFor, useAuth } from '../../app/AuthContext.jsx';
import { ErrorState, Field } from '../../components/ui.jsx';

const DEMO = [
  ['coordinator@demo.local', 'Coordinator'],
  ['responder1@demo.local', 'Responder (Asha)'],
  ['responder2@demo.local', 'Responder (Ravi)'],
  ['ngo@demo.local', 'NGO'],
  ['reporter@demo.local', 'Reporter'],
  ['admin@demo.local', 'Admin'],
];
const SHOW_DEMO = import.meta.env.VITE_SHOW_DEMO_ACCOUNTS !== 'false';

export default function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [form, setForm] = useState({ email: '', password: '' });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const user = await login(form.email, form.password);
      navigate(location.state?.from || homePathFor(user.role), { replace: true });
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page narrow">
      <h1>Sign in</h1>
      <p className="muted">Coordinators, responders, NGOs and admins sign in here. You do not need an account to report an incident.</p>
      <form onSubmit={submit} className="card form" noValidate>
        <Field label="Email" id="email">
          <input id="email" type="email" autoComplete="username" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        </Field>
        <Field label="Password" id="password">
          <input id="password" type="password" autoComplete="current-password" required value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
        </Field>
        <ErrorState error={error} />
        <button className="btn btn-block" disabled={busy}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
      {SHOW_DEMO && (
        <div className="card demo-accounts">
          <strong>Demo accounts (local development only)</strong>
          <p className="small muted">Password for all: Demo@1234</p>
          <div className="chip-row">
            {DEMO.map(([email, label]) => (
              <button key={email} type="button" className="chip" onClick={() => setForm({ email, password: 'Demo@1234' })}>
                {label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
