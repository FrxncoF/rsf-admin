import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, UNAUTHORIZED_EVENT } from '@/lib/api';

export const ROLES = Object.freeze({
  ADMIN: 'ADMIN',
  DIRECCION_TECNICA: 'DIRECCION_TECNICA',
  ENCARGADA: 'ENCARGADA',
  CUIDADORA: 'CUIDADORA',
  SOPORTE: 'SOPORTE',
});

/**
 * SOPORTE puede todo lo que puede un ADMIN.
 * ENCARGADA puede todo lo que puede una CUIDADORA (y además Reportes Diarios).
 * DIRECCION_TECNICA puede todo lo que puede una ENCARGADA (y además el Informe de Dirección Técnica).
 */
export const hasRole = (user, roles) =>
  Boolean(user) &&
  (roles.includes(user.role) ||
    (user.role === ROLES.SOPORTE && roles.includes(ROLES.ADMIN)) ||
    (user.role === ROLES.ENCARGADA && roles.includes(ROLES.CUIDADORA)) ||
    (user.role === ROLES.DIRECCION_TECNICA && (roles.includes(ROLES.ENCARGADA) || roles.includes(ROLES.CUIDADORA))));

const AuthContext = createContext(null);
const PING_MS = 60_000;

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [status, setStatus] = useState('loading'); // loading | ready

  useEffect(() => {
    api
      .get('/auth/me')
      .then(({ user }) => setUser(user))
      .catch(() => setUser(null))
      .finally(() => setStatus('ready'));

    const onUnauthorized = () => setUser(null);
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
  }, []);

  // "Sigo conectado": cada minuto mientras la app está en pantalla (Soporte → Estado → Conectados)
  const loggedIn = Boolean(user);
  useEffect(() => {
    if (!loggedIn) return;
    const ping = () => document.visibilityState === 'visible' && api.post('/auth/ping').catch(() => {});
    const id = setInterval(ping, PING_MS);
    document.addEventListener('visibilitychange', ping);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', ping);
    };
  }, [loggedIn]);

  const login = useCallback(async (email, password) => {
    const { user } = await api.post('/auth/login', { email, password });
    setUser(user);
    return user;
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.post('/auth/logout');
    } finally {
      setUser(null);
    }
  }, []);

  const updateProfile = useCallback(async (changes) => {
    const { user } = await api.patch('/auth/me', changes);
    setUser(user);
    return user;
  }, []);

  const value = useMemo(
    () => ({
      user,
      status,
      login,
      logout,
      updateProfile,
      isAdmin: hasRole(user, [ROLES.ADMIN]),
      isSupport: user?.role === ROLES.SOPORTE,
    }),
    [user, status, login, logout, updateProfile],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth debe usarse dentro de <AuthProvider>');
  return ctx;
}
