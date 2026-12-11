import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../app/AuthContext.jsx';
import { ROLE_LABEL } from '../lib/constants.js';
import { useOnline } from '../lib/hooks.js';
import NotificationsMenu from './NotificationsMenu.jsx';

const NAV = [
  { to: '/report', label: 'Report', roles: null },
  { to: '/map', label: 'Live map', roles: null },
  { to: '/status', label: 'Check status', roles: null },
  { to: '/my-reports', label: 'My reports', roles: ['REPORTER', 'RESPONDER', 'NGO'] },
  { to: '/coordinator', label: 'Operations', roles: ['COORDINATOR', 'ADMIN'] },
  { to: '/responder', label: 'My tasks', roles: ['RESPONDER', 'NGO', 'COORDINATOR'] },
  { to: '/resources', label: 'Resources', roles: ['NGO', 'COORDINATOR', 'ADMIN'] },
  { to: '/dashboard', label: 'Dashboard', roles: ['COORDINATOR', 'ADMIN'] },
  { to: '/admin', label: 'Admin', roles: ['ADMIN'] },
];

export default function Layout() {
  const { user, logout } = useAuth();
  const online = useOnline();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const { pathname } = useLocation();
  // Start each page at the top (e.g. after submitting a long form on a phone).
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  const links = NAV.filter((n) => !n.roles || (user && n.roles.includes(user.role)));

  return (
    <div className="app">
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <header className="topbar">
        <Link to="/" className="brand" aria-label="ReliefLink home">
          <span className="logo" aria-hidden="true">✚</span> ReliefLink
        </Link>
        <button type="button" className="icon-btn menu-toggle" aria-expanded={menuOpen} aria-controls="main-nav" onClick={() => setMenuOpen((o) => !o)}>
          ☰ <span className="sr-only">Menu</span>
        </button>
        <nav id="main-nav" className={`nav ${menuOpen ? 'open' : ''}`} aria-label="Main">
          {links.map((l) => (
            <NavLink key={l.to} to={l.to} onClick={() => setMenuOpen(false)}>
              {l.label}
            </NavLink>
          ))}
        </nav>
        <div className="userbox">
          {user ? (
            <>
              <NotificationsMenu />
              <span className="who">
                <span className="who-name">{user.name}</span>
                <span className="who-role">{ROLE_LABEL[user.role]}</span>
              </span>
              <button
                type="button"
                className="btn btn-small btn-ghost"
                onClick={async () => {
                  await logout();
                  navigate('/');
                }}
              >
                Sign out
              </button>
            </>
          ) : (
            <Link to="/login" className="btn btn-small">
              Sign in
            </Link>
          )}
        </div>
      </header>
      {!online && (
        <div className="offline-banner" role="alert">
          You are offline. Anything you type is kept on this page; submit again when your connection returns.
        </div>
      )}
      <main id="main" tabIndex={-1}>
        <Outlet />
      </main>
      <footer className="footer">
        <span>ReliefLink is a community coordination prototype, not an emergency service.</span>
        <span>Map data © OpenStreetMap contributors. Maps show reported locations, not safe routes.</span>
      </footer>
    </div>
  );
}
