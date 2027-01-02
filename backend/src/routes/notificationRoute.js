import express from "express";
import {
  savePushToken,
  deletePushToken,
  getNotifications,
  getUnreadCount,
  markAllRead,
  getTagAlerts,
  getTagAlert,
  saveTagAlert,
  deleteTagAlert,
  followPost,
  unfollowPost,
} from "../controllers/notificationController.js";
import { requireAuth } from "../middleware/requireAuth.js";

const router = express.Router();

router.use(requireAuth);

router.post("/push-token", savePushToken);
router.delete("/push-token", deletePushToken);

router.get("/", getNotifications);
router.get("/unread-count", getUnreadCount);
router.post("/read", markAllRead);

router.get("/tag-alerts", getTagAlerts);
router.get("/tag-alerts/:tagId", getTagAlert);
router.put("/tag-alerts/:tagId", saveTagAlert);
router.delete("/tag-alerts/:tagId", deleteTagAlert);

router.put("/posts/:postId/follow", followPost);
router.delete("/posts/:postId/follow", unfollowPost);

export default router;
