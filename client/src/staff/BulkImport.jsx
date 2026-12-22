// Bulk intern import: template -> upload -> server validation preview ->
// confirm -> summary (+ failed rows / generated logins) -> history.
import React, { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "react-hot-toast";
import {
  FileSpreadsheet, FileText, UploadCloud, CheckCircle2, XCircle, Download, RotateCcw, History, KeyRound, AlertTriangle, CalendarDays,
} from "lucide-react";
import { format } from "date-fns";
import { PageHeader, Card, CardHeader, Button, Badge, Skeleton, EmptyState, Tabs, ConfirmDialog, ProgressBar } from "../employee/ui";
import { waitForJob, newIdempotencyKey } from "../config/api";
import { DEPARTMENTS } from "../constants/departments";
import { downloadTemplate, parseInternFile, downloadFailedRows, downloadCredentials, exportInterns } from "./fileUtils";
import CredentialsDialog from "./CredentialsDialog";
import { DATE_FORMAT_OPTIONS, detectDateFormat, toDDMMYYYY } from "./dateFormats";

const deptName = (v) => DEPARTMENTS.find((d) => d.id === Number(v))?.name || v || "—";
const ACCEPT = ".csv,.xlsx,.xls";
const MAX_ROWS = 1000;

const Stat = ({ value, label, tone = "slate" }) => {
  const cls = { slate: "bg-slate-50 text-slate-900", green: "bg-emerald-50 text-emerald-700", red: "bg-rose-50 text-rose-700", amber: "bg-amber-50 text-amber-700" }[tone];
  return (
    <div className={`rounded-lg p-3 ${cls}`}>
      <p className="text-2xl font-semibold">{value}</p>
      <p className="text-xs opacity-80">{label}</p>
    </div>
  );
};

const Step = ({ n, title, done, active, children }) => (
  <Card className={`p-5 ${active ? "ring-2 ring-violet-200" : ""}`}>
    <div className="mb-3 flex items-center gap-3">
      <span className={`flex h-7 w-7 items-center justify-center rounded-full text-sm font-semibold ${done ? "bg-emerald-100 text-emerald-700" : active ? "bg-violet-600 text-white" : "bg-slate-100 text-slate-500"}`}>
        {done ? <CheckCircle2 className="h-4 w-4" /> : n}
      </span>
      <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
    </div>
    {children}
  </Card>
);

const BulkImport = ({ api }) => {
  const fileRef = useRef(null);
  const [file, setFile] = useState(null);
  const [parsing, setParsing] = useState(false);
  const [rows, setRows] = useState([]);
  const [fileIssues, setFileIssues] = useState(null);
  const [preview, setPreview] = useState(null);
  const [tab, setTab] = useState("valid");
  const [confirming, setConfirming] = useState(false);
  const [importing, setImporting] = useState(false);
  const [result, setResult] = useState(null);
  const [creds, setCreds] = useState(null);
  const [progress, setProgress] = useState(null); // { done, total, status } while a job runs
  const idemKey = useRef(newIdempotencyKey());
  const [history, setHistory] = useState(null);
  const [exporting, setExporting] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [dates, setDates] = useState(null); // detectDateFormat() result for the file
  const [dateFormat, setDateFormat] = useState("");

  const loadHistory = useCallback(async () => {
    try {
      setHistory((await api("/interns/imports")).batches);
    } catch {
      setHistory([]);
    }
  }, [api]);
  useEffect(() => { loadHistory(); }, [loadHistory]);

  const reset = () => {
    setFile(null); setRows([]); setPreview(null); setResult(null); setFileIssues(null); setDates(null); setDateFormat("");
    if (fileRef.current) fileRef.current.value = "";
  };

  // Server-side validation (dates are parsed in the selected format)
  const runPreview = async (data, fmt) => {
    setParsing(true);
    try {
      const res = await api("/interns/import/preview", { method: "POST", body: { rows: data, dateFormat: fmt || undefined } });
      idemKey.current = newIdempotencyKey(); // one key per previewed file + format
      setPreview(res);
      setTab(res.valid.length ? "valid" : "invalid");
    } catch (err) {
      toast.error(err.message || "Couldn't validate this file");
    } finally {
      setParsing(false);
    }
  };

  const changeDateFormat = (fmt) => {
    setDateFormat(fmt);
    setPreview(null);
    if (fmt && rows.length) runPreview(rows, fmt);
  };

  const handleFile = async (f) => {
    if (!f) return;
    if (!/\.(csv|xlsx|xls)$/i.test(f.name)) { toast.error("Upload a .csv or .xlsx file"); return; }
    if (f.size > 5 * 1024 * 1024) { toast.error("File is larger than 5 MB"); return; }
    setFile(f); setPreview(null); setResult(null); setDates(null); setDateFormat("");
    setParsing(true);
    try {
      const parsed = await parseInternFile(f);
      setFileIssues(parsed);
      setRows(parsed.rows);
      if (!parsed.rows.length) { toast.error("No data rows found in this file"); return; }
      if (parsed.rows.length > MAX_ROWS) { toast.error(`At most ${MAX_ROWS} rows per import — split the file`); return; }
      if (parsed.missingRequired.length) return; // shown inline
      const detected = detectDateFormat(parsed.rows);
      setDates(detected);
      setDateFormat(detected.format);
      setParsing(false);
      // Ambiguous dates (e.g. 05/06/2026): wait for the user to pick the format
      if (detected.needed && !detected.format) return;
      await runPreview(parsed.rows, detected.format);
    } catch (err) {
      toast.error(err.message || "Couldn't read this file");
    } finally {
      setParsing(false);
    }
  };

  // Imports run as a background job: the request returns at once and the
  // page follows the job's progress (safe to retry; never imports twice).
  const runImport = async () => {
    setImporting(true);
    try {
      const queued = await api("/interns/import/commit?async=1", {
        method: "POST", body: { rows, fileName: file?.name, dateFormat: dateFormat || undefined }, idempotencyKey: idemKey.current,
      });
      setConfirming(false);
      setProgress({ done: 0, total: rows.length, status: queued.status });
      const final = await waitForJob(api, queued.jobId, (job) =>
        setProgress({ done: job.progress?.done || 0, total: job.progress?.total || rows.length, status: job.status }));
      if (final.job.status === "failed") throw new Error(final.job.error || "The import failed. Please try again.");
      const res = { ...final.job.result, credentials: final.credentials || [] };
      setResult(res);
      setPreview(null);
      toast.success(`Imported ${res.summary.imported} intern${res.summary.imported === 1 ? "" : "s"}`);
      if (res.credentials.length) setCreds(res.credentials);
      loadHistory();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setImporting(false);
      setProgress(null);
    }
  };

  const downloadBatchFailures = async (b) => {
    try {
      const res = await api(`/interns/imports/${b._id}/failures`);
      downloadFailedRows(res.failedRows, res.fileName || "import");
    } catch (err) {
      toast.error(err.message);
    }
  };

  const doExport = async (fmt) => {
    setExporting(true);
    try {
      const all = await api("/interns?limit=all");
      exportInterns(all.interns, fmt);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setExporting(false);
    }
  };

  const stage = result ? 4 : preview ? 3 : 2;
  const list = preview ? (tab === "valid" ? preview.valid : preview.invalid) : [];

  return (
    <div>
      <PageHeader
        title="Bulk import interns"
        description="Add many interns at once from a CSV or Excel file. Nothing is saved until you confirm."
        actions={
          <>
            <Button variant="secondary" icon={Download} loading={exporting} onClick={() => doExport("xlsx")}>Export interns (.xlsx)</Button>
            <Button variant="secondary" icon={Download} onClick={() => doExport("csv")}>Export (.csv)</Button>
          </>
        }
      />

      <div className="space-y-4">
        <Step n={1} title="Download a template" done={stage > 1}>
          <p className="mb-3 text-sm text-slate-600">Columns marked * are required: Full Name, Email, Mobile. Department, Development / Technology and College are optional (blank department = Development); interns are asked to complete their profile when they log in. Interns log in with their email; blank passwords are generated for you.</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" icon={FileSpreadsheet} onClick={() => downloadTemplate("xlsx")}>Excel template (.xlsx)</Button>
            <Button variant="secondary" icon={FileText} onClick={() => downloadTemplate("csv")}>CSV template</Button>
          </div>
        </Step>

        <Step n={2} title="Upload the completed file" done={stage > 2} active={stage === 2}>
          <label
            onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => { e.preventDefault(); setDragOver(false); handleFile(e.dataTransfer.files?.[0]); }}
            className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-8 text-center transition-colors ${dragOver ? "border-violet-400 bg-violet-50" : "border-slate-200 hover:border-violet-300 hover:bg-slate-50"}`}
          >
            <UploadCloud className="mb-2 h-8 w-8 text-slate-400" />
            <p className="text-sm font-medium text-slate-800">{file ? file.name : "Drop a file here or click to choose"}</p>
            <p className="mt-1 text-xs text-slate-500">CSV or XLSX · up to {MAX_ROWS} rows · 5 MB</p>
            <input ref={fileRef} type="file" accept={ACCEPT} className="sr-only" onChange={(e) => handleFile(e.target.files?.[0])} />
          </label>
          {parsing && <p className="mt-3 text-sm text-slate-500">Reading and validating {file?.name}…</p>}
          {fileIssues?.missingRequired?.length > 0 && (
            <p className="mt-3 flex gap-2 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              Missing required column{fileIssues.missingRequired.length > 1 ? "s" : ""}: {fileIssues.missingRequired.join(", ")}. Use the template headers.
            </p>
          )}
          {fileIssues?.unknownHeaders?.length > 0 && (
            <p className="mt-2 text-xs text-slate-500">Ignored columns: {fileIssues.unknownHeaders.join(", ")}</p>
          )}
          {dates?.needed && (
            <div className={`mt-3 rounded-lg border p-3 ${!dateFormat ? "border-amber-300 bg-amber-50" : "border-slate-200 bg-slate-50"}`}>
              <label htmlFor="import-date-format" className="flex items-center gap-2 text-sm font-medium text-slate-800">
                <CalendarDays className="h-4 w-4 text-slate-500" /> Date format used in this file
              </label>
              <p className="mt-1 text-xs text-slate-600">
                Found dates like {dates.samples.map((v) => `“${v}”`).join(", ")}.{" "}
                {dates.ambiguous && !dateFormat
                  ? "These could be day-first or month-first — choose the format before importing."
                  : "Detected automatically; change it if the dates below look wrong."}
              </p>
              <select
                id="import-date-format"
                value={dateFormat}
                onChange={(e) => changeDateFormat(e.target.value)}
                disabled={parsing || importing}
                className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-violet-500 focus:outline-none focus:ring-2 focus:ring-violet-200 sm:w-80"
              >
                <option value="">Choose a date format…</option>
                {DATE_FORMAT_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </div>
          )}
        </Step>

        {preview && (
          <Step n={3} title="Review and confirm" active>
            <div className="mb-4 grid grid-cols-2 gap-3 text-center sm:grid-cols-3 lg:grid-cols-6">
              <Stat value={preview.total} label="Total rows" />
              <Stat value={preview.valid.length} label="Valid" tone="green" />
              <Stat value={preview.invalid.length} label="Invalid" tone="red" />
              <Stat value={preview.counts?.duplicates ?? 0} label="Duplicates" tone={preview.counts?.duplicates ? "amber" : "slate"} />
              <Stat value={preview.counts?.missingRequired ?? 0} label="Missing required" tone={preview.counts?.missingRequired ? "amber" : "slate"} />
              <Stat value={preview.counts?.dateErrors ?? 0} label="Date errors" tone={preview.counts?.dateErrors ? "amber" : "slate"} />
            </div>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <Tabs value={tab} onChange={setTab} tabs={[
                { value: "valid", label: "Valid", count: preview.valid.length },
                { value: "invalid", label: "Invalid", count: preview.invalid.length },
              ]} />
              {preview.invalid.length > 0 && (
                <Button size="sm" variant="secondary" icon={Download} onClick={() => downloadFailedRows(preview.invalid, file?.name)}>Download invalid rows</Button>
              )}
            </div>
            <div className="max-h-96 overflow-auto rounded-lg border border-slate-200">
              {list.length === 0 ? (
                <p className="px-4 py-8 text-center text-sm text-slate-500">{tab === "valid" ? "No valid rows." : "Every row is valid."}</p>
              ) : (
                <table className="w-full text-sm">
                  <thead className="sticky top-0 bg-slate-50 text-left text-xs text-slate-500">
                    <tr>
                      <th className="px-3 py-2">Row</th><th className="px-3 py-2">Name</th><th className="px-3 py-2">Email</th>
                      <th className="px-3 py-2">Mobile</th><th className="px-3 py-2">Technology</th>
                      <th className="px-3 py-2">Joining</th><th className="px-3 py-2">End</th>
                      {tab === "invalid" ? <th className="px-3 py-2">Problems</th> : <th className="px-3 py-2">Department</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {list.map((r) => (
                      <tr key={r.row} className="align-top">
                        <td className="px-3 py-2 text-slate-500">{r.row}</td>
                        <td className="px-3 py-2 text-slate-800">{r.data.name || <span className="text-rose-500">—</span>}</td>
                        <td className="px-3 py-2 text-slate-700">{r.data.email || <span className="text-rose-500">—</span>}</td>
                        <td className="whitespace-nowrap px-3 py-2 text-slate-700">{r.data.phone || <span className="text-rose-500">—</span>}</td>
                        <td className="px-3 py-2 text-slate-700">{r.data.program || <span className="text-rose-500">—</span>}</td>
                        {/* Valid rows show the converted date (DD-MM-YYYY); invalid rows show the value as written */}
                        <td className="whitespace-nowrap px-3 py-2 text-slate-700">{tab === "valid" ? toDDMMYYYY(r.data.joiningDate) : String(r.data.joiningDate ?? "")}</td>
                        <td className="whitespace-nowrap px-3 py-2 text-slate-700">{tab === "valid" ? toDDMMYYYY(r.data.internshipEndDate) || "—" : String(r.data.internshipEndDate ?? "")}</td>
                        {tab === "invalid" ? (
                          <td className="px-3 py-2"><ul className="space-y-0.5 text-xs text-rose-700">{r.errors.map((e) => <li key={e}>• {e}</li>)}</ul></td>
                        ) : (
                          <td className="px-3 py-2 text-slate-700">{deptName(r.data.department)} <Badge tone="blue">{r.data.workMode || "WFO"}</Badge></td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
            {progress && (
              <div className="mt-4 rounded-lg border border-violet-200 bg-violet-50 p-3" role="status" aria-live="polite">
                <div className="mb-2 flex justify-between text-sm text-violet-900">
                  <span>{progress.status === "pending" ? "Queued…" : "Importing…"}</span>
                  <span>{progress.done} / {progress.total}</span>
                </div>
                <ProgressBar value={progress.total ? (progress.done / progress.total) * 100 : 0} label="Import progress" />
              </div>
            )}
            <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button variant="secondary" icon={RotateCcw} onClick={reset} disabled={importing}>Choose another file</Button>
              <Button icon={UploadCloud} disabled={!preview.valid.length || importing} loading={importing} onClick={() => setConfirming(true)}>
                Import {preview.valid.length} valid row{preview.valid.length === 1 ? "" : "s"}
              </Button>
            </div>
          </Step>
        )}

        {result && (
          <Step n={4} title="Import summary" done>
            <div className="mb-4 grid grid-cols-3 gap-3 text-center">
              <div className="rounded-lg bg-slate-50 p-3"><p className="text-2xl font-semibold text-slate-900">{result.summary.total}</p><p className="text-xs text-slate-500">Rows</p></div>
              <div className="rounded-lg bg-emerald-50 p-3"><p className="text-2xl font-semibold text-emerald-700">{result.summary.imported}</p><p className="text-xs text-emerald-700">Imported</p></div>
              <div className="rounded-lg bg-rose-50 p-3"><p className="text-2xl font-semibold text-rose-700">{result.summary.failed}</p><p className="text-xs text-rose-700">Not imported</p></div>
            </div>
            <div className="flex flex-wrap gap-2">
              {result.credentials.length > 0 && (
                <>
                  <Button variant="secondary" icon={KeyRound} onClick={() => setCreds(result.credentials)}>Show logins</Button>
                  <Button variant="secondary" icon={Download} onClick={() => downloadCredentials(result.credentials, file?.name)}>Download logins (.csv)</Button>
                </>
              )}
              {result.failed.length > 0 && (
                <Button variant="secondary" icon={Download} onClick={() => downloadFailedRows(result.failed, file?.name)}>Download failed rows</Button>
              )}
              <Button icon={RotateCcw} onClick={reset}>Import another file</Button>
            </div>
            {result.credentials.length > 0 && (
              <p className="mt-3 text-xs text-amber-700">Generated passwords are shown only now — download or share them before leaving this page.</p>
            )}
          </Step>
        )}

        <Card>
          <CardHeader title="Import history" subtitle="Previous imports and their failed rows" action={<History className="h-4 w-4 text-slate-400" />} />
          {history === null ? (
            <div className="space-y-2 p-4">{[0, 1].map((n) => <Skeleton key={n} className="h-10" />)}</div>
          ) : history.length === 0 ? (
            <EmptyState icon={History} title="No imports yet" />
          ) : (
            <ul className="divide-y divide-slate-100">
              {history.map((b) => (
                <li key={b._id} className="flex flex-col gap-2 px-5 py-3 sm:flex-row sm:items-center">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-slate-900">{b.fileName}</p>
                    <p className="text-xs text-slate-500">{format(new Date(b.createdAt), "d MMM yyyy, h:mm a")} · by {b.importedBy?.name || b.importedBy?.email} ({b.importedBy?.role})</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge tone="green"><CheckCircle2 className="h-3 w-3" />{b.imported}</Badge>
                    {b.failed > 0 && <Badge tone="red"><XCircle className="h-3 w-3" />{b.failed}</Badge>}
                    {b.failed > 0 && <Button size="sm" variant="ghost" icon={Download} onClick={() => downloadBatchFailures(b)}>Failed rows</Button>}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <ConfirmDialog
        open={confirming}
        tone="primary"
        title="Import interns?"
        message={`${preview?.valid.length || 0} intern accounts will be created in the common database${preview?.invalid.length ? `; ${preview.invalid.length} invalid rows will be skipped` : ""}. Existing records are never overwritten.`}
        confirmLabel="Import"
        loading={importing}
        onConfirm={runImport}
        onClose={() => setConfirming(false)}
      />
      <CredentialsDialog open={!!creds} credentials={creds || []} onClose={() => setCreds(null)} title="Imported interns — login details" fileBase={file?.name || "import"} />
    </div>
  );
};

export default BulkImport;
