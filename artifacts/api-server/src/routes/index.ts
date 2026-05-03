import { Router, type IRouter } from "express";
import healthRouter from "./health.js";
import scanRouter from "./scan.js";
import recentRouter from "./recent.js";

const router: IRouter = Router();

router.use(healthRouter);
router.use(scanRouter);
router.use(recentRouter);

export default router;
