/**
 * Routes. Hash routing (#/clients/…) so the app works from any static host (GitHub Pages),
 * from the installed PWA, and inside a Capacitor Android shell without server rewrites.
 */
import { createHashRouter, RouterProvider, useRouteError } from 'react-router-dom';
import { Layout } from './Layout';
import { SignInGate } from '../features/account/SignInGate';
import { Page } from './Page';
import { Empty } from '../components/ui';
import { Dashboard } from '../features/home/Dashboard';
import { CalendarPage } from '../features/calendar/CalendarPage';
import { NewAppointmentPage } from '../features/calendar/NewAppointmentPage';
import { AppointmentPage } from '../features/calendar/AppointmentPage';
import { ClientsPage } from '../features/clients/ClientsPage';
import { ClientPage } from '../features/clients/ClientPage';
import { ClientEditPage } from '../features/clients/ClientEditPage';
import { JobsPage } from '../features/work/JobsPage';
import { JobPage } from '../features/work/JobPage';
import { StartWorkPage } from '../features/work/StartWorkPage';
import { FieldPage } from '../features/work/FieldPage';
import { InvoicesPage } from '../features/invoices/InvoicesPage';
import { NewInvoicePage } from '../features/invoices/NewInvoicePage';
import { InvoicePage } from '../features/invoices/InvoicePage';
import { VaultPage } from '../features/vault/VaultPage';
import { SearchPage } from '../features/search/SearchPage';
import { ReportsPage } from '../features/reports/ReportsPage';
import { SettingsPage } from '../features/settings/SettingsPage';
import { MorePage, RemindersPage } from '../features/more/MorePages';

function RouteError() {
  const err = useRouteError() as Error | undefined;
  return (
    <Page title="Something went wrong" back="/">
      <Empty icon="🛠️" title="This screen hit an error">
        <div className="mono tiny">{err?.message ?? String(err)}</div>
        <div className="mt">Your data is safe on this device. Go back and try again.</div>
      </Empty>
    </Page>
  );
}

function NotFound() {
  return (
    <Page title="Not found" back="/">
      <Empty icon="🧭" title="That page doesn't exist" />
    </Page>
  );
}

const router = createHashRouter([
  {
    path: '/',
    element: <Layout />,
    errorElement: <RouteError />,
    children: [
      { index: true, element: <Dashboard /> },
      { path: 'calendar', element: <CalendarPage /> },
      { path: 'calendar/new', element: <NewAppointmentPage /> },
      { path: 'appointments/:id', element: <AppointmentPage /> },
      { path: 'clients', element: <ClientsPage /> },
      { path: 'clients/new', element: <ClientEditPage /> },
      { path: 'clients/:id', element: <ClientPage /> },
      { path: 'clients/:id/edit', element: <ClientEditPage /> },
      { path: 'jobs', element: <JobsPage /> },
      { path: 'jobs/:id', element: <JobPage /> },
      { path: 'work/start', element: <StartWorkPage /> },
      { path: 'field/:sessionId', element: <FieldPage /> },
      { path: 'invoices', element: <InvoicesPage /> },
      { path: 'invoices/new', element: <NewInvoicePage /> },
      { path: 'invoices/:id', element: <InvoicePage /> },
      { path: 'vault', element: <VaultPage /> },
      { path: 'search', element: <SearchPage /> },
      { path: 'reports', element: <ReportsPage /> },
      { path: 'reminders', element: <RemindersPage /> },
      { path: 'settings', element: <SettingsPage /> },
      { path: 'more', element: <MorePage /> },
      { path: '*', element: <NotFound /> },
    ],
  },
]);

export function App() {
  return (
    <SignInGate>
      <RouterProvider router={router} />
    </SignInGate>
  );
}
