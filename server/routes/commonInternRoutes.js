// src/routes/commonInternRoutes.js  →  /api/interns
// The common intern database: admins and employers share it.
import { Router } from "express";
import {
  listInterns, getIntern, createIntern, updateIntern, softDeleteIntern, restoreIntern,
  previewImport, commitImport, importHistory, importBatchFailures, internStats,
} from "../controllers/commonInternController.js";
import { staffOnly, adminOnlyStaff } from "../middleware/roles.js";

const router = Router();

router.get("/stats", ...staffOnly, internStats);
router.get("/imports", ...staffOnly, importHistory);
router.get("/imports/:id/failures", ...staffOnly, importBatchFailures);
router.post("/import/preview", ...staffOnly, previewImport);
router.post("/import/commit", ...staffOnly, commitImport);

router.get("/", ...staffOnly, listInterns);
router.post("/", ...staffOnly, createIntern);
router.get("/:id", ...staffOnly, getIntern);
router.patch("/:id", ...staffOnly, updateIntern);
router.delete("/:id", ...staffOnly, softDeleteIntern);
router.post("/:id/restore", ...adminOnlyStaff, restoreIntern);

export default router;
