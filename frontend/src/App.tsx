import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { AuthProvider, useAuth } from './features/auth/AuthContext';
import { LoginPage } from './features/auth/LoginPage';
import { WorkshopPage } from './features/workshop/WorkshopPage';
import { AdminPage } from './features/admin/AdminPage';
import { TrackingPage } from './features/tracking/TrackingPage';
import type { Role } from './types';

function ProtectedRoute({
  allowedRoles,
  children,
}: {
  allowedRoles: Role[];
  children: React.ReactNode;
}) {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen bg-workshop-bg flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-accent" />
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (!allowedRoles.includes(user.role)) {
    return <Navigate to={user.role === 'ADMIN' ? '/admin' : '/workshop'} replace />;
  }

  return <>{children}</>;
}

export function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          {/* Public Customer Tracking Routes */}
          <Route path="/" element={<TrackingPage />} />
          <Route path="/track" element={<TrackingPage />} />
          <Route path="/track/:orderCode" element={<TrackingPage />} />

          {/* Staff Authentication */}
          <Route path="/login" element={<LoginPage />} />

          {/* Mobile-First Technician & Workshop Panel */}
          <Route
            path="/workshop"
            element={
              <ProtectedRoute allowedRoles={['TECHNICIAN', 'ADMIN']}>
                <WorkshopPage />
              </ProtectedRoute>
            }
          />

          {/* Admin Exclusive Dashboard */}
          <Route
            path="/admin"
            element={
              <ProtectedRoute allowedRoles={['ADMIN']}>
                <AdminPage />
              </ProtectedRoute>
            }
          />

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
