import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { query } from '../db/pool.js';
import { AppError } from '../utils/AppError.js';
import { findUserById, toPublicUser } from '../modules/users/users.service.js';
import { isTokenRevoked } from '../modules/auth/auth.service.js';

export const ROLES = Object.freeze({
  ADMIN: 'ADMIN',
  DIRECCION_TECNICA: 'DIRECCION_TECNICA',
  ENCARGADA: 'ENCARGADA',
  CUIDADORA: 'CUIDADORA',
  SOPORTE: 'SOPORTE',
});

/** Jerarquía de roles (mayor número = más arriba). */
const RANK = { CUIDADORA: 1, ENCARGADA: 2, DIRECCION_TECNICA: 3, ADMIN: 4, SOPORTE: 5 };
export const roleRank = (role) => RANK[role] ?? 0;

/**
 * Ve y gestiona como administración: ADMIN, SOPORTE y DIRECCION_TECNICA
 * (residentes, apoderados, mensualidades, RUT, usuarios de nivel más bajo…).
 */
export const hasAdminAccess = (user) => roleRank(user?.role) >= RANK.DIRECCION_TECNICA;

/** Solo la administración "de verdad" (ADMIN y SOPORTE): Panel de Control y correcciones finales. */
export const hasTopAdminAccess = (user) => roleRank(user?.role) >= RANK.ADMIN;

/**
 * Verifica el JWT de la cookie httpOnly (JavaScript no puede leerla) y carga el
 * usuario desde la BD, así una cuenta desactivada pierde el acceso de inmediato.
 * `tv` (token_version) permite cerrar todas las sesiones de un usuario;
 * `jti` revocado = sesión cerrada con "Salir".
 */
export async function verifyToken(req, _res, next) {
  const token = req.cookies?.[env.cookieName];
  if (!token) throw AppError.unauthorized();

  let payload;
  try {
    payload = jwt.verify(token, env.jwtSecret, { algorithms: ['HS256'] });
  } catch {
    throw AppError.unauthorized('Sesión inválida o expirada');
  }

  if (await isTokenRevoked(payload.jti)) throw AppError.unauthorized('Sesión cerrada. Ingresa nuevamente.');

  const user = await findUserById(payload.sub);
  if (!user || !user.is_active) throw AppError.unauthorized('Usuario no autorizado');
  if ((payload.tv ?? 0) !== user.token_version) throw AppError.unauthorized('Tu sesión fue cerrada. Ingresa nuevamente.');

  // Con clave temporal solo se permite usar /api/auth (ver perfil, cambiar clave, salir)
  if (user.must_change_password && !req.originalUrl.startsWith('/api/auth/')) {
    throw AppError.forbidden('Debes cambiar tu contraseña antes de continuar');
  }

  req.user = toPublicUser(user);
  touchPresence(user.id);
  next();
}

// ---------------------------------------------------------------------
// Presencia: "última vez visto" por usuario (Soporte → Estado)
// ---------------------------------------------------------------------
const PRESENCE_EVERY_MS = 60_000;
const lastTouch = new Map(); // userId → ms de la última escritura (evita escribir en cada solicitud)

/** Sobrescribe la última actividad del usuario, como máximo una vez por minuto. No bloquea la respuesta. */
function touchPresence(userId) {
  const now = Date.now();
  if (now - (lastTouch.get(userId) ?? 0) < PRESENCE_EVERY_MS) return;
  lastTouch.set(userId, now);
  query(
    `INSERT INTO user_presence (user_id, last_seen_at) VALUES ($1, now())
     ON CONFLICT (user_id) DO UPDATE SET last_seen_at = now()`,
    [userId],
  ).catch(() => lastTouch.delete(userId));
}

/**
 * Uso: router.post('/', verifyToken, verifyRole(['ADMIN']), handler).
 * Donde se permite ADMIN también se permite SOPORTE y DIRECCION_TECNICA (salvo `strict`:
 * solo ADMIN y SOPORTE, ej. Panel de Control).
 * Donde se permite CUIDADORA también se permite ENCARGADA (cuidadora + Reportes Diarios).
 * Donde se permite ENCARGADA (o CUIDADORA) también DIRECCION_TECNICA.
 */
export function verifyRole(allowedRoles, { strict = false } = {}) {
  const allowed = [...allowedRoles];
  if (allowed.includes(ROLES.ADMIN)) allowed.push(ROLES.SOPORTE);
  if (allowed.includes(ROLES.ADMIN) && !strict) allowed.push(ROLES.DIRECCION_TECNICA);
  if (allowed.includes(ROLES.CUIDADORA)) allowed.push(ROLES.ENCARGADA);
  if (allowed.includes(ROLES.ENCARGADA)) allowed.push(ROLES.DIRECCION_TECNICA);
  return (req, _res, next) => {
    if (!req.user) throw AppError.unauthorized();
    if (!allowed.includes(req.user.role)) throw AppError.forbidden();
    next();
  };
}
