import "dotenv/config";
import path from "node:path";
import fs from "node:fs";
import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import { connectDb } from "./db.js";
import authRoutes from "./routes/auth.js";
import api from "./routes/api.js";
import { warmUp } from "./ai/embeddings.js";
import { Expense, User } from "./models.js";
import { DEMO, seedDemo } from "./seed/seed.js";

const PORT = Number(process.env.PORT || 4000);

await connectDb();
// Re-seed when the demo account is missing or predates the bank statement examples.
const demo = await User.findOne({ email: DEMO.email }).select("_id").lean();
if (!demo || !(await Expense.exists({ user: demo._id, source: "statement" }))) {
  const { count } = await seedDemo();
  console.log(`[seed] created demo account with ${count} expenses`);
}
await warmUp();

const app = express();
app.set("trust proxy", 1);
app.use(cors({ origin: process.env.CLIENT_ORIGIN || "http://localhost:5173", credentials: true }));
app.use(express.json({ limit: "100kb" }));
app.use(cookieParser());
app.use("/api/auth", authRoutes);
app.get("/api/demo", (_req, res) => res.json({ email: DEMO.email, password: DEMO.password }));
app.use("/api", api);

const dist = path.resolve("../client/dist");
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^\/(?!api).*/, (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

app.use((err, _req, res, _next) => {
  if (err?.code === "LIMIT_FILE_SIZE") return res.status(413).json({ error: "That image is larger than 8 MB." });
  console.error(err);
  res.status(500).json({ error: "Something went wrong." });
});

app.listen(PORT, () => console.log(`[server] listening on http://localhost:${PORT}`));
