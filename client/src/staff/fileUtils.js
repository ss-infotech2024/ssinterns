// Spreadsheet helpers for the bulk intern import / export (CSV + XLSX via SheetJS).
import * as XLSX from "xlsx";
import { DEPARTMENTS } from "../constants/departments";

// Column header -> API field. "*" = required.
export const IMPORT_COLUMNS = [
  { header: "Full Name*", field: "name", example: "Riya Sharma" },
  { header: "Email*", field: "email", example: "riya.sharma@example.com" },
  { header: "Mobile*", field: "phone", example: "9876543210" },
  { header: "Department*", field: "department", example: "Development" },
  { header: "Position", field: "position", example: "MERN Intern" },
  { header: "Joining Date", field: "joiningDate", example: "2027-01-05" },
  { header: "Internship End Date", field: "internshipEndDate", example: "2027-04-05" },
  { header: "Work Mode", field: "workMode", example: "WFO" },
  { header: "Batch", field: "batch", example: "Jan-2027" },
  { header: "College", field: "college", example: "COEP Pune" },
  { header: "Degree", field: "degree", example: "B.Tech Computer" },
  { header: "Graduation Year", field: "graduationYear", example: "2027" },
  { header: "Program", field: "program", example: "MERN Stack" },
  { header: "Address", field: "address", example: "Pune, Maharashtra" },
  { header: "Login ID", field: "loginId", example: "" },
  { header: "Password", field: "password", example: "" },
];

const NOTES = [
  ["How to fill this template"],
  ["• Columns marked * are required. One intern per row; keep the header row."],
  [`• Department: ${DEPARTMENTS.map((d) => d.name).join(", ")}`],
  ["• Work Mode: WFO, WFH or Hybrid (blank = WFO)."],
  ["• Dates: YYYY-MM-DD. Joining Date blank = today."],
  ["• Login ID / Password are optional: blank ones are generated and shown after import."],
  ["• Rows whose email or mobile already exists are rejected, never overwritten."],
];

// Normalised header -> field, e.g. "mobile number" / "Mobile*" / "phone" -> phone
const ALIASES = {
  name: ["fullname", "name", "studentname", "internname"],
  email: ["email", "emailid", "emailaddress", "mail"],
  phone: ["mobile", "mobilenumber", "mobileno", "phone", "phonenumber", "contact", "contactnumber"],
  department: ["department", "dept"],
  position: ["position", "role", "designation"],
  joiningDate: ["joiningdate", "startdate", "dateofjoining", "doj"],
  internshipEndDate: ["internshipenddate", "enddate"],
  workMode: ["workmode", "internshipmode", "mode"],
  batch: ["batch"],
  college: ["college", "collegename", "institute"],
  degree: ["degree", "course", "degreecourse"],
  graduationYear: ["graduationyear", "passingyear", "yearofgraduation"],
  program: ["program", "technology", "internshipprogram", "domain"],
  address: ["address", "city"],
  loginId: ["loginid", "username", "login"],
  password: ["password"],
};
const norm = (h) => String(h || "").toLowerCase().replace(/[^a-z0-9]/g, "");
const HEADER_TO_FIELD = Object.fromEntries(
  Object.entries(ALIASES).flatMap(([field, list]) => list.map((a) => [a, field]))
);

export const downloadTemplate = (format) => {
  const header = IMPORT_COLUMNS.map((c) => c.header);
  const example = IMPORT_COLUMNS.map((c) => c.example);
  const ws = XLSX.utils.aoa_to_sheet([header, example]);
  ws["!cols"] = IMPORT_COLUMNS.map((c) => ({ wch: Math.max(14, c.header.length + 2) }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Interns");
  if (format === "csv") {
    XLSX.writeFile(wb, "intern_import_template.csv", { bookType: "csv" });
  } else {
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(NOTES), "Instructions");
    XLSX.writeFile(wb, "intern_import_template.xlsx");
  }
};

const toIsoDate = (v) => {
  if (v instanceof Date && !isNaN(v)) {
    // Use local calendar parts: SheetJS builds dates in local time
    const p = (n) => String(n).padStart(2, "0");
    return `${v.getFullYear()}-${p(v.getMonth() + 1)}-${p(v.getDate())}`;
  }
  return v;
};

/**
 * Reads a .csv / .xlsx / .xls File into API rows.
 * Returns { rows, unknownHeaders, missingRequired }.
 */
export const parseInternFile = async (file) => {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: "array", cellDates: true, raw: false });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  if (!sheet) return { rows: [], unknownHeaders: [], missingRequired: ["Full Name", "Email", "Mobile", "Department"] };

  const matrix = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "", raw: true, blankrows: false });
  const [headerRow = [], ...body] = matrix;
  const fields = headerRow.map((h) => HEADER_TO_FIELD[norm(h)] || null);
  const unknownHeaders = headerRow.filter((h, i) => String(h).trim() && !fields[i]);
  const present = new Set(fields.filter(Boolean));
  const missingRequired = [["name", "Full Name"], ["email", "Email"], ["phone", "Mobile"], ["department", "Department"]]
    .filter(([f]) => !present.has(f)).map(([, label]) => label);

  const rows = [];
  body.forEach((cells, i) => {
    if (!cells.some((c) => String(c ?? "").trim())) return; // skip blank lines
    const row = { _row: i + 2 };
    fields.forEach((f, idx) => {
      if (!f) return;
      let v = cells[idx];
      if (f === "joiningDate" || f === "internshipEndDate") v = toIsoDate(v);
      row[f] = typeof v === "string" ? v.trim() : v;
    });
    rows.push(row);
  });
  return { rows, unknownHeaders, missingRequired };
};

const download = (filename, aoa, format = "csv") => {
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Sheet1");
  XLSX.writeFile(wb, filename, format === "csv" ? { bookType: "csv" } : undefined);
};

// Failed rows with their error messages, in the template's column order
export const downloadFailedRows = (failed, baseName = "import") => {
  const header = ["Row", ...IMPORT_COLUMNS.map((c) => c.header.replace("*", "")), "Errors"];
  const aoa = [header, ...failed.map((f) => [
    f.row, ...IMPORT_COLUMNS.map((c) => (c.field === "password" ? "" : f.data?.[c.field] ?? "")), (f.errors || []).join("; "),
  ])];
  download(`${baseName.replace(/\.[^.]+$/, "")}_failed_rows.csv`, aoa);
};

export const downloadCredentials = (credentials, baseName = "intern") => {
  const aoa = [["Name", "Email", "Login ID", "Password"], ...credentials.map((c) => [c.name, c.email, c.loginId, c.password])];
  download(`${baseName.replace(/\.[^.]+$/, "")}_logins.csv`, aoa);
};

const deptName = (id) => DEPARTMENTS.find((d) => d.id === Number(id))?.name || "";
const day = (d) => (d ? String(d).slice(0, 10) : "");

export const exportInterns = (interns, format = "xlsx") => {
  const header = ["Full Name", "Email", "Mobile", "Department", "Position", "Joining Date", "Internship End Date", "Work Mode",
    "Batch", "College", "Degree", "Graduation Year", "Program", "Address", "Login ID", "Status", "Internship Status", "Added On"];
  const aoa = [header, ...interns.map((i) => [
    i.name, i.email, i.phone || "", deptName(i.department), i.position || "", day(i.joiningDate), day(i.internshipEndDate),
    i.workMode || "WFO", i.batch || "", i.college || "", i.degree || "", i.graduationYear || "", i.program || "", i.address || "",
    i.loginId || "", i.status || "", i.internshipStatus || "Ongoing", day(i.createdAt),
  ])];
  const stamp = new Date().toISOString().slice(0, 10);
  download(`interns_${stamp}.${format}`, aoa, format);
};
