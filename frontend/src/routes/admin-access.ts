export const ADMIN_ROLES = {
  admin: ['ADMINISTRADOR'],
  adminSupervisor: ['ADMINISTRADOR', 'SUPERVISOR'],
  customers: ['ADMINISTRADOR', 'SUPERVISOR', 'CAJERO'],
  delivery: ['ADMINISTRADOR', 'SUPERVISOR', 'CAJERO', 'MOZO'],
  reservations: ['ADMINISTRADOR', 'SUPERVISOR', 'MOZO', 'CAJERO'],
  inventory: ['ADMINISTRADOR', 'SUPERVISOR'],
  kitchen: ['ADMINISTRADOR', 'SUPERVISOR', 'COCINA'],
  waiter: ['ADMINISTRADOR', 'SUPERVISOR', 'MOZO'],
  cashier: ['ADMINISTRADOR', 'SUPERVISOR', 'CAJERO'],
};
