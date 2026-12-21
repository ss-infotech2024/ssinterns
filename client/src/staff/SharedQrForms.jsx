// Employer view of the OPEN registration forms: share the QR code or link.
// Creating, editing and closing forms is admin-only (enforced by the API).
import React, { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { QrCode, Copy, Inbox } from "lucide-react";
import { format } from "date-fns";
import { PageHeader, Card, Button, Skeleton, EmptyState, ErrorState } from "../employee/ui";
import QrShareModal, { copyRegistrationLink } from "./QrShareModal";

const SharedQrForms = ({ api, applicationsPath }) => {
  const [forms, setForms] = useState(null);
  const [error, setError] = useState("");
  const [qrFor, setQrFor] = useState(null);

  const load = useCallback(async () => {
    setError("");
    try {
      setForms((await api("/registration/shared-forms")).forms);
    } catch (err) {
      setError(err.message);
    }
  }, [api]);
  useEffect(() => { load(); }, [load]);

  return (
    <div>
      <PageHeader
        title="QR registration"
        description="Share these QR codes or links with students. Forms are created and opened/closed by the admin."
        actions={applicationsPath && (
          <Link to={applicationsPath} className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50">
            <Inbox className="h-4 w-4" />Review applications
          </Link>
        )}
      />
      {error && !forms ? <ErrorState message={error} onRetry={load} /> : !forms ? (
        <div className="grid gap-4 md:grid-cols-2">{[0, 1].map((n) => <Skeleton key={n} className="h-36 rounded-xl" />)}</div>
      ) : forms.length === 0 ? (
        <Card><EmptyState icon={QrCode} title="No open registration forms" description="Ask the admin to open a registration form; it will appear here with its QR code." /></Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {forms.map((f) => (
            <Card key={f._id} className="flex flex-col p-5">
              <h2 className="truncate text-base font-semibold text-slate-900">{f.title}</h2>
              <p className="text-xs text-slate-500">Open since {format(new Date(f.createdAt), "d MMM yyyy")}</p>
              {f.description && <p className="mt-2 line-clamp-2 text-sm text-slate-600">{f.description}</p>}
              <div className="mt-3 grid grid-cols-2 gap-2 text-center">
                <div className="rounded-lg bg-slate-50 py-2"><p className="text-lg font-semibold text-slate-900">{f.stats.total}</p><p className="text-[11px] text-slate-500">Applications</p></div>
                <div className="rounded-lg bg-amber-50 py-2"><p className="text-lg font-semibold text-amber-700">{f.stats.pending}</p><p className="text-[11px] text-amber-700">Pending review</p></div>
              </div>
              <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-4">
                <Button size="sm" icon={QrCode} onClick={() => setQrFor(f)}>Show QR code</Button>
                <Button size="sm" variant="secondary" icon={Copy} onClick={() => copyRegistrationLink(f.formId)}>Copy link</Button>
              </div>
            </Card>
          ))}
        </div>
      )}
      <QrShareModal form={qrFor} onClose={() => setQrFor(null)} />
    </div>
  );
};

export default SharedQrForms;
