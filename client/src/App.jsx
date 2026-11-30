import { Navigate, Route, Routes } from "react-router-dom";
import { useAuth } from "./context/AuthContext";
import ProtectedRoute from "./components/layout/ProtectedRoute";
import AppShell from "./components/layout/AppShell";
import Login from "./pages/Login";
import NotFound from "./pages/NotFound";
import Notifications from "./pages/Notifications";

/* ------------------------------------------------------------------- admin */
import AdminDashboard from "./pages/admin/Dashboard";
import Employees from "./pages/admin/Employees";
import EmployeeDetail from "./pages/admin/EmployeeDetail";
import Departments from "./pages/admin/Departments";
import Shifts from "./pages/admin/Shifts";
import RosterList from "./pages/admin/Roster";
import RosterEditor from "./pages/admin/RosterEditor";
import AttendanceBoard from "./pages/admin/Attendance";
import LeaveAdmin from "./pages/admin/Leave";
import Holidays from "./pages/admin/Holidays";
import Reports from "./pages/admin/Reports";
import AuditLog from "./pages/admin/Audit";
import Settings from "./pages/admin/Settings";

/* ----------------------------------------------------------------- manager */
import TeamDashboard from "./pages/manager/TeamDashboard";
import TeamMembers from "./pages/manager/TeamMembers";
import TeamRoster from "./pages/manager/TeamRoster";
import TeamRosterView from "./pages/manager/TeamRosterView";
import TeamAttendance from "./pages/manager/TeamAttendance";
import TeamLeave from "./pages/manager/TeamLeave";

/* ---------------------------------------------------------------- employee */
import MyDashboard from "./pages/employee/MyDashboard";
import MyRoster from "./pages/employee/MyRoster";
import MyAttendance from "./pages/employee/MyAttendance";
import MyLeave from "./pages/employee/MyLeave";
import MyProfile from "./pages/employee/MyProfile";

function RootRedirect() {
  const { isAuthenticated, homePath } = useAuth();
  return <Navigate to={isAuthenticated ? homePath : "/login"} replace />;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />

      <Route element={<ProtectedRoute />}>
        <Route element={<AppShell />}>
          {/* Admin-only workspace */}
          <Route element={<ProtectedRoute roles={["ADMIN"]} />}>
            <Route path="/admin/dashboard" element={<AdminDashboard />} />
            <Route path="/admin/employees" element={<Employees />} />
            <Route path="/admin/employees/:id" element={<EmployeeDetail />} />
            <Route path="/admin/departments" element={<Departments />} />
            <Route path="/admin/shifts" element={<Shifts />} />
            <Route path="/admin/roster" element={<RosterList />} />
            <Route path="/admin/roster/:id" element={<RosterEditor />} />
            <Route path="/admin/attendance" element={<AttendanceBoard />} />
            <Route path="/admin/leave" element={<LeaveAdmin />} />
            <Route path="/admin/holidays" element={<Holidays />} />
            <Route path="/admin/audit" element={<AuditLog />} />
            <Route path="/admin/settings" element={<Settings />} />
          </Route>

          {/* Shared admin + manager */}
          <Route element={<ProtectedRoute roles={["ADMIN", "MANAGER"]} />}>
            <Route path="/admin/reports" element={<Reports />} />
            <Route path="/team/dashboard" element={<TeamDashboard />} />
            <Route path="/team/members" element={<TeamMembers />} />
            <Route path="/team/roster" element={<TeamRoster />} />
            <Route path="/team/roster/:id" element={<TeamRosterView />} />
            <Route path="/team/attendance" element={<TeamAttendance />} />
            <Route path="/team/leave" element={<TeamLeave />} />
          </Route>

          {/* Personal workspace — every role */}
          <Route path="/my/dashboard" element={<MyDashboard />} />
          <Route path="/my/roster" element={<MyRoster />} />
          <Route path="/my/attendance" element={<MyAttendance />} />
          <Route path="/my/leave" element={<MyLeave />} />
          <Route path="/my/profile" element={<MyProfile />} />
          <Route path="/notifications" element={<Notifications />} />
        </Route>
      </Route>

      <Route path="/" element={<RootRedirect />} />
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
