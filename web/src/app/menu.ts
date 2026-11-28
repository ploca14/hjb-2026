import type { LinkProps } from '@tanstack/react-router'
import { P } from './permissions'

export type MenuItem = { to: NonNullable<LinkProps['to']>; label: string; permission?: string; group: string }

/** Side menu; an item shows only when the user has its permission. */
export const menu: MenuItem[] = [
  { to: '/', label: 'Přehled sérií', permission: P.seriesRead, group: 'Série' },
  { to: '/kanban', label: 'Kanban', permission: P.seriesRead, group: 'Série' },
  { to: '/classic', label: 'Klasická tabulka', permission: P.seriesRead, group: 'Série' },
  { to: '/import', label: 'Import z CT', permission: P.intakeRead, group: 'Série' },
  { to: '/dashboard', label: 'Provoz LU1–LU5', permission: P.dashboardRead, group: 'Provoz' },
  { to: '/admin/users', label: 'Uživatelé', permission: P.usersManage, group: 'Správa' },
  { to: '/admin/roles', label: 'Role a oprávnění', permission: P.rolesManage, group: 'Správa' },
  { to: '/admin/data-issues', label: 'Datové chyby', permission: P.dataIssuesManage, group: 'Správa' },
  { to: '/admin/outbox', label: 'Odchozí zprávy', permission: P.outboxRead, group: 'Správa' },
]
