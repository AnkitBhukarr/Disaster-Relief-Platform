import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api } from '../lib/api.js';
import { resetSocket } from '../lib/socket.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    api
      .get('/auth/session')
      .then((d) => setUser(d.user))
      .catch(() => setUser(null))
      .finally(() => {
        setReady(true);
        resetSocket();
      });
  }, []);

  const login = useCallback(async (email, password) => {
    const d = await api.post('/auth/login', { email, password });
    setUser(d.user);
    resetSocket();
    return d.user;
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.post('/auth/logout');
    } finally {
      setUser(null);
      resetSocket();
    }
  }, []);

  const value = useMemo(() => ({ user, ready, login, logout, hasRole: (...roles) => !!user && roles.includes(user.role) }), [user, ready, login, logout]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);

export function homePathFor(role) {
  switch (role) {
    case 'COORDINATOR':
      return '/coordinator';
    case 'ADMIN':
      return '/dashboard';
    case 'RESPONDER':
      return '/responder';
    case 'NGO':
      return '/resources';
    default:
      return '/my-reports';
  }
}
