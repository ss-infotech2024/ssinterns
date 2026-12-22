// src/utils/dateParse.js
// Strict date parsing for imports. Never guesses: the caller says which format
// the source uses, impossible dates (31/02/2026) are rejected, and the result
// is a UTC-midnight Date (stored as ISO 8601). Keep the format list in sync with
// client/src/staff/dateFormats.js.
export const DATE_FORMATS = [
  "DD-MM-YYYY", "DD/MM/YYYY", "MM-DD-YYYY", "MM/DD/YYYY", "YYYY-MM-DD", "YYYY/MM/DD", "DD MMM YYYY", "EXCEL",
];

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

const build = (y, m, d) => {
  if (!Number.isInteger(y) || y < 1900 || y > 2100) return null;
  if (!Number.isInteger(m) || m < 1 || m > 12) return null;
  if (!Number.isInteger(d) || d < 1 || d > 31) return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  // Reject rollovers such as 31/02 -> 3 March
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return date;
};

// Excel stores dates as days since 1899-12-30 (accounting for its 1900 leap bug)
export const fromExcelSerial = (n) => {
  if (!Number.isFinite(n) || n < 1 || n > 2958465) return null;
  const whole = Math.floor(n);
  const date = new Date(Date.UTC(1899, 11, 30) + whole * 86400000);
  return date.getUTCFullYear() >= 1900 && date.getUTCFullYear() <= 2100 ? date : null;
};

/**
 * Parse one value. Returns { date } on success, { error } when invalid,
 * or { empty: true } for blank cells.
 *  - numbers (and pure 5-digit strings) are Excel serial dates
 *  - "YYYY-MM-DD" (ISO, e.g. real Excel date cells) is unambiguous and always accepted
 *  - anything else must match the selected format exactly (order matters;
 *    "-" and "/" are both accepted as separators for the numeric formats)
 */
export const parseDateWithFormat = (value, format) => {
  if (value === undefined || value === null || String(value).trim() === "") return { empty: true };
  if (value instanceof Date) {
    return isNaN(value) ? { error: "invalid" } : { date: new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate())) };
  }
  if (typeof value === "number" || /^\d{5}(\.\d+)?$/.test(String(value).trim())) {
    const d = fromExcelSerial(Number(value));
    return d ? { date: d } : { error: "invalid" };
  }
  const s = String(value).trim();

  // ISO date (optionally with a time part) is never ambiguous
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/.exec(s);
  if (iso) {
    const d = build(+iso[1], +iso[2], +iso[3]);
    return d ? { date: d } : { error: "invalid" };
  }

  if (!format || format === "EXCEL") return { error: "needs-format" };

  let m;
  switch (format) {
    case "DD-MM-YYYY":
    case "DD/MM/YYYY":
      m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(s);
      return m ? (build(+m[3], +m[2], +m[1]) ? { date: build(+m[3], +m[2], +m[1]) } : { error: "invalid" }) : { error: "format" };
    case "MM-DD-YYYY":
    case "MM/DD/YYYY":
      m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(s);
      return m ? (build(+m[3], +m[1], +m[2]) ? { date: build(+m[3], +m[1], +m[2]) } : { error: "invalid" }) : { error: "format" };
    case "YYYY-MM-DD":
    case "YYYY/MM/DD":
      m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(s);
      return m ? (build(+m[1], +m[2], +m[3]) ? { date: build(+m[1], +m[2], +m[3]) } : { error: "invalid" }) : { error: "format" };
    case "DD MMM YYYY": {
      m = /^(\d{1,2})[\s\-./]+([A-Za-z]{3,9})[\s\-./,]+(\d{4})$/.exec(s);
      if (!m) return { error: "format" };
      const mon = MONTHS.indexOf(m[2].slice(0, 3).toLowerCase());
      const fullOk = m[2].length === 3 || "january february march april may june july august september october november december".split(" ")
        .some((full) => full.startsWith(m[2].toLowerCase()) && m[2].length >= 3);
      if (mon < 0 || !fullOk) return { error: "format" };
      const d = build(+m[3], mon + 1, +m[1]);
      return d ? { date: d } : { error: "invalid" };
    }
    default:
      return { error: "format" };
  }
};

// Human message for a failed parse
export const dateError = (label, value, format, kind) => {
  if (kind === "needs-format") return `${label} "${value}": choose the date format used in the file`;
  if (kind === "format") return `${label} "${value}" does not match the selected format ${format}`;
  return `${label} "${value}" is not a real calendar date`;
};

// DD-MM-YYYY for messages
export const ddmmyyyy = (d) =>
  `${String(d.getUTCDate()).padStart(2, "0")}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${d.getUTCFullYear()}`;
