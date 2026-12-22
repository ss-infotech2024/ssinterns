// Date formats for the bulk import. Mirrors server/utils/dateParse.js: the
// server does the real parsing; this file detects which format a file uses
// and formats dates for display (DD-MM-YYYY).
export const DATE_FORMAT_OPTIONS = [
  { value: "DD-MM-YYYY", label: "DD-MM-YYYY (25-12-2026)" },
  { value: "DD/MM/YYYY", label: "DD/MM/YYYY (25/12/2026)" },
  { value: "MM-DD-YYYY", label: "MM-DD-YYYY (12-25-2026)" },
  { value: "MM/DD/YYYY", label: "MM/DD/YYYY (12/25/2026)" },
  { value: "YYYY-MM-DD", label: "YYYY-MM-DD (2026-12-25)" },
  { value: "YYYY/MM/DD", label: "YYYY/MM/DD (2026/12/25)" },
  { value: "DD MMM YYYY", label: "DD MMM YYYY (25 Dec 2026)" },
  { value: "EXCEL", label: "Excel date / serial number (46381)" },
];

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const FULL_MONTHS = "january february march april may june july august september october november december".split(" ");

const valid = (y, m, d) => {
  if (y < 1900 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
};

// Values every format accepts: ISO dates and Excel serial numbers
export const isUnambiguousDate = (v) =>
  typeof v === "number" || /^\d{5}(\.\d+)?$/.test(String(v).trim()) || /^\d{4}-\d{1,2}-\d{1,2}([T ].*)?$/.test(String(v).trim());

// Does this text value parse as a real date in the given family?
const fits = (s, family) => {
  let m;
  if (family === "DMY" || family === "MDY") {
    m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(s);
    if (!m) return false;
    return family === "DMY" ? valid(+m[3], +m[2], +m[1]) : valid(+m[3], +m[1], +m[2]);
  }
  if (family === "YMD") {
    m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(s);
    return !!m && valid(+m[1], +m[2], +m[3]);
  }
  m = /^(\d{1,2})[\s\-./]+([A-Za-z]{3,9})[\s\-./,]+(\d{4})$/.exec(s);
  if (!m) return false;
  const word = m[2].toLowerCase();
  const mon = MONTHS.indexOf(word.slice(0, 3));
  return mon >= 0 && (word.length === 3 || FULL_MONTHS[mon].startsWith(word)) && valid(+m[3], mon + 1, +m[1]);
};

/**
 * Looks at the date cells of a file and suggests a format.
 * Returns { needed, format, ambiguous, samples }:
 *  - needed=false: only ISO / Excel dates (or none), no choice required
 *  - ambiguous=true: e.g. every value works as both DD/MM and MM/DD -> ask the user
 */
export const detectDateFormat = (rows, fields = ["joiningDate", "internshipEndDate"]) => {
  const texts = [];
  for (const r of rows) {
    for (const f of fields) {
      const v = r[f];
      if (v === undefined || v === null || String(v).trim() === "" || isUnambiguousDate(v)) continue;
      texts.push(String(v).trim());
    }
  }
  if (!texts.length) return { needed: false, format: "", ambiguous: false, samples: [] };

  const samples = [...new Set(texts)].slice(0, 3);
  const score = (fam) => texts.filter((s) => fits(s, fam)).length;
  const scores = { DMY: score("DMY"), MDY: score("MDY"), YMD: score("YMD"), MON: score("MON") };
  const full = Object.keys(scores).filter((k) => scores[k] === texts.length);
  const slash = texts.filter((s) => s.includes("/")).length > texts.length / 2;
  const sep = (dash, sl) => (slash ? sl : dash);
  const byFamily = { DMY: sep("DD-MM-YYYY", "DD/MM/YYYY"), MDY: sep("MM-DD-YYYY", "MM/DD/YYYY"), YMD: sep("YYYY-MM-DD", "YYYY/MM/DD"), MON: "DD MMM YYYY" };

  if (full.includes("DMY") && full.includes("MDY")) return { needed: true, format: "", ambiguous: true, samples };
  if (full.length) return { needed: true, format: byFamily[full[0]], ambiguous: false, samples };
  // Nothing fits every value: suggest the closest and let the preview show the bad rows,
  // unless day-first and month-first tie (then the user must decide)
  const best = Object.keys(scores).sort((a, b) => scores[b] - scores[a])[0];
  if (!scores[best] || scores.DMY === scores.MDY && (best === "DMY" || best === "MDY")) {
    return { needed: true, format: "", ambiguous: true, samples };
  }
  return { needed: true, format: byFamily[best], ambiguous: false, samples };
};

// Excel serial day number -> "YYYY-MM-DD" (days since 1899-12-30, UTC)
export const serialToIso = (n) => {
  const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(n) * 86400000);
  return isNaN(d) ? String(n) : d.toISOString().slice(0, 10);
};

// "2026-12-25" / ISO timestamp / Date -> "25-12-2026".
// Dates saved by imports are UTC midnight (use the UTC day); older records
// were saved at local midnight (use the local day) so neither shifts a day.
export const toDDMMYYYY = (v) => {
  if (!v) return "";
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v)) return v.split("-").reverse().join("-");
  const d = v instanceof Date ? v : new Date(v);
  if (isNaN(d)) return String(v);
  const utcMidnight = d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0;
  const p = (n) => String(n).padStart(2, "0");
  return utcMidnight
    ? `${p(d.getUTCDate())}-${p(d.getUTCMonth() + 1)}-${d.getUTCFullYear()}`
    : `${p(d.getDate())}-${p(d.getMonth() + 1)}-${d.getFullYear()}`;
};
