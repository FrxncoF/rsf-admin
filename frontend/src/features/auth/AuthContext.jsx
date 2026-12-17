import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, UNAUTHORIZED_EVENT } from '@/lib/api';

export const ROLES = Object.freeze({
  ADMIN: 'ADMIN',
  DIRECCION_TECNICA: 'DIRECCION_TECNICA',
  ENCARGADA: 'ENCARGADA',
  CUIDADORA: 'CUIDADORA',
  SOPORTE: 'SOPORTE',
});

/** Jerarquía de roles (mayor número = más arriba). Igual que en backend/src/middlewares/auth.js */
const RANK = { CUIDADORA: 1, ENCARGADA: 2, DIRECCION_TECNICA: 3, ADMIN: 4, SOPORTE: 5 };
export const roleRank = (role) => RANK[role] ?? 0;

/** ¿Puede `me` crear o modificar cuentas con ese rol? Dirección Técnica: solo roles más bajos. */
export const canManageRole = (me, role) => roleRank(me?.role) >= RANK.ADMIN || roleRank(role) < roleRank(me?.role);

/**
 * SOPORTE puede todo lo que puede un ADMIN.
 * DIRECCION_TECNICA también (ve todo como administración), salvo lo marcado `strict`
 * (ej. Panel de Control), que es solo de ADMIN y SOPORTE.
 * ENCARGADA puede todo lo que puede una CUIDADORA (y además Reportes Diarios).
 */
export const hasRole = (user, roles, { strict = false } = {}) =>
  Boolean(user) &&
  (roles.includes(user.role) ||
    (user.role === ROLES.SOPORTE && roles.includes(ROLES.ADMIN)) ||
    (user.role === ROLES.DIRECCION_TECNICA && !strict && roles.includes(ROLES.ADMIN)) ||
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
      isAdmin: hasRole(user, [ROLES.ADMIN]), // incluye Dirección Técnica
      isTopAdmin: hasRole(user, [ROLES.ADMIN], { strict: true }), // solo ADMIN y SOPORTE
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
