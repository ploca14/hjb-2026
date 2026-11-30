import type { LinkProps } from '@tanstack/react-router'
import { P } from './permissions'

export type MenuItem = {
  to: NonNullable<LinkProps['to']>
  label: string
  /** Label for a role (roleName), e.g. Moje úkoly are Moje konturace for a physician. */
  roleLabels?: Record<string, string>
  permission?: string
  group: string
}

/** Side menu; an item shows only when the user has its permission. */
export const menu: MenuItem[] = [
  { to: '/my/tasks', label: 'Moje úkoly', roleLabels: { Physician: 'Moje konturace' }, permission: P.stepComplete, group: 'Moje práce' },
  { to: '/my/patients', label: 'Moji pacienti', permission: P.stepComplete, group: 'Moje práce' },
  // Tabulka and Kanban are views of this one page (?v=), not menu items.
  { to: '/', label: 'Přehled sérií', permission: P.seriesRead, group: 'Série' },
  { to: '/archive', label: 'Archiv pacientů', permission: P.seriesRead, group: 'Série' },
  { to: '/import', label: 'Import', permission: P.intakeRead, group: 'Série' },
  { to: '/dashboard', label: 'Provoz LU1–LU5', permission: P.dashboardRead, group: 'Provoz' },
  { to: '/statistics', label: 'Statistiky', permission: P.seriesRead, group: 'Provoz' },
  { to: '/admin/users', label: 'Uživatelé', permission: P.usersManage, group: 'Správa' },
  { to: '/admin/roles', label: 'Role a oprávnění', permission: P.rolesManage, group: 'Správa' },
  { to: '/admin/lookups', label: 'Číselníky', permission: P.lookupsManage, group: 'Správa' },
  { to: '/admin/data-issues', label: 'Datové chyby', permission: P.dataIssuesManage, group: 'Správa' },
  { to: '/admin/deleted-series', label: 'Smazané série', permission: P.seriesDelete, group: 'Správa' },
  { to: '/admin/outbox', label: 'Odchozí zprávy', permission: P.outboxRead, group: 'Správa' },
]
