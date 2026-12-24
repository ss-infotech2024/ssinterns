// src/utils/attendancePolicy.js
// Where an intern may clock in from, decided by the work mode stored on their
// record (never by anything the client sends).
//   WFO    -> must be inside the office geofence (OFFICE_LAT / OFFICE_LNG / ALLOWED_DISTANCE_METERS)
//   Hybrid -> unchanged: the same office geofence check every intern had before
//   WFH    -> no location needed
import { isWithinAllowedRadius } from "./isWithinAllowedRadius.js";

export const OUTSIDE_OFFICE_MESSAGE =
  "You are outside the permitted office location. Please reach the office to mark your attendance.";

export const workModeOf = (employee) => employee?.workMode || "WFO";
export const needsOfficeLocation = (employee) => workModeOf(employee) !== "WFH";

const readCoords = (body = {}) => {
  const { latitude, longitude } = body;
  if (latitude === undefined || longitude === undefined || latitude === null || longitude === null || latitude === "" || longitude === "") {
    return { missing: true };
  }
  const lat = typeof latitude === "number" ? latitude : parseFloat(latitude);
  const lng = typeof longitude === "number" ? longitude : parseFloat(longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) return { invalid: true };
  return { lat, lng };
};

/**
 * Checks the request against the intern's work mode.
 * Returns { ok: true, location } with the attendance.location to store, or
 * { ok: false, status, body } describing the refusal (no record is created).
 */
export const checkClockInLocation = (employee, body = {}) => {
  const mode = workModeOf(employee);
  const c = readCoords(body);

  if (mode === "WFH") {
    // Coordinates are optional; keep valid ones for reference, ignore the rest
    return {
      ok: true,
      location: { name: "Remote (WFH)", coordinates: c.lat !== undefined ? [c.lng, c.lat] : [], distanceFromOffice: null, verified: false },
    };
  }

  if (c.missing) {
    return {
      ok: false, status: 428,
      body: { success: false, needsLocation: true, workMode: mode, message: "Location access is required to mark office attendance. Please allow location access and try again." },
    };
  }
  if (c.invalid) return { ok: false, status: 400, body: { success: false, message: "Invalid location coordinates" } };

  const { isAllowed, distance } = isWithinAllowedRadius(c.lat, c.lng);
  if (!isAllowed && distance === null) {
    return { ok: false, status: 500, body: { success: false, message: "Office location is not configured. Please contact the administrator." } };
  }
  if (!isAllowed) {
    const allowed = parseFloat(process.env.ALLOWED_DISTANCE_METERS) || 200;
    return {
      ok: false, status: 403,
      body: {
        success: false, outsideOffice: true, workMode: mode, distanceFromOffice: distance, allowedRadius: allowed,
        message: `${OUTSIDE_OFFICE_MESSAGE} You are about ${formatDistance(distance)} away (allowed: within ${formatDistance(allowed)}).`,
      },
    };
  }
  const name = typeof body.locationName === "string" && body.locationName.trim() ? body.locationName.trim().slice(0, 100) : "Office";
  return { ok: true, location: { name, coordinates: [c.lng, c.lat], distanceFromOffice: distance, verified: true } };
};

const formatDistance = (m) => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`);
