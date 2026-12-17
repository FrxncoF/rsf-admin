import { ClipboardList, Contact, DoorOpen, FileText, Gauge, LifeBuoy, Pill, UserCog, Users } from 'lucide-react';
import { hasRole, ROLES } from '@/features/auth/AuthContext';

// Ítems del sidebar. Agregar aquí los módulos de próximas fases.
export const NAV_ITEMS = [
  { to: '/residentes', label: 'Residentes', icon: Users, roles: [ROLES.ADMIN, ROLES.CUIDADORA] },
  { to: '/medicacion', label: 'Medicación', icon: Pill, roles: [ROLES.ADMIN, ROLES.CUIDADORA] },
  { to: '/pastillero', label: 'Pastillero', icon: ClipboardList, roles: [ROLES.ADMIN, ROLES.CUIDADORA] },
  // Cuidadoras: solo el reporte del turno noche (ENCARGADA entra por CUIDADORA y ve todas las áreas)
  { to: '/reportes', label: 'Reportes Diarios', icon: FileText, roles: [ROLES.ADMIN, ROLES.CUIDADORA] },
  // Resúmenes (Dirección Técnica, etc.): solo ADMIN y SOPORTE (no Dirección Técnica)
  { to: '/panel', label: 'Panel de Control', icon: Gauge, roles: [ROLES.ADMIN], strict: true },
  { to: '/apoderados', label: 'Apoderados', icon: Contact, roles: [ROLES.ADMIN] },
  { to: '/visitas', label: 'Visitas', icon: DoorOpen, roles: [ROLES.ADMIN, ROLES.CUIDADORA] },
  { to: '/usuarios', label: 'Usuarios', icon: UserCog, roles: [ROLES.ADMIN] },
  { to: '/soporte', label: 'Soporte', icon: LifeBuoy, roles: [ROLES.SOPORTE] },
];

// `strict`: solo ADMIN y SOPORTE (Dirección Técnica no lo ve)
export const navItemsFor = (role) => NAV_ITEMS.filter((item) => hasRole({ role }, item.roles, { strict: item.strict }));

export const ROLE_LABELS = {
  [ROLES.ADMIN]: 'Administradora',
  [ROLES.DIRECCION_TECNICA]: 'Dirección Técnica',
  [ROLES.ENCARGADA]: 'Encargada',
  [ROLES.CUIDADORA]: 'Cuidadora',
  [ROLES.SOPORTE]: 'Soporte',
};
