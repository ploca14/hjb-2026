import { P } from './permissions'

export type MenuItem = { to: string; label: string; permission?: string }

/** Side menu; an item shows only when the user has its permission. */
export const menu: MenuItem[] = [
  { to: '/', label: 'Přehled sérií', permission: P.seriesRead },
  { to: '/kanban', label: 'Kanban', permission: P.seriesRead },
  { to: '/classic', label: 'Klasická tabulka', permission: P.seriesRead },
  { to: '/import', label: 'Import z CT', permission: P.intakeRead },
  { to: '/dashboard', label: 'Provoz LU1–LU5', permission: P.dashboardRead },
  { to: '/admin/users', label: 'Uživatelé', permission: P.usersManage },
  { to: '/admin/roles', label: 'Role a oprávnění', permission: P.rolesManage },
  { to: '/admin/data-issues', label: 'Datové chyby', permission: P.dataIssuesManage },
  { to: '/admin/outbox', label: 'Odchozí zprávy', permission: P.outboxRead },
]
