import type { ReactNode } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { PageLoader } from "@/components/ui/primitives";
import { ActivityPage } from "@/features/admin/ActivityPage";
import { SettingsPage } from "@/features/admin/SettingsPage";
import { UsersPage } from "@/features/admin/UsersPage";
import { AppointmentsPage } from "@/features/appointments/AppointmentsPage";
import { LoginPage } from "@/features/auth/LoginPage";
import { SignUpPage } from "@/features/auth/SignUpPage";
import { ClinicProfilePage } from "@/features/clinic/ClinicProfilePage";
import { LandingPage } from "@/features/landing/LandingPage";
import { AdminDashboard } from "@/features/dashboard/AdminDashboard";
import { DoctorsPage } from "@/features/doctors/DoctorsPage";
import { InboxPage } from "@/features/documents/InboxPage";
import { ReviewPage } from "@/features/documents/ReviewPage";
import { MessagesPage } from "@/features/messages/MessagesPage";
import { PatientDetailPage } from "@/features/patients/PatientDetailPage";
import { PatientFormPage } from "@/features/patient-form/PatientFormPage";
import { PatientsPage } from "@/features/patients/PatientsPage";
import { useAuth } from "@/lib/auth";
import { AppLayout } from "./AppLayout";
import { QuickActionsProvider } from "./QuickActions";

function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <PageLoader />;
  // Signed-out visitors to the root see the landing page; deep links go straight to sign-in.
  if (!user) return location.pathname === "/" ? <Navigate to="/welcome" replace /> : <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return <QuickActionsProvider>{children}</QuickActionsProvider>;
}

function AdminGate({ children }: { children: ReactNode }) {
  const { isAdmin } = useAuth();
  return isAdmin ? <>{children}</> : <Navigate to="/" replace />;
}

export function App() {
  return (
    <Routes>
      <Route path="/welcome" element={<LandingPage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/signup" element={<SignUpPage />} />
      <Route path="/f" element={<PatientFormPage />} />
      <Route
        element={
          <RequireAuth>
            <AppLayout />
          </RequireAuth>
        }
      >
        <Route index element={<Navigate to="/appointments" replace />} />
        <Route path="appointments" element={<AppointmentsPage />} />
        <Route path="patients" element={<PatientsPage />} />
        <Route path="patients/:id" element={<PatientDetailPage />} />
        <Route path="messages" element={<MessagesPage />} />
        <Route path="messages/:id" element={<MessagesPage />} />
        <Route path="prescriptions" element={<InboxPage />} />
        <Route path="prescriptions/:id" element={<ReviewPage />} />
        <Route path="clinic" element={<ClinicProfilePage />} />
        <Route path="dashboard" element={<AdminGate><AdminDashboard /></AdminGate>} />
        <Route path="doctors" element={<AdminGate><DoctorsPage /></AdminGate>} />
        <Route path="users" element={<AdminGate><UsersPage /></AdminGate>} />
        <Route path="activity" element={<AdminGate><ActivityPage /></AdminGate>} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
