import crypto from "node:crypto";
import express from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { User } from "../models.js";

const router = express.Router();
const COOKIE = "sl_token";
const WEEK = 7 * 24 * 60 * 60 * 1000;

if (!process.env.JWT_SECRET && process.env.NODE_ENV === "production") throw new Error("JWT_SECRET must be set in production");
// In development a random secret is fine: sessions just reset when the server restarts.
const SECRET = process.env.JWT_SECRET || crypto.randomBytes(32).toString("hex");

function setSession(res, user) {
  const token = jwt.sign({ sub: user._id.toString() }, SECRET, { expiresIn: "7d" });
  res.cookie(COOKIE, token, {
    httpOnly: true, // not readable from JavaScript, so an XSS bug cannot steal it
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: WEEK,
  });
}

const publicUser = (u) => ({ id: u._id, name: u.name, email: u.email, budgets: Object.fromEntries(u.budgets ?? []) });

/** Middleware: requires a valid session cookie and sets req.userId. */
export function requireAuth(req, res, next) {
  try {
    const { sub } = jwt.verify(req.cookies?.[COOKIE] ?? "", SECRET);
    req.userId = sub;
    next();
  } catch {
    res.status(401).json({ error: "Please sign in." });
  }
}

// Small in-memory limiter for login attempts: 10 per IP per 15 minutes.
const attempts = new Map();
function limitLogin(req, res, next) {
  const now = Date.now();
  const rec = attempts.get(req.ip) ?? { n: 0, reset: now + 15 * 60 * 1000 };
  if (now > rec.reset) Object.assign(rec, { n: 0, reset: now + 15 * 60 * 1000 });
  rec.n += 1;
  attempts.set(req.ip, rec);
  if (rec.n > 10) return res.status(429).json({ error: "Too many attempts. Try again in a few minutes." });
  next();
}

const registerInput = z.object({
  name: z.string().trim().min(1).max(60),
  email: z.email().max(120),
  password: z.string().min(8, "Use at least 8 characters.").max(200),
});

router.post("/register", async (req, res) => {
  const parsed = registerInput.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0].message });
  const { name, email, password } = parsed.data;
  if (await User.exists({ email: email.toLowerCase() })) return res.status(409).json({ error: "An account with this email already exists." });
  const user = await User.create({
    name,
    email,
    passwordHash: await bcrypt.hash(password, 12),
    budgets: { "Food & Dining": 25000, Groceries: 30000, Transport: 15000, Shopping: 15000 },
  });
  setSession(res, user);
  res.status(201).json(publicUser(user));
});

const loginInput = z.object({ email: z.string().max(120), password: z.string().max(200) });

router.post("/login", limitLogin, async (req, res) => {
  const parsed = loginInput.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "Enter your email and password." });
  const user = await User.findOne({ email: parsed.data.email.toLowerCase().trim() }).select("+passwordHash");
  // Same message for unknown email and wrong password, so accounts can't be enumerated.
  if (!user || !(await bcrypt.compare(parsed.data.password, user.passwordHash))) return res.status(401).json({ error: "Email or password is incorrect." });
  setSession(res, user);
  res.json(publicUser(user));
});

router.post("/logout", (_req, res) => {
  res.clearCookie(COOKIE);
  res.status(204).end();
});

router.get("/me", requireAuth, async (req, res) => {
  const user = await User.findById(req.userId);
  if (!user) return res.status(401).json({ error: "Please sign in." });
  res.json(publicUser(user));
});

export default router;
