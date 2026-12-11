import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../app/AuthContext.jsx';
import { Loading } from '../../components/ui.jsx';

export default function RequireRole({ roles, children }) {
  const { user, ready } = useAuth();
  const location = useLocation();
  if (!ready) return <Loading />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (roles && !roles.includes(user.role)) {
    return (
      <div className="page narrow">
        <h1>Not available for your role</h1>
        <p>This page is for {roles.join(', ').toLowerCase()} accounts. The server enforces the same rule.</p>
      </div>
    );
  }
  return children;
}
