// "Development / Technology" options for interns. Keep in sync with
// TECHNOLOGIES in server/utils/internData.js. "Other" lets staff type their own.
export const TECHNOLOGIES = [
  "MERN Stack", "MEAN Stack", "Full Stack Java", "Python / Django", "PHP / Laravel", "React.js", "Node.js",
  "Angular", ".NET", "Android", "Flutter", "UI/UX Design", "Data Science / AI-ML", "Software Testing",
  "Digital Marketing", "Cloud / DevOps",
];
export const OTHER = "Other";

// Is this saved value one of the listed options (any capitalisation)?
export const listedTechnology = (v) => TECHNOLOGIES.find((t) => t.toLowerCase() === String(v || "").trim().toLowerCase());
