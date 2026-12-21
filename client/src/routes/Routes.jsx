import React, { Suspense, lazy } from "react";
import { Routes, Route, Navigate } from "react-router-dom";
import AdminLogin from "../pages/AdminLogin";
import EmployeeLogin from "../pages/EmployeeLogin";
import StudentForm from "../pages/StudentForm";
import InternRegister from "../pages/InternRegister";
// Admin and intern portals load on demand so neither downloads the other's code
const DashboardAdmin = lazy(() => import("../admin/components/DashboardAdmin"));
const DashboardEmployee = lazy(() => import("../employee/components/DashboardEmployee"));
const EmployerDashboard = lazy(() => import("../employer/EmployerDashboard"));
const EmployerLogin = lazy(() => import("../pages/EmployerLogin"));
const InternRegistrationForm = lazy(() => import("../pages/InternRegistrationForm"));

const PageLoader = () => (
  <div className="flex min-h-screen items-center justify-center bg-slate-50" role="status" aria-label="Loading">
    <span className="h-8 w-8 animate-spin rounded-full border-2 border-violet-600 border-t-transparent" />
  </div>
);

// Protected Route Component
const ProtectedRoute = ({ children, requiredRole }) => {
  // Check for appropriate token based on role
  const adminToken = localStorage.getItem("adminToken");
  const employeeToken = localStorage.getItem("employeeToken");
  const userRole = localStorage.getItem("userRole");

  if (requiredRole === "admin") {
    if (!adminToken || userRole !== "admin") {
      return <Navigate to="/admin" replace />;
    }
  } else if (requiredRole === "employer") {
    if (!localStorage.getItem("employerToken") || userRole !== "employer") {
      return <Navigate to="/employer/login" replace />;
    }
  } else if (requiredRole === "employee") {
    if (!employeeToken || userRole !== "employee") {
      return <Navigate to="/employee/login" replace />;
    }
  } else {
    // Generic protection - require any valid token
    if (!adminToken && !employeeToken) {
      return <Navigate to="/employee/login" replace />;
    }
  }

  return children;
};

// Public Route Component (redirect if already authenticated)
const PublicRoute = ({ children, restrictedFor }) => {
  const adminToken = localStorage.getItem("adminToken");
  const employeeToken = localStorage.getItem("employeeToken");
  const userRole = localStorage.getItem("userRole");

  if (restrictedFor === "admin" && adminToken && userRole === "admin") {
    return <Navigate to="/admin/dashboard" replace />;
  }
  
  if (restrictedFor === "employer" && localStorage.getItem("employerToken") && userRole === "employer") {
    return <Navigate to="/employer/dashboard" replace />;
  }

  if (restrictedFor === "employee" && employeeToken && userRole === "employee") {
    return <Navigate to="/employee/dashboard" replace />;
  }

  // If no specific restriction but user is authenticated, redirect to appropriate dashboard
  if (!restrictedFor && (adminToken || employeeToken || localStorage.getItem("employerToken"))) {
    if (userRole === "admin") {
      return <Navigate to="/admin/dashboard" replace />;
    } else if (userRole === "employee") {
      return <Navigate to="/employee/dashboard" replace />;
    } else if (userRole === "employer") {
      return <Navigate to="/employer/dashboard" replace />;
    }
  }

  return children;
};

const AppRoutes = () => (
  <Suspense fallback={<PageLoader />}>
  <Routes>
    {/* Public routes */}
    <Route 
      path="/" 
      element={
        <PublicRoute>
          <Navigate to="/employee/login" replace />
        </PublicRoute>
      } 
    />
    
    <Route path="/student-form" element={<StudentForm />} />
    <Route path="/intern/register" element={<InternRegister />} />
    {/* Public QR registration form (no login) */}
    <Route path="/intern-registration/:formId" element={<InternRegistrationForm />} />

    {/* Employer portal */}
    <Route
      path="/employer/login"
      element={
        <PublicRoute restrictedFor="employer">
          <EmployerLogin />
        </PublicRoute>
      }
    />
    <Route
      path="/employer/dashboard/*"
      element={
        <ProtectedRoute requiredRole="employer">
          <EmployerDashboard />
        </ProtectedRoute>
      }
    />
    <Route path="/employer" element={<Navigate to="/employer/dashboard" replace />} />
    
    {/* Admin routes */}
    <Route 
      path="/admin" 
      element={
        <PublicRoute restrictedFor="admin">
          <AdminLogin />
        </PublicRoute>
      } 
    />
    
    {/* Employee routes */}
    <Route 
      path="/employee/login" 
      element={
        <PublicRoute restrictedFor="employee">
          <EmployeeLogin />
        </PublicRoute>
      } 
    />
    
    {/* Protected admin routes */}
    <Route 
      path="/admin/dashboard/*" 
      element={
        <ProtectedRoute requiredRole="admin">
          <DashboardAdmin />
        </ProtectedRoute>
      } 
    />
    
    {/* Protected employee routes */}
    <Route 
      path="/employee/dashboard/*" 
      element={
        <ProtectedRoute requiredRole="employee">
          <DashboardEmployee />
        </ProtectedRoute>
      } 
    />
    {/* Old standalone tasks URL now lives inside the intern portal */}
    <Route path="/my/tasks" element={<Navigate to="/employee/dashboard/my/tasks" replace />} />
    {/* Catch all route */}
    <Route path="*" element={<Navigate to="/" replace />} />
  </Routes>
  </Suspense>
);

export default AppRoutes;