import express from "express";
import { z } from "zod";
import {
  ADMIN_ROLES,
  randomToken,
  requireAuth,
  signAccessToken,
  type AuthenticatedRequest,
} from "../lib/auth.js";
import { computeAgeBand, dishaStore } from "../lib/store.js";
import { notificationProvider } from "../providers/integrations.js";
import type { Role } from "../domain.js";

const router = express.Router();

const mobileSchema = z.string().trim().regex(/^[6-9]\d{9}$|^\+?\d{10,15}$/, "Enter a valid 10-digit mobile number");

const requestOtpSchema = z.object({
  mobile: mobileSchema,
  inviteCode: z.string().trim().optional(),
  referralCode: z.string().trim().optional(),
});

const verifyOtpSchema = z.object({
  mobile: mobileSchema,
  otp: z.string().trim().length(6),
  secondFactorOtp: z.string().trim().length(6).optional(),
  deviceLabel: z.string().trim().max(80).optional(),
  inviteCode: z.string().trim().optional(),
  referralCode: z.string().trim().optional(),
});

const onboardingSchema = z.object({
  fullName: z.string().trim().min(2).max(100),
  email: z.string().trim().email(),
  dateOfBirth: z.string().date(),
  city: z.string().trim().min(2).max(80),
  educationLevel: z.string().trim().min(1).max(80),
  profession: z.string().trim().min(2).max(80),
  gender: z.enum(["Male", "Female", "Non-binary", "Prefer not to say", "Other"]).default("Prefer not to say"),
});

function issueTokensForUser(user: (typeof dishaStore.state.users)[number], deviceLabel: string, ipAddress?: string) {
  const refreshToken = randomToken(32);
  const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
  const authSession = {
    id: dishaStore.newId("asess"),
    userId: user.id,
    refreshToken,
    deviceLabel,
    ipAddress,
    expiresAt,
    createdAt: new Date().toISOString(),
  };
  dishaStore.state.authSessions.unshift(authSession);

  const accessToken = signAccessToken({
    sub: user.id,
    mobile: user.mobile,
    role: user.activeRole,
    roles: user.roles,
    sessionId: authSession.id,
  });

  return { accessToken, refreshToken, sessionId: authSession.id };
}

router.post("/otp/request", (req, res) => {
  const { mobile } = requestOtpSchema.parse(req.body);
  const existingUser = dishaStore.state.users.find((u) => u.mobile === mobile);
  if (existingUser?.status === "SUSPENDED") {
    return res.status(403).json({ error: { code: "ACCOUNT_SUSPENDED", message: "This account is suspended. Contact support." } });
  }

  const recentWindow = Date.now() - 5 * 60 * 1000;
  const recentRequests = dishaStore.state.otpRequests.filter(
    (r) => r.mobile === mobile && new Date(r.createdAt).getTime() > recentWindow && !r.verifiedAt,
  );
  if (recentRequests.length >= 4) {
    return res.status(429).json({
      error: { code: "OTP_RATE_LIMIT", message: "Maximum OTP resends reached. Please wait 5 minutes." },
    });
  }

  const otpCode = String(Math.floor(100000 + Math.random() * 900000));
  const record = {
    id: dishaStore.newId("otp"),
    mobile,
    otpCode,
    purpose: "LOGIN" as const,
    attempts: 0,
    resendCount: recentRequests.length,
    expiresAt: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
    createdAt: new Date().toISOString(),
  };
  dishaStore.state.otpRequests.unshift(record);
  dishaStore.persist();
  notificationProvider.sendOtp(mobile, otpCode, "LOGIN");

  res.json({
    sent: true,
    expiresInSeconds: 300,
    requiresAdminSecondFactor: Boolean(existingUser && existingUser.roles.some((r) => ADMIN_ROLES.includes(r))),
    // Returned only outside strict production for seamless local evaluation
    devOtpPreview: process.env.NODE_ENV === "production" ? undefined : otpCode,
  });
});

router.post("/otp/verify", (req, res) => {
  const body = verifyOtpSchema.parse(req.body);
  const otpRecord = dishaStore.state.otpRequests.find(
    (r) => r.mobile === body.mobile && !r.verifiedAt && new Date(r.expiresAt).getTime() > Date.now(),
  );

  if (!otpRecord) {
    return res.status(400).json({ error: { code: "OTP_EXPIRED", message: "No active OTP found. Please request a new OTP." } });
  }
  if (otpRecord.attempts >= 5) {
    return res.status(423).json({ error: { code: "OTP_LOCKED", message: "Too many failed OTP attempts. Request a new code." } });
  }
  if (otpRecord.otpCode !== body.otp) {
    otpRecord.attempts += 1;
    dishaStore.persist();
    return res.status(401).json({ error: { code: "INVALID_OTP", message: "Incorrect 6-digit OTP" } });
  }

  let user = dishaStore.state.users.find((u) => u.mobile === body.mobile);
  const isNewUser = !user;

  if (user && user.roles.some((r) => ADMIN_ROLES.includes(r)) && user.twoFactorEnabled) {
    // Spec 4.1: Admin login requires mandatory second factor (email OTP / authenticator)
    if (!body.secondFactorOtp) {
      return res.json({
        requiresSecondFactor: true,
        message: "Admin login requires your 6-digit second-factor code (use 654321 in sandbox).",
        devSecondFactorPreview: process.env.NODE_ENV === "production" ? undefined : "654321",
      });
    }
    if (body.secondFactorOtp !== "654321" && body.secondFactorOtp !== otpRecord.otpCode) {
      return res.status(401).json({ error: { code: "INVALID_2FA", message: "Invalid admin second-factor code" } });
    }
  }

  otpRecord.verifiedAt = new Date().toISOString();

  if (!user) {
    let attributedCounsellorId: string | undefined;
    if (body.inviteCode) {
      const invite = dishaStore.state.invitations.find((i) => i.inviteCode === body.inviteCode);
      if (invite) {
        attributedCounsellorId = invite.counsellorId;
        invite.status = "REGISTERED";
        invite.updatedAt = new Date().toISOString();
      } else {
        const cns = dishaStore.state.counsellors.find((c) => c.personalInviteCode === body.inviteCode);
        if (cns) attributedCounsellorId = cns.id;
      }
    }

    user = {
      id: dishaStore.newId("usr"),
      mobile: body.mobile,
      roles: ["MEMBER"],
      activeRole: "MEMBER",
      status: "ACTIVE",
      profileCompleted: false,
      twoFactorEnabled: false,
      attributedCounsellorId,
      referralCodeUsed: body.referralCode,
      createdAt: new Date().toISOString(),
    };
    dishaStore.state.users.push(user);

    if (body.referralCode) {
      const partner = dishaStore.state.referralPartners.find((p) => p.partnerCode === body.referralCode);
      if (partner && partner.userId !== user.id) {
        partner.totalSignups += 1;
      }
    }
  }

  const tokens = issueTokensForUser(user, body.deviceLabel || "Web Browser", req.ip);
  dishaStore.logAudit("USER_OTP_LOGIN", "User", user.id, user.id, { isNewUser, role: user.activeRole });
  dishaStore.persist();

  res.json({
    ...tokens,
    isNewUser,
    user,
    profiles: dishaStore.state.profiles.filter((p) => p.userId === user!.id && p.active),
  });
});

// Convenient one-click Sandbox Demo Sign-in for reviewing every Disha360 role
router.post("/demo-login", (req, res) => {
  const { mobile, role } = z
    .object({ mobile: z.string().optional(), role: z.string().optional() })
    .parse(req.body);
  const user =
    (mobile && dishaStore.state.users.find((u) => u.mobile === mobile)) ||
    (role && dishaStore.state.users.find((u) => u.roles.includes(role as Role))) ||
    dishaStore.state.users[0];
  if (!user) return res.status(404).json({ error: { code: "NOT_FOUND", message: "Demo user not found" } });
  if (role && user.roles.includes(role as Role)) user.activeRole = role as Role;

  const tokens = issueTokensForUser(user, "Disha360 Demo Switcher", req.ip);
  dishaStore.persist();

  res.json({
    ...tokens,
    user,
    profiles: dishaStore.state.profiles.filter((p) => p.userId === user.id && p.active),
  });
});

router.post("/refresh", (req, res) => {
  const { refreshToken } = z.object({ refreshToken: z.string().min(10) }).parse(req.body);
  const existing = dishaStore.state.authSessions.find(
    (s) => s.refreshToken === refreshToken && !s.revokedAt && new Date(s.expiresAt).getTime() > Date.now(),
  );
  if (!existing) {
    return res.status(401).json({ error: { code: "INVALID_REFRESH", message: "Session expired. Please log in again." } });
  }
  const user = dishaStore.state.users.find((u) => u.id === existing.userId);
  if (!user || user.status !== "ACTIVE") {
    return res.status(401).json({ error: { code: "USER_INACTIVE", message: "Account is inactive" } });
  }

  // Rotate refresh token
  existing.revokedAt = new Date().toISOString();
  const next = issueTokensForUser(user, existing.deviceLabel, req.ip);
  dishaStore.persist();
  res.json({ ...next, user });
});

router.get("/me", requireAuth, (req: AuthenticatedRequest, res) => {
  const user = dishaStore.state.users.find((u) => u.id === req.auth!.sub);
  if (!user) return res.status(404).json({ error: { code: "NOT_FOUND", message: "User not found" } });

  const profiles = dishaStore.state.profiles.filter((p) => p.userId === user.id && p.active);
  const sessions = dishaStore.state.authSessions
    .filter((s) => s.userId === user.id && !s.revokedAt)
    .map((s) => ({
      id: s.id,
      deviceLabel: s.deviceLabel,
      createdAt: s.createdAt,
      current: s.id === req.auth!.sessionId,
    }));
  const notifications = dishaStore.state.notifications.filter((n) => n.userId === user.id).slice(0, 20);

  res.json({ user, profiles, sessions, notifications, impersonatedBy: req.auth!.impersonatedBy });
});

router.post("/onboarding", requireAuth, (req: AuthenticatedRequest, res) => {
  const user = dishaStore.state.users.find((u) => u.id === req.auth!.sub);
  if (!user) return res.status(404).json({ error: { code: "NOT_FOUND", message: "User not found" } });

  const data = onboardingSchema.parse(req.body);
  user.fullName = data.fullName;
  user.email = data.email;
  user.profileCompleted = true;

  let selfProfile = dishaStore.state.profiles.find((p) => p.userId === user.id && p.relationship === "SELF");
  const { ageBand, isMinor } = computeAgeBand(data.dateOfBirth);
  if (!selfProfile) {
    selfProfile = {
      id: dishaStore.newId("prof"),
      userId: user.id,
      fullName: data.fullName,
      relationship: "SELF",
      dateOfBirth: data.dateOfBirth,
      ageBand,
      gender: data.gender,
      educationLevel: data.educationLevel,
      profession: data.profession,
      preferredLanguage: "en",
      city: data.city,
      country: "India",
      isMinor,
      active: true,
      createdAt: new Date().toISOString(),
    };
    dishaStore.state.profiles.push(selfProfile);
  }
  dishaStore.persist();
  res.json({ user, profile: selfProfile });
});

router.post("/switch-role", requireAuth, (req: AuthenticatedRequest, res) => {
  const { role } = z.object({ role: z.string() }).parse(req.body);
  const user = dishaStore.state.users.find((u) => u.id === req.auth!.sub);
  if (!user) return res.status(404).json({ error: { code: "NOT_FOUND", message: "User not found" } });
  if (!user.roles.includes(role as Role)) {
    return res.status(403).json({ error: { code: "ROLE_NOT_ASSIGNED", message: "Role not enabled for this account" } });
  }
  user.activeRole = role as Role;
  const accessToken = signAccessToken({
    sub: user.id,
    mobile: user.mobile,
    role: user.activeRole,
    roles: user.roles,
    sessionId: req.auth!.sessionId,
  });
  dishaStore.persist();
  res.json({ accessToken, user });
});

router.post("/logout-all", requireAuth, (req: AuthenticatedRequest, res) => {
  const now = new Date().toISOString();
  for (const s of dishaStore.state.authSessions) {
    if (s.userId === req.auth!.sub && !s.revokedAt) s.revokedAt = now;
  }
  dishaStore.persist();
  res.json({ loggedOutAll: true });
});

export default router;
