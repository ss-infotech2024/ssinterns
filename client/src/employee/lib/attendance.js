// Clock-in helpers shared by the dashboard (automatic clock-in) and the
// Attendance page. The server decides from the intern's work mode whether a
// location is needed: we first ask without one, and only read the GPS when
// the server answers that it needs it (WFO / Hybrid). WFH never asks.
import { internFetch } from "../../config/api";

export const getPosition = () =>
  new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(Object.assign(new Error("Location isn't supported on this device, so office attendance can't be marked."), { locationError: true }));
      return;
    }
    // The browser's own timeout doesn't cover an unanswered permission prompt
    const giveUp = setTimeout(() => reject(Object.assign(
      new Error("Location permission wasn't granted. Allow location access for this site to mark office attendance, then retry."),
      { locationError: true }
    )), 20000);
    navigator.geolocation.getCurrentPosition((pos) => { clearTimeout(giveUp); resolve(pos); }, (err) => {
      clearTimeout(giveUp);
      const msg = err.code === 1
        ? "Location permission is blocked. Allow location access for this site to mark office attendance, then try again."
        : "Couldn't get your location. Move to an open area and try again.";
      reject(Object.assign(new Error(msg), { locationError: true }));
    }, { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 });
  });

/**
 * POST a clock-in endpoint ("/attendance/clock-in" or "/attendance/auto-clock-in").
 * Resolves with the server response; rejects with an Error whose
 * `locationError` / `outsideOffice` flags tell the UI to offer a retry.
 */
export const clockInWithLocation = async (path) => {
  try {
    return await internFetch(path, { method: "POST", body: {} });
  } catch (err) {
    if (!err.data?.needsLocation) throw err;
  }
  const pos = await getPosition();
  try {
    return await internFetch(path, {
      method: "POST",
      body: { latitude: pos.coords.latitude, longitude: pos.coords.longitude, locationName: "Current Location" },
    });
  } catch (err) {
    if (err.data?.outsideOffice) err.outsideOffice = true;
    throw err;
  }
};

// Tell open pages (overview, attendance) to refresh after a clock-in/out
export const ATTENDANCE_EVENT = "intern-attendance-updated";
export const announceAttendanceChange = () => window.dispatchEvent(new Event(ATTENDANCE_EVENT));
