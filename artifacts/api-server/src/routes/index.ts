import { Router, type IRouter } from "express";
import healthRouter from "./health.js";
import scanRouter from "./scan.js";
import recentRouter from "./recent.js";
import liveCheckRouter from "./liveCheck.js";

const router: IRouter = Router();

router.use(healthRouter);
router.use(scanRouter);
router.use(recentRouter);
router.use(liveCheckRouter);

export default router;
