import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { RealtimeProvider } from './context/RealtimeContext';
import ProtectedRoute from './components/ProtectedRoute';
import Layout from './components/Layout';
import LoginPage from './pages/LoginPage';
import DashboardPage from './pages/DashboardPage';
import ChatbotPage from './pages/ChatbotPage';
import AlertsPage from './pages/AlertsPage';
import AcademicPage from './pages/AcademicPage';
import FinancePage from './pages/FinancePage';
import AttendancePage from './pages/AttendancePage';

export default function App() {
  return (
    <AuthProvider>
      <RealtimeProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route
              path="/"
              element={
                <ProtectedRoute>
                  <Layout />
                </ProtectedRoute>
              }
            >
              <Route index element={<ChatbotPage />} />
              <Route path="dashboard" element={<DashboardPage />} />
              <Route path="chatbot" element={<Navigate to="/" replace />} />
              <Route path="alerts" element={<AlertsPage />} />
              <Route path="academic" element={<AcademicPage />} />
              <Route path="finance" element={<FinancePage />} />
              <Route path="attendance" element={<AttendancePage />} />
            </Route>
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </RealtimeProvider>
    </AuthProvider>
  );
}
