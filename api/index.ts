/**
 * Pallet OS API monolith. Every runtime route and helper lives in this file
 * so the Vercel function does not depend on sibling modules.
 * Shared types are duplicated here on purpose: do not runtime-import ../shared.
 */
import "dotenv/config";
import express, { type NextFunction, type Request, type Response } from "express";
import mysql, { type Pool, type PoolConnection, type ResultSetHeader, type RowDataPacket } from "mysql2/promise";
import { Resend } from "resend";
import jwt from "jsonwebtoken";
import { AsyncLocalStorage } from "async_hooks";
import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from "crypto";
import { put as putBlob } from "@vercel/blob";
import rateLimit from "express-rate-limit";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import type { VercelRequest, VercelResponse } from "@vercel/node";

type Sql = Pool | PoolConnection;

const OTP_TTL_MS = 10 * 60 * 1000;
const OTP_RESEND_SEC = 60;
const OTP_MAX_ATTEMPTS = 5;
const SESSION_COOKIE = "pallet_session";
const SESSION_DAYS = 30;
const SESSION_MS = SESSION_DAYS * 24 * 60 * 60 * 1000;
const SESSION_RENEW_WITHIN_MS = 15 * 24 * 60 * 60 * 1000;
const DEMO_MS = 24 * 60 * 60 * 1000;
const DEMO_MAX_ACTIVE = 150;
const DEMO_MAX_PER_IP = 8;
const DEMO_MAX_STEPS = 600;

/**
 * Per-request flag. Once a request touches a demo tenant, nothing may leave the building:
 * email, SMS, calls and blob uploads all check inDemo() at their single exit point.
 */
const requestScope = new AsyncLocalStorage<{ demo: boolean }>();

function inDemo() {
  return requestScope.getStore()?.demo === true;
}

function noteTenant(tenant: RowDataPacket | null) {
  const scope = requestScope.getStore();
  if (scope && tenant?.demo_expires_at) scope.demo = true;
}

class HttpError extends Error {
  status: number;
  code: string;
  detail?: Record<string, unknown>;
  constructor(status: number, code: string, detail?: Record<string, unknown>) {
    super(code);
    this.status = status;
    this.code = code;
    this.detail = detail;
  }
}

function jwtSecret() {
  const value = process.env.JWT_SECRET?.trim();
  if (!value) throw new HttpError(500, "errors.server");
  return value;
}

export function notifySandbox(): boolean {
  return process.env.VITEST === "true" || process.env.NOTIFY_SANDBOX === "true";
}

function shouldDeliverEmail(): boolean {
  if (notifySandbox()) return false;
  if (!process.env.RESEND_API_KEY?.trim()) return false;
  if (process.env.NOTIFY_EMAILS === "false") return false;
  return true;
}

function createPool(): Pool {
  const host = process.env.DB_HOST?.trim();
  if (!host) console.error("[api] DB_HOST is not set");
  const sslOff = process.env.DB_SSL === "false";
  const pool = mysql.createPool({
    host,
    port: Number(process.env.DB_PORT || 4000),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    ssl: sslOff ? undefined : { minVersion: "TLSv1.2" },
    waitForConnections: true,
    connectionLimit: process.env.VITEST === "true" ? 2 : 5,
    enableKeepAlive: process.env.VITEST !== "true",
    keepAliveInitialDelay: 10_000,
    idleTimeout: 60_000,
    maxIdle: process.env.VITEST === "true" ? 0 : 5,
    connectTimeout: 20_000,
    timezone: "Z",
    dateStrings: true,
    decimalNumbers: true,
  });
  if (process.env.VITEST === "true") {
    pool.on("connection", (connection) => {
      const stream = (connection as { connection?: { stream?: { unref?: () => void } } }).connection?.stream;
      stream?.unref?.();
    });
  }
  return pool;
}

export const pool = createPool();

const resend = process.env.RESEND_API_KEY ? new Resend(process.env.RESEND_API_KEY) : null;

function senderAddress() {
  const raw = process.env.SMTP_FROM?.trim() || "Pallet OS <no-reply@disruptinglabs.com>";
  const addr = /<([^>]+)>/.exec(raw)?.[1]?.trim() || raw;
  return `Pallet OS <${addr}>`;
}

type EmailAttachment = { filename: string; content: Buffer };

type DryRunEmail = {
  to: string;
  subject: string;
  html: string;
  at: string;
  attachments?: { filename: string; contentBase64: string }[];
};

const emailDryRuns: DryRunEmail[] = [];

export function __testGetEmailDryRuns(): DryRunEmail[] {
  return emailDryRuns.map((row) => ({ ...row }));
}

export function __testClearEmailDryRuns(): void {
  emailDryRuns.length = 0;
}

function sha256(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

function hashEquals(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

function escapeHtml(value: unknown) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function sellablePallets(cases: number, casesPerPallet: number) {
  if (!Number.isFinite(cases) || !Number.isFinite(casesPerPallet) || casesPerPallet <= 0) return 0;
  return Math.floor(Math.max(0, Math.trunc(cases)) / casesPerPallet);
}

export function looseCases(cases: number, casesPerPallet: number) {
  if (!Number.isFinite(casesPerPallet) || casesPerPallet <= 0) return Math.max(0, Math.trunc(cases || 0));
  const whole = Math.max(0, Math.trunc(cases || 0));
  return whole % casesPerPallet;
}

export type SubcontractorPick = {
  id: number;
  name: string;
  status: string;
  palletCapacity: number;
  rateCents: number;
  serviceStates: string[];
  zipPrefixes: string[];
};

export function pickSubcontractor<T extends SubcontractorPick>(
  subs: T[],
  state: string,
  zip: string,
  pallets: number,
): T | null {
  const wantedState = state.trim().toUpperCase();
  const wantedZip = zip.trim();
  const matches = subs.filter((sub) => {
    if (sub.status !== "active") return false;
    if (sub.palletCapacity < pallets) return false;
    const states = sub.serviceStates.map((item) => item.trim().toUpperCase()).filter(Boolean);
    const zips = sub.zipPrefixes.map((item) => item.trim()).filter(Boolean);
    return states.includes(wantedState) || zips.some((prefix) => wantedZip.startsWith(prefix));
  });
  matches.sort((a, b) => a.rateCents - b.rateCents || a.name.localeCompare(b.name));
  return matches[0] ?? null;
}

function splitCsv(value: unknown) {
  return String(value ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function utcDay(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

function addDays(isoDay: string, days: number) {
  const date = new Date(`${isoDay}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function money(cents: number) {
  return (Number(cents || 0) / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
}

function emailShell(input: { eyebrow: string; title: string; bodyHtml: string; footerHtml: string }) {
  return `<!DOCTYPE html>
<html lang="en">
<body style="margin:0;padding:0;background:#e7f2e4;">
  <div style="display:none;max-height:0;overflow:hidden;">${escapeHtml(input.eyebrow)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#e7f2e4;">
    <tr><td align="center" style="padding:28px 12px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#FBF8EF;border-radius:28px;overflow:hidden;">
        <tr><td style="background:#0F3D24;padding:28px 32px 24px;">
          <div style="font-family:Georgia,'Times New Roman',serif;font-size:30px;line-height:1;color:#FBF8EF;">Pallet OS</div>
          <div style="margin-top:8px;font-family:Georgia,'Times New Roman',serif;font-style:italic;font-size:14px;color:#F5B731;">${escapeHtml(input.eyebrow)}</div>
        </td></tr>
        <tr><td style="padding:32px 32px 8px;font-family:Arial,Helvetica,sans-serif;color:#12261B;">
          <h1 style="margin:0 0 16px;font-family:Georgia,'Times New Roman',serif;font-weight:500;font-size:28px;line-height:1.2;color:#0F3D24;">${escapeHtml(input.title)}</h1>
          ${input.bodyHtml}
        </td></tr>
        <tr><td style="padding:8px 32px 28px;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.5;color:#5d6d63;">
          ${input.footerHtml}
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

function codeBlock(code: string) {
  return `<div style="margin:20px 0;border-radius:18px;background:#0F3D24;color:#F5B731;font-family:Georgia,'Times New Roman',serif;font-size:40px;letter-spacing:10px;text-align:center;padding:18px 12px;">${escapeHtml(code)}</div>`;
}

async function sendEmail(opts: { to: string; subject: string; html: string; attachments?: EmailAttachment[] }) {
  const to = opts.to.trim();
  if (!to) return { ok: false as const };
  // A demo desk never sends mail. Outside tests the body is dropped instead of kept in memory.
  if (inDemo() && !notifySandbox()) return { ok: true as const, dryRun: true };
  if (inDemo() || !shouldDeliverEmail() || !resend) {
    emailDryRuns.push({
      to,
      subject: opts.subject,
      html: opts.html,
      at: new Date().toISOString(),
      attachments: opts.attachments?.map((file) => ({
        filename: file.filename,
        contentBase64: file.content.toString("base64"),
      })),
    });
    return { ok: true as const, dryRun: true };
  }
  const result = await resend.emails.send({
    from: senderAddress(),
    to,
    subject: opts.subject,
    html: opts.html,
    attachments: opts.attachments?.map((file) => ({
      filename: file.filename,
      content: file.content,
    })),
  });
  if (result.error) {
    console.error("[email]", result.error);
    return { ok: false as const };
  }
  return { ok: true as const, id: result.data?.id };
}

async function q(conn: Sql, sql: string, params: unknown[] = []) {
  const [rows] = await conn.query<RowDataPacket[]>(sql, params);
  return rows;
}

async function one(conn: Sql, sql: string, params: unknown[] = []) {
  const rows = await q(conn, sql, params);
  return rows[0] ?? null;
}

async function exec(conn: Sql, sql: string, params: unknown[] = []) {
  const [result] = await conn.query<ResultSetHeader>(sql, params);
  return result;
}

// Paid can never exceed invoiced; fully paid is always "paid", and "paid" needs full payment.
function purchaseStatus(invoicedCents: number, paidCents: number, requested: string) {
  if (paidCents > invoicedCents) throw new HttpError(400, "validation.paidOverInvoiced");
  if (invoicedCents > 0 && paidCents === invoicedCents) return "paid";
  if (requested === "paid") return paidCents > 0 ? "partial" : "outstanding";
  return requested;
}

function asDateOrNull(value: unknown) {
  if (value == null || value === "") return null;
  const text = String(value).trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  const date = match ? new Date(`${text}T00:00:00Z`) : null;
  if (!date || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== text) throw new HttpError(400, "validation.date");
  return text;
}

function asServiceStates(value: unknown) {
  const states = splitCsv(value).map((state) => state.toUpperCase());
  if (states.some((state) => !/^[A-Z]{2}$/.test(state))) throw new HttpError(400, "validation.serviceStates");
  return states.join(",").slice(0, 255);
}

function asZipPrefixes(value: unknown) {
  const zips = splitCsv(value);
  if (zips.some((zip) => !/^\d{3,5}$/.test(zip))) throw new HttpError(400, "validation.zipPrefixes");
  return zips.join(",").slice(0, 255);
}

async function withTx<T>(fn: (conn: PoolConnection) => Promise<T>): Promise<T> {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const value = await fn(conn);
    await conn.commit();
    return value;
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}

type Actor = {
  userId: string;
  email: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  avatarUrl: string | null;
  preferredLanguage: "en" | "es";
  superAdmin: boolean;
  tenantId: string;
  role: "owner" | "admin" | "warehouse" | "sales";
  tenantName: string;
  tenantSlug: string;
  demoExpiresAt: string | null;
};

function readToken(req: Request) {
  const header = req.header("authorization") || "";
  if (header.toLowerCase().startsWith("bearer ")) return header.slice(7).trim();
  const cookie = req.header("cookie") || "";
  const match = cookie.match(new RegExp(`(?:^|; )${SESSION_COOKIE}=([^;]+)`));
  if (!match) return "";
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return "";
  }
}

function cookieIsSecure(req: Request) {
  const proto = String(req.header("x-forwarded-proto") || "").split(",")[0].trim();
  return process.env.NODE_ENV === "production" || process.env.VERCEL_ENV === "production" || proto === "https";
}

function sessionCookie(req: Request, token: string, expires: Date, clearing = false) {
  const maxAge = clearing ? 0 : Math.max(60, Math.floor((expires.getTime() - Date.now()) / 1000));
  const parts = [
    `${SESSION_COOKIE}=${clearing ? "" : encodeURIComponent(token)}`,
    "HttpOnly",
    "Path=/",
    "SameSite=Lax",
    `Max-Age=${maxAge}`,
    `Expires=${clearing ? "Thu, 01 Jan 1970 00:00:00 GMT" : expires.toUTCString()}`,
  ];
  if (cookieIsSecure(req)) parts.push("Secure");
  return parts.join("; ");
}

function writeSession(req: Request, res: Response, token: string, expires: Date) {
  res.append("Set-Cookie", sessionCookie(req, token, expires));
}

function clearSession(req: Request, res: Response) {
  res.append("Set-Cookie", sessionCookie(req, "", new Date(0), true));
}

function utcDate(value: unknown) {
  const raw = String(value || "").trim();
  if (!raw) return new Date(0);
  const iso = raw.includes("T") ? raw : raw.replace(" ", "T");
  return new Date(iso.endsWith("Z") ? iso : `${iso}Z`);
}

function actorFromRow(user: RowDataPacket, membership: RowDataPacket): Actor {
  noteTenant(membership);
  return {
    userId: String(user.id),
    email: String(user.email),
    firstName: String(user.first_name),
    lastName: String(user.last_name),
    phone: user.phone ? String(user.phone) : null,
    avatarUrl: user.avatar_url ? String(user.avatar_url) : null,
    preferredLanguage: user.preferred_language === "es" ? "es" : "en",
    superAdmin: Number(user.is_super_admin) === 1,
    tenantId: String(membership.tenant_id),
    role: membership.role,
    tenantName: String(membership.name),
    tenantSlug: String(membership.slug),
    demoExpiresAt: membership.demo_expires_at ? utcDate(membership.demo_expires_at).toISOString() : null,
  };
}

async function membershipFor(userId: string, tenantId: string) {
  return one(
    pool,
    `SELECT m.role, m.status, t.id AS tenant_id, t.name, t.slug, t.demo_expires_at
       FROM tenant_memberships m
       JOIN tenants t ON t.id = m.tenant_id
      WHERE m.user_id = ? AND m.tenant_id = ? AND m.status = 'active'
        AND (t.demo_expires_at IS NULL OR t.demo_expires_at > UTC_TIMESTAMP())`,
    [userId, tenantId],
  );
}

async function actorFromToken(token: string): Promise<Actor> {
  if (!token) throw new HttpError(401, "auth.required");
  let payload: jwt.JwtPayload;
  try {
    payload = jwt.verify(token, jwtSecret()) as jwt.JwtPayload;
  } catch {
    throw new HttpError(401, "auth.required");
  }
  const user = await one(pool, `SELECT * FROM users WHERE id = ? AND status = 'active'`, [payload.sub]);
  if (!user) throw new HttpError(401, "auth.required");
  const membership = await membershipFor(String(user.id), String(payload.tenantId || ""));
  if (!membership) throw new HttpError(403, "auth.forbidden");
  return actorFromRow(user, membership);
}

async function mintSession(req: Request, res: Response, userId: string, tenantId: string) {
  const token = randomBytes(32).toString("hex");
  const expires = new Date(Date.now() + SESSION_MS);
  const agent = String(req.header("user-agent") || "").slice(0, 500) || null;
  await exec(
    pool,
    `INSERT INTO user_sessions (id, user_id, tenant_id, token_hash, ip_address, user_agent, expires_at, last_seen_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())`,
    [randomUUID(), userId, tenantId, sha256(token), clientIp(req) || null, agent, expires],
  );
  writeSession(req, res, token, expires);
  return token;
}

async function actorFromSession(token: string) {
  const row = await one(
    pool,
    `SELECT s.id AS session_id, s.expires_at, s.tenant_id AS session_tenant_id,
            u.id, u.email, u.first_name, u.last_name, u.phone, u.avatar_url, u.preferred_language, u.is_super_admin, u.status
       FROM user_sessions s
       JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ? AND s.is_active = 1 AND s.expires_at > UTC_TIMESTAMP()`,
    [sha256(token)],
  );
  if (!row || String(row.status) !== "active") throw new HttpError(401, "auth.required");
  const membership = await membershipFor(String(row.id), String(row.session_tenant_id));
  if (!membership) throw new HttpError(403, "auth.forbidden");
  return { actor: actorFromRow(row, membership), sessionId: String(row.session_id), expires: utcDate(row.expires_at) };
}

async function touchSession(sessionId: string, expires: Date) {
  if (expires.getTime() - Date.now() < SESSION_RENEW_WITHIN_MS) {
    const next = new Date(Date.now() + SESSION_MS);
    await exec(pool, `UPDATE user_sessions SET expires_at = ?, last_seen_at = UTC_TIMESTAMP() WHERE id = ? AND is_active = 1`, [
      next,
      sessionId,
    ]);
    return next;
  }
  await exec(
    pool,
    `UPDATE user_sessions SET last_seen_at = UTC_TIMESTAMP()
      WHERE id = ? AND (last_seen_at IS NULL OR last_seen_at < DATE_SUB(UTC_TIMESTAMP(), INTERVAL 12 HOUR))`,
    [sessionId],
  );
  return expires;
}

async function requireActor(req: Request) {
  const token = readToken(req);
  if (!token) throw new HttpError(401, "auth.required");
  if (token.includes(".")) return actorFromToken(token);
  return (await actorFromSession(token)).actor;
}

async function restoreSession(req: Request, res: Response) {
  const token = readToken(req);
  if (!token) throw new HttpError(401, "auth.required");
  if (token.includes(".")) {
    const actor = await actorFromToken(token);
    await mintSession(req, res, actor.userId, actor.tenantId);
    return actor;
  }
  const loaded = await actorFromSession(token);
  writeSession(req, res, token, await touchSession(loaded.sessionId, loaded.expires));
  return loaded.actor;
}

function assertRole(actor: Actor, roles: Actor["role"][]) {
  if (actor.superAdmin) return;
  if (!roles.includes(actor.role)) throw new HttpError(403, "auth.forbidden");
}

function publicUser(actor: Actor) {
  return {
    id: actor.userId,
    email: actor.email,
    firstName: actor.firstName,
    lastName: actor.lastName,
    phone: actor.phone,
    avatarUrl: actor.avatarUrl,
    preferredLanguage: actor.preferredLanguage,
    superAdmin: actor.superAdmin,
    role: actor.role,
    tenantId: actor.tenantId,
    tenantName: actor.tenantName,
    tenantSlug: actor.tenantSlug,
    demo: actor.demoExpiresAt ? { expiresAt: actor.demoExpiresAt } : null,
  };
}

type PageQuery = {
  page: number;
  limit: number;
  offset: number;
  q: string;
  like: string;
  sort: string;
  dir: "ASC" | "DESC";
  status: string;
};

function pageQuery(req: Request, allowedSort: Record<string, string>, fallback: string, allowedStatus: string[] = []): PageQuery {
  const page = Math.min(10_000, Math.max(1, Math.trunc(Number(req.query.page) || 1)));
  const limit = Math.min(100, Math.max(1, Math.trunc(Number(req.query.limit) || 25)));
  const q = String(req.query.q || "").trim().slice(0, 80);
  const requested = String(req.query.sort || "");
  const statusRaw = String(req.query.status || "");
  return {
    page,
    limit,
    offset: (page - 1) * limit,
    q,
    like: `%${q.replace(/[\\%_]/g, (char) => `\\${char}`)}%`,
    sort: allowedSort[requested] || fallback,
    dir: String(req.query.dir || "").toLowerCase() === "asc" ? "ASC" : "DESC",
    status: allowedStatus.includes(statusRaw) ? statusRaw : "",
  };
}

function pageMeta(total: number, query: PageQuery) {
  return { page: query.page, limit: query.limit, total, totalPages: Math.max(1, Math.ceil(total / query.limit)) };
}

function decodeProfileImage(value: unknown) {
  const raw = String(value || "").replace(/\s/g, "");
  const match = raw.match(/^data:(image\/(?:jpeg|png|webp));base64,([a-z0-9+/=]+)$/i);
  if (!match) throw new HttpError(400, "validation.image");
  const body = Buffer.from(match[2], "base64");
  if (!body.length || body.length > 1_500_000) throw new HttpError(400, "validation.image");
  const mime = match[1].toLowerCase();
  const ext = mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : "jpg";
  return { body, mime, ext };
}

async function storePublicBlob(filename: string, body: Buffer, mime: string) {
  if (inDemo()) throw new HttpError(403, "demo.unavailable");
  const token = String(process.env.BLOB_READ_WRITE_TOKEN || "").trim();
  if (!token) throw new HttpError(503, "errors.storageNotConfigured");
  const blob = await putBlob(filename, body, { access: "public", token, contentType: mime, addRandomSuffix: true });
  if (!/^https:\/\//i.test(blob.url) || blob.url.length > 500) throw new HttpError(502, "errors.storageFailed");
  return blob.url;
}

function asEmail(value: unknown) {
  const email = String(value ?? "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, "validation.email");
  return email;
}

function asText(value: unknown, code: string, max = 160) {
  const text = String(value ?? "").trim();
  if (!text || text.length > max) throw new HttpError(400, code);
  return text;
}

function optionalText(value: unknown, max = 160) {
  const text = String(value ?? "").trim();
  return text ? text.slice(0, max) : null;
}

function phoneDigits(value: unknown) {
  return String(value ?? "").replace(/\D/g, "");
}

function phoneKey(value: unknown) {
  const digits = phoneDigits(value);
  return digits.length >= 10 ? digits.slice(-10) : "";
}

function smsLineReady() {
  if (inDemo()) return false;
  if (process.env.VITEST === "true") return false;
  return Boolean(process.env.TWILIO_ACCOUNT_SID?.trim() && process.env.TWILIO_AUTH_TOKEN?.trim() && process.env.TWILIO_FROM_NUMBER?.trim());
}

function voiceLineReady() {
  if (process.env.VITEST === "true") return false;
  return smsLineReady() && Boolean(process.env.TWILIO_API_KEY_SID?.trim() && process.env.TWILIO_API_KEY_SECRET?.trim() && process.env.TWILIO_TWIML_APP_SID?.trim());
}

function voiceAccessToken(identity: string) {
  const now = Math.floor(Date.now() / 1000);
  const keySid = process.env.TWILIO_API_KEY_SID!.trim();
  return jwt.sign(
    {
      jti: `${keySid}-${now}`,
      grants: {
        identity,
        voice: {
          incoming: { allow: true },
          outgoing: { application_sid: process.env.TWILIO_TWIML_APP_SID!.trim() },
        },
      },
    },
    process.env.TWILIO_API_KEY_SECRET!.trim(),
    {
      algorithm: "HS256",
      expiresIn: 3600,
      issuer: keySid,
      subject: process.env.TWILIO_ACCOUNT_SID!.trim(),
      header: { alg: "HS256", typ: "JWT", cty: "twilio-fpa;v=1" },
    },
  );
}

async function deliverSms(to: string, body: string, mediaUrl?: string | null) {
  if (inDemo()) return "local" as const;
  if (!smsLineReady()) return "unsent" as const;
  const sid = process.env.TWILIO_ACCOUNT_SID!.trim();
  const token = process.env.TWILIO_AUTH_TOKEN!.trim();
  const params = new URLSearchParams({ To: to, From: process.env.TWILIO_FROM_NUMBER!.trim(), Body: body });
  if (mediaUrl) params.set("MediaUrl", mediaUrl);
  const response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: params,
  });
  return response.ok ? "queued" as const : "failed" as const;
}

function asState(value: unknown, required: boolean) {
  const state = String(value ?? "").trim().toUpperCase();
  if (!state && !required) return null;
  if (!/^[A-Z]{2}$/.test(state)) throw new HttpError(400, "validation.state");
  return state;
}

function asDay(value: unknown) {
  const text = String(value ?? "").trim();
  if (!text) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  const date = match ? new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))) : null;
  if (!date || date.toISOString().slice(0, 10) !== text) throw new HttpError(400, "validation.date");
  return text;
}

function asInt(value: unknown, code: string, min: number, max: number) {
  const number = typeof value === "number" ? value : Number(String(value ?? "").trim());
  if (!Number.isInteger(number) || number < min || number > max) throw new HttpError(400, code);
  return number;
}

function clientIp(req: Request) {
  return (req.ip || "").slice(0, 64);
}

async function logNotification(input: {
  tenantId: string;
  orderId?: number | null;
  template: string;
  recipient: string;
  subject: string;
  status: "sent" | "dry_run" | "failed";
  providerId?: string | null;
}) {
  await exec(
    pool,
    `INSERT INTO notifications (tenant_id, order_id, channel, template_key, recipient, subject, status, provider_id)
     VALUES (?, ?, 'email', ?, ?, ?, ?, ?)`,
    [input.tenantId, input.orderId ?? null, input.template, input.recipient, input.subject, input.status, input.providerId ?? null],
  );
}

// lock=true inside a transaction: a locking read sees the latest committed ledger rather than the
// transaction's snapshot, so parallel orders serialized on the product row cannot oversell.
async function casesOnHand(conn: Sql, tenantId: string, sku: string, lock = false) {
  const row = await one(
    conn,
    `SELECT COALESCE(SUM(cases_delta), 0) AS cases FROM inventory_movements WHERE tenant_id = ? AND sku = ?${lock ? " FOR UPDATE" : ""}`,
    [tenantId, sku],
  );
  return Number(row?.cases || 0);
}

// Physical cases on the floor: the ledger minus open (unpaid, not cancelled) holds, which are still on the floor.
async function physicalCases(conn: Sql, tenantId: string, sku: string) {
  const ledger = await casesOnHand(conn, tenantId, sku, true);
  const held = await one(
    conn,
    `SELECT COALESCE(SUM(m.cases_delta), 0) AS cases FROM inventory_movements m
     JOIN orders o ON o.id = m.order_id
     WHERE m.tenant_id = ? AND m.sku = ? AND m.movement_type = 'reserve' AND o.status = 'awaiting_payment' FOR UPDATE`,
    [tenantId, sku],
  );
  return ledger - Number(held?.cases || 0);
}

const MAX_CENTS = 2_147_483_647;

function mapProduct(row: RowDataPacket, cases: number) {
  const casesPerPallet = Number(row.cases_per_pallet);
  const pallets = sellablePallets(cases, casesPerPallet);
  const price = row.price_per_case_cents == null ? null : Number(row.price_per_case_cents);
  const listed = Number(row.website_listed) === 1;
  return {
    id: String(row.id),
    sku: String(row.sku),
    name: String(row.name),
    sizeLabel: String(row.size_label),
    invoiceLabel: String(row.invoice_label),
    bottlesPerCase: Number(row.bottles_per_case),
    casesPerPallet,
    pricePerCaseCents: price,
    palletPriceCents: price == null ? null : price * casesPerPallet,
    reorderCases: Number(row.reorder_cases),
    casesOnHand: cases,
    sellablePallets: pallets,
    looseCases: looseCases(cases, casesPerPallet),
    bottlesOnHand: cases * Number(row.bottles_per_case),
    websiteListed: listed,
    autoDelisted: Number(row.auto_delisted) === 1,
    belowReorder: cases < Number(row.reorder_cases),
    orderable: Number(row.active) === 1 && listed && price != null && price > 0 && pallets > 0,
  };
}

async function inventoryFor(conn: Sql, tenantId: string) {
  const products = await q(conn, `SELECT * FROM products WHERE tenant_id = ? AND active = 1 ORDER BY sku`, [tenantId]);
  const ledger = await q(conn, `SELECT sku, SUM(cases_delta) AS cases FROM inventory_movements WHERE tenant_id = ? GROUP BY sku`, [tenantId]);
  const cases = new Map(ledger.map((row) => [String(row.sku).toLowerCase(), Number(row.cases || 0)]));
  return products.map((product) => mapProduct(product, cases.get(String(product.sku).toLowerCase()) || 0));
}

type AlertEvent = { kind: "reorder" | "delist"; sku: string; cases: number; pallets: number };

async function refreshSku(conn: Sql, tenantId: string, sku: string): Promise<AlertEvent[]> {
  const product = await one(conn, `SELECT * FROM products WHERE tenant_id = ? AND sku = ? FOR UPDATE`, [tenantId, sku]);
  if (!product) return [];
  const cases = await casesOnHand(conn, tenantId, sku, true);
  const pallets = sellablePallets(cases, Number(product.cases_per_pallet));
  const events: AlertEvent[] = [];
  if (pallets <= 0 && Number(product.website_listed) === 1) {
    await exec(conn, `UPDATE products SET website_listed = 0, auto_delisted = 1 WHERE id = ?`, [product.id]);
  } else if (pallets > 0 && Number(product.auto_delisted) === 1 && product.price_per_case_cents != null) {
    await exec(conn, `UPDATE products SET website_listed = 1, auto_delisted = 0 WHERE id = ?`, [product.id]);
  }

  const openReorder = await one(
    conn,
    `SELECT id FROM stock_alerts WHERE tenant_id = ? AND sku = ? AND kind = 'reorder' AND closed_at IS NULL LIMIT 1`,
    [tenantId, sku],
  );
  if (cases < Number(product.reorder_cases)) {
    if (!openReorder) {
      await exec(conn, `INSERT INTO stock_alerts (tenant_id, sku, kind) VALUES (?, ?, 'reorder')`, [tenantId, sku]);
      events.push({ kind: "reorder", sku, cases, pallets });
    }
  } else if (openReorder) {
    await exec(conn, `UPDATE stock_alerts SET closed_at = UTC_TIMESTAMP() WHERE id = ?`, [openReorder.id]);
  }

  const openDelist = await one(
    conn,
    `SELECT id FROM stock_alerts WHERE tenant_id = ? AND sku = ? AND kind = 'delist' AND closed_at IS NULL LIMIT 1`,
    [tenantId, sku],
  );
  if (pallets <= 0) {
    if (!openDelist) {
      await exec(conn, `INSERT INTO stock_alerts (tenant_id, sku, kind) VALUES (?, ?, 'delist')`, [tenantId, sku]);
      events.push({ kind: "delist", sku, cases, pallets });
    }
  } else if (openDelist) {
    await exec(conn, `UPDATE stock_alerts SET closed_at = UTC_TIMESTAMP() WHERE id = ?`, [openDelist.id]);
  }
  return events;
}

async function sendAlertEmails(tenantId: string, events: AlertEvent[]) {
  if (!events.length) return;
  const tenant = await one(pool, `SELECT * FROM tenants WHERE id = ?`, [tenantId]);
  noteTenant(tenant);
  if (!tenant?.ops_notify_email) return;
  for (const event of events) {
    const title = event.kind === "delist" ? `${event.sku} is off the website` : `${event.sku} is below a full run`;
    const subject = event.kind === "delist" ? `Pallet OS · ${event.sku} delisted` : `Pallet OS · ${event.sku} reorder`;
    const html = emailShell({
      eyebrow: `${tenant.name} · inventory`,
      title,
      footerHtml: tenantFooter(tenant),
      bodyHtml: `<p style="margin:0 0 12px;font-size:16px;line-height:1.5;">${escapeHtml(tenant.ops_contact_name)}, ${escapeHtml(event.sku)} has ${escapeHtml(event.cases)} cases on hand (${escapeHtml(event.pallets)} sellable pallets).</p>
        <p style="margin:0;font-size:16px;line-height:1.5;">${
          event.kind === "delist"
            ? "Available pallets hit zero, so the SKU was pulled off the website. It returns when a receipt covers a full pallet and a case price is set."
            : "That is under one incoming production run. The website still sells whole pallets until the count hits zero."
        }</p>
        <p style="margin:16px 0 0;font-size:14px;color:#5d6d63;">${escapeHtml(tenant.ops_contact_name)}, ${escapeHtml(event.sku)} tiene ${escapeHtml(event.cases)} cajas (${escapeHtml(event.pallets)} tarimas vendibles).</p>`,
    });
    const sent = await sendEmail({ to: String(tenant.ops_notify_email), subject, html });
    await logNotification({
      tenantId,
      template: event.kind === "delist" ? "stock_delist" : "stock_reorder",
      recipient: String(tenant.ops_notify_email),
      subject,
      status: sent.ok ? (sent.dryRun ? "dry_run" : "sent") : "failed",
      providerId: sent.ok && "id" in sent ? sent.id : null,
    });
  }
}

function tenantFooter(tenant: RowDataPacket) {
  const line2 = tenant.address_line2 ? `, ${escapeHtml(tenant.address_line2)}` : "";
  return `${escapeHtml(tenant.legal_name)} · ${escapeHtml(tenant.address_line1)}${line2}<br>${escapeHtml(tenant.city)}, ${escapeHtml(tenant.state)} ${escapeHtml(tenant.postal_code)} · ${escapeHtml(tenant.phone)}<br>Zelle: ${escapeHtml(tenant.zelle_tag)} or ${escapeHtml(tenant.email)}`;
}

function mapSubRow(row: RowDataPacket): SubcontractorPick & { email: string | null; phone: string | null; rateUnit: string; notes: string | null } {
  return {
    id: Number(row.id),
    name: String(row.name),
    status: String(row.status),
    palletCapacity: Number(row.pallet_capacity),
    rateCents: Number(row.rate_cents),
    rateUnit: String(row.rate_unit),
    serviceStates: splitCsv(row.service_states),
    zipPrefixes: splitCsv(row.zip_prefixes),
    email: row.email ? String(row.email) : null,
    phone: row.phone ? String(row.phone) : null,
    notes: row.notes ? String(row.notes) : null,
  };
}

async function orderDetail(conn: Sql, tenantId: string, orderId: number) {
  const row = await one(
    conn,
    `SELECT o.*, c.name AS customer_name, c.company AS customer_company, c.email AS customer_email, c.phone AS customer_phone,
            i.id AS invoice_id, i.number AS invoice_number, i.status AS invoice_status,
            s.name AS subcontractor_name, s.phone AS subcontractor_phone, s.email AS subcontractor_email
       FROM orders o
       LEFT JOIN customers c ON c.id = o.customer_id
       LEFT JOIN invoices i ON i.order_id = o.id
       LEFT JOIN subcontractors s ON s.id = o.subcontractor_id
      WHERE o.tenant_id = ? AND o.id = ?`,
    [tenantId, orderId],
  );
  if (!row) return null;
  const lines = await q(conn, `SELECT * FROM order_lines WHERE order_id = ? ORDER BY id`, [orderId]);
  return mapOrder(row, lines);
}

function mapOrder(row: RowDataPacket, lines: RowDataPacket[]) {
  return {
    id: Number(row.id),
    publicRef: String(row.public_ref),
    status: String(row.status),
    deliveryPreference: String(row.delivery_preference),
    paymentMethod: row.payment_method ? String(row.payment_method) : null,
    paymentStatus: String(row.payment_status),
    subtotalCents: Number(row.subtotal_cents),
    taxCents: Number(row.tax_cents),
    totalCents: Number(row.total_cents),
    shipName: row.ship_name ? String(row.ship_name) : null,
    shipLine1: row.ship_line1 ? String(row.ship_line1) : null,
    shipLine2: row.ship_line2 ? String(row.ship_line2) : null,
    shipCity: row.ship_city ? String(row.ship_city) : null,
    shipState: row.ship_state ? String(row.ship_state) : null,
    shipPostal: row.ship_postal ? String(row.ship_postal) : null,
    dueOn: row.due_on ? String(row.due_on).slice(0, 10) : null,
    paidAt: row.paid_at ? String(row.paid_at) : null,
    notes: row.notes ? String(row.notes) : null,
    customerId: row.customer_id ? String(row.customer_id) : null,
    customerName: row.customer_name ? String(row.customer_name) : null,
    customerCompany: row.customer_company ? String(row.customer_company) : null,
    customerEmail: row.customer_email ? String(row.customer_email) : null,
    customerPhone: row.customer_phone ? String(row.customer_phone) : null,
    invoiceId: row.invoice_id == null ? null : Number(row.invoice_id),
    invoiceNumber: row.invoice_number == null ? null : Number(row.invoice_number),
    invoiceStatus: row.invoice_status ? String(row.invoice_status) : null,
    subcontractorId: row.subcontractor_id == null ? null : Number(row.subcontractor_id),
    subcontractorName: row.subcontractor_name ? String(row.subcontractor_name) : null,
    subcontractorPhone: row.subcontractor_phone ? String(row.subcontractor_phone) : null,
    createdAt: String(row.created_at),
    lines: lines.map((line) => ({
      id: Number(line.id),
      sku: String(line.sku),
      pallets: Number(line.pallets),
      cases: Number(line.cases),
      pricePerCaseCents: Number(line.price_per_case_cents),
      lineTotalCents: Number(line.line_total_cents),
    })),
  };
}

type BuiltLine = {
  sku: string;
  pallets: number;
  cases: number;
  price: number;
  total: number;
  label: string;
};

function parseLines(body: any, products: RowDataPacket[]): BuiltLine[] {
  const raw = Array.isArray(body?.lines) ? body.lines : [];
  if (!raw.length) throw new HttpError(400, "validation.lines");
  const seen = new Set<string>();
  return raw.map((line: any) => {
    const sku = String(line?.sku ?? "").trim();
    if (seen.has(sku)) throw new HttpError(400, "validation.duplicateSku", { sku });
    seen.add(sku);
    const product = products.find((item) => item.sku === sku);
    if (!product) throw new HttpError(404, "products.notFound", { sku });
    const pallets = asInt(line?.pallets, "validation.pallets", 1, 99);
    if (product.price_per_case_cents == null || Number(product.price_per_case_cents) <= 0) {
      throw new HttpError(400, "products.priceRequired", { sku });
    }
    const cases = pallets * Number(product.cases_per_pallet);
    const price = Number(product.price_per_case_cents);
    return { sku, pallets, cases, price, total: cases * price, label: String(product.invoice_label) };
  });
}

async function assertStock(conn: Sql, tenantId: string, products: RowDataPacket[], lines: BuiltLine[]) {
  for (const line of lines) {
    const product = products.find((item) => item.sku === line.sku)!;
    const available = sellablePallets(await casesOnHand(conn, tenantId, line.sku, true), Number(product.cases_per_pallet));
    if (available < line.pallets) {
      throw new HttpError(409, "orders.insufficientStock", {
        sku: line.sku,
        availablePallets: available,
        requestedPallets: line.pallets,
      });
    }
  }
}

function parseShip(body: any, required: boolean) {
  const ship = body?.ship || {};
  const state = asState(ship.state, required);
  const line1 = required ? asText(ship.line1, "validation.address", 160) : optionalText(ship.line1);
  const city = required ? asText(ship.city, "validation.address", 80) : optionalText(ship.city, 80);
  const postal = required ? asText(ship.postal, "validation.address", 20) : optionalText(ship.postal, 20);
  if (required && !state) throw new HttpError(400, "validation.state");
  if (postal && !/^\d{5}(-\d{4})?$/.test(postal)) throw new HttpError(400, "validation.postal");
  return {
    name: optionalText(ship.name),
    line1,
    line2: optionalText(ship.line2),
    city,
    state,
    postal,
  };
}

async function loadActiveSubs(conn: Sql, tenantId: string) {
  const rows = await q(conn, `SELECT * FROM subcontractors WHERE tenant_id = ?`, [tenantId]);
  return rows.map(mapSubRow);
}

async function allocateInvoice(conn: Sql, tenantId: string, order: { id: number; customerId: string | null; total: number; lines: BuiltLine[]; ship: ReturnType<typeof parseShip>; dueOn: string }, customer: RowDataPacket | null) {
  const tenant = await one(conn, `SELECT * FROM tenants WHERE id = ? FOR UPDATE`, [tenantId]);
  if (!tenant) throw new HttpError(404, "records.notFound");
  const number = Number(tenant.next_invoice_number);
  await exec(conn, `UPDATE tenants SET next_invoice_number = ? WHERE id = ?`, [number + 1, tenantId]);
  const address = [order.ship.line1, order.ship.line2, [order.ship.city, order.ship.state, order.ship.postal].filter(Boolean).join(", ")]
    .filter(Boolean)
    .join(", ");
  const issue = utcDay();
  const inserted = await exec(
    conn,
    `INSERT INTO invoices (
      tenant_id, order_id, customer_id, number, status, source, issue_on, due_on,
      subtotal_cents, tax_cents, total_cents, paid_cents,
      bill_name, bill_company, bill_email, bill_phone, bill_address
    ) VALUES (?, ?, ?, ?, 'paid', 'order', ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?)`,
    [
      tenantId,
      order.id,
      order.customerId,
      number,
      issue,
      order.dueOn,
      order.total,
      order.total,
      order.total,
      customer?.name || order.ship.name,
      customer?.company || null,
      customer?.email || null,
      customer?.phone || null,
      address || null,
    ],
  );
  for (const line of order.lines) {
    await exec(
      conn,
      `INSERT INTO invoice_lines (invoice_id, sku, description, quantity_cases, price_per_case_cents, amount_cents)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [inserted.insertId, line.sku, line.label, line.cases, line.price, line.total],
    );
  }
  return { id: Number(inserted.insertId), number };
}

type CreateResult = {
  orderId: number;
  created: boolean;
  events: AlertEvent[];
  notify: "none" | "reserved" | "paid";
};

async function createOrder(input: {
  tenantId: string;
  actorUserId: string | null;
  customerId?: string | null;
  contact?: { name?: string; company?: string; email?: string; phone?: string };
  lines: BuiltLine[];
  products: RowDataPacket[];
  deliveryPreference: "pickup" | "delivery";
  paymentMethod: "card" | "ach" | "zelle" | "check";
  markPaid: boolean;
  ship: ReturnType<typeof parseShip>;
  idempotencyKey: string | null;
  notes: string | null;
}): Promise<CreateResult> {
  if (!input.markPaid && (input.paymentMethod === "card" || input.paymentMethod === "ach")) {
    throw new HttpError(409, "payments.processorUnconfigured");
  }
  return withTx(async (conn) => {
    if (input.idempotencyKey) {
      const existing = await one(conn, `SELECT id FROM orders WHERE tenant_id = ? AND idempotency_key = ?`, [
        input.tenantId,
        input.idempotencyKey,
      ]);
      if (existing) return { orderId: Number(existing.id), created: false, events: [], notify: "none" as const };
    }
    const lockedProducts: RowDataPacket[] = [];
    for (const sku of [...new Set(input.lines.map((line) => line.sku))].sort()) {
      const product = await one(conn, `SELECT * FROM products WHERE tenant_id = ? AND sku = ? AND active = 1 FOR UPDATE`, [
        input.tenantId,
        sku,
      ]);
      if (!product) throw new HttpError(404, "products.notFound", { sku });
      lockedProducts.push(product);
    }
    const lines: BuiltLine[] = input.lines.map((line) => {
      const product = lockedProducts.find((item) => item.sku === line.sku)!;
      if (product.price_per_case_cents == null || Number(product.price_per_case_cents) <= 0) {
        throw new HttpError(400, "products.priceRequired", { sku: line.sku });
      }
      const price = Number(product.price_per_case_cents);
      const cases = line.pallets * Number(product.cases_per_pallet);
      return { ...line, cases, price, total: cases * price, label: String(product.invoice_label) };
    });
    const orderTotal = lines.reduce((sum, line) => sum + line.total, 0);
    if (!Number.isSafeInteger(orderTotal) || orderTotal > MAX_CENTS || lines.some((line) => line.total > MAX_CENTS)) {
      throw new HttpError(400, "validation.total");
    }
    await assertStock(conn, input.tenantId, lockedProducts, lines);
    let customerId = input.customerId || null;
    if (customerId) {
      const owned = await one(conn, `SELECT id FROM customers WHERE id = ? AND tenant_id = ?`, [customerId, input.tenantId]);
      if (!owned) throw new HttpError(404, "records.notFound");
    } else if (input.contact?.name || input.contact?.email) {
      const email = input.contact.email ? asEmail(input.contact.email) : null;
      if (email) {
        const found = await one(conn, `SELECT id FROM customers WHERE tenant_id = ? AND LOWER(email) = ? LIMIT 1`, [
          input.tenantId,
          email,
        ]);
        if (found) customerId = String(found.id);
      }
      if (!customerId) {
        customerId = randomUUID();
        await exec(
          conn,
          `INSERT INTO customers (
            id, tenant_id, kind, name, company, email, phone, address_line1, address_line2, city, state, postal_code, source
          ) VALUES (?, ?, 'account', ?, ?, ?, ?, ?, ?, ?, ?, ?, 'order')`,
          [
            customerId,
            input.tenantId,
            input.contact?.name || input.ship.name || "Wholesale account",
            optionalText(input.contact?.company),
            email,
            optionalText(input.contact?.phone, 40),
            input.ship.line1,
            input.ship.line2,
            input.ship.city,
            input.ship.state,
            input.ship.postal,
          ],
        );
      }
    }
    const total = lines.reduce((sum, line) => sum + line.total, 0);
    const issue = utcDay();
    const dueOn = addDays(issue, 30);
    const ref = `PO${Date.now().toString(36).toUpperCase()}${randomInt(100, 999)}`;
    const inserted = await exec(
      conn,
      `INSERT INTO orders (
        tenant_id, customer_id, public_ref, status, delivery_preference, payment_method, payment_status,
        subtotal_cents, tax_cents, total_cents, ship_name, ship_line1, ship_line2, ship_city, ship_state, ship_postal,
        due_on, notes, idempotency_key
      ) VALUES (?, ?, ?, 'awaiting_payment', ?, ?, 'unpaid', ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        input.tenantId,
        customerId,
        ref,
        input.deliveryPreference,
        input.paymentMethod,
        total,
        total,
        input.ship.name,
        input.ship.line1,
        input.ship.line2,
        input.ship.city,
        input.ship.state,
        input.ship.postal,
        dueOn,
        input.notes,
        input.idempotencyKey,
      ],
    );
    const orderId = Number(inserted.insertId);
    for (const line of lines) {
      await exec(
        conn,
        `INSERT INTO order_lines (order_id, sku, pallets, cases, price_per_case_cents, line_total_cents) VALUES (?, ?, ?, ?, ?, ?)`,
        [orderId, line.sku, line.pallets, line.cases, line.price, line.total],
      );
      await exec(
        conn,
        `INSERT INTO inventory_movements (tenant_id, sku, movement_type, cases_delta, reference, order_id, actor_user_id)
         VALUES (?, ?, 'reserve', ?, ?, ?, ?)`,
        [input.tenantId, line.sku, -line.cases, ref, orderId, input.actorUserId],
      );
    }
    const events: AlertEvent[] = [];
    for (const line of lines) events.push(...(await refreshSku(conn, input.tenantId, line.sku)));
    if (!input.markPaid) return { orderId, created: true, events, notify: "reserved" };
    await settlePaid(conn, input.tenantId, orderId, input.actorUserId, input.paymentMethod);
    return { orderId, created: true, events, notify: "paid" };
  });
}

async function settlePaid(conn: PoolConnection, tenantId: string, orderId: number, actorUserId: string | null, method: string) {
  const order = await one(conn, `SELECT * FROM orders WHERE id = ? AND tenant_id = ? FOR UPDATE`, [orderId, tenantId]);
  if (!order) throw new HttpError(404, "orders.notFound");
  if (order.payment_status === "paid") return;
  if (order.status === "cancelled") throw new HttpError(409, "orders.notPayable");
  const lineRows = await q(conn, `SELECT * FROM order_lines WHERE order_id = ? ORDER BY sku`, [orderId]);
  const skus = lineRows.map((line) => String(line.sku));
  const products = [];
  for (const sku of [...new Set(skus)].sort()) {
    const product = await one(conn, `SELECT * FROM products WHERE tenant_id = ? AND sku = ? FOR UPDATE`, [tenantId, sku]);
    if (!product) throw new HttpError(404, "products.notFound", { sku });
    products.push(product);
  }
  const reserves = await q(
    conn,
    `SELECT sku, SUM(cases_delta) AS cases FROM inventory_movements WHERE order_id = ? AND movement_type = 'reserve' GROUP BY sku`,
    [orderId],
  );
  if (reserves.length) {
    await exec(conn, `UPDATE inventory_movements SET movement_type = 'sale' WHERE order_id = ? AND movement_type = 'reserve'`, [orderId]);
  } else {
    const built: BuiltLine[] = lineRows.map((line) => ({
      sku: String(line.sku),
      pallets: Number(line.pallets),
      cases: Number(line.cases),
      price: Number(line.price_per_case_cents),
      total: Number(line.line_total_cents),
      label: "",
    }));
    await assertStock(conn, tenantId, products, built);
    for (const line of lineRows) {
      await exec(
        conn,
        `INSERT INTO inventory_movements (tenant_id, sku, movement_type, cases_delta, reference, order_id, actor_user_id)
         VALUES (?, ?, 'sale', ?, ?, ?, ?)`,
        [tenantId, line.sku, -Number(line.cases), order.public_ref, orderId, actorUserId],
      );
    }
  }
  const customer = order.customer_id
    ? await one(conn, `SELECT * FROM customers WHERE id = ?`, [order.customer_id])
    : null;
  const built: BuiltLine[] = [];
  for (const line of lineRows) {
    const product = products.find((item) => item.sku === line.sku);
    built.push({
      sku: String(line.sku),
      pallets: Number(line.pallets),
      cases: Number(line.cases),
      price: Number(line.price_per_case_cents),
      total: Number(line.line_total_cents),
      label: String(product?.invoice_label || line.sku),
    });
  }
  const ship = {
    name: order.ship_name ? String(order.ship_name) : null,
    line1: order.ship_line1 ? String(order.ship_line1) : null,
    line2: order.ship_line2 ? String(order.ship_line2) : null,
    city: order.ship_city ? String(order.ship_city) : null,
    state: order.ship_state ? String(order.ship_state) : null,
    postal: order.ship_postal ? String(order.ship_postal) : null,
  };
  const dueOn = order.due_on ? String(order.due_on).slice(0, 10) : addDays(utcDay(), 30);
  const invoice = await allocateInvoice(
    conn,
    tenantId,
    { id: orderId, customerId: order.customer_id ? String(order.customer_id) : null, total: Number(order.total_cents), lines: built, ship, dueOn },
    customer,
  );
  let subcontractorId: number | null = null;
  let status: "paid" | "assigned" = "paid";
  if (order.delivery_preference === "delivery" && ship.state && ship.postal) {
    const totalPallets = built.reduce((sum, line) => sum + line.pallets, 0);
    const chosen = pickSubcontractor(await loadActiveSubs(conn, tenantId), ship.state, ship.postal, totalPallets);
    if (chosen) {
      subcontractorId = chosen.id;
      status = "assigned";
      await exec(conn, `INSERT INTO assignments (order_id, subcontractor_id, status) VALUES (?, ?, 'assigned')`, [orderId, chosen.id]);
    }
  }
  await exec(
    conn,
    `UPDATE orders
        SET status = ?, payment_status = 'paid', payment_method = ?, subcontractor_id = ?, paid_at = UTC_TIMESTAMP()
      WHERE id = ?`,
    [status, method, subcontractorId, orderId],
  );
  await exec(
    conn,
    `INSERT INTO payments (tenant_id, order_id, invoice_id, method, status, amount_cents, processor, received_at, recorded_by)
     VALUES (?, ?, ?, ?, 'succeeded', ?, 'manual', UTC_TIMESTAMP(), ?)`,
    [tenantId, orderId, invoice.id, method, Number(order.total_cents), actorUserId],
  );
  for (const line of built) await refreshSku(conn, tenantId, line.sku);
}

async function buildInvoicePdf(tenantId: string, invoiceId: number) {
  const invoice = await one(pool, `SELECT * FROM invoices WHERE id = ? AND tenant_id = ?`, [invoiceId, tenantId]);
  if (!invoice) throw new HttpError(404, "records.notFound");
  const tenant = await one(pool, `SELECT * FROM tenants WHERE id = ?`, [tenantId]);
  const lines = await q(pool, `SELECT * FROM invoice_lines WHERE invoice_id = ? ORDER BY id`, [invoiceId]);
  const doc = await PDFDocument.create();
  const page = doc.addPage([612, 792]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const tea = rgb(15 / 255, 61 / 255, 36 / 255);
  const amber = rgb(245 / 255, 183 / 255, 49 / 255);
  const ink = rgb(18 / 255, 38 / 255, 27 / 255);
  page.drawRectangle({ x: 0, y: 720, width: 612, height: 72, color: tea });
  page.drawRectangle({ x: 0, y: 716, width: 612, height: 4, color: amber });
  page.drawText("Invoice", { x: 40, y: 748, size: 26, font: bold, color: rgb(1, 1, 1) });
  page.drawText(String(tenant?.legal_name || tenant?.name || ""), { x: 340, y: 756, size: 11, font: bold, color: rgb(1, 1, 1) });
  page.drawText(`${tenant?.address_line1 || ""} ${tenant?.address_line2 || ""}`.trim(), { x: 340, y: 742, size: 9, font, color: rgb(1, 1, 1) });
  page.drawText(`${tenant?.city || ""}, ${tenant?.state || ""} ${tenant?.postal_code || ""}`, { x: 340, y: 730, size: 9, font, color: rgb(1, 1, 1) });
  page.drawText(`Invoice ${invoice.number}`, { x: 40, y: 680, size: 14, font: bold, color: tea });
  page.drawText(`Issued ${String(invoice.issue_on).slice(0, 10)}`, { x: 40, y: 662, size: 10, font, color: ink });
  page.drawText(`Due ${invoice.due_on ? String(invoice.due_on).slice(0, 10) : "on receipt"}`, { x: 40, y: 648, size: 10, font, color: ink });
  const due = Number(invoice.total_cents) - Number(invoice.paid_cents);
  page.drawText(`Amount due ${money(due)}`, { x: 340, y: 670, size: 12, font: bold, color: tea });
  page.drawText("Bill to", { x: 40, y: 610, size: 10, font: bold, color: tea });
  const bill = [invoice.bill_name, invoice.bill_company, invoice.bill_address, invoice.bill_email, invoice.bill_phone].filter(Boolean).map(String);
  bill.forEach((line, index) => page.drawText(line.slice(0, 80), { x: 40, y: 592 - index * 14, size: 10, font, color: ink }));
  let y = 500;
  page.drawText("Description", { x: 40, y, size: 10, font: bold, color: tea });
  page.drawText("Cases", { x: 320, y, size: 10, font: bold, color: tea });
  page.drawText("Price", { x: 400, y, size: 10, font: bold, color: tea });
  page.drawText("Amount", { x: 490, y, size: 10, font: bold, color: tea });
  y -= 18;
  for (const line of lines) {
    page.drawText(String(line.description).slice(0, 42), { x: 40, y, size: 10, font, color: ink });
    page.drawText(String(line.quantity_cases), { x: 320, y, size: 10, font, color: ink });
    page.drawText(line.price_per_case_cents == null ? "n/a" : money(Number(line.price_per_case_cents)), { x: 400, y, size: 10, font, color: ink });
    page.drawText(money(Number(line.amount_cents)), { x: 490, y, size: 10, font, color: ink });
    y -= 16;
  }
  y -= 12;
  page.drawText(`Subtotal ${money(Number(invoice.subtotal_cents))}`, { x: 380, y, size: 10, font, color: ink });
  y -= 14;
  page.drawText(`Tax ${money(Number(invoice.tax_cents))}`, { x: 380, y, size: 10, font, color: ink });
  y -= 14;
  page.drawText(`Total ${money(Number(invoice.total_cents))}`, { x: 380, y, size: 11, font: bold, color: tea });
  y -= 14;
  page.drawText(`Paid ${money(Number(invoice.paid_cents))}`, { x: 380, y, size: 10, font, color: ink });
  if (tenant?.zelle_tag) {
    page.drawText(`Avoid processing fees. Zelle tag: ${String(tenant.zelle_tag)}`, {
      x: 40,
      y: 72,
      size: 10,
      font,
      color: ink,
    });
  }
  if (tenant?.email) page.drawText(String(tenant.email), { x: 40, y: 56, size: 10, font, color: ink });
  return Buffer.from(await doc.save());
}

function lineSummary(lines: { sku: string; pallets: number; cases: number; lineTotalCents: number }[]) {
  return lines
    .map(
      (line) =>
        `<tr>
          <td style="padding:8px 0;border-top:1px solid #e4eadf;">${escapeHtml(line.sku)}</td>
          <td style="padding:8px 0;border-top:1px solid #e4eadf;">${line.pallets} pallets · ${line.cases} cases</td>
          <td style="padding:8px 0;border-top:1px solid #e4eadf;text-align:right;">${escapeHtml(money(line.lineTotalCents))}</td>
        </tr>`,
    )
    .join("");
}

async function sendOrderEmails(tenantId: string, orderId: number, kind: "paid" | "reserved") {
  const order = await orderDetail(pool, tenantId, orderId);
  const tenant = await one(pool, `SELECT * FROM tenants WHERE id = ?`, [tenantId]);
  if (!order || !tenant) return;
  noteTenant(tenant);
  const table = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:14px;">${lineSummary(order.lines)}</table>`;
  if (kind === "reserved" && order.customerEmail) {
    const subject = `Pallet hold ${order.publicRef}`;
    const html = emailShell({
      eyebrow: `${tenant.name} · order hold`,
      title: "Your pallets are held",
      footerHtml: tenantFooter(tenant),
      bodyHtml: `<p style="margin:0 0 12px;font-size:16px;line-height:1.5;">We reserved this order. The invoice is issued when payment is recorded. Due ${escapeHtml(order.dueOn || "")}.</p>
        ${table}
        <p style="margin:16px 0 0;font-size:16px;line-height:1.5;"><strong>Total ${escapeHtml(money(order.totalCents))}</strong></p>
        <p style="margin:12px 0 0;font-size:15px;line-height:1.5;">Zelle: ${escapeHtml(tenant.zelle_tag)} or ${escapeHtml(tenant.email)}. Checks are recorded by the warehouse.</p>
        <p style="margin:12px 0 0;font-size:14px;color:#5d6d63;">Reservamos estas tarimas. La factura sale cuando el pago queda registrado. Vence ${escapeHtml(order.dueOn || "")}.</p>`,
    });
    const sent = await sendEmail({ to: order.customerEmail, subject, html });
    await logNotification({
      tenantId,
      orderId,
      template: "order_hold",
      recipient: order.customerEmail,
      subject,
      status: sent.ok ? (sent.dryRun ? "dry_run" : "sent") : "failed",
      providerId: sent.ok && "id" in sent ? sent.id : null,
    });
  }
  if (kind !== "paid") return;
  let pdf: Buffer | null = null;
  if (order.invoiceId) {
    try {
      pdf = await buildInvoicePdf(tenantId, order.invoiceId);
    } catch (error) {
      console.error("[pdf]", error instanceof Error ? error.message : error);
    }
  }
  const attachment = pdf && order.invoiceNumber ? [{ filename: `Invoice ${order.invoiceNumber}.pdf`, content: pdf }] : undefined;
  if (order.customerEmail) {
    const subject = `Invoice ${order.invoiceNumber || ""} · ${order.publicRef}`.trim();
    const html = emailShell({
      eyebrow: `${tenant.name} · paid order`,
      title: `Invoice ${order.invoiceNumber || ""}`,
      footerHtml: tenantFooter(tenant),
      bodyHtml: `<p style="margin:0 0 12px;font-size:16px;line-height:1.5;">Payment by ${escapeHtml(order.paymentMethod || "manual")} is recorded. This is the same invoice the warehouse uses to pick.</p>
        ${table}
        <p style="margin:16px 0 0;font-size:16px;"><strong>Paid ${escapeHtml(money(order.totalCents))}</strong></p>
        <p style="margin:12px 0 0;font-size:14px;color:#5d6d63;">El pago quedó registrado. Adjuntamos la factura ${escapeHtml(order.invoiceNumber || "")}.</p>`,
    });
    const sent = await sendEmail({ to: order.customerEmail, subject, html, attachments: attachment });
    await logNotification({
      tenantId,
      orderId,
      template: "order_confirmed",
      recipient: order.customerEmail,
      subject,
      status: sent.ok ? (sent.dryRun ? "dry_run" : "sent") : "failed",
      providerId: sent.ok && "id" in sent ? sent.id : null,
    });
  }
  const warehouseSubject = order.subcontractorName
    ? `Pick ${order.invoiceNumber || order.publicRef} · ${order.subcontractorName}`
    : `Pick ${order.invoiceNumber || order.publicRef} · dispatch needed`;
  const handoff = order.subcontractorName
    ? `Hand off to ${escapeHtml(order.subcontractorName)}${order.subcontractorPhone ? ` (${escapeHtml(order.subcontractorPhone)})` : ""}.`
    : order.deliveryPreference === "pickup"
      ? "Customer pickup at the warehouse."
      : "No subcontractor covers this address. Assign one or ship direct.";
  const warehouseHtml = emailShell({
    eyebrow: `${tenant.warehouse_name} · pick ticket`,
    title: `Pick ${order.invoiceNumber || order.publicRef}`,
    footerHtml: tenantFooter(tenant),
    bodyHtml: `<p style="margin:0 0 8px;font-size:16px;">${escapeHtml(order.publicRef)} · ${escapeHtml(order.deliveryPreference)}</p>
      <p style="margin:0 0 12px;font-size:16px;line-height:1.5;">${handoff}</p>
      ${table}
      <p style="margin:12px 0 0;font-size:14px;line-height:1.5;">${escapeHtml(order.shipName || order.customerName || "")}<br>${escapeHtml(order.shipLine1 || "")} ${escapeHtml(order.shipLine2 || "")}<br>${escapeHtml(order.shipCity || "")} ${escapeHtml(order.shipState || "")} ${escapeHtml(order.shipPostal || "")}</p>`,
  });
  const warehouseSent = await sendEmail({
    to: String(tenant.warehouse_email),
    subject: warehouseSubject,
    html: warehouseHtml,
    attachments: attachment,
  });
  await logNotification({
    tenantId,
    orderId,
    template: order.subcontractorName ? "pick_order" : "dispatch_needed",
    recipient: String(tenant.warehouse_email),
    subject: warehouseSubject,
    status: warehouseSent.ok ? (warehouseSent.dryRun ? "dry_run" : "sent") : "failed",
    providerId: warehouseSent.ok && "id" in warehouseSent ? warehouseSent.id : null,
  });
}

function parseOrderBody(body: any, products: RowDataPacket[], staff: boolean) {
  const deliveryPreference = body?.deliveryPreference === "pickup" ? "pickup" : body?.deliveryPreference === "delivery" ? "delivery" : null;
  if (!deliveryPreference) throw new HttpError(400, "validation.delivery");
  const paymentMethod = String(body?.paymentMethod || "");
  if (!["card", "ach", "zelle", "check"].includes(paymentMethod)) throw new HttpError(400, "validation.paymentMethod");
  const ship = parseShip(body, deliveryPreference === "delivery" || !staff);
  const lines = parseLines(body, products);
  return {
    deliveryPreference: deliveryPreference as "pickup" | "delivery",
    paymentMethod: paymentMethod as "card" | "ach" | "zelle" | "check",
    ship,
    lines,
    notes: optionalText(body?.notes, 500),
    idempotencyKey: optionalText(body?.idempotencyKey, 80),
  };
}

function mapCustomer(row: RowDataPacket) {
  return {
    id: String(row.id),
    kind: String(row.kind),
    leadStatus: row.lead_status ? String(row.lead_status) : null,
    name: String(row.name),
    company: row.company ? String(row.company) : null,
    email: row.email ? String(row.email) : null,
    phone: row.phone ? String(row.phone) : null,
    attn: row.attn ? String(row.attn) : null,
    addressLine1: row.address_line1 ? String(row.address_line1) : null,
    addressLine2: row.address_line2 ? String(row.address_line2) : null,
    city: row.city ? String(row.city) : null,
    state: row.state ? String(row.state) : null,
    postalCode: row.postal_code ? String(row.postal_code) : null,
    source: row.source ? String(row.source) : null,
    notes: row.notes ? String(row.notes) : null,
  };
}

async function publicTenant(slug: string) {
  const tenant = await one(
    pool,
    `SELECT * FROM tenants WHERE slug = ? AND (demo_expires_at IS NULL OR demo_expires_at > UTC_TIMESTAMP())`,
    [slug],
  );
  if (!tenant) throw new HttpError(404, "records.notFound");
  noteTenant(tenant);
  return tenant;
}

function mapTenant(row: RowDataPacket) {
  return {
    id: String(row.id),
    slug: String(row.slug),
    name: String(row.name),
    legalName: String(row.legal_name),
    email: String(row.email),
    phone: String(row.phone),
    addressLine1: String(row.address_line1),
    addressLine2: row.address_line2 ? String(row.address_line2) : null,
    city: String(row.city),
    state: String(row.state),
    postalCode: String(row.postal_code),
    zelleTag: String(row.zelle_tag),
    warehouseName: String(row.warehouse_name),
    warehouseEmail: String(row.warehouse_email),
    opsContactName: String(row.ops_contact_name),
    opsNotifyEmail: String(row.ops_notify_email),
    nextInvoiceNumber: Number(row.next_invoice_number),
  };
}

/* ---------- Demo desks ----------------------------------------------------
 * Each visitor gets a private tenant with fictional records, so nothing a lead
 * types is seen by another lead. Rows expire after DEMO_MS and are purged when
 * the next demo opens. Phones use the reserved 555-01xx range and addresses
 * use the reserved .example domain.
 */

type DemoLang = "en" | "es";

const DEMO_PRODUCTS = [
  { sku: "SV-HIB16", en: "Hibiscus tea", es: "Té de jamaica", size: "16 fl oz (473 mL)", bottles: 12, perPallet: 100, price: 1800, reorder: 500, target: 1240 },
  { sku: "SV-LEM16", en: "Lemon black tea", es: "Té negro con limón", size: "16 fl oz (473 mL)", bottles: 12, perPallet: 100, price: 1750, reorder: 500, target: 935 },
  { sku: "SV-GIN12", en: "Ginger ale", es: "Ginger ale", size: "12 fl oz (355 mL)", bottles: 24, perPallet: 96, price: 1560, reorder: 480, target: 1104 },
  { sku: "SV-WTR1L", en: "Spring water", es: "Agua de manantial", size: "33.8 fl oz (1 L)", bottles: 12, perPallet: 80, price: 960, reorder: 400, target: 1512 },
  { sku: "SV-HOR64", en: "Horchata", es: "Horchata", size: "64 fl oz (1.89 L)", bottles: 6, perPallet: 75, price: 2100, reorder: 450, target: 265 },
  { sku: "SV-TAM16", en: "Tamarind", es: "Tamarindo", size: "16 fl oz (473 mL)", bottles: 12, perPallet: 100, price: 1850, reorder: 300, target: 42 },
];

const DEMO_ACCOUNTS: [string, string, string, string, string, string][] = [
  ["Rosa Delgado", "Mercado Del Valle", "418 Orchard Rd", "Fresno", "CA", "93721"],
  ["Tom Whitaker", "Harbor Lane Grocers", "77 Harbor Ln", "Long Beach", "CA", "90802"],
  ["Priya Raman", "Greenleaf Pantry", "1290 Alder St", "Sacramento", "CA", "95814"],
  ["Luis Ortega", "Taqueria Los Pinos Group", "305 Pine Ave", "Bakersfield", "CA", "93301"],
  ["Hannah Cole", "Copper State Foods", "2210 Mesa Dr", "Phoenix", "AZ", "85004"],
  ["Marcus Bell", "Silver Basin Markets", "640 Basin Blvd", "Reno", "NV", "89501"],
  ["Elena Fuentes", "Fuentes Catering", "58 Mission St", "San Diego", "CA", "92101"],
  ["Owen Park", "Parkside Corner Stores", "910 Elm St", "Pasadena", "CA", "91101"],
  ["Dana Brooks", "Red Rock Provisions", "1400 Canyon Rd", "Las Vegas", "NV", "89101"],
  ["Sofia Marin", "Marin Family Restaurants", "233 Olive Ave", "Riverside", "CA", "92501"],
  ["Kenji Mori", "Mori Lunch Counters", "81 Cedar St", "Tucson", "AZ", "85701"],
  ["Grace Whitfield", "Whitfield School Supply", "12 Campus Way", "Irvine", "CA", "92602"],
];

const DEMO_LEADS: [string, string, string, string, string, string][] = [
  ["Andre Lawson", "Lawson Fitness Clubs", "new", "website", "Wants two pallets a month for six clubs.", "Quiere dos tarimas al mes para seis gimnasios."],
  ["Camila Reyes", "Reyes Food Trucks", "new", "instagram", "Asked for a price list in Spanish.", "Pidió la lista de precios en español."],
  ["Noah Sandoval", "Sandoval Events", "qualified", "referral", "Three festivals this spring.", "Tres festivales esta primavera."],
  ["Beth Harmon", "Harmon Hospitality", "qualified", "website", "Needs delivery to Phoenix.", "Necesita entrega en Phoenix."],
  ["Victor Lam", "Lam Wholesale Club", "new", "phone", "Comparing three suppliers.", "Compara tres proveedores."],
  ["Paula Nunez", "Nunez Bakery Cafes", "qualified", "whatsapp", "Sample case delivered.", "Caja de muestra entregada."],
  ["Erik Dahl", "Dahl Office Coffee", "lost", "website", "Only needs single cases.", "Solo necesita cajas sueltas."],
];

const DEMO_INCOMING: Record<DemoLang, string>[] = [
  { en: "Hi, can we add one more pallet to this week's order?", es: "Hola, ¿podemos sumar una tarima más al pedido de esta semana?" },
  { en: "The driver just left. Everything arrived in good shape, thank you.", es: "El chofer acaba de salir. Todo llegó en buen estado, gracias." },
  { en: "Do you have horchata back in stock?", es: "¿Ya tienen horchata otra vez?" },
  { en: "Payment sent by Zelle. Can you confirm you got it?", es: "Ya mandé el pago por Zelle. ¿Me confirman que llegó?" },
  { en: "Could we move the delivery to Thursday morning?", es: "¿Podemos mover la entrega al jueves por la mañana?" },
  { en: "What is the price per pallet if we take four?", es: "¿Cuál es el precio por tarima si llevamos cuatro?" },
];

const DEMO_ANSWERS: Record<DemoLang, string>[] = [
  { en: "Perfect, thank you. That works for us.", es: "Perfecto, gracias. Nos funciona." },
  { en: "Got it. I will place the order from your shop page today.", es: "Entendido. Hoy hago el pedido desde su tienda." },
  { en: "Great, please send the invoice when it is ready.", es: "Muy bien, mándeme la factura cuando esté lista." },
  { en: "Thanks for the quick answer.", es: "Gracias por responder tan rápido." },
];

const DEMO_ARRIVALS: [string, string][] = [
  ["Isabel Navarro", "Navarro Deli Group"],
  ["Peter Holm", "Holm Street Markets"],
  ["Lucia Campos", "Campos Juice Bars"],
  ["Dwayne Carter", "Carter Sports Arenas"],
  ["Mei Tanaka", "Tanaka Noodle Houses"],
  ["Felipe Soto", "Soto Family Markets"],
];

function demoPhone(index: number) {
  return `+1 ${["559", "562", "916", "661", "602", "775", "619", "626", "702", "951", "520", "949"][index % 12]} 555-01${String(10 + (index % 90)).padStart(2, "0")}`;
}

function demoEmail(name: string) {
  return `${name.toLowerCase().normalize("NFD").replace(/[^a-z]+/g, ".")}@demo.example`;
}

async function bulkInsert(conn: Sql, table: string, columns: string[], rows: unknown[][]) {
  if (rows.length) await conn.query(`INSERT INTO ${table} (${columns.join(", ")}) VALUES ?`, [rows]);
}

async function purgeExpiredDemos() {
  const stale = await q(pool, `SELECT id FROM tenants WHERE demo_expires_at IS NOT NULL AND demo_expires_at < UTC_TIMESTAMP() LIMIT 5`);
  if (!stale.length) return;
  const ids = stale.map((row) => row.id);
  await exec(
    pool,
    `DELETE FROM users
      WHERE id IN (SELECT user_id FROM tenant_memberships WHERE tenant_id IN (?))
        AND id NOT IN (SELECT m.user_id FROM tenant_memberships m JOIN tenants t ON t.id = m.tenant_id WHERE t.demo_expires_at IS NULL)`,
    [ids],
  );
  await exec(pool, `DELETE FROM tenants WHERE id IN (?) AND demo_expires_at IS NOT NULL`, [ids]);
}

async function createDemo(lang: DemoLang) {
  const stamp = randomBytes(5).toString("hex");
  const testing = process.env.VITEST === "true";
  const tenantId = randomUUID();
  const userId = randomUUID();
  const now = Date.now();
  const ago = (days: number, hours = 0) => new Date(now - days * 86_400_000 - hours * 3_600_000);
  const say = (en: string, es: string) => (lang === "es" ? es : en);

  // The tenant is unreachable until its session is minted, so independent inserts run side by side.
  const conn = pool;
  const jobs: Promise<unknown>[] = [];
  const run = <T,>(job: Promise<T>) => {
    job.catch(() => undefined);
    jobs.push(job);
    return job;
  };
  try {
    const userReady = run(exec(
      conn,
      `INSERT INTO users (id, email, first_name, last_name, phone, preferred_language, status) VALUES (?, ?, 'Maya', 'Torres', '+1 559 555-0100', ?, 'active')`,
      [userId, testing ? `maya-${stamp}@example.test` : `maya-${stamp}@demo.example`, lang],
    ));
    await exec(
      conn,
      `INSERT INTO tenants (
        id, slug, name, legal_name, email, phone, address_line1, address_line2, city, state, postal_code,
        zelle_tag, warehouse_name, warehouse_email, ops_contact_name, ops_notify_email, next_invoice_number, demo_expires_at
      ) VALUES (?, ?, 'Sierra Vista Drinks', 'Sierra Vista Drinks LLC', 'hello@demo.example', '+1 559 555-0100', '200 Demo Dock Rd', 'Bay 4',
        'Fresno', 'CA', '93706', 'sierravistademo', ?, 'warehouse@demo.example', 'Maya Torres', 'ops@demo.example', 2001, ?)`,
      [tenantId, `${testing ? "po-demo" : "demo"}-${stamp}`, say("Fresno warehouse", "Almacén Fresno"), new Date(now + DEMO_MS)],
    );
    await userReady;
    run(exec(conn, `INSERT INTO tenant_memberships (tenant_id, user_id, role) VALUES (?, ?, 'owner')`, [tenantId, userId]));

    run(bulkInsert(
      conn,
      "products",
      ["id", "tenant_id", "sku", "name", "size_label", "invoice_label", "bottles_per_case", "cases_per_pallet", "price_per_case_cents", "reorder_cases", "website_listed", "auto_delisted"],
      DEMO_PRODUCTS.map((item) => {
        const out = item.target < item.perPallet;
        const name = say(item.en, item.es);
        return [randomUUID(), tenantId, item.sku, name, `${name} · ${item.size}`, `${name} ${item.bottles} / ${item.size}`, item.bottles, item.perPallet, item.price, item.reorder, out ? 0 : 1, out ? 1 : 0];
      }),
    ));

    const accounts = DEMO_ACCOUNTS.map(([name, company, line1, city, state, postal], index) => ({
      id: randomUUID(), name, company, line1, city, state, postal, email: demoEmail(name), phone: demoPhone(index), at: ago(index * 2, index),
    }));
    const leads = DEMO_LEADS.map(([name, company, status, source, en, es], index) => ({
      id: randomUUID(), name, company, status, source, notes: say(en, es), email: demoEmail(name), phone: demoPhone(20 + index), at: ago(index, index + 1),
    }));
    const customersReady = run(bulkInsert(
      conn,
      "customers",
      ["id", "tenant_id", "kind", "lead_status", "name", "company", "email", "phone", "address_line1", "city", "state", "postal_code", "source", "notes", "created_at", "updated_at"],
      [
        ...accounts.map((row) => [row.id, tenantId, "account", null, row.name, row.company, row.email, row.phone, row.line1, row.city, row.state, row.postal, "order", null, ago(60), row.at]),
        ...leads.map((row) => [row.id, tenantId, "lead", row.status, row.name, row.company, row.email, row.phone, null, null, null, null, row.source, row.notes, row.at, row.at]),
      ],
    ));
    run(bulkInsert(
      conn,
      "contacts",
      ["id", "tenant_id", "first_name", "last_name", "email", "phone", "city", "state", "preferred_language", "notes"],
      ([
        ["Teresa", "Vega", "Fresno", "CA", "es", say("Night shift lead at the dock.", "Encargada del turno de noche en el andén.")],
        ["Jordan", "Pike", "Reno", "NV", "en", say("Buyer for two store groups.", "Compra para dos grupos de tiendas.")],
        ["Amara", "Osei", "Phoenix", "AZ", "en", say("Met at the beverage expo.", "Contacto de la expo de bebidas.")],
        ["Ricardo", "Luna", "San Diego", "CA", "es", say("Prefers WhatsApp.", "Prefiere WhatsApp.")],
        ["Claire", "Dubois", "Irvine", "CA", "en", say("School district purchasing.", "Compras del distrito escolar.")],
        ["Mateo", "Cruz", "Tucson", "AZ", "es", say("Runs a small restaurant group.", "Dirige un grupo de restaurantes.")],
      ] as string[][]).map(([first, last, city, state, language, notes], index) => [randomUUID(), tenantId, first, last, demoEmail(`${first} ${last}`), demoPhone(40 + index), city, state, language, notes]),
    ));
    run(bulkInsert(
      conn,
      "message_templates",
      ["id", "tenant_id", "title", "category", "body_en", "body_es", "use_count"],
      [
        [randomUUID(), tenantId, say("Welcome", "Bienvenida"), "welcome", "Hi {{firstName}}, thanks for writing. We sell by the full pallet and deliver across CA, NV and AZ.", "Hola {{firstName}}, gracias por escribir. Vendemos por tarima completa y entregamos en CA, NV y AZ.", 42],
        [randomUUID(), tenantId, say("Payment reminder", "Recordatorio de pago"), "reminder", "Hi {{firstName}}, your pallets are held. We release them as soon as the payment is in.", "Hola {{firstName}}, sus tarimas están apartadas. Las liberamos en cuanto llegue el pago.", 27],
        [randomUUID(), tenantId, say("Out for delivery", "En camino"), "status_update", "Good news {{firstName}}, your order was picked up and is on its way.", "Buenas noticias {{firstName}}, su pedido ya salió y va en camino.", 63],
        [randomUUID(), tenantId, say("Follow up", "Seguimiento"), "follow_up", "Hi {{firstName}}, did the last delivery arrive in good shape?", "Hola {{firstName}}, ¿la última entrega llegó en buen estado?", 18],
        [randomUUID(), tenantId, say("Book a pickup", "Agendar recolección"), "scheduling", "Our dock is open Monday to Friday, 7 AM to 3 PM. Which day works for you?", "El andén abre de lunes a viernes, de 7 AM a 3 PM. ¿Qué día le conviene?", 11],
      ],
    ));
    const subsReady = run(bulkInsert(
      conn,
      "subcontractors",
      ["tenant_id", "name", "email", "phone", "pallet_capacity", "rate_cents", "rate_unit", "status", "service_states", "zip_prefixes", "notes"],
      [
        [tenantId, "Golden Mile Freight", "dispatch.golden@demo.example", demoPhone(60), 12, 6500, "pallet", "active", "CA", "", say("Next-day in California.", "Entrega al día siguiente en California.")],
        [tenantId, "Desert Line Carriers", "dispatch.desert@demo.example", demoPhone(61), 20, 9200, "pallet", "active", "AZ,NV", "", say("Runs Tuesday and Friday.", "Sale martes y viernes.")],
        [tenantId, "Bay Hopper Logistics", "dispatch.bay@demo.example", demoPhone(62), 6, 7800, "pallet", "paused", "CA", "940,941,945", say("Paused until March.", "En pausa hasta marzo.")],
        [tenantId, "Tri Valley Haul", "dispatch.tri@demo.example", demoPhone(63), 10, 7100, "pallet", "onboarding", "CA", "", say("Waiting on insurance papers.", "Faltan los papeles del seguro.")],
      ],
    ));
    await Promise.all([subsReady, customersReady]);
    const subs = await q(conn, `SELECT id, name FROM subcontractors WHERE tenant_id = ?`, [tenantId]);
    const carrierFor = (state: string) => Number(subs.find((row) => row.name === (state === "CA" ? "Golden Mile Freight" : "Desert Line Carriers"))!.id);

    // Oldest first, so invoice numbers follow the calendar.
    const plan = [
      ...Array.from({ length: 16 }, (_, index) => (index === 5 || index === 11 ? "cancelled" : "delivered")),
      "picked_up", "picked_up", "picked_up", "assigned", "assigned", "paid", "paid", "awaiting_payment", "awaiting_payment", "awaiting_payment",
    ];
    const refStamp = randomInt(36 ** 4, 36 ** 5).toString(36).toUpperCase();
    const sellable = DEMO_PRODUCTS.slice(0, 5);
    const orders = plan.map((status, index) => {
      const buyer = accounts[(index * 5) % accounts.length];
      const main = sellable[(index * 3) % sellable.length];
      const extra = sellable[(index * 3 + 2) % sellable.length];
      const lines = [{ item: main, pallets: 1 + ((index * 7) % 4) }, ...(index % 3 === 0 ? [{ item: extra, pallets: 1 + (index % 2) }] : [])].map(({ item, pallets }) => ({
        item, pallets, cases: pallets * item.perPallet, total: pallets * item.perPallet * item.price,
      }));
      const delivery = status === "assigned" || (status !== "paid" && index % 3 !== 1);
      const at = index < 23 ? ago(29 - index * 1.25, (index * 5) % 9) : new Date(now - (26 - index) * 47 * 60_000);
      return {
        ref: `PO${refStamp}${101 + index}`,
        status, buyer, lines, delivery, at,
        paid: !["cancelled", "awaiting_payment"].includes(status),
        method: ["zelle", "check", "zelle", "ach"][index % 4],
        total: lines.reduce((sum, line) => sum + line.total, 0),
        carrier: delivery && !["cancelled", "awaiting_payment"].includes(status) ? carrierFor(buyer.state) : null,
      };
    });
    const ordersReady = run(bulkInsert(
      conn,
      "orders",
      ["tenant_id", "customer_id", "public_ref", "status", "delivery_preference", "payment_method", "payment_status", "subtotal_cents", "total_cents", "ship_name", "ship_line1", "ship_city", "ship_state", "ship_postal", "subcontractor_id", "due_on", "paid_at", "created_at"],
      orders.map((row) => [tenantId, row.buyer.id, row.ref, row.status, row.delivery ? "delivery" : "pickup", row.method, row.paid ? "paid" : "unpaid", row.total, row.total, row.buyer.name, row.buyer.line1, row.buyer.city, row.buyer.state, row.buyer.postal, row.carrier, addDays(utcDay(row.at), 30), row.paid ? row.at : null, row.at]),
    ));
    await ordersReady;
    const orderIds = new Map((await q(conn, `SELECT id, public_ref FROM orders WHERE tenant_id = ?`, [tenantId])).map((row) => [String(row.public_ref), Number(row.id)]));
    run(bulkInsert(
      conn,
      "order_lines",
      ["order_id", "sku", "pallets", "cases", "price_per_case_cents", "line_total_cents"],
      orders.flatMap((row) => row.lines.map((line) => [orderIds.get(row.ref), line.item.sku, line.pallets, line.cases, line.item.price, line.total])),
    ));
    run(bulkInsert(
      conn,
      "assignments",
      ["order_id", "subcontractor_id", "status"],
      orders.filter((row) => row.carrier).map((row) => [orderIds.get(row.ref), row.carrier, row.status]),
    ));

    const paidOrders = orders.filter((row) => row.paid).map((row, index) => ({ ...row, number: 2001 + index }));
    const nextNumber = 2001 + paidOrders.length;
    const openBills = [
      { buyer: accounts[4], item: DEMO_PRODUCTS[0], cases: 300, paid: 0, days: 12 },
      { buyer: accounts[8], item: DEMO_PRODUCTS[3], cases: 480, paid: 0.5, days: 8 },
      { buyer: accounts[1], item: DEMO_PRODUCTS[2], cases: 192, paid: 0, days: 3 },
    ].map((bill, index) => ({ ...bill, number: nextNumber + index, total: bill.cases * bill.item.price }));
    const billTo = (buyer: (typeof accounts)[number]) => [buyer.name, buyer.company, buyer.email, buyer.phone, `${buyer.line1}, ${buyer.city}, ${buyer.state} ${buyer.postal}`];
    const invoicesReady = run(bulkInsert(
      conn,
      "invoices",
      ["tenant_id", "order_id", "customer_id", "number", "status", "source", "issue_on", "due_on", "subtotal_cents", "total_cents", "paid_cents", "bill_name", "bill_company", "bill_email", "bill_phone", "bill_address"],
      [
        ...paidOrders.map((row) => [tenantId, orderIds.get(row.ref), row.buyer.id, row.number, "paid", "order", utcDay(row.at), addDays(utcDay(row.at), 30), row.total, row.total, row.total, ...billTo(row.buyer)]),
        ...openBills.map((bill) => [tenantId, null, bill.buyer.id, bill.number, "outstanding", "import", utcDay(ago(bill.days)), addDays(utcDay(ago(bill.days)), 30), bill.total, bill.total, Math.round(bill.total * bill.paid), ...billTo(bill.buyer)]),
      ],
    ));
    await invoicesReady;
    const invoiceIds = new Map((await q(conn, `SELECT id, number FROM invoices WHERE tenant_id = ?`, [tenantId])).map((row) => [Number(row.number), Number(row.id)]));
    run(bulkInsert(
      conn,
      "invoice_lines",
      ["invoice_id", "sku", "description", "quantity_cases", "price_per_case_cents", "amount_cents"],
      [
        ...paidOrders.flatMap((row) => row.lines.map((line) => [invoiceIds.get(row.number), line.item.sku, `${say(line.item.en, line.item.es)} ${line.item.bottles} / ${line.item.size}`, line.cases, line.item.price, line.total])),
        ...openBills.map((bill) => [invoiceIds.get(bill.number), bill.item.sku, `${say(bill.item.en, bill.item.es)} ${bill.item.bottles} / ${bill.item.size}`, bill.cases, bill.item.price, bill.total]),
      ],
    ));
    run(bulkInsert(
      conn,
      "payments",
      ["tenant_id", "order_id", "invoice_id", "method", "status", "amount_cents", "received_at", "recorded_by"],
      paidOrders.map((row) => [tenantId, orderIds.get(row.ref), invoiceIds.get(row.number), row.method, "succeeded", row.total, row.at, userId]),
    ));
    run(exec(conn, `UPDATE tenants SET next_invoice_number = ? WHERE id = ?`, [nextNumber + openBills.length, tenantId]));

    // Receipts are sized so the ledger lands on each product's target after every sale and hold.
    const vendor = say("Sierra Vista bottling line", "Línea de envasado Sierra Vista");
    const shares = [0.4, 0.3, 0.2, 0.1];
    const receipts = DEMO_PRODUCTS.map((item) => {
      const sold = orders.filter((row) => row.status !== "cancelled").flatMap((row) => row.lines).filter((line) => line.item.sku === item.sku).reduce((sum, line) => sum + line.cases, 0);
      const need = item.target + sold;
      const parts = shares.map((share) => Math.floor(need * share));
      parts[0] += need - parts.reduce((sum, value) => sum + value, 0);
      return { sku: item.sku, parts };
    });
    const runs = shares.map((_, index) => ({ series: String(301 + index), at: ago(33 - index * 8) }));
    const runsReady = run(bulkInsert(conn, "inbound_shipments", ["tenant_id", "series", "vendor", "received_on", "posted", "created_at"], runs.map((run) => [tenantId, run.series, vendor, utcDay(run.at), 1, run.at])));
    await runsReady;
    const runIds = new Map((await q(conn, `SELECT id, series FROM inbound_shipments WHERE tenant_id = ?`, [tenantId])).map((row) => [String(row.series), Number(row.id)]));
    run(bulkInsert(
      conn,
      "shipment_lines",
      ["shipment_id", "sku", "cases"],
      runs.flatMap((run, index) => receipts.map((row) => [runIds.get(run.series), row.sku, row.parts[index]])),
    ));
    run(bulkInsert(
      conn,
      "inventory_movements",
      ["tenant_id", "sku", "movement_type", "cases_delta", "reference", "shipment_id", "order_id", "actor_user_id", "created_at"],
      [
        ...runs.flatMap((run, index) => receipts.map((row) => [tenantId, row.sku, "receipt", row.parts[index], run.series, runIds.get(run.series), null, userId, run.at])),
        ...orders.flatMap((row) => row.lines.flatMap((line) => {
          const base = (type: string, cases: number) => [tenantId, line.item.sku, type, cases, row.ref, null, orderIds.get(row.ref), userId, row.at];
          if (row.status === "cancelled") return [base("reserve", -line.cases), base("release", line.cases)];
          return [base(row.paid ? "sale" : "reserve", -line.cases)];
        })),
      ],
    ));
    run(bulkInsert(
      conn,
      "purchase_orders",
      ["tenant_id", "series", "vendor", "buyer", "invoiced_cents", "paid_cents", "status", "paid_on"],
      [
        [tenantId, "301", vendor, "Maya Torres", 4_860_000, 4_860_000, "paid", utcDay(ago(20))],
        [tenantId, "302", vendor, "Maya Torres", 3_725_000, 3_725_000, "paid", utcDay(ago(11))],
        [tenantId, "303", vendor, "Maya Torres", 2_540_000, 1_270_000, "partial", null],
        [tenantId, "304", vendor, "Maya Torres", 1_390_000, 0, "outstanding", null],
      ],
    ));
    run(bulkInsert(
      conn,
      "stock_alerts",
      ["tenant_id", "sku", "kind"],
      DEMO_PRODUCTS.flatMap((item) => [
        ...(item.target < item.reorder ? [[tenantId, item.sku, "reorder"]] : []),
        ...(item.target < item.perPallet ? [[tenantId, item.sku, "delist"]] : []),
      ]),
    ));

    type Chat = { name: string; phone: string | null; channel: string; customerId: string | null; mine: boolean; unread: number; minutes: number; lines: ["in" | "out" | "note", string][] };
    const chats: Chat[] = [
      { name: accounts[0].name, phone: accounts[0].phone, channel: "sms", customerId: accounts[0].id, mine: true, unread: 1, minutes: 6, lines: [
        ["in", say("Good morning. Are the hibiscus pallets still on for today?", "Buenos días. ¿Siguen en pie las tarimas de jamaica para hoy?")],
        ["out", say("Yes. Golden Mile picks them up at 10.", "Sí. Golden Mile las recoge a las 10.")],
        ["in", say("Perfect. We will have the dock open.", "Perfecto. Tendremos el andén abierto.")],
      ] },
      { name: leads[1].name, phone: null, channel: "instagram", customerId: leads[1].id, mine: false, unread: 2, minutes: 18, lines: [
        ["in", say("Hi! I saw your horchata post. Do you sell to food trucks?", "¡Hola! Vi su publicación de la horchata. ¿Venden a food trucks?")],
        ["in", say("We have five trucks in Fresno.", "Tenemos cinco camiones en Fresno.")],
      ] },
      { name: accounts[4].name, phone: accounts[4].phone, channel: "whatsapp", customerId: accounts[4].id, mine: true, unread: 0, minutes: 95, lines: [
        ["in", say("Can Desert Line deliver before noon on Friday?", "¿Desert Line puede entregar antes del mediodía el viernes?")],
        ["note", say("Ask dispatch. They run Tuesday and Friday.", "Preguntar a despacho. Salen martes y viernes.")],
        ["out", say("Confirmed. Friday, 9 to 11 AM.", "Confirmado. Viernes, de 9 a 11 AM.")],
      ] },
      { name: leads[0].name, phone: leads[0].phone, channel: "website", customerId: leads[0].id, mine: false, unread: 1, minutes: 140, lines: [
        ["in", say("We run six gyms and need two pallets of water a month. Who can I talk to?", "Tenemos seis gimnasios y necesitamos dos tarimas de agua al mes. ¿Con quién hablo?")],
      ] },
      { name: accounts[7].name, phone: accounts[7].phone, channel: "sms", customerId: accounts[7].id, mine: false, unread: 0, minutes: 320, lines: [
        ["out", say("Hi Owen, your pallets are held. We release them when the payment is in.", "Hola Owen, sus tarimas están apartadas. Las liberamos cuando llegue el pago.")],
        ["in", say("Sending the Zelle this afternoon.", "Mando el Zelle esta tarde.")],
        ["out", say("Thank you. We will confirm here.", "Gracias. Le confirmamos por aquí.")],
      ] },
      { name: "Teresa Vega", phone: demoPhone(40), channel: "facebook", customerId: null, mine: false, unread: 0, minutes: 1500, lines: [
        ["in", say("Is the dock open on Saturday?", "¿El andén abre el sábado?")],
        ["out", say("Monday to Friday, 7 AM to 3 PM.", "De lunes a viernes, de 7 AM a 3 PM.")],
      ] },
    ];
    const threadsReady = run(bulkInsert(
      conn,
      "inbox_threads",
      ["tenant_id", "channel", "contact_name", "contact_phone", "customer_id", "assigned_user_id", "status", "unread_count", "last_message_at"],
      chats.map((chat) => [tenantId, chat.channel, chat.name, chat.phone, chat.customerId, chat.mine ? userId : null, "open", chat.unread, new Date(now - chat.minutes * 60_000)]),
    ));
    await threadsReady;
    const threadIds = new Map((await q(conn, `SELECT id, contact_name FROM inbox_threads WHERE tenant_id = ?`, [tenantId])).map((row) => [String(row.contact_name), Number(row.id)]));
    run(bulkInsert(
      conn,
      "inbox_messages",
      ["thread_id", "direction", "kind", "body", "delivery_status", "author_user_id", "created_at"],
      chats.flatMap((chat) => chat.lines.map(([side, body], index) => [
        threadIds.get(chat.name),
        side === "in" ? "in" : "out",
        side === "note" ? "note" : "message",
        body,
        side === "out" ? "delivered" : "local",
        side === "in" ? null : userId,
        new Date(now - (chat.minutes + (chat.lines.length - 1 - index) * 4) * 60_000),
      ])),
    ));
    await Promise.all(jobs);
  } catch (error) {
    await Promise.allSettled(jobs);
    await exec(pool, `DELETE FROM tenants WHERE id = ? AND demo_expires_at IS NOT NULL`, [tenantId]);
    await exec(pool, `DELETE FROM users WHERE id = ?`, [userId]);
    throw error;
  }
  return { tenantId, userId };
}

type DemoEvent = {
  id: string;
  kind: "order" | "paid" | "picked_up" | "delivered" | "message" | "shipment" | "lead";
  name: string;
  ref: string | null;
  pallets: number | null;
  amountCents: number | null;
  invoiceNumber: number | null;
  at: string;
};

const DEMO_SCRIPT = ["order", "message", "paid", "picked_up", "lead", "order", "delivered", "shipment"] as const;

/** Plays the next simulated event in a demo tenant. Real rows, through the same order and stock code. */
async function demoPulse(actor: Actor): Promise<DemoEvent | null> {
  const tenantId = actor.tenantId;
  const lang = actor.preferredLanguage;
  const bumped = await exec(pool, `UPDATE tenants SET demo_step = demo_step + 1 WHERE id = ? AND demo_expires_at > UTC_TIMESTAMP() AND demo_step < ?`, [tenantId, DEMO_MAX_STEPS]);
  if (!bumped.affectedRows) return null;
  const step = Number((await one(pool, `SELECT demo_step FROM tenants WHERE id = ?`, [tenantId]))?.demo_step || 1) - 1;
  const event = (kind: DemoEvent["kind"], name: string, rest: Partial<DemoEvent> = {}): DemoEvent => ({
    id: `${step}`, kind, name, ref: null, pallets: null, amountCents: null, invoiceNumber: null, at: new Date().toISOString(), ...rest,
  });
  const orderEvent = async (kind: DemoEvent["kind"], orderId: number) => {
    const order = await orderDetail(pool, tenantId, orderId);
    if (!order) return null;
    return event(kind, order.customerCompany || order.customerName || order.shipName || order.publicRef, {
      ref: order.publicRef,
      pallets: order.lines.reduce((sum, line) => sum + line.pallets, 0),
      amountCents: order.totalCents,
      invoiceNumber: order.invoiceNumber,
    });
  };
  const receiveMessage = async (thread: RowDataPacket, body: string) => {
    await exec(pool, `INSERT INTO inbox_messages (thread_id, direction, kind, body, delivery_status) VALUES (?, 'in', 'message', ?, 'local')`, [thread.id, body]);
    await exec(pool, `UPDATE inbox_threads SET unread_count = unread_count + 1, status = 'open', last_message_at = UTC_TIMESTAMP() WHERE id = ?`, [thread.id]);
    return event("message", String(thread.contact_name));
  };

  // Someone wrote back from the desk: the customer answers before the script moves on.
  const waiting = await one(
    pool,
    `SELECT t.id, t.contact_name FROM inbox_threads t
       JOIN (SELECT x.thread_id, MAX(x.id) AS last_id FROM inbox_messages x JOIN inbox_threads y ON y.id = x.thread_id
              WHERE y.tenant_id = ? AND x.kind <> 'note' GROUP BY x.thread_id) latest ON latest.thread_id = t.id
       JOIN inbox_messages m ON m.id = latest.last_id
      WHERE t.tenant_id = ? AND t.status = 'open' AND m.direction = 'out' AND m.kind = 'message' AND m.created_at > UTC_TIMESTAMP() - INTERVAL 10 MINUTE
      ORDER BY m.id DESC LIMIT 1`,
    [tenantId, tenantId],
  );
  if (waiting) return receiveMessage(waiting, DEMO_ANSWERS[step % DEMO_ANSWERS.length][lang]);

  const placeOrder = async () => {
    const stock = (await inventoryFor(pool, tenantId)).filter((item) => item.orderable).sort((a, b) => b.sellablePallets - a.sellablePallets);
    const buyers = await q(pool, `SELECT * FROM customers WHERE tenant_id = ? AND kind = 'account' AND address_line1 IS NOT NULL AND state IS NOT NULL AND postal_code IS NOT NULL ORDER BY created_at, id LIMIT 12`, [tenantId]);
    const item = stock[step % Math.min(3, stock.length || 1)];
    const buyer = buyers[(step * 5) % (buyers.length || 1)];
    if (!item || !buyer) return null;
    const pallets = Math.min(item.sellablePallets, 1 + (step % 3));
    const price = Number(item.pricePerCaseCents);
    const cases = pallets * item.casesPerPallet;
    const made = await createOrder({
      tenantId,
      actorUserId: null,
      customerId: String(buyer.id),
      lines: [{ sku: item.sku, pallets, cases, price, total: cases * price, label: item.invoiceLabel }],
      products: [],
      deliveryPreference: step % 4 === 1 ? "pickup" : "delivery",
      paymentMethod: step % 2 ? "check" : "zelle",
      markPaid: false,
      ship: { name: String(buyer.name), line1: String(buyer.address_line1), line2: null, city: buyer.city ? String(buyer.city) : null, state: String(buyer.state), postal: String(buyer.postal_code) },
      idempotencyKey: `demo-${step}`,
      notes: null,
    });
    return orderEvent("order", made.orderId);
  };
  const move = async (from: string[], to: "picked_up" | "delivered") => {
    const next = await one(pool, `SELECT id FROM orders WHERE tenant_id = ? AND status IN (?) ORDER BY paid_at, id LIMIT 1`, [tenantId, from]);
    if (!next) return null;
    const changed = await exec(pool, `UPDATE orders SET status = ? WHERE id = ? AND status IN (?)`, [to, next.id, from]);
    if (!changed.affectedRows) return null;
    await exec(pool, `UPDATE assignments SET status = ? WHERE order_id = ?`, [to, next.id]);
    return orderEvent(to, Number(next.id));
  };

  switch (DEMO_SCRIPT[step % DEMO_SCRIPT.length]) {
    case "message": {
      const threads = await q(pool, `SELECT id, contact_name FROM inbox_threads WHERE tenant_id = ? AND customer_id IS NOT NULL ORDER BY id LIMIT 6`, [tenantId]);
      if (!threads.length) return placeOrder();
      const round = Math.floor(step / DEMO_SCRIPT.length);
      return receiveMessage(threads[round % threads.length], DEMO_INCOMING[round % DEMO_INCOMING.length][lang]);
    }
    case "paid": {
      const next = await one(pool, `SELECT id, payment_method FROM orders WHERE tenant_id = ? AND status = 'awaiting_payment' ORDER BY id DESC LIMIT 1`, [tenantId]);
      if (!next) return placeOrder();
      const method = ["zelle", "check", "ach", "card"].includes(String(next.payment_method)) ? String(next.payment_method) : "zelle";
      await withTx((conn) => settlePaid(conn, tenantId, Number(next.id), null, method));
      return orderEvent("paid", Number(next.id));
    }
    case "picked_up":
      return (await move(["paid", "assigned"], "picked_up")) ?? placeOrder();
    case "delivered":
      return (await move(["picked_up"], "delivered")) ?? placeOrder();
    case "shipment": {
      const low = (await inventoryFor(pool, tenantId)).sort((a, b) => a.sellablePallets - b.sellablePallets)[0];
      if (!low) return null;
      const pallets = 8;
      const cases = pallets * low.casesPerPallet;
      const series = `L${400 + step}`;
      await withTx(async (conn) => {
        const vendor = lang === "es" ? "Línea de envasado Sierra Vista" : "Sierra Vista bottling line";
        const made = await exec(conn, `INSERT INTO inbound_shipments (tenant_id, series, vendor, received_on, posted) VALUES (?, ?, ?, ?, 1)`, [tenantId, series, vendor, utcDay()]);
        await exec(conn, `INSERT INTO shipment_lines (shipment_id, sku, cases) VALUES (?, ?, ?)`, [made.insertId, low.sku, cases]);
        await exec(
          conn,
          `INSERT INTO inventory_movements (tenant_id, sku, movement_type, cases_delta, reference, shipment_id) VALUES (?, ?, 'receipt', ?, ?, ?)`,
          [tenantId, low.sku, cases, series, made.insertId],
        );
        await refreshSku(conn, tenantId, low.sku);
      });
      return event("shipment", low.name, { ref: low.sku, pallets });
    }
    case "lead": {
      const round = Math.floor(step / DEMO_SCRIPT.length);
      const [name, company] = DEMO_ARRIVALS[round % DEMO_ARRIVALS.length];
      if (round >= DEMO_ARRIVALS.length) return placeOrder();
      await exec(
        pool,
        `INSERT INTO customers (id, tenant_id, kind, lead_status, name, company, email, phone, source, updated_at) VALUES (?, ?, 'lead', 'new', ?, ?, ?, ?, 'website', UTC_TIMESTAMP())`,
        [randomUUID(), tenantId, name, company, demoEmail(name), demoPhone(70 + round)],
      );
      return event("lead", company);
    }
    default:
      return placeOrder();
  }
}

function route(fn: (req: Request, res: Response) => Promise<unknown>) {
  return (req: Request, res: Response, next: NextFunction) => {
    fn(req, res).catch(next);
  };
}

const limiter = (limit: number) =>
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: process.env.VITEST === "true" ? 1000 : limit,
    standardHeaders: true,
    legacyHeaders: false,
    validate: { trustProxy: false, xForwardedForHeader: false },
    message: { error: "auth.rateLimited" },
  });

function buildApp() {
  const app = express();
  app.set("trust proxy", 1);
  app.use(express.json({ limit: "4mb" }));
  // After the body parser, which can drop the async context.
  app.use((_req, _res, next) => requestScope.run({ demo: false }, next));

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, service: "pallet-os" });
  });

  app.post(
    "/api/auth/request-otp",
    limiter(8),
    route(async (req, res) => {
      const email = asEmail(req.body?.email);
      const user = await one(pool, `SELECT id, status FROM users WHERE email = ?`, [email]);
      if (!user || user.status !== "active") {
        res.json({ ok: true });
        return;
      }
      const membership = await one(
        pool,
        `SELECT m.id FROM tenant_memberships m JOIN tenants t ON t.id = m.tenant_id
          WHERE m.user_id = ? AND m.status = 'active' AND t.demo_expires_at IS NULL LIMIT 1`,
        [user.id],
      );
      if (!membership) {
        res.json({ ok: true });
        return;
      }
      const recent = await one(
        pool,
        `SELECT id FROM otp_codes
          WHERE email = ? AND consumed_at IS NULL AND created_at > NOW() - INTERVAL ? SECOND
          ORDER BY id DESC LIMIT 1`,
        [email, OTP_RESEND_SEC],
      );
      if (recent) throw new HttpError(429, "auth.resendWait");
      const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
      await exec(pool, `UPDATE otp_codes SET consumed_at = UTC_TIMESTAMP() WHERE email = ? AND consumed_at IS NULL`, [email]);
      await exec(
        pool,
        `INSERT INTO otp_codes (email, code_hash, purpose, expires_at, ip_address) VALUES (?, ?, 'login', ?, ?)`,
        [email, sha256(code), new Date(Date.now() + OTP_TTL_MS), clientIp(req)],
      );
      const html = emailShell({
        eyebrow: "Passwordless sign-in · Acceso sin contraseña",
        title: "Your sign-in code",
        footerHtml: "Pallet OS · If you did not ask for this code, you can ignore the email.<br>Si no pediste este código, ignora este correo.",
        bodyHtml: `<p style="margin:0;font-size:16px;line-height:1.5;">Enter this code to open Pallet OS. It expires in 10 minutes.</p>
          ${codeBlock(code)}
          <p style="margin:0;font-size:15px;line-height:1.5;">Usa este código para entrar. Caduca en 10 minutos. After ${OTP_MAX_ATTEMPTS} wrong tries, request a new one.</p>`,
      });
      const sent = await sendEmail({ to: email, subject: "Your Pallet OS sign-in code", html });
      if (!sent.ok) {
        await exec(pool, `UPDATE otp_codes SET consumed_at = UTC_TIMESTAMP() WHERE email = ? AND consumed_at IS NULL`, [email]);
        throw new HttpError(502, "auth.otpSendFailed");
      }
      res.json({ ok: true });
    }),
  );

  app.post(
    "/api/auth/verify-otp",
    limiter(12),
    route(async (req, res) => {
      const email = asEmail(req.body?.email);
      const code = String(req.body?.code ?? "").trim();
      if (!/^\d{6}$/.test(code)) throw new HttpError(400, "auth.invalidCode");
      const otp = await one(
        pool,
        `SELECT * FROM otp_codes
          WHERE email = ? AND purpose = 'login' AND consumed_at IS NULL AND expires_at > UTC_TIMESTAMP()
          ORDER BY id DESC LIMIT 1`,
        [email],
      );
      if (!otp) throw new HttpError(400, "auth.invalidCode");
      if (Number(otp.attempts) >= OTP_MAX_ATTEMPTS) {
        await exec(pool, `UPDATE otp_codes SET consumed_at = UTC_TIMESTAMP() WHERE id = ?`, [otp.id]);
        throw new HttpError(400, "auth.tooManyAttempts");
      }
      if (!hashEquals(String(otp.code_hash), sha256(code))) {
        const attempts = Number(otp.attempts) + 1;
        await exec(
          pool,
          `UPDATE otp_codes SET attempts = ?, consumed_at = IF(? >= ?, UTC_TIMESTAMP(), consumed_at) WHERE id = ?`,
          [attempts, attempts, OTP_MAX_ATTEMPTS, otp.id],
        );
        throw new HttpError(400, attempts >= OTP_MAX_ATTEMPTS ? "auth.tooManyAttempts" : "auth.invalidCode");
      }
      const consumed = await exec(
        pool,
        `UPDATE otp_codes SET consumed_at = UTC_TIMESTAMP() WHERE id = ? AND consumed_at IS NULL AND code_hash = ?`,
        [otp.id, sha256(code)],
      );
      if (!consumed.affectedRows) throw new HttpError(400, "auth.invalidCode");
      const user = await one(pool, `SELECT * FROM users WHERE email = ? AND status = 'active'`, [email]);
      const membership = user
        ? await one(
            pool,
            `SELECT m.role, t.id AS tenant_id
               FROM tenant_memberships m JOIN tenants t ON t.id = m.tenant_id
              WHERE m.user_id = ? AND m.status = 'active'
              ORDER BY m.created_at ASC, m.id ASC
              LIMIT 1`,
            [user.id],
          )
        : null;
      if (!user || !membership) throw new HttpError(403, "auth.forbidden");
      const token = await mintSession(req, res, String(user.id), String(membership.tenant_id));
      res.json({ user: publicUser((await actorFromSession(token)).actor) });
    }),
  );

  app.post(
    "/api/auth/demo",
    limiter(8),
    route(async (req, res) => {
      const token = readToken(req);
      if (token && !token.includes(".")) {
        const current = await actorFromSession(token).catch(() => null);
        if (current?.actor.demoExpiresAt) {
          res.json({ user: publicUser(current.actor) });
          return;
        }
        // Never swap a real member's session for a demo one.
        if (current) throw new HttpError(409, "demo.signedIn");
      }
      await purgeExpiredDemos().catch((error) => console.error("[demo]", error?.message ?? error));
      const load = await one(
        pool,
        `SELECT COUNT(*) AS active, COALESCE(SUM(EXISTS (
                  SELECT 1 FROM user_sessions s WHERE s.tenant_id = t.id AND s.ip_address = ? AND s.created_at > UTC_TIMESTAMP() - INTERVAL 1 HOUR
                )), 0) AS mine
           FROM tenants t WHERE t.demo_expires_at > UTC_TIMESTAMP()`,
        [clientIp(req) || ""],
      );
      const lifted = process.env.VITEST === "true";
      if (!lifted && (Number(load?.active || 0) >= DEMO_MAX_ACTIVE || Number(load?.mine || 0) >= DEMO_MAX_PER_IP)) {
        throw new HttpError(429, "demo.busy");
      }
      const made = await createDemo(req.body?.language === "es" ? "es" : "en");
      const session = await mintSession(req, res, made.userId, made.tenantId);
      res.status(201).json({ user: publicUser((await actorFromSession(session)).actor) });
    }),
  );

  app.post(
    "/api/demo/pulse",
    limiter(240),
    route(async (req, res) => {
      const actor = await requireActor(req);
      if (!actor.demoExpiresAt) throw new HttpError(403, "auth.forbidden");
      res.json({ event: await demoPulse(actor) });
    }),
  );

  app.post(
    "/api/auth/logout",
    route(async (req, res) => {
      const token = readToken(req);
      if (token && !token.includes(".")) {
        // Nobody can come back to a demo without its cookie, so leaving ends it.
        await exec(
          pool,
          `UPDATE tenants t JOIN user_sessions s ON s.tenant_id = t.id
              SET t.demo_expires_at = UTC_TIMESTAMP()
            WHERE s.token_hash = ? AND t.demo_expires_at IS NOT NULL`,
          [sha256(token)],
        );
        await exec(pool, `UPDATE user_sessions SET is_active = 0 WHERE token_hash = ?`, [sha256(token)]);
      }
      clearSession(req, res);
      res.json({ ok: true });
    }),
  );

  app.get(
    "/api/auth/me",
    route(async (req, res) => {
      res.json({ user: publicUser(await restoreSession(req, res)) });
    }),
  );

  app.patch(
    "/api/me",
    route(async (req, res) => {
      const actor = await requireActor(req);
      const body = req.body || {};
      const language = body.preferredLanguage;
      if (language !== "en" && language !== "es") throw new HttpError(400, "validation.language");
      const editsProfile = ["firstName", "lastName", "phone"].some((key) => Object.prototype.hasOwnProperty.call(body, key));
      if (!editsProfile) {
        await exec(pool, `UPDATE users SET preferred_language = ? WHERE id = ?`, [language, actor.userId]);
      } else {
        const phone = optionalText(body.phone, 40);
        if (phone && phone.replace(/\D/g, "").length < 10) throw new HttpError(400, "validation.phone");
        await exec(pool, `UPDATE users SET first_name = ?, last_name = ?, phone = ?, preferred_language = ? WHERE id = ?`, [
          asText(body.firstName, "validation.firstName", 80),
          asText(body.lastName, "validation.lastName", 80),
          phone,
          language,
          actor.userId,
        ]);
      }
      res.json({ user: publicUser(await requireActor(req)) });
    }),
  );

  app.post(
    "/api/me/avatar",
    route(async (req, res) => {
      const actor = await requireActor(req);
      const image = decodeProfileImage(req.body?.image);
      const url = await storePublicBlob(
        `avatars/${actor.userId}/${Date.now()}-${randomBytes(6).toString("hex")}.${image.ext}`,
        image.body,
        image.mime,
      );
      await exec(pool, `UPDATE users SET avatar_url = ? WHERE id = ?`, [url, actor.userId]);
      res.json({ user: publicUser(await requireActor(req)) });
    }),
  );

  app.delete(
    "/api/me/avatar",
    route(async (req, res) => {
      const actor = await requireActor(req);
      await exec(pool, `UPDATE users SET avatar_url = NULL WHERE id = ?`, [actor.userId]);
      res.json({ user: publicUser(await requireActor(req)) });
    }),
  );

  app.get(
    "/api/public/:slug/catalog",
    route(async (req, res) => {
      const tenant = await publicTenant(String(req.params.slug));
      // Public catalog: only listed (or auto-delisted for stock, shown as out of stock), priced products, and only the fields the shop needs (no internal stock levels).
      const products = (await inventoryFor(pool, String(tenant.id)))
        .filter((product) => (product.websiteListed || product.autoDelisted) && product.pricePerCaseCents != null && product.pricePerCaseCents > 0)
        .map((product) => ({
          sku: product.sku,
          name: product.name,
          sizeLabel: product.sizeLabel,
          invoiceLabel: product.invoiceLabel,
          bottlesPerCase: product.bottlesPerCase,
          casesPerPallet: product.casesPerPallet,
          pricePerCaseCents: product.pricePerCaseCents,
          palletPriceCents: product.palletPriceCents,
          sellablePallets: product.sellablePallets,
          orderable: product.orderable,
        }));
      res.json({
        tenant: { slug: tenant.slug, name: tenant.name, legalName: tenant.legal_name, city: tenant.city, state: tenant.state },
        products,
        // Card/ACH need a payment processor; none is connected, so the shop offers Zelle and check only.
        paymentMethods: ["zelle", "check"],
      });
    }),
  );

  app.post(
    "/api/public/:slug/checkout",
    limiter(20),
    route(async (req, res) => {
      const tenant = await publicTenant(String(req.params.slug));
      const products = await q(pool, `SELECT * FROM products WHERE tenant_id = ? AND active = 1 AND (website_listed = 1 OR auto_delisted = 1)`, [tenant.id]);
      const parsed = parseOrderBody(req.body, products, false);
      if (!req.body?.contact?.email) throw new HttpError(400, "validation.email");
      const contactPhone = optionalText(req.body?.contact?.phone, 40);
      if (contactPhone && phoneDigits(contactPhone).length < 10) throw new HttpError(400, "validation.phone");
      const locked = await withTx(async (conn) => {
        const rows = [];
        for (const sku of parsed.lines.map((line) => line.sku).sort()) {
          const product = await one(conn, `SELECT * FROM products WHERE tenant_id = ? AND sku = ? AND active = 1 AND (website_listed = 1 OR auto_delisted = 1) FOR UPDATE`, [tenant.id, sku]);
          if (!product) throw new HttpError(404, "products.notFound", { sku });
          rows.push(product);
        }
        return rows;
      });
      const result = await createOrder({
        tenantId: String(tenant.id),
        actorUserId: null,
        contact: {
          name: asText(req.body?.contact?.name, "validation.name"),
          company: optionalText(req.body?.contact?.company) || undefined,
          email: asEmail(req.body?.contact?.email),
          phone: contactPhone || undefined,
        },
        lines: parseLines(req.body, locked),
        products: locked,
        deliveryPreference: parsed.deliveryPreference,
        paymentMethod: parsed.paymentMethod,
        markPaid: false,
        ship: parsed.ship,
        idempotencyKey: parsed.idempotencyKey,
        notes: parsed.notes,
      });
      if (result.created && result.notify !== "none") await sendOrderEmails(String(tenant.id), result.orderId, result.notify === "paid" ? "paid" : "reserved");
      await sendAlertEmails(String(tenant.id), result.events);
      const order = await orderDetail(pool, String(tenant.id), result.orderId);
      res.status(result.created ? 201 : 200).json({ order });
    }),
  );

  app.get(
    "/api/inventory",
    route(async (req, res) => {
      const actor = await requireActor(req);
      const tenant = await one(pool, `SELECT next_invoice_number FROM tenants WHERE id = ?`, [actor.tenantId]);
      res.json({ products: await inventoryFor(pool, actor.tenantId), nextInvoiceNumber: Number(tenant?.next_invoice_number || 0) });
    }),
  );

  app.post(
    "/api/inventory/receive",
    route(async (req, res) => {
      const actor = await requireActor(req);
      assertRole(actor, ["owner", "admin", "warehouse"]);
      const series = asText(req.body?.series, "validation.series", 32);
      const lines = Array.isArray(req.body?.lines) ? req.body.lines : [];
      if (!lines.length) throw new HttpError(400, "validation.lines");
      const events = await withTx(async (conn) => {
        const existing = await one(conn, `SELECT id FROM inbound_shipments WHERE tenant_id = ? AND series = ?`, [actor.tenantId, series]);
        if (existing) throw new HttpError(409, "records.duplicate");
        const shipment = await exec(
          conn,
          `INSERT INTO inbound_shipments (tenant_id, series, vendor, received_on, notes, posted) VALUES (?, ?, ?, ?, ?, 1)`,
          [actor.tenantId, series, optionalText(req.body?.vendor) || "", asDay(req.body?.receivedOn) || utcDay(), optionalText(req.body?.notes, 500)],
        );
        const alerts: AlertEvent[] = [];
        const seen = new Set<string>();
        for (const line of lines) {
          const sku = String(line?.sku || "");
          if (seen.has(sku)) throw new HttpError(400, "validation.duplicateSku");
          seen.add(sku);
          const product = await one(conn, `SELECT * FROM products WHERE tenant_id = ? AND sku = ? FOR UPDATE`, [actor.tenantId, sku]);
          if (!product) throw new HttpError(404, "products.notFound", { sku });
          const cases = asInt(line?.cases, "validation.cases", 1, 1_000_000);
          await exec(conn, `INSERT INTO shipment_lines (shipment_id, sku, cases) VALUES (?, ?, ?)`, [shipment.insertId, sku, cases]);
          await exec(
            conn,
            `INSERT INTO inventory_movements (tenant_id, sku, movement_type, cases_delta, reference, shipment_id, actor_user_id, notes)
             VALUES (?, ?, 'receipt', ?, ?, ?, ?, ?)`,
            [actor.tenantId, sku, cases, series, shipment.insertId, actor.userId, optionalText(req.body?.notes, 500)],
          );
          alerts.push(...(await refreshSku(conn, actor.tenantId, sku)));
        }
        return alerts;
      });
      await sendAlertEmails(actor.tenantId, events);
      res.status(201).json({ products: await inventoryFor(pool, actor.tenantId) });
    }),
  );

  app.post(
    "/api/inventory/count",
    route(async (req, res) => {
      const actor = await requireActor(req);
      assertRole(actor, ["owner", "admin", "warehouse"]);
      const sku = asText(req.body?.sku, "products.notFound", 32);
      const counted = asInt(req.body?.countedCases, "validation.counted", 0, 5_000_000);
      const events = await withTx(async (conn) => {
        const product = await one(conn, `SELECT * FROM products WHERE tenant_id = ? AND sku = ? FOR UPDATE`, [actor.tenantId, sku]);
        if (!product) throw new HttpError(404, "products.notFound", { sku });
        const current = await physicalCases(conn, actor.tenantId, sku);
        const delta = counted - current;
        if (delta !== 0) {
          await exec(
            conn,
            `INSERT INTO inventory_movements (tenant_id, sku, movement_type, cases_delta, counted_cases, reference, actor_user_id, notes)
             VALUES (?, ?, 'physical_count', ?, ?, ?, ?, ?)`,
            [actor.tenantId, sku, delta, counted, `count ${utcDay()}`, actor.userId, optionalText(req.body?.notes, 500)],
          );
        }
        return refreshSku(conn, actor.tenantId, sku);
      });
      await sendAlertEmails(actor.tenantId, events);
      res.json({ products: await inventoryFor(pool, actor.tenantId) });
    }),
  );

  app.post(
    "/api/products",
    route(async (req, res) => {
      const actor = await requireActor(req);
      assertRole(actor, ["owner", "admin"]);
      const sku = asText(req.body?.sku, "validation.sku", 32).toUpperCase();
      if (!/^[A-Z0-9][A-Z0-9-]{0,31}$/.test(sku)) throw new HttpError(400, "validation.sku");
      const price = req.body?.pricePerCaseCents == null || req.body?.pricePerCaseCents === ""
        ? null
        : asInt(req.body.pricePerCaseCents, "validation.price", 1, 10_000_000);
      const id = randomUUID();
      await exec(
        pool,
        `INSERT INTO products (
          id, tenant_id, sku, name, size_label, invoice_label, bottles_per_case, cases_per_pallet,
          price_per_case_cents, reorder_cases, website_listed, active
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
        [
          id,
          actor.tenantId,
          sku,
          asText(req.body?.name, "validation.name", 80),
          asText(req.body?.sizeLabel, "validation.name", 80),
          asText(req.body?.invoiceLabel, "validation.name", 120),
          asInt(req.body?.bottlesPerCase, "validation.cases", 1, 1000),
          asInt(req.body?.casesPerPallet, "validation.cases", 1, 10000),
          price,
          asInt(req.body?.reorderCases ?? 0, "validation.counted", 0, 5_000_000),
          req.body?.websiteListed === false ? 0 : 1,
        ],
      );
      res.status(201).json({ products: await inventoryFor(pool, actor.tenantId) });
    }),
  );

  app.patch(
    "/api/products/:sku",
    route(async (req, res) => {
      const actor = await requireActor(req);
      assertRole(actor, ["owner", "admin"]);
      const sku = String(req.params.sku);
      await withTx(async (conn) => {
        const product = await one(conn, `SELECT * FROM products WHERE tenant_id = ? AND sku = ? FOR UPDATE`, [actor.tenantId, sku]);
        if (!product) throw new HttpError(404, "products.notFound", { sku });
        const cases = await casesOnHand(conn, actor.tenantId, sku, true);
        const pallets = sellablePallets(cases, Number(product.cases_per_pallet));
        let price = product.price_per_case_cents;
        if (Object.prototype.hasOwnProperty.call(req.body || {}, "pricePerCaseCents")) {
          price = req.body.pricePerCaseCents == null ? null : asInt(req.body.pricePerCaseCents, "validation.price", 1, 10_000_000);
        }
        let reorder = Number(product.reorder_cases);
        if (req.body?.reorderCases != null) reorder = asInt(req.body.reorderCases, "validation.counted", 0, 5_000_000);
        let listed = Number(product.website_listed) === 1;
        let autoDelisted = Number(product.auto_delisted) === 1;
        if (pallets <= 0) {
          listed = false;
          autoDelisted = true;
        } else if (req.body?.websiteListed != null) {
          listed = Boolean(req.body.websiteListed);
          autoDelisted = false;
        } else if (autoDelisted && price != null) {
          listed = true;
          autoDelisted = false;
        }
        await exec(
          conn,
          `UPDATE products SET price_per_case_cents = ?, reorder_cases = ?, website_listed = ?, auto_delisted = ? WHERE id = ?`,
          [price, reorder, listed ? 1 : 0, autoDelisted ? 1 : 0, product.id],
        );
      });
      res.json({ products: await inventoryFor(pool, actor.tenantId) });
    }),
  );

  app.get(
    "/api/orders",
    route(async (req, res) => {
      const actor = await requireActor(req);
      const page = pageQuery(
        req,
        { ref: "o.public_ref", status: "o.status", payment: "o.payment_status", total: "o.total_cents", created: "o.created_at" },
        "o.id",
        ["awaiting_payment", "paid", "assigned", "picked_up", "delivered", "cancelled"],
      );
      const where = [`o.tenant_id = ?`];
      const params: unknown[] = [actor.tenantId];
      if (page.status) {
        where.push(`o.status = ?`);
        params.push(page.status);
      }
      if (page.q) {
        where.push(`(o.public_ref LIKE ? OR o.status LIKE ? OR c.name LIKE ? OR c.company LIKE ? OR o.ship_name LIKE ?)`);
        params.push(page.like, page.like, page.like, page.like, page.like);
      }
      const from = `FROM orders o LEFT JOIN customers c ON c.id = o.customer_id WHERE ${where.join(" AND ")}`;
      const totalRow = await one(pool, `SELECT COUNT(*) AS total ${from}`, params);
      const rows = await q(pool, `SELECT o.id ${from} ORDER BY ${page.sort} ${page.dir}, o.id DESC LIMIT ? OFFSET ?`, [...params, page.limit, page.offset]);
      const orders = [];
      for (const row of rows) orders.push(await orderDetail(pool, actor.tenantId, Number(row.id)));
      const openRow = await one(
        pool,
        `SELECT COUNT(*) AS total FROM orders WHERE tenant_id = ? AND status NOT IN ('delivered','cancelled')`,
        [actor.tenantId],
      );
      res.json({ orders, page: pageMeta(Number(totalRow?.total || 0), page), open: Number(openRow?.total || 0) });
    }),
  );

  app.post(
    "/api/orders",
    route(async (req, res) => {
      const actor = await requireActor(req);
      assertRole(actor, ["owner", "admin", "warehouse", "sales"]);
      const products = await withTx(async (conn) => {
        const skus = (Array.isArray(req.body?.lines) ? req.body.lines : []).map((line: any) => String(line?.sku || "")).sort();
        const rows = [];
        for (const sku of [...new Set(skus)]) {
          const product = await one(conn, `SELECT * FROM products WHERE tenant_id = ? AND sku = ? AND active = 1 FOR UPDATE`, [actor.tenantId, sku]);
          if (!product) throw new HttpError(404, "products.notFound", { sku });
          rows.push(product);
        }
        return rows;
      });
      const parsed = parseOrderBody(req.body, products, true);
      const markPaid = Boolean(req.body?.markPaid);
      const result = await createOrder({
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        customerId: optionalText(req.body?.customerId, 36),
        contact: req.body?.contact,
        lines: parsed.lines,
        products,
        deliveryPreference: parsed.deliveryPreference,
        paymentMethod: parsed.paymentMethod,
        markPaid,
        ship: parsed.ship,
        idempotencyKey: parsed.idempotencyKey,
        notes: parsed.notes,
      });
      if (result.created && result.notify !== "none") {
        await sendOrderEmails(actor.tenantId, result.orderId, result.notify === "paid" ? "paid" : "reserved");
      }
      await sendAlertEmails(actor.tenantId, result.events);
      res.status(result.created ? 201 : 200).json({ order: await orderDetail(pool, actor.tenantId, result.orderId) });
    }),
  );

  app.post(
    "/api/orders/:id/pay",
    route(async (req, res) => {
      const actor = await requireActor(req);
      assertRole(actor, ["owner", "admin", "warehouse", "sales"]);
      const method = String(req.body?.paymentMethod || "zelle");
      if (!["card", "ach", "zelle", "check"].includes(method)) throw new HttpError(400, "validation.paymentMethod");
      const orderId = asInt(req.params.id, "orders.notFound", 1, 2_000_000_000);
      const before = await one(pool, `SELECT payment_status FROM orders WHERE id = ? AND tenant_id = ?`, [orderId, actor.tenantId]);
      if (!before) throw new HttpError(404, "orders.notFound");
      const { events, settled } = await withTx(async (conn) => {
        const current = await one(conn, `SELECT payment_status, status FROM orders WHERE id = ? AND tenant_id = ? FOR UPDATE`, [orderId, actor.tenantId]);
        if (!current) throw new HttpError(404, "orders.notFound");
        if (current.payment_status === "paid") return { events: [] as AlertEvent[], settled: false };
        await settlePaid(conn, actor.tenantId, orderId, actor.userId, method);
        const lines = await q(conn, `SELECT sku FROM order_lines WHERE order_id = ?`, [orderId]);
        const alerts: AlertEvent[] = [];
        for (const line of lines) alerts.push(...(await refreshSku(conn, actor.tenantId, String(line.sku))));
        return { events: alerts, settled: true };
      });
      // Only the request that actually settled the order sends the paid / dispatch emails.
      if (settled) await sendOrderEmails(actor.tenantId, orderId, "paid");
      await sendAlertEmails(actor.tenantId, events);
      res.json({ order: await orderDetail(pool, actor.tenantId, orderId) });
    }),
  );

  app.post(
    "/api/orders/:id/cancel",
    route(async (req, res) => {
      const actor = await requireActor(req);
      assertRole(actor, ["owner", "admin", "warehouse", "sales"]);
      const orderId = asInt(req.params.id, "orders.notFound", 1, 2_000_000_000);
      const events = await withTx(async (conn) => {
        const order = await one(conn, `SELECT * FROM orders WHERE id = ? AND tenant_id = ? FOR UPDATE`, [orderId, actor.tenantId]);
        if (!order) throw new HttpError(404, "orders.notFound");
        if (order.status !== "awaiting_payment") throw new HttpError(409, "orders.notCancellable");
        const reserves = await q(
          conn,
          `SELECT sku, cases_delta FROM inventory_movements WHERE order_id = ? AND movement_type = 'reserve'`,
          [orderId],
        );
        for (const reserve of reserves) {
          await exec(
            conn,
            `INSERT INTO inventory_movements (tenant_id, sku, movement_type, cases_delta, reference, order_id, actor_user_id)
             VALUES (?, ?, 'release', ?, ?, ?, ?)`,
            [actor.tenantId, reserve.sku, -Number(reserve.cases_delta), order.public_ref, orderId, actor.userId],
          );
        }
        await exec(conn, `UPDATE orders SET status = 'cancelled' WHERE id = ?`, [orderId]);
        const alerts: AlertEvent[] = [];
        for (const reserve of reserves) alerts.push(...(await refreshSku(conn, actor.tenantId, String(reserve.sku))));
        return alerts;
      });
      await sendAlertEmails(actor.tenantId, events);
      res.json({ order: await orderDetail(pool, actor.tenantId, orderId) });
    }),
  );

  app.post(
    "/api/orders/:id/fulfillment",
    route(async (req, res) => {
      const actor = await requireActor(req);
      assertRole(actor, ["owner", "admin", "warehouse"]);
      const orderId = asInt(req.params.id, "orders.notFound", 1, 2_000_000_000);
      const next = String(req.body?.status || "");
      if (next !== "picked_up" && next !== "delivered") throw new HttpError(400, "validation.status");
      await withTx(async (conn) => {
        const order = await one(conn, `SELECT * FROM orders WHERE id = ? AND tenant_id = ? FOR UPDATE`, [orderId, actor.tenantId]);
        if (!order) throw new HttpError(404, "orders.notFound");
        const allowed: Record<string, string[]> = {
          paid: ["picked_up"],
          assigned: ["picked_up"],
          picked_up: ["delivered"],
        };
        if (!allowed[String(order.status)]?.includes(next)) throw new HttpError(409, "orders.badTransition");
        await exec(conn, `UPDATE orders SET status = ? WHERE id = ?`, [next, orderId]);
        await exec(conn, `UPDATE assignments SET status = ? WHERE order_id = ?`, [next, orderId]);
      });
      res.json({ order: await orderDetail(pool, actor.tenantId, orderId) });
    }),
  );

  app.get(
    "/api/customers",
    route(async (req, res) => {
      const actor = await requireActor(req);
      const kind = req.query.kind === "lead" ? "lead" : req.query.kind === "account" ? "account" : null;
      const page = pageQuery(
        req,
        { name: "name", company: "company", email: "email", updated: "updated_at" },
        "updated_at",
        ["new", "qualified", "converted", "lost"],
      );
      const where = [`tenant_id = ?`];
      const params: unknown[] = [actor.tenantId];
      if (kind) {
        where.push(`kind = ?`);
        params.push(kind);
      }
      if (page.status) {
        where.push(`lead_status = ?`);
        params.push(page.status);
      }
      if (page.q) {
        where.push(`(name LIKE ? OR company LIKE ? OR email LIKE ? OR phone LIKE ?)`);
        params.push(page.like, page.like, page.like, page.like);
      }
      const whereSql = where.join(" AND ");
      const totalRow = await one(pool, `SELECT COUNT(*) AS total FROM customers WHERE ${whereSql}`, params);
      const rows = await q(
        pool,
        `SELECT * FROM customers WHERE ${whereSql} ORDER BY ${page.sort} ${page.dir}, id DESC LIMIT ? OFFSET ?`,
        [...params, page.limit, page.offset],
      );
      res.json({ customers: rows.map(mapCustomer), page: pageMeta(Number(totalRow?.total || 0), page) });
    }),
  );

  app.post(
    "/api/customers",
    route(async (req, res) => {
      const actor = await requireActor(req);
      assertRole(actor, ["owner", "admin", "sales"]);
      const kind = req.body?.kind === "lead" ? "lead" : "account";
      const id = randomUUID();
      await exec(
        pool,
        `INSERT INTO customers (
          id, tenant_id, kind, lead_status, name, company, email, phone, attn,
          address_line1, address_line2, city, state, postal_code, source, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          actor.tenantId,
          kind,
          kind === "lead" ? "new" : null,
          asText(req.body?.name, "validation.name"),
          optionalText(req.body?.company),
          req.body?.email ? asEmail(req.body.email) : null,
          optionalText(req.body?.phone, 40),
          optionalText(req.body?.attn),
          optionalText(req.body?.addressLine1),
          optionalText(req.body?.addressLine2),
          optionalText(req.body?.city, 80),
          asState(req.body?.state, false),
          optionalText(req.body?.postalCode, 20),
          optionalText(req.body?.source, 64),
          optionalText(req.body?.notes, 2000),
        ],
      );
      res.status(201).json({ customer: mapCustomer((await one(pool, `SELECT * FROM customers WHERE id = ?`, [id]))!) });
    }),
  );

  app.patch(
    "/api/customers/:id",
    route(async (req, res) => {
      const actor = await requireActor(req);
      assertRole(actor, ["owner", "admin", "sales"]);
      const current = await one(pool, `SELECT * FROM customers WHERE id = ? AND tenant_id = ?`, [req.params.id, actor.tenantId]);
      if (!current) throw new HttpError(404, "records.notFound");
      // Marking a lead "converted" converts it; a converted lead must be an account.
      const kind =
        current.kind === "lead" && req.body?.leadStatus === "converted"
          ? "account"
          : req.body?.kind === "account" || req.body?.kind === "lead"
            ? req.body.kind
            : current.kind;
      const leadStatus = ["new", "qualified", "converted", "lost"].includes(req.body?.leadStatus)
        ? req.body.leadStatus
        : kind === "account"
          ? "converted"
          : current.lead_status;
      await exec(
        pool,
        `UPDATE customers SET kind = ?, lead_status = ?, name = ?, company = ?, email = ?, phone = ?, notes = ?, attn = ?, address_line1 = ?, address_line2 = ?, city = ?, state = ?, postal_code = ?, source = ? WHERE id = ?`,
        [
          kind,
          kind === "lead" ? leadStatus : kind === "account" ? "converted" : leadStatus,
          req.body?.name ? asText(req.body.name, "validation.name") : current.name,
          Object.prototype.hasOwnProperty.call(req.body || {}, "company") ? optionalText(req.body.company) : current.company,
          Object.prototype.hasOwnProperty.call(req.body || {}, "email") ? (req.body.email ? asEmail(req.body.email) : null) : current.email,
          Object.prototype.hasOwnProperty.call(req.body || {}, "phone") ? optionalText(req.body.phone, 40) : current.phone,
          Object.prototype.hasOwnProperty.call(req.body || {}, "notes") ? optionalText(req.body.notes, 2000) : current.notes,
          Object.prototype.hasOwnProperty.call(req.body || {}, "attn") ? optionalText(req.body.attn) : current.attn,
          Object.prototype.hasOwnProperty.call(req.body || {}, "addressLine1") ? optionalText(req.body.addressLine1) : current.address_line1,
          Object.prototype.hasOwnProperty.call(req.body || {}, "addressLine2") ? optionalText(req.body.addressLine2) : current.address_line2,
          Object.prototype.hasOwnProperty.call(req.body || {}, "city") ? optionalText(req.body.city, 80) : current.city,
          Object.prototype.hasOwnProperty.call(req.body || {}, "state") ? asState(req.body.state, false) : current.state,
          Object.prototype.hasOwnProperty.call(req.body || {}, "postalCode") ? optionalText(req.body.postalCode, 20) : current.postal_code,
          Object.prototype.hasOwnProperty.call(req.body || {}, "source") ? optionalText(req.body.source, 64) : current.source,
          current.id,
        ],
      );
      res.json({ customer: mapCustomer((await one(pool, `SELECT * FROM customers WHERE id = ?`, [current.id]))!) });
    }),
  );

  app.get(
    "/api/invoices",
    route(async (req, res) => {
      const actor = await requireActor(req);
      const page = pageQuery(
        req,
        { number: "i.number", status: "i.status", issued: "i.issue_on", total: "i.total_cents", name: "i.bill_name" },
        "i.number",
        ["paid", "outstanding", "void"],
      );
      const where = [`i.tenant_id = ?`];
      const params: unknown[] = [actor.tenantId];
      if (page.status) {
        where.push(`i.status = ?`);
        params.push(page.status);
      }
      if (page.q) {
        where.push(`(CAST(i.number AS CHAR) LIKE ? OR i.bill_name LIKE ? OR i.bill_company LIKE ? OR i.status LIKE ?)`);
        params.push(page.like, page.like, page.like, page.like);
      }
      const whereSql = where.join(" AND ");
      const totalRow = await one(pool, `SELECT COUNT(*) AS total FROM invoices i WHERE ${whereSql}`, params);
      const rows = await q(
        pool,
        `SELECT i.*, (SELECT COUNT(*) FROM invoice_lines l WHERE l.invoice_id = i.id) AS line_count
           FROM invoices i WHERE ${whereSql} ORDER BY ${page.sort} ${page.dir}, i.id DESC LIMIT ? OFFSET ?`,
        [...params, page.limit, page.offset],
      );
      res.json({
        page: pageMeta(Number(totalRow?.total || 0), page),
        invoices: rows.map((row) => ({
          id: Number(row.id),
          number: Number(row.number),
          status: String(row.status),
          source: String(row.source),
          issueOn: String(row.issue_on).slice(0, 10),
          dueOn: row.due_on ? String(row.due_on).slice(0, 10) : null,
          totalCents: Number(row.total_cents),
          paidCents: Number(row.paid_cents),
          billName: row.bill_name ? String(row.bill_name) : null,
          billCompany: row.bill_company ? String(row.bill_company) : null,
          orderId: row.order_id == null ? null : Number(row.order_id),
          lineCount: Number(row.line_count),
        })),
      });
    }),
  );

  app.get(
    "/api/invoices/:id/pdf",
    route(async (req, res) => {
      const actor = await requireActor(req);
      const pdf = await buildInvoicePdf(actor.tenantId, asInt(req.params.id, "records.notFound", 1, 2_000_000_000));
      const invoice = await one(pool, `SELECT number FROM invoices WHERE id = ? AND tenant_id = ?`, [req.params.id, actor.tenantId]);
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `inline; filename="Invoice-${invoice?.number || req.params.id}.pdf"`);
      res.send(pdf);
    }),
  );

  app.get(
    "/api/shipments",
    route(async (req, res) => {
      const actor = await requireActor(req);
      const page = pageQuery(req, { series: "series", vendor: "vendor", received: "received_on" }, "id");
      const where = [`tenant_id = ?`];
      const params: unknown[] = [actor.tenantId];
      if (page.q) {
        where.push(`(series LIKE ? OR vendor LIKE ?)`);
        params.push(page.like, page.like);
      }
      const whereSql = where.join(" AND ");
      const totalRow = await one(pool, `SELECT COUNT(*) AS total FROM inbound_shipments WHERE ${whereSql}`, params);
      const shipments = await q(
        pool,
        `SELECT * FROM inbound_shipments WHERE ${whereSql} ORDER BY ${page.sort} ${page.dir}, id DESC LIMIT ? OFFSET ?`,
        [...params, page.limit, page.offset],
      );
      const lines = shipments.length
        ? await q(pool, `SELECT * FROM shipment_lines WHERE shipment_id IN (${shipments.map(() => "?").join(",")})`, shipments.map((row) => row.id))
        : [];
      res.json({
        page: pageMeta(Number(totalRow?.total || 0), page),
        shipments: shipments.map((row) => ({
          id: Number(row.id),
          series: String(row.series),
          vendor: String(row.vendor),
          receivedOn: row.received_on ? String(row.received_on).slice(0, 10) : null,
          notes: row.notes ? String(row.notes) : null,
          lines: lines
            .filter((line) => Number(line.shipment_id) === Number(row.id))
            .map((line) => ({ sku: String(line.sku), cases: Number(line.cases) })),
        })),
      });
    }),
  );

  app.get(
    "/api/purchases",
    route(async (req, res) => {
      const actor = await requireActor(req);
      const page = pageQuery(req, { series: "series", vendor: "vendor", invoiced: "invoiced_cents", paid: "paid_cents" }, "id", ["paid", "partial", "outstanding"]);
      const where = [`tenant_id = ?`];
      const params: unknown[] = [actor.tenantId];
      if (page.status) {
        where.push(`status = ?`);
        params.push(page.status);
      }
      if (page.q) {
        where.push(`(series LIKE ? OR vendor LIKE ? OR buyer LIKE ?)`);
        params.push(page.like, page.like, page.like);
      }
      const whereSql = where.join(" AND ");
      const totalRow = await one(pool, `SELECT COUNT(*) AS total FROM purchase_orders WHERE ${whereSql}`, params);
      const rows = await q(
        pool,
        `SELECT * FROM purchase_orders WHERE ${whereSql} ORDER BY ${page.sort} ${page.dir}, id DESC LIMIT ? OFFSET ?`,
        [...params, page.limit, page.offset],
      );
      const summaryRows = await q(pool, `SELECT status, invoiced_cents, paid_cents FROM purchase_orders WHERE tenant_id = ?`, [actor.tenantId]);
      const purchases = rows.map((row) => ({
        id: Number(row.id),
        series: String(row.series),
        vendor: String(row.vendor),
        buyer: String(row.buyer),
        invoicedCents: Number(row.invoiced_cents),
        paidCents: Number(row.paid_cents),
        creditAppliedCents: Number(row.credit_applied_cents),
        status: String(row.status),
        paidOn: row.paid_on ? String(row.paid_on).slice(0, 10) : null,
        notes: row.notes ? String(row.notes) : null,
      }));
      const invoiced = summaryRows.reduce((sum, row) => sum + Number(row.invoiced_cents), 0);
      const paid = summaryRows.reduce((sum, row) => sum + Number(row.paid_cents), 0);
      const outstanding = summaryRows.filter((row) => row.status === "outstanding").reduce((sum, row) => sum + Number(row.invoiced_cents), 0);
      res.json({ purchases, page: pageMeta(Number(totalRow?.total || 0), page), summary: { invoicedCents: invoiced, paidCents: paid, outstandingCents: outstanding } });
    }),
  );

  app.post(
    "/api/purchases",
    route(async (req, res) => {
      const actor = await requireActor(req);
      assertRole(actor, ["owner", "admin"]);
      const invoicedCents = asInt(req.body?.invoicedCents, "validation.money", 0, 2_000_000_000);
      const paidCents = asInt(req.body?.paidCents ?? 0, "validation.money", 0, 2_000_000_000);
      const status = purchaseStatus(invoicedCents, paidCents, ["paid", "partial", "outstanding"].includes(req.body?.status) ? req.body.status : "outstanding");
      await exec(
        pool,
        `INSERT INTO purchase_orders (
          tenant_id, series, vendor, buyer, invoiced_cents, paid_cents, credit_applied_cents, status, paid_on, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          actor.tenantId,
          asText(req.body?.series, "validation.series", 32),
          asText(req.body?.vendor, "validation.vendor"),
          optionalText(req.body?.buyer) || actor.tenantName,
          invoicedCents,
          paidCents,
          asInt(req.body?.creditAppliedCents ?? 0, "validation.money", 0, 2_000_000_000),
          status,
          asDateOrNull(req.body?.paidOn),
          optionalText(req.body?.notes, 500),
        ],
      );
      res.status(201).json({ ok: true });
    }),
  );

  app.patch(
    "/api/purchases/:id",
    route(async (req, res) => {
      const actor = await requireActor(req);
      assertRole(actor, ["owner", "admin"]);
      const current = await one(pool, `SELECT * FROM purchase_orders WHERE id = ? AND tenant_id = ?`, [req.params.id, actor.tenantId]);
      if (!current) throw new HttpError(404, "records.notFound");
      const invoicedCents = req.body?.invoicedCents != null ? asInt(req.body.invoicedCents, "validation.money", 0, 2_000_000_000) : Number(current.invoiced_cents);
      const paidCents = req.body?.paidCents != null ? asInt(req.body.paidCents, "validation.money", 0, 2_000_000_000) : Number(current.paid_cents);
      const status = purchaseStatus(invoicedCents, paidCents, ["paid", "partial", "outstanding"].includes(req.body?.status) ? req.body.status : current.status);
      await exec(
        pool,
        `UPDATE purchase_orders
            SET series = ?, vendor = ?, buyer = ?, invoiced_cents = ?, paid_cents = ?, credit_applied_cents = ?, status = ?, paid_on = ?, notes = ?
          WHERE id = ?`,
        [
          req.body?.series ? asText(req.body.series, "validation.series", 32) : current.series,
          req.body?.vendor ? asText(req.body.vendor, "validation.vendor") : current.vendor,
          Object.prototype.hasOwnProperty.call(req.body || {}, "buyer") ? optionalText(req.body.buyer) || actor.tenantName : current.buyer,
          invoicedCents,
          paidCents,
          req.body?.creditAppliedCents != null ? asInt(req.body.creditAppliedCents, "validation.money", 0, 2_000_000_000) : current.credit_applied_cents,
          status,
          Object.prototype.hasOwnProperty.call(req.body || {}, "paidOn") ? asDateOrNull(req.body.paidOn) : current.paid_on,
          Object.prototype.hasOwnProperty.call(req.body || {}, "notes") ? optionalText(req.body.notes, 500) : current.notes,
          current.id,
        ],
      );
      res.json({ ok: true });
    }),
  );

  app.get(
    "/api/subcontractors",
    route(async (req, res) => {
      const actor = await requireActor(req);
      const page = pageQuery(req, { name: "name", status: "status", capacity: "pallet_capacity", rate: "rate_cents" }, "name", ["active", "paused", "onboarding"]);
      const where = [`tenant_id = ?`];
      const params: unknown[] = [actor.tenantId];
      if (page.status) {
        where.push(`status = ?`);
        params.push(page.status);
      }
      if (page.q) {
        where.push(`(name LIKE ? OR email LIKE ? OR phone LIKE ?)`);
        params.push(page.like, page.like, page.like);
      }
      const whereSql = where.join(" AND ");
      const totalRow = await one(pool, `SELECT COUNT(*) AS total FROM subcontractors WHERE ${whereSql}`, params);
      const rows = await q(
        pool,
        `SELECT * FROM subcontractors WHERE ${whereSql} ORDER BY ${page.sort} ${page.dir}, id DESC LIMIT ? OFFSET ?`,
        [...params, page.limit, page.offset],
      );
      res.json({
        page: pageMeta(Number(totalRow?.total || 0), page),
        subcontractors: rows.map((row) => {
          const mapped = mapSubRow(row);
          return { ...mapped, serviceStates: mapped.serviceStates, zipPrefixes: mapped.zipPrefixes };
        }),
      });
    }),
  );

  app.post(
    "/api/subcontractors",
    route(async (req, res) => {
      const actor = await requireActor(req);
      assertRole(actor, ["owner", "admin", "warehouse"]);
      const status = ["active", "paused", "onboarding"].includes(req.body?.status) ? req.body.status : "onboarding";
      const result = await exec(
        pool,
        `INSERT INTO subcontractors (
          tenant_id, name, email, phone, pallet_capacity, rate_cents, rate_unit, status, service_states, zip_prefixes, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          actor.tenantId,
          asText(req.body?.name, "validation.name"),
          req.body?.email ? asEmail(req.body.email) : null,
          optionalText(req.body?.phone, 40),
          asInt(req.body?.palletCapacity, "validation.pallets", 1, 99),
          asInt(req.body?.rateCents, "validation.price", 0, 10_000_000),
          req.body?.rateUnit === "run" ? "run" : "pallet",
          status,
          asServiceStates(req.body?.serviceStates),
          asZipPrefixes(req.body?.zipPrefixes),
          optionalText(req.body?.notes, 500),
        ],
      );
      const row = await one(pool, `SELECT * FROM subcontractors WHERE id = ?`, [result.insertId]);
      res.status(201).json({ subcontractor: mapSubRow(row!) });
    }),
  );

  app.patch(
    "/api/subcontractors/:id",
    route(async (req, res) => {
      const actor = await requireActor(req);
      assertRole(actor, ["owner", "admin", "warehouse"]);
      const current = await one(pool, `SELECT * FROM subcontractors WHERE id = ? AND tenant_id = ?`, [req.params.id, actor.tenantId]);
      if (!current) throw new HttpError(404, "records.notFound");
      const status = ["active", "paused", "onboarding"].includes(req.body?.status) ? req.body.status : current.status;
      await exec(
        pool,
        `UPDATE subcontractors SET name = ?, email = ?, phone = ?, notes = ?, status = ?, pallet_capacity = ?, rate_cents = ?, service_states = ?, zip_prefixes = ? WHERE id = ?`,
        [
          req.body?.name ? asText(req.body.name, "validation.name") : current.name,
          Object.prototype.hasOwnProperty.call(req.body || {}, "email") ? (req.body.email ? asEmail(req.body.email) : null) : current.email,
          Object.prototype.hasOwnProperty.call(req.body || {}, "phone") ? optionalText(req.body.phone, 40) : current.phone,
          Object.prototype.hasOwnProperty.call(req.body || {}, "notes") ? optionalText(req.body.notes, 500) : current.notes,
          status,
          req.body?.palletCapacity != null ? asInt(req.body.palletCapacity, "validation.pallets", 1, 99) : current.pallet_capacity,
          req.body?.rateCents != null ? asInt(req.body.rateCents, "validation.price", 0, 10_000_000) : current.rate_cents,
          req.body?.serviceStates != null ? asServiceStates(req.body.serviceStates) : current.service_states,
          req.body?.zipPrefixes != null ? asZipPrefixes(req.body.zipPrefixes) : current.zip_prefixes,
          current.id,
        ],
      );
      res.json({ subcontractor: mapSubRow((await one(pool, `SELECT * FROM subcontractors WHERE id = ?`, [current.id]))!) });
    }),
  );

  const CHANNELS = ["instagram", "facebook", "whatsapp", "website", "sms"];
  const TEMPLATE_CATEGORIES = ["general", "welcome", "follow_up", "reminder", "status_update", "documents", "scheduling"];

  function mapContact(row: RowDataPacket) {
    return {
      id: String(row.id),
      firstName: String(row.first_name),
      lastName: String(row.last_name),
      email: row.email ? String(row.email) : null,
      phone: row.phone ? String(row.phone) : null,
      addressLine1: row.address_line1 ? String(row.address_line1) : null,
      addressLine2: row.address_line2 ? String(row.address_line2) : null,
      city: row.city ? String(row.city) : null,
      state: row.state ? String(row.state) : null,
      postalCode: row.postal_code ? String(row.postal_code) : null,
      preferredLanguage: String(row.preferred_language),
      notes: row.notes ? String(row.notes) : null,
      convertedCustomerId: row.converted_customer_id ? String(row.converted_customer_id) : null,
    };
  }

  function mapTemplate(row: RowDataPacket) {
    return {
      id: String(row.id),
      title: String(row.title),
      category: String(row.category),
      bodyEn: String(row.body_en),
      bodyEs: row.body_es ? String(row.body_es) : null,
      active: Number(row.active) === 1,
      useCount: Number(row.use_count),
    };
  }

  function mapDeskThread(row: RowDataPacket) {
    return {
      id: Number(row.id),
      channel: String(row.channel),
      contactName: String(row.contact_name),
      contactHandle: row.contact_handle ? String(row.contact_handle) : null,
      contactPhone: row.contact_phone ? String(row.contact_phone) : null,
      customerId: row.customer_id ? String(row.customer_id) : null,
      customerName: row.customer_name ? String(row.customer_name) : null,
      contactId: row.contact_id ? String(row.contact_id) : null,
      assignedUserId: row.assigned_user_id ? String(row.assigned_user_id) : null,
      status: String(row.status),
      unreadCount: Number(row.unread_count || 0),
      lastBody: row.last_body ? String(row.last_body) : "",
      lastMessageAt: String(row.last_message_at),
    };
  }

  async function assertNotBlocked(tenantId: string, phone: unknown) {
    const key = phoneKey(phone);
    if (!key) return;
    const hit = await one(pool, `SELECT id FROM blocked_numbers WHERE tenant_id = ? AND phone = ?`, [tenantId, key]);
    if (hit) throw new HttpError(409, "conversations.blocked");
  }

  async function findOpenThreadByPhone(tenantId: string, phone: unknown, channel = "sms") {
    const key = phoneKey(phone);
    if (!key) return null;
    const rows = await q(
      pool,
      `SELECT id, contact_phone FROM inbox_threads
       WHERE tenant_id = ? AND channel = ? AND status = 'open' AND contact_phone IS NOT NULL
       ORDER BY last_message_at DESC, id DESC`,
      [tenantId, channel],
    );
    const hit = rows.find((row) => phoneKey(row.contact_phone) === key);
    return hit ? Number(hit.id) : null;
  }

  async function convertThreadToLead(tenantId: string, threadId: unknown) {
    const customerId = await withTx(async (conn) => {
      const thread = await one(conn, `SELECT * FROM inbox_threads WHERE id = ? AND tenant_id = ? FOR UPDATE`, [threadId, tenantId]);
      if (!thread) throw new HttpError(404, "records.notFound");
      if (thread.customer_id) return String(thread.customer_id);
      const id = randomUUID();
      await exec(
        conn,
        `INSERT INTO customers (id, tenant_id, kind, lead_status, name, phone, source) VALUES (?, ?, 'lead', 'new', ?, ?, ?)`,
        [id, tenantId, thread.contact_name, thread.contact_phone, thread.channel],
      );
      await exec(conn, `UPDATE inbox_threads SET customer_id = ? WHERE id = ?`, [id, thread.id]);
      return id;
    });
    return mapCustomer((await one(pool, `SELECT * FROM customers WHERE id = ?`, [customerId]))!);
  }

  app.get(
    "/api/contacts",
    route(async (req, res) => {
      const actor = await requireActor(req);
      const page = pageQuery(req, { name: "last_name", updated: "updated_at" }, "updated_at");
      const where = [`tenant_id = ?`, `deleted_at IS NULL`];
      const params: unknown[] = [actor.tenantId];
      if (page.q) {
        where.push(`(first_name LIKE ? OR last_name LIKE ? OR email LIKE ? OR phone LIKE ?)`);
        params.push(page.like, page.like, page.like, page.like);
      }
      const whereSql = where.join(" AND ");
      const totalRow = await one(pool, `SELECT COUNT(*) AS total FROM contacts WHERE ${whereSql}`, params);
      const rows = await q(
        pool,
        `SELECT * FROM contacts WHERE ${whereSql} ORDER BY ${page.sort} ${page.dir}, id DESC LIMIT ? OFFSET ?`,
        [...params, page.limit, page.offset],
      );
      res.json({ contacts: rows.map(mapContact), page: pageMeta(Number(totalRow?.total || 0), page) });
    }),
  );

  app.post(
    "/api/contacts",
    route(async (req, res) => {
      const actor = await requireActor(req);
      assertRole(actor, ["owner", "admin", "sales"]);
      const email = req.body?.email ? asEmail(req.body.email) : null;
      const phone = optionalText(req.body?.phone, 40);
      if (!email && !phone) throw new HttpError(400, "validation.emailOrPhone");
      const id = randomUUID();
      await exec(
        pool,
        `INSERT INTO contacts (
          id, tenant_id, first_name, last_name, email, phone, address_line1, address_line2, city, state, postal_code, preferred_language, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          actor.tenantId,
          asText(req.body?.firstName, "validation.firstName", 80),
          asText(req.body?.lastName, "validation.lastName", 80),
          email,
          phone,
          optionalText(req.body?.addressLine1),
          optionalText(req.body?.addressLine2),
          optionalText(req.body?.city, 80),
          asState(req.body?.state, false),
          optionalText(req.body?.postalCode, 20),
          req.body?.preferredLanguage === "es" ? "es" : "en",
          optionalText(req.body?.notes, 2000),
        ],
      );
      res.status(201).json({ contact: mapContact((await one(pool, `SELECT * FROM contacts WHERE id = ?`, [id]))!) });
    }),
  );

  app.patch(
    "/api/contacts/:id",
    route(async (req, res) => {
      const actor = await requireActor(req);
      assertRole(actor, ["owner", "admin", "sales"]);
      const current = await one(pool, `SELECT * FROM contacts WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL`, [req.params.id, actor.tenantId]);
      if (!current) throw new HttpError(404, "records.notFound");
      const email = Object.prototype.hasOwnProperty.call(req.body || {}, "email") ? (req.body.email ? asEmail(req.body.email) : null) : current.email;
      const phone = Object.prototype.hasOwnProperty.call(req.body || {}, "phone") ? optionalText(req.body.phone, 40) : current.phone;
      if (!email && !phone) throw new HttpError(400, "validation.emailOrPhone");
      await exec(
        pool,
        `UPDATE contacts SET first_name = ?, last_name = ?, email = ?, phone = ?, address_line1 = ?, address_line2 = ?, city = ?, state = ?, postal_code = ?, preferred_language = ?, notes = ? WHERE id = ?`,
        [
          req.body?.firstName ? asText(req.body.firstName, "validation.firstName", 80) : current.first_name,
          req.body?.lastName ? asText(req.body.lastName, "validation.lastName", 80) : current.last_name,
          email,
          phone,
          Object.prototype.hasOwnProperty.call(req.body || {}, "addressLine1") ? optionalText(req.body.addressLine1) : current.address_line1,
          Object.prototype.hasOwnProperty.call(req.body || {}, "addressLine2") ? optionalText(req.body.addressLine2) : current.address_line2,
          Object.prototype.hasOwnProperty.call(req.body || {}, "city") ? optionalText(req.body.city, 80) : current.city,
          Object.prototype.hasOwnProperty.call(req.body || {}, "state") ? asState(req.body.state, false) : current.state,
          Object.prototype.hasOwnProperty.call(req.body || {}, "postalCode") ? optionalText(req.body.postalCode, 20) : current.postal_code,
          req.body?.preferredLanguage === "es" || req.body?.preferredLanguage === "en" ? req.body.preferredLanguage : current.preferred_language,
          Object.prototype.hasOwnProperty.call(req.body || {}, "notes") ? optionalText(req.body.notes, 2000) : current.notes,
          current.id,
        ],
      );
      res.json({ contact: mapContact((await one(pool, `SELECT * FROM contacts WHERE id = ?`, [current.id]))!) });
    }),
  );

  app.delete(
    "/api/contacts/:id",
    route(async (req, res) => {
      const actor = await requireActor(req);
      assertRole(actor, ["owner", "admin", "sales"]);
      const current = await one(pool, `SELECT id FROM contacts WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL`, [req.params.id, actor.tenantId]);
      if (!current) throw new HttpError(404, "records.notFound");
      await exec(pool, `UPDATE contacts SET deleted_at = UTC_TIMESTAMP() WHERE id = ?`, [current.id]);
      res.json({ ok: true });
    }),
  );

  app.post(
    "/api/contacts/:id/convert",
    route(async (req, res) => {
      const actor = await requireActor(req);
      assertRole(actor, ["owner", "admin", "sales"]);
      // Lock the contact row so parallel converts serialize; losers get the lead the winner made.
      const customerId = await withTx(async (conn) => {
      const current = await one(conn, `SELECT * FROM contacts WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL FOR UPDATE`, [req.params.id, actor.tenantId]);
      if (!current) throw new HttpError(404, "records.notFound");
      let customerId = current.converted_customer_id ? String(current.converted_customer_id) : "";
      if (!customerId) {
        customerId = randomUUID();
        await exec(
          conn,
          `INSERT INTO customers (
            id, tenant_id, kind, lead_status, name, email, phone, address_line1, address_line2, city, state, postal_code, source, notes
          ) VALUES (?, ?, 'lead', 'new', ?, ?, ?, ?, ?, ?, ?, ?, 'contact', ?)`,
          [
            customerId,
            actor.tenantId,
            `${current.first_name} ${current.last_name}`.trim(),
            current.email,
            current.phone,
            current.address_line1,
            current.address_line2,
            current.city,
            current.state,
            current.postal_code,
            current.notes,
          ],
        );
        await exec(conn, `UPDATE contacts SET converted_customer_id = ? WHERE id = ?`, [customerId, current.id]);
      }
      return customerId;
      });
      res.json({ customer: mapCustomer((await one(pool, `SELECT * FROM customers WHERE id = ?`, [customerId]))!) });
    }),
  );

  app.get(
    "/api/templates",
    route(async (req, res) => {
      const actor = await requireActor(req);
      const page = pageQuery(req, { title: "title", category: "category", used: "use_count" }, "title", TEMPLATE_CATEGORIES);
      const where = [`tenant_id = ?`];
      const params: unknown[] = [actor.tenantId];
      if (page.status) {
        where.push(`category = ?`);
        params.push(page.status);
      }
      if (String(req.query.active || "") === "1") where.push(`active = 1`);
      if (page.q) {
        where.push(`(title LIKE ? OR body_en LIKE ? OR body_es LIKE ?)`);
        params.push(page.like, page.like, page.like);
      }
      const whereSql = where.join(" AND ");
      const totalRow = await one(pool, `SELECT COUNT(*) AS total FROM message_templates WHERE ${whereSql}`, params);
      const rows = await q(
        pool,
        `SELECT * FROM message_templates WHERE ${whereSql} ORDER BY ${page.sort} ${page.dir}, id DESC LIMIT ? OFFSET ?`,
        [...params, page.limit, page.offset],
      );
      res.json({ templates: rows.map(mapTemplate), page: pageMeta(Number(totalRow?.total || 0), page) });
    }),
  );

  app.post(
    "/api/templates",
    route(async (req, res) => {
      const actor = await requireActor(req);
      assertRole(actor, ["owner", "admin", "sales"]);
      const category = TEMPLATE_CATEGORIES.includes(req.body?.category) ? req.body.category : "general";
      const id = randomUUID();
      await exec(
        pool,
        `INSERT INTO message_templates (id, tenant_id, title, category, body_en, body_es, active) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          actor.tenantId,
          asText(req.body?.title, "validation.name", 120),
          category,
          asText(req.body?.bodyEn, "validation.body", 4000),
          optionalText(req.body?.bodyEs, 4000),
          req.body?.active === false ? 0 : 1,
        ],
      );
      res.status(201).json({ template: mapTemplate((await one(pool, `SELECT * FROM message_templates WHERE id = ?`, [id]))!) });
    }),
  );

  app.patch(
    "/api/templates/:id",
    route(async (req, res) => {
      const actor = await requireActor(req);
      assertRole(actor, ["owner", "admin", "sales"]);
      const current = await one(pool, `SELECT * FROM message_templates WHERE id = ? AND tenant_id = ?`, [req.params.id, actor.tenantId]);
      if (!current) throw new HttpError(404, "records.notFound");
      const category = TEMPLATE_CATEGORIES.includes(req.body?.category) ? req.body.category : current.category;
      await exec(
        pool,
        `UPDATE message_templates SET title = ?, category = ?, body_en = ?, body_es = ?, active = ? WHERE id = ?`,
        [
          req.body?.title ? asText(req.body.title, "validation.name", 120) : current.title,
          category,
          req.body?.bodyEn ? asText(req.body.bodyEn, "validation.body", 4000) : current.body_en,
          Object.prototype.hasOwnProperty.call(req.body || {}, "bodyEs") ? optionalText(req.body.bodyEs, 4000) : current.body_es,
          Object.prototype.hasOwnProperty.call(req.body || {}, "active") ? (req.body.active ? 1 : 0) : current.active,
          current.id,
        ],
      );
      res.json({ template: mapTemplate((await one(pool, `SELECT * FROM message_templates WHERE id = ?`, [current.id]))!) });
    }),
  );

  app.delete(
    "/api/templates/:id",
    route(async (req, res) => {
      const actor = await requireActor(req);
      assertRole(actor, ["owner", "admin", "sales"]);
      const current = await one(pool, `SELECT id FROM message_templates WHERE id = ? AND tenant_id = ?`, [req.params.id, actor.tenantId]);
      if (!current) throw new HttpError(404, "records.notFound");
      await exec(pool, `DELETE FROM message_templates WHERE id = ?`, [current.id]);
      res.json({ ok: true });
    }),
  );

  app.get(
    "/api/blocked-numbers",
    route(async (req, res) => {
      const actor = await requireActor(req);
      const rows = await q(pool, `SELECT * FROM blocked_numbers WHERE tenant_id = ? ORDER BY created_at DESC`, [actor.tenantId]);
      res.json({
        numbers: rows.map((row) => ({ id: String(row.id), phone: String(row.phone), reason: row.reason ? String(row.reason) : null })),
      });
    }),
  );

  app.post(
    "/api/blocked-numbers",
    route(async (req, res) => {
      const actor = await requireActor(req);
      assertRole(actor, ["owner", "admin", "sales"]);
      const phone = phoneKey(req.body?.phone);
      if (!phone) throw new HttpError(400, "validation.phone");
      const id = randomUUID();
      await exec(pool, `INSERT INTO blocked_numbers (id, tenant_id, phone, reason) VALUES (?, ?, ?, ?)`, [
        id,
        actor.tenantId,
        phone,
        optionalText(req.body?.reason, 200),
      ]);
      res.status(201).json({ id, phone });
    }),
  );

  app.delete(
    "/api/blocked-numbers/:id",
    route(async (req, res) => {
      const actor = await requireActor(req);
      assertRole(actor, ["owner", "admin", "sales"]);
      const current = await one(pool, `SELECT id FROM blocked_numbers WHERE id = ? AND tenant_id = ?`, [req.params.id, actor.tenantId]);
      if (!current) throw new HttpError(404, "records.notFound");
      await exec(pool, `DELETE FROM blocked_numbers WHERE id = ?`, [current.id]);
      res.json({ ok: true });
    }),
  );

  app.get(
    "/api/phone",
    route(async (req, res) => {
      const actor = await requireActor(req);
      let row = await one(pool, `SELECT * FROM phone_line_settings WHERE tenant_id = ?`, [actor.tenantId]);
      if (!row) {
        await exec(pool, `INSERT INTO phone_line_settings (tenant_id) VALUES (?)`, [actor.tenantId]);
        row = await one(pool, `SELECT * FROM phone_line_settings WHERE tenant_id = ?`, [actor.tenantId]);
      }
      res.json({
        lineConfigured: smsLineReady(),
        voiceConfigured: voiceLineReady(),
        settings: {
          forwardingEnabled: Number(row?.forwarding_enabled) === 1,
          forwardingPhone: row?.forwarding_phone ? String(row.forwarding_phone) : "",
          voicemailEnabled: Number(row?.voicemail_enabled) === 1,
          voicemailGreeting: row?.voicemail_greeting ? String(row.voicemail_greeting) : "",
          softphoneAvailable: Number(row?.softphone_available) === 1,
        },
      });
    }),
  );

  app.patch(
    "/api/phone",
    route(async (req, res) => {
      const actor = await requireActor(req);
      assertRole(actor, ["owner", "admin"]);
      await exec(pool, `INSERT IGNORE INTO phone_line_settings (tenant_id) VALUES (?)`, [actor.tenantId]);
      const current = await one(pool, `SELECT * FROM phone_line_settings WHERE tenant_id = ?`, [actor.tenantId]);
      const forwardingPhone = Object.prototype.hasOwnProperty.call(req.body || {}, "forwardingPhone")
        ? optionalText(req.body.forwardingPhone, 40)
        : current?.forwarding_phone;
      if (req.body?.forwardingEnabled && forwardingPhone && phoneDigits(forwardingPhone).length < 10) throw new HttpError(400, "validation.phone");
      await exec(
        pool,
        `UPDATE phone_line_settings SET forwarding_enabled = ?, forwarding_phone = ?, voicemail_enabled = ?, voicemail_greeting = ?, softphone_available = ? WHERE tenant_id = ?`,
        [
          Object.prototype.hasOwnProperty.call(req.body || {}, "forwardingEnabled") ? (req.body.forwardingEnabled ? 1 : 0) : current?.forwarding_enabled,
          forwardingPhone,
          Object.prototype.hasOwnProperty.call(req.body || {}, "voicemailEnabled") ? (req.body.voicemailEnabled ? 1 : 0) : current?.voicemail_enabled,
          Object.prototype.hasOwnProperty.call(req.body || {}, "voicemailGreeting") ? optionalText(req.body.voicemailGreeting, 500) : current?.voicemail_greeting,
          Object.prototype.hasOwnProperty.call(req.body || {}, "softphoneAvailable") ? (req.body.softphoneAvailable ? 1 : 0) : current?.softphone_available,
          actor.tenantId,
        ],
      );
      const row = await one(pool, `SELECT * FROM phone_line_settings WHERE tenant_id = ?`, [actor.tenantId]);
      res.json({
        lineConfigured: smsLineReady(),
        voiceConfigured: voiceLineReady(),
        settings: {
          forwardingEnabled: Number(row?.forwarding_enabled) === 1,
          forwardingPhone: row?.forwarding_phone ? String(row.forwarding_phone) : "",
          voicemailEnabled: Number(row?.voicemail_enabled) === 1,
          voicemailGreeting: row?.voicemail_greeting ? String(row.voicemail_greeting) : "",
          softphoneAvailable: Number(row?.softphone_available) === 1,
        },
      });
    }),
  );

  app.post(
    "/api/phone/token",
    route(async (req, res) => {
      const actor = await requireActor(req);
      if (!voiceLineReady()) throw new HttpError(409, "conversations.lineNotConnected");
      res.json({ token: voiceAccessToken(actor.userId), identity: actor.userId });
    }),
  );

  app.get(
    "/api/conversations/unread",
    route(async (req, res) => {
      const actor = await requireActor(req);
      const row = await one(pool, `SELECT COALESCE(SUM(unread_count), 0) AS unread FROM inbox_threads WHERE tenant_id = ? AND status = 'open'`, [actor.tenantId]);
      res.json({ unread: Number(row?.unread || 0) });
    }),
  );

  app.get(
    "/api/conversations",
    route(async (req, res) => {
      const actor = await requireActor(req);
      const page = pageQuery(req, { contact: "t.contact_name", channel: "t.channel", updated: "t.last_message_at" }, "t.last_message_at");
      const view = ["open", "unread", "mine", "unassigned", "closed"].includes(String(req.query.view)) ? String(req.query.view) : "open";
      const where = [`t.tenant_id = ?`];
      const params: unknown[] = [actor.tenantId];
      if (view === "closed") where.push(`t.status = 'closed'`);
      else if (view === "unread") where.push(`t.unread_count > 0 AND t.status = 'open'`);
      else if (view === "mine") {
        where.push(`t.assigned_user_id = ? AND t.status = 'open'`);
        params.push(actor.userId);
      } else if (view === "unassigned") where.push(`t.assigned_user_id IS NULL AND t.status = 'open'`);
      else where.push(`t.status = 'open'`);
      if (page.q) {
        where.push(`(t.contact_name LIKE ? OR t.contact_phone LIKE ? OR t.channel LIKE ? OR c.name LIKE ?)`);
        params.push(page.like, page.like, page.like, page.like);
      }
      const from = `FROM inbox_threads t LEFT JOIN customers c ON c.id = t.customer_id WHERE ${where.join(" AND ")}`;
      const totalRow = await one(pool, `SELECT COUNT(*) AS total ${from}`, params);
      const unreadRow = await one(pool, `SELECT COALESCE(SUM(unread_count), 0) AS unread FROM inbox_threads WHERE tenant_id = ? AND status = 'open'`, [actor.tenantId]);
      const threads = await q(
        pool,
        `SELECT t.*, c.name AS customer_name,
                (SELECT body FROM inbox_messages m WHERE m.thread_id = t.id ORDER BY m.id DESC LIMIT 1) AS last_body
           ${from}
          ORDER BY ${page.sort} ${page.dir}, t.id DESC LIMIT ? OFFSET ?`,
        [...params, page.limit, page.offset],
      );
      res.json({
        threads: threads.map(mapDeskThread),
        page: pageMeta(Number(totalRow?.total || 0), page),
        unread: Number(unreadRow?.unread || 0),
        lineConfigured: smsLineReady(),
        voiceConfigured: voiceLineReady(),
      });
    }),
  );

  app.post(
    "/api/conversations",
    route(async (req, res) => {
      const actor = await requireActor(req);
      assertRole(actor, ["owner", "admin", "sales"]);
      const channel = String(req.body?.channel || "");
      if (!CHANNELS.includes(channel)) throw new HttpError(400, "validation.channel");
      let contactName = optionalText(req.body?.contactName) || "";
      let contactPhone = optionalText(req.body?.contactPhone, 40);
      const contactId = optionalText(req.body?.contactId, 36);
      const customerId = optionalText(req.body?.customerId, 36);
      if (contactId) {
        const contact = await one(pool, `SELECT * FROM contacts WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL`, [contactId, actor.tenantId]);
        if (!contact) throw new HttpError(404, "records.notFound");
        contactName = contactName || `${contact.first_name} ${contact.last_name}`.trim();
        contactPhone = contactPhone || (contact.phone ? String(contact.phone) : null);
      }
      if (customerId) {
        const customer = await one(pool, `SELECT * FROM customers WHERE id = ? AND tenant_id = ?`, [customerId, actor.tenantId]);
        if (!customer) throw new HttpError(404, "records.notFound");
        contactName = contactName || String(customer.company || customer.name);
        contactPhone = contactPhone || (customer.phone ? String(customer.phone) : null);
      }
      if (!contactName) throw new HttpError(400, "validation.name");
      if (channel === "sms") {
        if (!phoneKey(contactPhone)) throw new HttpError(400, "validation.phone");
        await assertNotBlocked(actor.tenantId, contactPhone);
      }
      const existingId = contactPhone ? await findOpenThreadByPhone(actor.tenantId, contactPhone, channel) : null;
      const result = existingId
        ? { insertId: existingId }
        : await exec(
            pool,
            `INSERT INTO inbox_threads (tenant_id, channel, contact_name, contact_handle, contact_phone, customer_id, contact_id, status, unread_count)
             VALUES (?, ?, ?, ?, ?, ?, ?, 'open', 0)`,
            [actor.tenantId, channel, contactName, optionalText(req.body?.contactHandle), contactPhone, customerId, contactId],
          );
      const body = optionalText(req.body?.body, 4000);
      if (body) {
        const social = channel !== "sms";
        const delivery = social ? "local" : await deliverSms(contactPhone || "", body);
        await exec(
          pool,
          `INSERT INTO inbox_messages (thread_id, direction, kind, body, delivery_status, author_user_id) VALUES (?, 'out', 'message', ?, ?, ?)`,
          [result.insertId, body, delivery, actor.userId],
        );
        await exec(pool, `UPDATE inbox_threads SET last_message_at = UTC_TIMESTAMP() WHERE id = ?`, [result.insertId]);
      }
      res.status(201).json({ id: Number(result.insertId), existing: Boolean(existingId) });
    }),
  );

  app.get(
    "/api/conversations/:id",
    route(async (req, res) => {
      const actor = await requireActor(req);
      const thread = await one(
        pool,
        `SELECT t.*, c.name AS customer_name FROM inbox_threads t LEFT JOIN customers c ON c.id = t.customer_id WHERE t.id = ? AND t.tenant_id = ?`,
        [req.params.id, actor.tenantId],
      );
      if (!thread) throw new HttpError(404, "records.notFound");
      await exec(pool, `UPDATE inbox_threads SET unread_count = 0 WHERE id = ?`, [thread.id]);
      const messages = await q(pool, `SELECT * FROM inbox_messages WHERE thread_id = ? ORDER BY id`, [thread.id]);
      res.json({
        thread: mapDeskThread({ ...thread, unread_count: 0 }),
        messages: messages.map((row) => ({
          id: Number(row.id),
          direction: String(row.direction),
          kind: String(row.kind || "message"),
          body: String(row.body),
          mediaUrl: row.media_url ? String(row.media_url) : null,
          mediaName: row.media_name ? String(row.media_name) : null,
          deliveryStatus: String(row.delivery_status),
          createdAt: String(row.created_at),
        })),
      });
    }),
  );

  app.patch(
    "/api/conversations/:id",
    route(async (req, res) => {
      const actor = await requireActor(req);
      assertRole(actor, ["owner", "admin", "sales"]);
      const thread = await one(pool, `SELECT * FROM inbox_threads WHERE id = ? AND tenant_id = ?`, [req.params.id, actor.tenantId]);
      if (!thread) throw new HttpError(404, "records.notFound");
      let customerId = thread.customer_id;
      let contactId = thread.contact_id;
      let assigned = thread.assigned_user_id;
      if (Object.prototype.hasOwnProperty.call(req.body || {}, "customerId")) {
        customerId = req.body.customerId ? optionalText(req.body.customerId, 36) : null;
        if (customerId) {
          const customer = await one(pool, `SELECT id FROM customers WHERE id = ? AND tenant_id = ?`, [customerId, actor.tenantId]);
          if (!customer) throw new HttpError(404, "records.notFound");
        }
      }
      if (Object.prototype.hasOwnProperty.call(req.body || {}, "contactId")) {
        contactId = req.body.contactId ? optionalText(req.body.contactId, 36) : null;
        if (contactId) {
          const contact = await one(pool, `SELECT id FROM contacts WHERE id = ? AND tenant_id = ? AND deleted_at IS NULL`, [contactId, actor.tenantId]);
          if (!contact) throw new HttpError(404, "records.notFound");
        }
      }
      if (Object.prototype.hasOwnProperty.call(req.body || {}, "assignedUserId")) {
        assigned = req.body.assignedUserId ? String(req.body.assignedUserId) : null;
        if (assigned) {
          const member = await one(pool, `SELECT user_id FROM tenant_memberships WHERE tenant_id = ? AND user_id = ? AND status = 'active'`, [actor.tenantId, assigned]);
          if (!member) throw new HttpError(400, "validation.status");
        }
      }
      const status = req.body?.status === "closed" || req.body?.status === "open" ? req.body.status : thread.status;
      await exec(pool, `UPDATE inbox_threads SET customer_id = ?, contact_id = ?, assigned_user_id = ?, status = ? WHERE id = ?`, [
        customerId,
        contactId,
        assigned,
        status,
        thread.id,
      ]);
      res.json({ ok: true });
    }),
  );

  app.post(
    "/api/conversations/:id/messages",
    route(async (req, res) => {
      const actor = await requireActor(req);
      assertRole(actor, ["owner", "admin", "sales"]);
      const thread = await one(pool, `SELECT * FROM inbox_threads WHERE id = ? AND tenant_id = ?`, [req.params.id, actor.tenantId]);
      if (!thread) throw new HttpError(404, "records.notFound");
      const kind = req.body?.kind === "note" ? "note" : "message";
      const body = asText(req.body?.body, "validation.body", 4000);
      let mediaUrl: string | null = null;
      let mediaName: string | null = null;
      if (req.body?.image) {
        const image = decodeProfileImage(req.body.image);
        mediaUrl = await storePublicBlob(`threads/${thread.id}.${image.ext}`, image.body, image.mime);
        mediaName = optionalText(req.body?.mediaName, 160) || `photo.${image.ext}`;
      }
      if (kind === "message" && thread.channel === "sms") await assertNotBlocked(actor.tenantId, thread.contact_phone);
      let delivery = "local";
      if (kind === "note") delivery = "local";
      else if (thread.channel === "sms") delivery = await deliverSms(thread.contact_phone ? String(thread.contact_phone) : "", body, mediaUrl);
      await exec(
        pool,
        `INSERT INTO inbox_messages (thread_id, direction, kind, body, media_url, media_name, delivery_status, author_user_id) VALUES (?, 'out', ?, ?, ?, ?, ?, ?)`,
        [thread.id, kind, body, mediaUrl, mediaName, delivery, actor.userId],
      );
      await exec(pool, `UPDATE inbox_threads SET last_message_at = UTC_TIMESTAMP(), status = 'open' WHERE id = ?`, [thread.id]);
      if (req.body?.templateId) {
        await exec(pool, `UPDATE message_templates SET use_count = use_count + 1 WHERE id = ? AND tenant_id = ? AND active = 1`, [req.body.templateId, actor.tenantId]);
      }
      res.status(201).json({ ok: true, deliveryStatus: delivery });
    }),
  );

  app.post(
    "/api/conversations/:id/read",
    route(async (req, res) => {
      const actor = await requireActor(req);
      const thread = await one(pool, `SELECT id FROM inbox_threads WHERE id = ? AND tenant_id = ?`, [req.params.id, actor.tenantId]);
      if (!thread) throw new HttpError(404, "records.notFound");
      await exec(pool, `UPDATE inbox_threads SET unread_count = 0 WHERE id = ?`, [thread.id]);
      res.json({ ok: true });
    }),
  );

  app.post(
    "/api/conversations/:id/convert",
    route(async (req, res) => {
      const actor = await requireActor(req);
      assertRole(actor, ["owner", "admin", "sales"]);
      res.json({ customer: await convertThreadToLead(actor.tenantId, req.params.id) });
    }),
  );

  app.post(
    "/api/phone/calls",
    route(async (req, res) => {
      const actor = await requireActor(req);
      assertRole(actor, ["owner", "admin", "sales"]);
      const phone = optionalText(req.body?.phone, 40);
      if (!phone || phoneDigits(phone).length < 10) throw new HttpError(400, "validation.phone");
      await assertNotBlocked(actor.tenantId, phone);
      let threadId = Number(req.body?.threadId || 0);
      if (threadId) {
        const thread = await one(pool, `SELECT id FROM inbox_threads WHERE id = ? AND tenant_id = ?`, [threadId, actor.tenantId]);
        if (!thread) throw new HttpError(404, "records.notFound");
      } else {
        threadId = (await findOpenThreadByPhone(actor.tenantId, phone)) || 0;
      }
      if (!threadId) {
        const created = await exec(
          pool,
          `INSERT INTO inbox_threads (tenant_id, channel, contact_name, contact_phone, status) VALUES (?, 'sms', ?, ?, 'open')`,
          [actor.tenantId, phone, phone],
        );
        threadId = Number(created.insertId);
      }
      const delivery = voiceLineReady() ? "queued" : "unsent";
      await exec(
        pool,
        `INSERT INTO inbox_messages (thread_id, direction, kind, body, delivery_status, author_user_id) VALUES (?, 'out', 'call', ?, ?, ?)`,
        [threadId, phone, delivery, actor.userId],
      );
      await exec(pool, `UPDATE inbox_threads SET last_message_at = UTC_TIMESTAMP() WHERE id = ?`, [threadId]);
      res.status(201).json({
        threadId,
        deliveryStatus: delivery,
        token: voiceLineReady() ? voiceAccessToken(actor.userId) : null,
      });
    }),
  );

  app.get(
    "/api/inbox",
    route(async (req, res) => {
      const actor = await requireActor(req);
      const page = pageQuery(req, { contact: "t.contact_name", channel: "t.channel", status: "t.status", updated: "t.last_message_at" }, "t.last_message_at", ["open", "closed"]);
      const where = [`t.tenant_id = ?`];
      const params: unknown[] = [actor.tenantId];
      if (page.status) {
        where.push(`t.status = ?`);
        params.push(page.status);
      }
      if (page.q) {
        where.push(`(t.contact_name LIKE ? OR t.channel LIKE ? OR t.contact_handle LIKE ? OR c.name LIKE ?)`);
        params.push(page.like, page.like, page.like, page.like);
      }
      const from = `FROM inbox_threads t LEFT JOIN customers c ON c.id = t.customer_id WHERE ${where.join(" AND ")}`;
      const totalRow = await one(pool, `SELECT COUNT(*) AS total ${from}`, params);
      const threads = await q(
        pool,
        `SELECT t.*, c.name AS customer_name,
                (SELECT body FROM inbox_messages m WHERE m.thread_id = t.id ORDER BY m.id DESC LIMIT 1) AS last_body
           ${from}
          ORDER BY ${page.sort} ${page.dir}, t.id DESC LIMIT ? OFFSET ?`,
        [...params, page.limit, page.offset],
      );
      res.json({
        page: pageMeta(Number(totalRow?.total || 0), page),
        threads: threads.map((row) => ({
          id: Number(row.id),
          channel: String(row.channel),
          contactName: String(row.contact_name),
          contactHandle: row.contact_handle ? String(row.contact_handle) : null,
          contactPhone: row.contact_phone ? String(row.contact_phone) : null,
          customerId: row.customer_id ? String(row.customer_id) : null,
          customerName: row.customer_name ? String(row.customer_name) : null,
          status: String(row.status),
          lastBody: row.last_body ? String(row.last_body) : "",
          lastMessageAt: String(row.last_message_at),
        })),
      });
    }),
  );

  app.get(
    "/api/inbox/:id",
    route(async (req, res) => {
      const actor = await requireActor(req);
      const thread = await one(pool, `SELECT * FROM inbox_threads WHERE id = ? AND tenant_id = ?`, [req.params.id, actor.tenantId]);
      if (!thread) throw new HttpError(404, "records.notFound");
      const messages = await q(pool, `SELECT * FROM inbox_messages WHERE thread_id = ? ORDER BY id`, [thread.id]);
      res.json({
        thread: {
          id: Number(thread.id),
          channel: String(thread.channel),
          contactName: String(thread.contact_name),
          contactHandle: thread.contact_handle ? String(thread.contact_handle) : null,
          contactPhone: thread.contact_phone ? String(thread.contact_phone) : null,
          customerId: thread.customer_id ? String(thread.customer_id) : null,
          status: String(thread.status),
        },
        messages: messages.map((row) => ({
          id: Number(row.id),
          direction: String(row.direction),
          body: String(row.body),
          deliveryStatus: String(row.delivery_status),
          createdAt: String(row.created_at),
        })),
      });
    }),
  );

  app.post(
    "/api/inbox",
    route(async (req, res) => {
      const actor = await requireActor(req);
      assertRole(actor, ["owner", "admin", "sales"]);
      const channel = String(req.body?.channel || "");
      if (!["instagram", "facebook", "whatsapp", "website"].includes(channel)) throw new HttpError(400, "validation.channel");
      const result = await exec(
        pool,
        `INSERT INTO inbox_threads (tenant_id, channel, contact_name, contact_handle, contact_phone, status, unread_count, last_message_at)
         VALUES (?, ?, ?, ?, ?, 'open', 1, UTC_TIMESTAMP())`,
        [
          actor.tenantId,
          channel,
          asText(req.body?.contactName, "validation.name"),
          optionalText(req.body?.contactHandle),
          optionalText(req.body?.contactPhone, 40),
        ],
      );
      await exec(pool, `INSERT INTO inbox_messages (thread_id, direction, body, delivery_status) VALUES (?, 'in', ?, 'local')`, [
        result.insertId,
        asText(req.body?.body, "validation.body", 4000),
      ]);
      res.status(201).json({ id: Number(result.insertId) });
    }),
  );

  app.post(
    "/api/inbox/:id/messages",
    route(async (req, res) => {
      const actor = await requireActor(req);
      assertRole(actor, ["owner", "admin", "sales"]);
      const thread = await one(pool, `SELECT * FROM inbox_threads WHERE id = ? AND tenant_id = ?`, [req.params.id, actor.tenantId]);
      if (!thread) throw new HttpError(404, "records.notFound");
      if (thread.channel === "sms") await assertNotBlocked(actor.tenantId, thread.contact_phone);
      await exec(
        pool,
        `INSERT INTO inbox_messages (thread_id, direction, body, delivery_status, author_user_id) VALUES (?, 'out', ?, 'local', ?)`,
        [thread.id, asText(req.body?.body, "validation.body", 4000), actor.userId],
      );
      await exec(pool, `UPDATE inbox_threads SET last_message_at = UTC_TIMESTAMP(), status = 'open' WHERE id = ?`, [thread.id]);
      res.status(201).json({ ok: true, deliveryStatus: "local" });
    }),
  );

  app.post(
    "/api/inbox/:id/convert",
    route(async (req, res) => {
      const actor = await requireActor(req);
      assertRole(actor, ["owner", "admin", "sales"]);
      res.json({ customer: await convertThreadToLead(actor.tenantId, req.params.id) });
    }),
  );

  app.get(
    "/api/settings",
    route(async (req, res) => {
      const actor = await requireActor(req);
      const tenant = await one(pool, `SELECT * FROM tenants WHERE id = ?`, [actor.tenantId]);
      const team = await q(
        pool,
        `SELECT u.id, u.email, u.first_name, u.last_name, u.is_super_admin, u.status AS user_status, m.role, m.status
           FROM tenant_memberships m JOIN users u ON u.id = m.user_id
          WHERE m.tenant_id = ? ORDER BY u.first_name`,
        [actor.tenantId],
      );
      res.json({
        tenant: mapTenant(tenant!),
        team: team.map((row) => ({
          id: String(row.id),
          email: String(row.email),
          firstName: String(row.first_name),
          lastName: String(row.last_name),
          superAdmin: Number(row.is_super_admin) === 1,
          role: String(row.role),
          status: String(row.status),
        })),
      });
    }),
  );

  app.patch(
    "/api/settings",
    route(async (req, res) => {
      const actor = await requireActor(req);
      assertRole(actor, ["owner", "admin"]);
      const current = await one(pool, `SELECT * FROM tenants WHERE id = ?`, [actor.tenantId]);
      if (!current) throw new HttpError(404, "records.notFound");
      const next = {
        legal_name: req.body?.legalName ? asText(req.body.legalName, "validation.name") : current.legal_name,
        email: req.body?.email ? asEmail(req.body.email) : current.email,
        phone: req.body?.phone ? asText(req.body.phone, "validation.body", 40) : current.phone,
        address_line1: req.body?.addressLine1 ? asText(req.body.addressLine1, "validation.address") : current.address_line1,
        address_line2: Object.prototype.hasOwnProperty.call(req.body || {}, "addressLine2") ? optionalText(req.body.addressLine2) : current.address_line2,
        city: req.body?.city ? asText(req.body.city, "validation.address", 80) : current.city,
        state: req.body?.state ? asState(req.body.state, true) : current.state,
        postal_code: req.body?.postalCode ? asText(req.body.postalCode, "validation.address", 20) : current.postal_code,
        zelle_tag: Object.prototype.hasOwnProperty.call(req.body || {}, "zelleTag") ? (optionalText(req.body.zelleTag, 120) ?? "") : current.zelle_tag,
        warehouse_name: req.body?.warehouseName ? asText(req.body.warehouseName, "validation.name") : current.warehouse_name,
        warehouse_email: req.body?.warehouseEmail ? asEmail(req.body.warehouseEmail) : current.warehouse_email,
        ops_contact_name: Object.prototype.hasOwnProperty.call(req.body || {}, "opsContactName")
          ? (optionalText(req.body.opsContactName, 120) ?? "")
          : current.ops_contact_name,
        ops_notify_email: req.body?.opsNotifyEmail ? asEmail(req.body.opsNotifyEmail) : current.ops_notify_email,
      };
      await exec(
        pool,
        `UPDATE tenants SET legal_name=?, email=?, phone=?, address_line1=?, address_line2=?, city=?, state=?, postal_code=?,
           zelle_tag=?, warehouse_name=?, warehouse_email=?, ops_contact_name=?, ops_notify_email=? WHERE id=?`,
        [...Object.values(next), actor.tenantId],
      );
      res.json({ tenant: mapTenant((await one(pool, `SELECT * FROM tenants WHERE id = ?`, [actor.tenantId]))!) });
    }),
  );

  app.post(
    "/api/team",
    route(async (req, res) => {
      const actor = await requireActor(req);
      assertRole(actor, ["owner", "admin"]);
      if (actor.demoExpiresAt) throw new HttpError(403, "demo.unavailable");
      const role = String(req.body?.role || "");
      if (!["owner", "admin", "warehouse", "sales"].includes(role)) throw new HttpError(400, "team.invalidRole");
      const email = asEmail(req.body?.email);
      let user = await one(pool, `SELECT * FROM users WHERE email = ?`, [email]);
      if (!user) {
        const id = randomUUID();
        await exec(pool, `INSERT INTO users (id, email, first_name, last_name, status) VALUES (?, ?, ?, ?, 'active')`, [
          id,
          email,
          asText(req.body?.firstName, "validation.name", 80),
          asText(req.body?.lastName, "validation.name", 80),
        ]);
        user = await one(pool, `SELECT * FROM users WHERE id = ?`, [id]);
      }
      const canManageOwners = actor.superAdmin || actor.role === "owner";
      if (role === "owner" && !canManageOwners) throw new HttpError(403, "auth.forbidden");
      const elsewhere = await one(
        pool,
        `SELECT id FROM tenant_memberships WHERE user_id = ? AND tenant_id <> ? AND status = 'active' LIMIT 1`,
        [user!.id, actor.tenantId],
      );
      if (elsewhere) throw new HttpError(409, "team.otherTenant");
      const existing = await one(pool, `SELECT role, status FROM tenant_memberships WHERE tenant_id = ? AND user_id = ?`, [
        actor.tenantId,
        user!.id,
      ]);
      if (existing?.role === "owner") {
        if (!canManageOwners) throw new HttpError(403, "auth.forbidden");
        if (role !== "owner") {
          const owners = await one(
            pool,
            `SELECT COUNT(*) AS n FROM tenant_memberships WHERE tenant_id = ? AND role = 'owner' AND status = 'active'`,
            [actor.tenantId],
          );
          if (Number(owners?.n ?? 0) <= 1) throw new HttpError(409, "team.lastOwner");
        }
      }
      await exec(
        pool,
        `INSERT INTO tenant_memberships (tenant_id, user_id, role, status) VALUES (?, ?, ?, 'active')
         ON DUPLICATE KEY UPDATE role = VALUES(role), status = 'active'`,
        [actor.tenantId, user!.id, role],
      );
      res.status(201).json({ ok: true });
    }),
  );

  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "errors.notFound" });
  });

  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.code, ...(err.detail ? { detail: err.detail } : {}) });
      return;
    }
    if (err?.code === "ER_DUP_ENTRY") {
      res.status(409).json({ error: "records.duplicate" });
      return;
    }
    if (err?.code === "ER_NO_REFERENCED_ROW_2" || err?.code === "ER_NO_REFERENCED_ROW") {
      res.status(400).json({ error: "records.invalidReference" });
      return;
    }
    if (err instanceof SyntaxError && "body" in err) {
      res.status(400).json({ error: "validation.invalidJson" });
      return;
    }
    console.error("[api]", err?.message ?? err);
    res.status(500).json({ error: "errors.server" });
  });

  return app;
}

const app = buildApp();

export function createServer() {
  return app;
}

export default function handler(req: VercelRequest, res: VercelResponse) {
  return app(req as unknown as Request, res as unknown as Response);
}
