// Admin wrappers for the screens shared with the employer dashboard.
import React from "react";
import { Toaster } from "react-hot-toast";
import { adminFetch } from "../../config/api";
import BulkImport from "../../staff/BulkImport";
import Registrations from "../../staff/Registrations";

export const AdminBulkImport = () => (
  <div className="admin-page">
    <Toaster position="top-right" />
    <BulkImport api={adminFetch} />
  </div>
);

export const AdminRegistrations = () => (
  <div className="admin-page">
    <Toaster position="top-right" />
    <Registrations api={adminFetch} />
  </div>
);
