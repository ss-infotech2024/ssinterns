// Intern work modes; keep in sync with WORK_MODES in server/models/employeeModel.js.
// Records created before the field existed count as "WFO".
export const WORK_MODES = [
  { id: "WFO", short: "WFO", label: "Work From Office", color: "bg-sky-50 text-sky-700 ring-sky-200" },
  { id: "WFH", short: "WFH", label: "Work From Home", color: "bg-emerald-50 text-emerald-700 ring-emerald-200" },
  { id: "Hybrid", short: "Hybrid", label: "Hybrid", color: "bg-violet-50 text-violet-700 ring-violet-200" },
];

export const DEFAULT_WORK_MODE = "WFO";

export const workModeInfo = (mode) =>
  WORK_MODES.find((m) => m.id === mode) || WORK_MODES.find((m) => m.id === DEFAULT_WORK_MODE);

// Accepts "WFO" / "wfh" / "Work From Home" / "hybrid" (e.g. from an Excel import)
export const parseWorkMode = (raw) => {
  const v = String(raw || "").trim().toLowerCase();
  if (!v) return DEFAULT_WORK_MODE;
  const match = WORK_MODES.find((m) => m.id.toLowerCase() === v || m.label.toLowerCase() === v);
  return match ? match.id : null; // null = invalid value
};
