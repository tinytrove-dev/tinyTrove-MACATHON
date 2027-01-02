import express from "express";
import userAuthRoutes from "./routes/userAuthRoute.js";
import postRoutes from "./routes/postRoute.js";
import contentRoutes from "./routes/contentRoute.js";
import feedRoutes from "./routes/feedRoute.js";
import notificationRoutes from "./routes/notificationRoute.js";
import cors from "cors";

const app = express();

// Raised limit so base64 image uploads fit
app.use(express.json({ limit: "15mb" }));
app.use(cors());

// For the host's health check (and a quick "is the server up?" from a browser)
app.get("/api/health", (req, res) => res.json({ ok: true }));

app.use("/api/user-auth", userAuthRoutes);
app.use("/api/post", postRoutes);
app.use("/api/content", contentRoutes);
app.use("/api/feed", feedRoutes);
app.use("/api/notifications", notificationRoutes);

const port = process.env.PORT || 3000;

const server = app.listen(port, () =>
  console.log(`Server running at localhost:${port}`)
);
