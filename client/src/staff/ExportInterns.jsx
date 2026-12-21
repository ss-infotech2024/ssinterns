// Export the common intern database (optionally filtered) to Excel or CSV.
import React, { useEffect, useState } from "react";
import { toast } from "react-hot-toast";
import { Download, FileSpreadsheet, FileText } from "lucide-react";
import { PageHeader, Card, Button, Field, inputClass } from "../employee/ui";
import { DEPARTMENTS } from "../constants/departments";
import { WORK_MODES } from "../constants/workModes";
import { exportInterns } from "./fileUtils";

const ExportInterns = ({ api }) => {
  const [filters, setFilters] = useState({ department: "", workMode: "", internshipStatus: "", status: "" });
  const [format, setFormat] = useState("xlsx");
  const [count, setCount] = useState(null);
  const [exporting, setExporting] = useState(false);

  const query = (extra = {}) => {
    const p = new URLSearchParams(extra);
    Object.entries(filters).forEach(([k, v]) => v && p.set(k, v));
    return p.toString();
  };

  // Live count of how many rows the export will contain
  useEffect(() => {
    let alive = true;
    setCount(null);
    api(`/interns?${query({ limit: "1" })}`).then((r) => alive && setCount(r.total)).catch(() => alive && setCount("?"));
    return () => { alive = false; };
  }, [filters, api]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (k) => (e) => setFilters((f) => ({ ...f, [k]: e.target.value }));

  const run = async () => {
    setExporting(true);
    try {
      const all = await api(`/interns?${query({ limit: "all" })}`);
      if (!all.interns.length) {
        toast.error("No interns match these filters");
        return;
      }
      exportInterns(all.interns, format);
      toast.success(`Exported ${all.interns.length} intern${all.interns.length === 1 ? "" : "s"}`);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setExporting(false);
    }
  };

  return (
    <div>
      <PageHeader title="Export interns" description="Download the common intern database. Passwords and stipend details are never included." />
      <Card className="max-w-2xl p-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Department" htmlFor="ex-dept">
            <select id="ex-dept" value={filters.department} onChange={set("department")} className={inputClass}>
              <option value="">All departments</option>
              {DEPARTMENTS.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </Field>
          <Field label="Work mode" htmlFor="ex-mode">
            <select id="ex-mode" value={filters.workMode} onChange={set("workMode")} className={inputClass}>
              <option value="">All work modes</option>
              {WORK_MODES.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
            </select>
          </Field>
          <Field label="Internship status" htmlFor="ex-int">
            <select id="ex-int" value={filters.internshipStatus} onChange={set("internshipStatus")} className={inputClass}>
              <option value="">Any</option>
              {["Ongoing", "Completed", "Discontinued"].map((s) => <option key={s}>{s}</option>)}
            </select>
          </Field>
          <Field label="Account" htmlFor="ex-acc">
            <select id="ex-acc" value={filters.status} onChange={set("status")} className={inputClass}>
              <option value="">Any</option><option>Active</option><option>Inactive</option>
            </select>
          </Field>
        </div>

        <fieldset className="mt-5">
          <legend className="mb-2 text-sm font-medium text-slate-700">File format</legend>
          <div className="flex flex-wrap gap-2">
            {[["xlsx", "Excel (.xlsx)", FileSpreadsheet], ["csv", "CSV (.csv)", FileText]].map(([v, l, Icon]) => (
              <label key={v} className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm ${format === v ? "border-violet-400 bg-violet-50 text-violet-700" : "border-slate-200 text-slate-700 hover:bg-slate-50"}`}>
                <input type="radio" name="format" value={v} checked={format === v} onChange={() => setFormat(v)} className="sr-only" />
                <Icon className="h-4 w-4" />{l}
              </label>
            ))}
          </div>
        </fieldset>

        <div className="mt-6 flex flex-col gap-3 border-t border-slate-100 pt-5 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-slate-600">{count === null ? "Counting…" : `${count} intern${count === 1 ? "" : "s"} will be exported`}</p>
          <Button icon={Download} loading={exporting} disabled={count === 0} onClick={run}>Download</Button>
        </div>
      </Card>
    </div>
  );
};

export default ExportInterns;
