import { createBrowserRouter } from 'react-router'
import { DataIssuesPage } from '../features/admin/DataIssuesPage'
import { OutboxPage } from '../features/admin/OutboxPage'
import { RolesPage } from '../features/admin/RolesPage'
import { UsersPage } from '../features/admin/UsersPage'
import { ClassicTablePage } from '../features/classic/ClassicTablePage'
import { DashboardPage } from '../features/dashboard/DashboardPage'
import { SeriesDetailPage } from '../features/detail/SeriesDetailPage'
import { ImportPage } from '../features/intake/ImportPage'
import { KanbanPage } from '../features/kanban/KanbanPage'
import { OverviewPage } from '../features/series/OverviewPage'
import { NotFoundPage, PreferredView, RequirePermission } from './HomePage'
import { Layout } from './Layout'
import { LoginPage } from './LoginPage'
import { P } from './permissions'

const guard = (permission: string, element: React.ReactNode) => <RequirePermission permission={permission}>{element}</RequirePermission>

export const router = createBrowserRouter([
  { path: '/login', element: <LoginPage /> },
  {
    element: <Layout />,
    children: [
      { index: true, element: guard(P.seriesRead, <PreferredView><OverviewPage /></PreferredView>) },
      { path: '/kanban', element: guard(P.seriesRead, <KanbanPage />) },
      { path: '/classic', element: guard(P.seriesRead, <ClassicTablePage />) },
      { path: '/series/:id', element: guard(P.seriesRead, <SeriesDetailPage />) },
      { path: '/import', element: guard(P.intakeRead, <ImportPage />) },
      { path: '/dashboard', element: guard(P.dashboardRead, <DashboardPage />) },
      { path: '/admin/users', element: guard(P.usersManage, <UsersPage />) },
      { path: '/admin/roles', element: guard(P.rolesManage, <RolesPage />) },
      { path: '/admin/data-issues', element: guard(P.dataIssuesManage, <DataIssuesPage />) },
      { path: '/admin/outbox', element: guard(P.outboxRead, <OutboxPage />) },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
])
