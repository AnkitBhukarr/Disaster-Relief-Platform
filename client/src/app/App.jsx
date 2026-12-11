import { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import Layout from '../components/Layout.jsx';
import { Loading } from '../components/ui.jsx';
import LoginPage from '../features/auth/LoginPage.jsx';
import RequireRole from '../features/auth/RequireRole.jsx';
import LandingPage from '../features/landing/LandingPage.jsx';
import ConfirmationPage from '../features/reports/ConfirmationPage.jsx';
import MyReportsPage from '../features/reports/MyReportsPage.jsx';
import PublicMapPage from '../features/reports/PublicMapPage.jsx';
import ReportFormPage from '../features/reports/ReportFormPage.jsx';
import StatusLookupPage from '../features/reports/StatusLookupPage.jsx';
import { AuthProvider } from './AuthContext.jsx';

// Signed-in workspaces load on demand so the public reporting pages stay light on slow connections.
const CoordinatorPage = lazy(() => import('../features/coordinator/CoordinatorPage.jsx'));
const DashboardPage = lazy(() => import('../features/dashboard/DashboardPage.jsx'));
const ResponderPage = lazy(() => import('../features/responder/ResponderPage.jsx'));
const ResourcesPage = lazy(() => import('../features/resources/ResourcesPage.jsx'));
const AdminPage = lazy(() => import('../features/admin/AdminPage.jsx'));

const STAFF = ['COORDINATOR', 'ADMIN'];

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Suspense fallback={<Loading />}>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<LandingPage />} />
            <Route path="login" element={<LoginPage />} />
            <Route path="report" element={<ReportFormPage />} />
            <Route path="report/submitted/:code" element={<ConfirmationPage />} />
            <Route path="status" element={<StatusLookupPage />} />
            <Route path="map" element={<PublicMapPage />} />
            <Route path="my-reports" element={<RequireRole><MyReportsPage /></RequireRole>} />
            <Route path="coordinator" element={<RequireRole roles={STAFF}><CoordinatorPage /></RequireRole>} />
            <Route path="responder" element={<RequireRole roles={['RESPONDER', 'NGO', ...STAFF]}><ResponderPage /></RequireRole>} />
            <Route path="resources" element={<RequireRole roles={['NGO', ...STAFF]}><ResourcesPage /></RequireRole>} />
            <Route path="dashboard" element={<RequireRole roles={STAFF}><DashboardPage /></RequireRole>} />
            <Route path="admin" element={<RequireRole roles={['ADMIN']}><AdminPage /></RequireRole>} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
        </Suspense>
      </BrowserRouter>
    </AuthProvider>
  );
}
