import express from "express";
import { z } from "zod";
import { ADMIN_ROLES, requireAuth, requireRoles, signAccessToken, type AuthenticatedRequest } from "../lib/auth.js";
import { dishaStore } from "../lib/store.js";
import { adjustWalletBalance, processPayoutAction, runLienToMainSettlement } from "../services/walletService.js";
import { recalculateCounsellorScore } from "../services/tierService.js";
import type { Role } from "../domain.js";

const router = express.Router();
router.use(requireAuth, requireRoles(...ADMIN_ROLES));

// Executive Overview + Analytics (Spec 4.15)
router.get("/dashboard", (req: AuthenticatedRequest, res) => {
  const paidOrders = dishaStore.state.orders.filter((o) => o.status === "PAID");
  const totalRevenuePaise = paidOrders.reduce((s, o) => s + o.totalPaise, 0);
  const totalSessions = dishaStore.state.sessions.length;
  const completedSessions = dishaStore.state.sessions.filter((s) => s.status === "SUBMITTED").length;
  const completionRate = totalSessions > 0 ? Math.round((completedSessions / totalSessions) * 100) : 0;

  const cityDemand = Object.entries(
    dishaStore.state.profiles.reduce<Record<string, number>>((acc, p) => {
      acc[p.city] = (acc[p.city] || 0) + 1;
      return acc;
    }, {}),
  ).map(([city, count]) => ({ city, count }));

  const ageDemand = Object.entries(
    dishaStore.state.profiles.reduce<Record<string, number>>((acc, p) => {
      acc[p.ageBand] = (acc[p.ageBand] || 0) + 1;
      return acc;
    }, {}),
  ).map(([ageBand, count]) => ({ ageBand, count }));

  const pendingLienTotalPaise = dishaStore.state.wallets.reduce((s, w) => s + w.lienBalancePaise, 0);
  const mainWalletTotalPaise = dishaStore.state.wallets.reduce((s, w) => s + w.mainBalancePaise, 0);

  res.json({
    role: req.auth!.role,
    analytics: {
      totalRevenuePaise,
      ordersCount: paidOrders.length,
      totalUsers: dishaStore.state.users.length,
      totalProfiles: dishaStore.state.profiles.filter((p) => p.active).length,
      completionRate,
      activeCounsellors: dishaStore.state.counsellors.filter((c) => c.onboardingStatus === "ACTIVE").length,
      pendingLienTotalPaise,
      mainWalletTotalPaise,
      cityDemand,
      ageDemand,
    },
    users: dishaStore.state.users,
    counsellors: dishaStore.state.counsellors,
    referralPartners: dishaStore.state.referralPartners,
    tests: dishaStore.state.tests,
    plans: dishaStore.state.plans,
    coupons: dishaStore.state.counsellors ? dishaStore.state.coupons : [],
    courses: dishaStore.state.courses,
    orders: dishaStore.state.orders,
    payouts: dishaStore.state.payouts,
    wallets: dishaStore.state.wallets,
    walletLedger: dishaStore.state.walletLedger.slice(0, 80),
    commissionRules: dishaStore.state.commissionRules,
    escalations: dishaStore.state.escalations,
    reviews: dishaStore.state.bookings.filter((b) => b.rating),
    settings: dishaStore.state.settings,
    auditLogs: dishaStore.state.auditLogs.slice(0, 60),
    tickets: dishaStore.state.supportTickets,
  });
});

// User status & role controls + audited impersonation
router.patch("/users/:id", requireRoles("ADMIN", "SUPPORT_ADMIN"), (req: AuthenticatedRequest, res) => {
  const user = dishaStore.state.users.find((u) => u.id === req.params.id);
  if (!user) return res.status(404).json({ error: { code: "NOT_FOUND", message: "User not found" } });
  const body = z
    .object({
      status: z.enum(["ACTIVE", "SUSPENDED"]).optional(),
      roles: z.array(z.string()).optional(),
    })
    .parse(req.body);
  if (body.status) user.status = body.status;
  if (body.roles && req.auth!.role === "ADMIN") {
    user.roles = body.roles as Role[];
    if (!user.roles.includes(user.activeRole)) user.activeRole = user.roles[0];
  }
  dishaStore.logAudit("USER_UPDATED", "User", user.id, req.auth!.sub, body);
  dishaStore.persist();
  res.json({ user });
});

router.post("/users/:id/impersonate", requireRoles("ADMIN"), (req: AuthenticatedRequest, res) => {
  const target = dishaStore.state.users.find((u) => u.id === req.params.id);
  if (!target) return res.status(404).json({ error: { code: "NOT_FOUND", message: "User not found" } });
  const accessToken = signAccessToken({
    sub: target.id,
    mobile: target.mobile,
    role: target.activeRole,
    roles: target.roles,
    sessionId: req.auth!.sessionId,
    impersonatedBy: req.auth!.sub,
  });
  dishaStore.logAudit("ADMIN_IMPERSONATION", "User", target.id, req.auth!.sub, { targetMobile: target.mobile });
  dishaStore.persist();
  res.json({ accessToken, user: target });
});

// Counsellor KYC, Senior Flag & Tier Overrides
router.patch("/counsellors/:id", requireRoles("ADMIN"), (req: AuthenticatedRequest, res) => {
  const counsellor = dishaStore.state.counsellors.find((c) => c.id === req.params.id);
  if (!counsellor) return res.status(404).json({ error: { code: "NOT_FOUND", message: "Counsellor not found" } });
  const body = z
    .object({
      kycStatus: z.enum(["PENDING", "VERIFIED", "REJECTED"]).optional(),
      onboardingStatus: z.enum(["PENDING", "IN_REVIEW", "ACTIVE", "SUSPENDED"]).optional(),
      isSenior: z.boolean().optional(),
      tier: z.enum(["BRONZE", "SILVER", "GOLD"]).optional(),
    })
    .parse(req.body);

  Object.assign(counsellor, body);
  if (body.isSenior !== undefined) {
    const user = dishaStore.state.users.find((u) => u.id === counsellor.userId);
    if (user && body.isSenior && !user.roles.includes("SENIOR_COUNSELLOR")) {
      user.roles.push("SENIOR_COUNSELLOR");
    }
  }
  dishaStore.logAudit("COUNSELLOR_UPDATED", "Counsellor", counsellor.id, req.auth!.sub, body);
  dishaStore.persist();
  res.json({ counsellor });
});

router.post("/counsellors/recalculate-tiers", requireRoles("ADMIN"), (req: AuthenticatedRequest, res) => {
  const results = dishaStore.state.counsellors.map((c) => {
    const prev = c.tier;
    const calc = recalculateCounsellorScore(c);
    c.tierScore = calc.score;
    c.tier = calc.tier;
    if (prev !== calc.tier) {
      dishaStore.notify(c.userId, "Tier Updated", `Your Disha360 counsellor tier changed from ${prev} to ${calc.tier}.`);
    }
    return { id: c.id, displayName: c.displayName, previousTier: prev, newTier: calc.tier, score: calc.score };
  });
  dishaStore.logAudit("TIERS_RECALCULATED", "Counsellor", "batch", req.auth!.sub, { count: results.length });
  dishaStore.persist();
  res.json({ results });
});

// Test Catalog & Coupons & Courses CMS
router.post("/coupons", requireRoles("ADMIN", "CONTENT_ADMIN"), (req: AuthenticatedRequest, res) => {
  const body = z
    .object({
      code: z.string().trim().min(3).max(30),
      discountType: z.enum(["PERCENT", "FLAT", "FREE_TEST"]),
      value: z.number().int().min(1),
      maxDiscountPaise: z.number().int().optional(),
      minCartPaise: z.number().int().default(0),
      perUserLimit: z.number().int().default(1),
      usageLimit: z.number().int().optional(),
      validDays: z.number().int().min(1).default(90),
      counsellorId: z.string().optional(),
    })
    .parse(req.body);

  const coupon = {
    id: dishaStore.newId("cpn"),
    code: body.code.toUpperCase(),
    discountType: body.discountType,
    value: body.value,
    maxDiscountPaise: body.maxDiscountPaise,
    minCartPaise: body.minCartPaise,
    firstOrderOnly: false,
    stackable: false,
    usageLimit: body.usageLimit,
    perUserLimit: body.perUserLimit,
    usedCount: 0,
    validFrom: new Date().toISOString(),
    validTo: new Date(Date.now() + body.validDays * 86400_000).toISOString(),
    counsellorId: body.counsellorId,
    active: true,
  };
  dishaStore.state.coupons.unshift(coupon);
  dishaStore.logAudit("COUPON_CREATED", "Coupon", coupon.id, req.auth!.sub, { code: coupon.code });
  dishaStore.persist();
  res.status(201).json({ coupon });
});

router.patch("/coupons/:id", requireRoles("ADMIN", "CONTENT_ADMIN"), (req: AuthenticatedRequest, res) => {
  const coupon = dishaStore.state.coupons.find((c) => c.id === req.params.id);
  if (!coupon) return res.status(404).json({ error: { code: "NOT_FOUND", message: "Coupon not found" } });
  const { active } = z.object({ active: z.boolean() }).parse(req.body);
  coupon.active = active;
  dishaStore.persist();
  res.json({ coupon });
});

router.post("/courses", requireRoles("ADMIN", "CONTENT_ADMIN"), (req: AuthenticatedRequest, res) => {
  const body = z
    .object({
      title: z.string().min(3),
      category: z.string().min(2),
      audience: z.enum(["MEMBERS_ONLY", "COUNSELLORS_ONLY", "BOTH"]),
      description: z.string().min(10),
      isMandatory: z.boolean().default(false),
      pricePaise: z.number().int().min(0).default(0),
    })
    .parse(req.body);
  const course = {
    id: dishaStore.newId("crs"),
    slug: body.title.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
    ...body,
    passMarkPct: 75,
    published: true,
    modules: [
      {
        id: dishaStore.newId("mod"),
        ordinal: 1,
        title: "Core Module",
        lessons: [
          {
            id: dishaStore.newId("les"),
            ordinal: 1,
            title: "Introduction & Framework",
            contentType: "VIDEO" as const,
            durationMin: 12,
            summary: body.description,
          },
        ],
      },
    ],
  };
  dishaStore.state.courses.unshift(course);
  dishaStore.logAudit("COURSE_CREATED", "Course", course.id, req.auth!.sub, { audience: course.audience });
  dishaStore.persist();
  res.status(201).json({ course });
});

// Finance: Versioned Commission Rules, Settlements, Payout Approvals, Wallet Adjustments
router.post("/commission-rules", requireRoles("ADMIN", "FINANCE_ADMIN"), (req: AuthenticatedRequest, res) => {
  const body = z
    .object({
      scope: z.enum(["GLOBAL", "TIER", "TEST", "COUNSELLOR", "PARTNER"]),
      targetKey: z.string().optional(),
      percent: z.number().min(0).max(80),
      escalationSplit: z.number().min(0).max(80).default(35),
      effectiveFrom: z.string().optional(),
    })
    .parse(req.body);
  const rule = {
    id: dishaStore.newId("rul"),
    ...body,
    effectiveFrom: body.effectiveFrom || new Date().toISOString(),
    active: true,
    createdAt: new Date().toISOString(),
  };
  dishaStore.state.commissionRules.unshift(rule);
  dishaStore.logAudit("COMMISSION_RULE_CREATED", "CommissionRule", rule.id, req.auth!.sub, body);
  dishaStore.persist();
  res.status(201).json({ rule });
});

router.post("/settlements/run", requireRoles("ADMIN", "FINANCE_ADMIN"), (req: AuthenticatedRequest, res) => {
  const { forceAll } = z.object({ forceAll: z.boolean().default(true) }).parse(req.body || {});
  const summary = runLienToMainSettlement(req.auth!.sub, forceAll);
  res.json(summary);
});

router.post("/payouts/:id/decision", requireRoles("ADMIN", "FINANCE_ADMIN"), (req: AuthenticatedRequest, res) => {
  const { approve } = z.object({ approve: z.boolean() }).parse(req.body);
  try {
    const payout = processPayoutAction(String(req.params.id), approve, req.auth!.sub);
    res.json({ payout });
  } catch (err) {
    res.status(422).json({ error: { code: "PAYOUT_ERROR", message: err instanceof Error ? err.message : "Failed" } });
  }
});

router.post("/wallets/adjust", requireRoles("ADMIN", "FINANCE_ADMIN"), (req: AuthenticatedRequest, res) => {
  const { userId, bucket, deltaPaise, reason } = z
    .object({
      userId: z.string(),
      bucket: z.enum(["LIEN", "MAIN"]),
      deltaPaise: z.number().int(),
      reason: z.string().min(3),
    })
    .parse(req.body);
  const result = adjustWalletBalance(userId, bucket, deltaPaise, reason, req.auth!.sub);
  res.json(result);
});

// Review moderation & Global Settings
router.patch("/reviews/:bookingId", requireRoles("ADMIN", "SUPPORT_ADMIN"), (req: AuthenticatedRequest, res) => {
  const booking = dishaStore.state.bookings.find((b) => b.id === req.params.bookingId);
  if (!booking) return res.status(404).json({ error: { code: "NOT_FOUND", message: "Booking not found" } });
  const { reviewFlagged } = z.object({ reviewFlagged: z.boolean() }).parse(req.body);
  booking.reviewFlagged = reviewFlagged;
  dishaStore.logAudit("REVIEW_MODERATED", "Booking", booking.id, req.auth!.sub, { reviewFlagged });
  dishaStore.persist();
  res.json({ booking });
});

router.patch("/settings", requireRoles("ADMIN"), (req: AuthenticatedRequest, res) => {
  const partial = z
    .object({
      settlementDayOfMonth: z.number().int().min(1).max(28).optional(),
      refundWindowDays: z.number().int().min(0).max(30).optional(),
      minimumPayoutPaise: z.number().int().min(10000).optional(),
      tdsRatePercent: z.number().min(0).max(30).optional(),
      maxProfilesPerAccount: z.number().int().min(1).max(12).optional(),
    })
    .parse(req.body);
  Object.assign(dishaStore.state.settings, partial);
  dishaStore.logAudit("SETTINGS_UPDATED", "PlatformSetting", "global", req.auth!.sub, partial);
  dishaStore.persist();
  res.json({ settings: dishaStore.state.settings });
});

export default router;
