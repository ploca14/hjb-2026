import { createBrowserRouter } from 'react-router'
import { HomePage, PlaceholderPage } from './HomePage'
import { Layout } from './Layout'
import { LoginPage } from './LoginPage'
import { menu } from './menu'

export const router = createBrowserRouter([
  { path: '/login', element: <LoginPage /> },
  {
    element: <Layout />,
    children: [
      { index: true, element: <HomePage /> },
      ...menu
        .filter((m) => m.to !== '/')
        .map((m) => ({ path: m.to, element: <PlaceholderPage title={m.label} /> })),
      { path: '*', element: <PlaceholderPage title="Stránka nenalezena" /> },
    ],
  },
])
