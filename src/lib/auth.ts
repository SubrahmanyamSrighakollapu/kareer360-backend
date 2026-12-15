import crypto from "node:crypto";
import type express from "express";
import type { Role } from "../domain.js";

const JWT_SECRET = process.env.JWT_SECRET || "disha360-dev-jwt-secret-change-in-prod";
const ACCESS_TTL_SEC = 15 * 60; // 15 minutes per spec 4.1

export interface AccessTokenPayload {
  sub: string;
  mobile: string;
  role: Role;
  roles: Role[];
  sessionId: string;
  impersonatedBy?: string;
  iat: number;
  exp: number;
}

export const ADMIN_ROLES: Role[] = ["ADMIN", "FINANCE_ADMIN", "CONTENT_ADMIN", "SUPPORT_ADMIN"];

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input).toString("base64url");
}

function base64UrlDecode(input: string): string {
  return Buffer.from(input, "base64url").toString("utf8");
}

export function signAccessToken(payload: Omit<AccessTokenPayload, "iat" | "exp">): string {
  const now = Math.floor(Date.now() / 1000);
  const full: AccessTokenPayload = { ...payload, iat: now, exp: now + ACCESS_TTL_SEC };
  const header = base64UrlEncode(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = base64UrlEncode(JSON.stringify(full));
  const sig = crypto.createHmac("sha256", JWT_SECRET).update(`${header}.${body}`).digest("base64url");
  return `${header}.${body}.${sig}`;
}

export function verifyAccessToken(token: string): AccessTokenPayload | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  const expected = crypto.createHmac("sha256", JWT_SECRET).update(`${header}.${body}`).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const decoded = JSON.parse(base64UrlDecode(body)) as AccessTokenPayload;
    if (decoded.exp < Math.floor(Date.now() / 1000)) return null;
    return decoded;
  } catch {
    return null;
  }
}

export function randomToken(bytes = 24): string {
  return crypto.randomBytes(bytes).toString("base64url");
}

export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

export function extractBearer(req: express.Request): string {
  const header = req.headers.authorization;
  if (header?.startsWith("Bearer ")) return header.slice(7).trim();
  if (typeof req.query.token === "string") return req.query.token;
  return "";
}

export type AuthenticatedRequest = express.Request & { auth?: AccessTokenPayload };

export function optionalAuth(req: AuthenticatedRequest, _res: express.Response, next: express.NextFunction) {
  const token = extractBearer(req);
  if (token) {
    const verified = verifyAccessToken(token);
    if (verified) req.auth = verified;
  }
  next();
}

export function requireAuth(req: AuthenticatedRequest, res: express.Response, next: express.NextFunction) {
  const token = extractBearer(req);
  const verified = token ? verifyAccessToken(token) : null;
  if (!verified) {
    return res.status(401).json({
      error: { code: "UNAUTHORIZED", message: "Authentication required. Please log in with mobile OTP." },
    });
  }
  req.auth = verified;
  next();
}

export function requireRoles(...allowed: Role[]) {
  return (req: AuthenticatedRequest, res: express.Response, next: express.NextFunction) => {
    if (!req.auth) {
      return res.status(401).json({
        error: { code: "UNAUTHORIZED", message: "Authentication required" },
      });
    }
    const active = req.auth.role;
    if (!allowed.includes(active)) {
      return res.status(403).json({
        error: {
          code: "FORBIDDEN",
          message: `Role ${active} does not have permission for this action`,
        },
      });
    }
    next();
  };
}
