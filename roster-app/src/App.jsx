import { HashRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { OrgProvider } from './context/OrgContext';
import ProtectedRoute from './components/ProtectedRoute';
import Layout from './components/Layout';
import Login from './pages/Login';
import Roster from './pages/Roster';
import Houses from './pages/Houses';
import Shifts from './pages/Shifts';
import Coverage from './pages/Coverage';
import Staff from './pages/Staff';

export default function App() {
  return (
    <AuthProvider>
      <HashRouter>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route
            path="/"
            element={
              <ProtectedRoute>
                <OrgProvider>
                  <Layout />
                </OrgProvider>
              </ProtectedRoute>
            }
          >
            <Route index element={<Navigate to="/roster" replace />} />
            <Route path="roster" element={<Roster />} />
            <Route path="houses" element={<Houses />} />
            <Route path="shifts" element={<Shifts />} />
            <Route path="coverage" element={<Coverage />} />
            <Route path="staff" element={<Staff />} />
          </Route>
          <Route path="*" element={<Navigate to="/roster" replace />} />
        </Routes>
      </HashRouter>
    </AuthProvider>
  );
}
