// src/utils/activity.js
// Best-effort audit logging. A failed log write never fails the request.
import ActivityLog from "../models/activityLogModel.js";

// Who is acting, taken from what the auth middleware loaded from the DB
export const actorFromReq = (req) => {
  if (req.actor) return req.actor;
  if (req.user?.role === "admin") {
    return { id: req.user._id, role: "admin", name: req.user.name || "Admin", email: req.user.email };
  }
  return { role: "system" };
};

export const logActivity = async (actor, { action, entity, entityId, summary, details }) => {
  try {
    await ActivityLog.create({
      actor: { id: actor?.id, role: actor?.role || "system", name: actor?.name, email: actor?.email },
      action,
      entity,
      entityId,
      summary,
      details
    });
  } catch (err) {
    console.error("Activity log error:", err.message);
  }
};
