import express from "express";
import { z } from "zod";
import { requireAuth, type AuthenticatedRequest } from "../lib/auth.js";
import { computeAgeBand, dishaStore } from "../lib/store.js";
import { meetingProvider, notificationProvider, paymentProvider } from "../providers/integrations.js";
import { validateAndComputeCoupon } from "../services/couponService.js";
import { creditCommissionForPaidOrder, reverseCommissionForOrder } from "../services/walletService.js";

const router = express.Router();
router.use(requireAuth);

const profileInputSchema = z.object({
  fullName: z.string().trim().min(2).max(100),
  relationship: z.enum(["SELF", "CHILD", "SPOUSE", "PARENT", "OTHER"]).default("CHILD"),
  dateOfBirth: z.string().date(),
  gender: z.enum(["Male", "Female", "Non-binary", "Prefer not to say", "Other"]).default("Prefer not to say"),
  educationLevel: z.string().trim().min(1).max(80),
  institution: z.string().trim().max(120).optional(),
  profession: z.string().trim().min(2).max(80).default("Student"),
  stream: z.string().trim().max(80).optional(),
  preferredLanguage: z.string().trim().default("en"),
  careerInterests: z.string().trim().max(200).optional(),
  goals: z.string().trim().max(200).optional(),
  city: z.string().trim().min(2).max(80),
  country: z.string().trim().min(2).max(80).default("India"),
  guardianName: z.string().trim().max(100).optional(),
  guardianConsentConfirmed: z.boolean().optional(),
});

// Member Home Dashboard aggregated view (Spec 4.2)
router.get("/dashboard", (req: AuthenticatedRequest, res) => {
  const userId = req.auth!.sub;
  const user = dishaStore.state.users.find((u) => u.id === userId);
  if (!user) return res.status(404).json({ error: { code: "NOT_FOUND", message: "User not found" } });

  const profiles = dishaStore.state.profiles.filter((p) => p.userId === userId && p.active);
  const activeProfileId =
    (typeof req.query.profileId === "string" && profiles.some((p) => p.id === req.query.profileId)
      ? req.query.profileId
      : profiles[0]?.id) || undefined;

  const activeProfile = profiles.find((p) => p.id === activeProfileId);

  const sessions = dishaStore.state.sessions.filter(
    (s) => s.userId === userId && (!activeProfileId || s.profileId === activeProfileId),
  );
  const allUserReports = dishaStore.state.reports.filter(
    (r) => r.userId === userId && (!activeProfileId || r.profileId === activeProfileId),
  );
  const orders = dishaStore.state.orders.filter((o) => o.userId === userId);
  const bookings = dishaStore.state.bookings
    .filter((b) => b.bookedByUserId === userId && (!activeProfileId || b.profileId === activeProfileId))
    .map((b) => ({
      ...b,
      counsellorName: dishaStore.state.counsellors.find((c) => c.id === b.counsellorId)?.displayName || "Counsellor",
    }));

  const courses = dishaStore.state.courses
    .filter((c) => c.published && (c.audience === "MEMBERS_ONLY" || c.audience === "BOTH"))
    .map((c) => ({
      ...c,
      enrolment: dishaStore.state.enrolments.find((e) => e.courseId === c.id && e.userId === userId),
    }));

  const activeCoupons = dishaStore.state.coupons.filter(
    (c) => c.active && new Date(c.validTo).getTime() > Date.now(),
  );

  const profileFields = activeProfile
    ? [
        activeProfile.fullName,
        activeProfile.dateOfBirth,
        activeProfile.city,
        activeProfile.educationLevel,
        activeProfile.institution,
        activeProfile.careerInterests,
        activeProfile.goals,
      ]
    : [];
  const profileCompletionPct = activeProfile
    ? Math.round((profileFields.filter(Boolean).length / profileFields.length) * 100)
    : user.profileCompleted
      ? 60
      : 25;

  // Top 3 strengths from latest completed psychometric result
  const latestPsychSession = sessions.find((s) => s.result);
  const topStrengths = latestPsychSession?.result
    ? [...latestPsychSession.result.multipleIntelligences]
        .sort((a, b) => a.rank - b.rank)
        .slice(0, 3)
    : [];

  // Family comparison summary (Spec 4.3)
  const familyComparison = profiles.map((p) => {
    const s = dishaStore.state.sessions.find((sess) => sess.profileId === p.id && sess.result);
    return {
      profileId: p.id,
      fullName: p.fullName,
      relationship: p.relationship,
      ageBand: p.ageBand,
      topStrengths: s?.result
        ? [...s.result.multipleIntelligences].sort((a, b) => a.rank - b.rank).slice(0, 3)
        : [],
      topCareers: s?.result ? s.result.careerRecommendations.slice(0, 3) : [],
    };
  });

  const counsellors = dishaStore.state.counsellors
    .filter((c) => c.onboardingStatus === "ACTIVE")
    .map((c) => ({
      ...c,
      isAttributed: user.attributedCounsellorId === c.id,
      availableSlots: dishaStore.state.slots.filter((s) => s.counsellorId === c.id && s.status === "AVAILABLE"),
    }));

  res.json({
    user,
    profiles,
    activeProfile,
    profileCompletionPct,
    tests: dishaStore.state.tests.filter((t) => t.active),
    plans: dishaStore.state.plans.filter((p) => p.active),
    incompleteSessions: sessions.filter((s) => s.status !== "SUBMITTED"),
    reports: allUserReports.map((r) => {
      const sess = dishaStore.state.sessions.find((s) => s.id === r.sessionId);
      return {
        ...r,
        studentName: sess?.student.fullName || activeProfile?.fullName || "Student",
        result: r.kind === "PSYCHOMETRIC" ? sess?.result : undefined,
        learningStyleResult: r.kind === "LEARNING_STYLE" ? sess?.learningStyleResult : undefined,
      };
    }),
    topStrengths,
    familyComparison,
    orders,
    bookings,
    counsellors,
    courses,
    activeCoupons,
    guardianConsents: dishaStore.state.guardianConsents.filter((g) => g.userId === userId),
    notifications: dishaStore.state.notifications.filter((n) => n.userId === userId).slice(0, 15),
    tickets: dishaStore.state.supportTickets.filter((t) => t.userId === userId),
  });
});

// Family Member Management (Spec 4.3)
router.post("/profiles", (req: AuthenticatedRequest, res) => {
  const userId = req.auth!.sub;
  const user = dishaStore.state.users.find((u) => u.id === userId)!;
  const existingCount = dishaStore.state.profiles.filter((p) => p.userId === userId && p.active).length;
  if (existingCount >= dishaStore.state.settings.maxProfilesPerAccount) {
    return res.status(422).json({
      error: {
        code: "PROFILE_LIMIT",
        message: `Maximum ${dishaStore.state.settings.maxProfilesPerAccount} profiles allowed per account`,
      },
    });
  }

  const input = profileInputSchema.parse(req.body);
  const { ageBand, isMinor } = computeAgeBand(input.dateOfBirth);
  if (isMinor && !input.guardianConsentConfirmed) {
    return res.status(422).json({
      error: {
        code: "GUARDIAN_CONSENT_REQUIRED",
        message: "Verifiable parental/guardian consent is required for profiles under 18 (DPDP Act 2023).",
      },
    });
  }

  const profile = {
    id: dishaStore.newId("prof"),
    userId,
    fullName: input.fullName,
    relationship: input.relationship,
    dateOfBirth: input.dateOfBirth,
    ageBand,
    gender: input.gender,
    educationLevel: input.educationLevel,
    institution: input.institution,
    profession: input.profession,
    stream: input.stream,
    preferredLanguage: input.preferredLanguage,
    careerInterests: input.careerInterests,
    goals: input.goals,
    city: input.city,
    country: input.country,
    isMinor,
    active: true,
    createdAt: new Date().toISOString(),
  };
  dishaStore.state.profiles.push(profile);

  if (isMinor) {
    dishaStore.state.guardianConsents.push({
      id: dishaStore.newId("gc"),
      userId,
      profileId: profile.id,
      guardianName: input.guardianName || user.fullName || "Primary Account Holder",
      guardianMobile: user.mobile,
      policyVersion: "dpdp-2026-v1",
      ipAddress: req.ip,
      consentedAt: new Date().toISOString(),
    });
  }

  dishaStore.persist();
  res.status(201).json({ profile });
});

router.patch("/profiles/:id", (req: AuthenticatedRequest, res) => {
  const profile = dishaStore.state.profiles.find(
    (p) => p.id === req.params.id && p.userId === req.auth!.sub && p.active,
  );
  if (!profile) return res.status(404).json({ error: { code: "NOT_FOUND", message: "Profile not found" } });
  const input = profileInputSchema.partial().parse(req.body);
  Object.assign(profile, input);
  if (input.dateOfBirth) {
    const { ageBand, isMinor } = computeAgeBand(input.dateOfBirth);
    profile.ageBand = ageBand;
    profile.isMinor = isMinor;
  }
  dishaStore.persist();
  res.json({ profile });
});

router.delete("/profiles/:id", (req: AuthenticatedRequest, res) => {
  const profile = dishaStore.state.profiles.find(
    (p) => p.id === req.params.id && p.userId === req.auth!.sub && p.active,
  );
  if (!profile) return res.status(404).json({ error: { code: "NOT_FOUND", message: "Profile not found" } });
  if (profile.relationship === "SELF") {
    return res.status(400).json({ error: { code: "CANNOT_DELETE_SELF", message: "Primary profile cannot be deactivated" } });
  }
  profile.active = false;
  dishaStore.persist();
  res.json({ deactivated: true });
});

// Coupons & Sandbox Checkout (Spec 4.7 — payment gateway ready for provider keys later)
router.post("/coupons/validate", (req: AuthenticatedRequest, res) => {
  const { code, subtotalPaise } = z
    .object({ code: z.string().min(2), subtotalPaise: z.number().int().min(0) })
    .parse(req.body);
  const result = validateAndComputeCoupon(code, req.auth!.sub, subtotalPaise);
  if (!result.valid) {
    return res.status(422).json({ error: { code: "INVALID_COUPON", message: result.reason } });
  }
  res.json(result);
});

router.post("/checkout", (req: AuthenticatedRequest, res) => {
  const body = z
    .object({
      profileId: z.string(),
      itemType: z.enum(["TEST", "PLAN"]),
      referenceId: z.string(),
      couponCode: z.string().optional(),
      simulateSuccess: z.boolean().default(true),
    })
    .parse(req.body);

  const userId = req.auth!.sub;
  const user = dishaStore.state.users.find((u) => u.id === userId)!;
  const profile = dishaStore.state.profiles.find((p) => p.id === body.profileId && p.userId === userId && p.active);
  if (!profile) return res.status(404).json({ error: { code: "PROFILE_NOT_FOUND", message: "Profile not found" } });

  let title = "";
  let subtotalPaise = 0;
  let testSlugs: string[] = [];

  if (body.itemType === "TEST") {
    const test = dishaStore.state.tests.find((t) => t.id === body.referenceId || t.slug === body.referenceId);
    if (!test) return res.status(404).json({ error: { code: "TEST_NOT_FOUND", message: "Test not found" } });
    if (!test.ageBands.includes(profile.ageBand)) {
      return res.status(422).json({
        error: {
          code: "AGE_BAND_INELIGIBLE",
          message: `${profile.fullName} (${profile.ageBand}) is not eligible for ${test.title}`,
        },
      });
    }
    title = test.title;
    subtotalPaise = test.pricePaise;
    testSlugs = [test.slug];
  } else {
    const plan = dishaStore.state.plans.find((p) => p.id === body.referenceId || p.slug === body.referenceId);
    if (!plan) return res.status(404).json({ error: { code: "PLAN_NOT_FOUND", message: "Plan not found" } });
    title = plan.name;
    subtotalPaise = plan.pricePaise;
    testSlugs = plan.testSlugs;
  }

  let discountPaise = 0;
  let attributedCounsellorId = user.attributedCounsellorId;
  let referralPartnerId: string | undefined;
  let appliedCode: string | undefined;

  if (body.couponCode) {
    const check = validateAndComputeCoupon(body.couponCode, userId, subtotalPaise);
    if (!check.valid || !check.coupon) {
      return res.status(422).json({ error: { code: "INVALID_COUPON", message: check.reason } });
    }
    discountPaise = check.discountPaise;
    appliedCode = check.coupon.code;
    check.coupon.usedCount += 1;
    if (check.coupon.counsellorId) attributedCounsellorId = check.coupon.counsellorId;
    if (check.coupon.referralPartnerId) referralPartnerId = check.coupon.referralPartnerId;
  }

  if (!attributedCounsellorId && !referralPartnerId && user.referralCodeUsed) {
    const partner = dishaStore.state.referralPartners.find((p) => p.partnerCode === user.referralCodeUsed);
    if (partner && partner.userId !== userId) referralPartnerId = partner.id;
  }

  const netSubtotal = Math.max(0, subtotalPaise - discountPaise);
  const taxPaise = Math.round(netSubtotal * 0.18);
  const totalPaise = netSubtotal + taxPaise;
  const orderId = dishaStore.newId("ord");
  const gateway = paymentProvider.createGatewayOrder(orderId, totalPaise);

  const order = {
    id: orderId,
    orderNumber: `D360-${new Date().getFullYear()}-${String(1000 + dishaStore.state.orders.length + 1)}`,
    userId,
    profileId: profile.id,
    status: (body.simulateSuccess ? "PAID" : "CREATED") as "PAID" | "CREATED",
    subtotalPaise,
    discountPaise,
    taxPaise,
    totalPaise,
    couponCode: appliedCode,
    attributedCounsellorId,
    referralPartnerId,
    paymentProvider: gateway.provider,
    paymentStatus: (body.simulateSuccess ? "CAPTURED" : "PENDING") as "CAPTURED" | "PENDING",
    providerRef: gateway.providerOrderId,
    invoiceNumber: body.simulateSuccess
      ? `INV-D360-${new Date().getFullYear()}-${String(1000 + dishaStore.state.orders.length + 1)}`
      : undefined,
    items: [
      {
        id: dishaStore.newId("oi"),
        itemType: body.itemType,
        referenceId: body.referenceId,
        title,
        pricePaise: subtotalPaise,
        profileId: profile.id,
        testSlugs,
      },
    ],
    createdAt: new Date().toISOString(),
    paidAt: body.simulateSuccess ? new Date().toISOString() : undefined,
  };

  dishaStore.state.orders.unshift(order);

  if (body.simulateSuccess) {
    creditCommissionForPaidOrder(order);
    const inv = dishaStore.state.invitations.find((i) => i.registeredUserId === userId);
    if (inv && inv.status === "REGISTERED") {
      inv.status = "PAID";
      inv.updatedAt = new Date().toISOString();
    }
    dishaStore.notify(
      userId,
      "Payment Confirmed (Sandbox)",
      `Order ${order.orderNumber} confirmed. Assessment entitlement unlocked for ${profile.fullName}.`,
    );
  }

  dishaStore.persist();
  res.status(201).json({ order, gateway });
});

router.post("/orders/:id/refund", (req: AuthenticatedRequest, res) => {
  const order = dishaStore.state.orders.find((o) => o.id === req.params.id && o.userId === req.auth!.sub);
  if (!order) return res.status(404).json({ error: { code: "NOT_FOUND", message: "Order not found" } });
  if (order.status !== "PAID") return res.status(409).json({ error: { code: "NOT_REFUNDABLE", message: "Order is not paid" } });
  order.status = "REFUNDED";
  order.paymentStatus = "REFUNDED";
  reverseCommissionForOrder(order.id, "Member refund requested", req.auth!.sub);
  dishaStore.persist();
  res.json({ order });
});

// Counselling Booking & Reviews (Spec 4.8)
router.post("/bookings", (req: AuthenticatedRequest, res) => {
  const { counsellorId, slotId, profileId, sessionId } = z
    .object({ counsellorId: z.string(), slotId: z.string(), profileId: z.string(), sessionId: z.string().optional() })
    .parse(req.body);

  const counsellor = dishaStore.state.counsellors.find((c) => c.id === counsellorId && c.onboardingStatus === "ACTIVE");
  if (!counsellor) return res.status(404).json({ error: { code: "NOT_FOUND", message: "Counsellor not found" } });
  const slot = dishaStore.state.slots.find((s) => s.id === slotId && s.counsellorId === counsellorId);
  if (!slot || slot.status !== "AVAILABLE") {
    return res.status(409).json({ error: { code: "SLOT_UNAVAILABLE", message: "Selected slot is no longer available" } });
  }
  const profile = dishaStore.state.profiles.find((p) => p.id === profileId && p.userId === req.auth!.sub && p.active);
  if (!profile) return res.status(404).json({ error: { code: "PROFILE_NOT_FOUND", message: "Profile not found" } });

  slot.status = "BOOKED";
  const bookingId = dishaStore.newId("bkg");
  const booking = {
    id: bookingId,
    counsellorId,
    slotId,
    profileId,
    bookedByUserId: req.auth!.sub,
    sessionId,
    startsAt: slot.startsAt,
    endsAt: slot.endsAt,
    status: "CONFIRMED" as const,
    meetingLink: meetingProvider.createMeetingLink(bookingId, counsellor.displayName),
    rescheduleCount: 0,
    createdAt: new Date().toISOString(),
  };
  dishaStore.state.bookings.unshift(booking);
  dishaStore.notify(
    req.auth!.sub,
    "Counselling Session Confirmed",
    `1:1 session with ${counsellor.displayName} scheduled for ${new Date(slot.startsAt).toLocaleString("en-IN")}.`,
  );
  dishaStore.notify(
    counsellor.userId,
    "New Counselling Booking",
    `${profile.fullName} booked a session on ${new Date(slot.startsAt).toLocaleString("en-IN")}.`,
  );
  notificationProvider.sendTransactional("WHATSAPP", req.auth!.mobile, `Booking confirmed: ${booking.meetingLink}`);
  dishaStore.persist();
  res.status(201).json({ booking });
});

router.post("/bookings/:id/cancel", (req: AuthenticatedRequest, res) => {
  const booking = dishaStore.state.bookings.find((b) => b.id === req.params.id && b.bookedByUserId === req.auth!.sub);
  if (!booking) return res.status(404).json({ error: { code: "NOT_FOUND", message: "Booking not found" } });
  booking.status = "CANCELLED";
  const slot = dishaStore.state.slots.find((s) => s.id === booking.slotId);
  if (slot) slot.status = "AVAILABLE";
  dishaStore.persist();
  res.json({ booking });
});

router.post("/bookings/:id/review", (req: AuthenticatedRequest, res) => {
  const { rating, comment } = z.object({ rating: z.number().int().min(1).max(5), comment: z.string().max(500).optional() }).parse(req.body);
  const booking = dishaStore.state.bookings.find((b) => b.id === req.params.id && b.bookedByUserId === req.auth!.sub);
  if (!booking) return res.status(404).json({ error: { code: "NOT_FOUND", message: "Booking not found" } });
  if (booking.rating) return res.status(409).json({ error: { code: "ALREADY_REVIEWED", message: "One review per completed session" } });

  booking.rating = rating;
  booking.reviewComment = comment;
  const counsellor = dishaStore.state.counsellors.find((c) => c.id === booking.counsellorId);
  if (counsellor) {
    const totalScore = counsellor.averageRating * counsellor.reviewCount + rating;
    counsellor.reviewCount += 1;
    counsellor.averageRating = Number((totalScore / counsellor.reviewCount).toFixed(2));
  }
  dishaStore.persist();
  res.json({ booking });
});

// Courses & Learning Progress (Spec 4.6)
router.post("/courses/:id/enrol", (req: AuthenticatedRequest, res) => {
  const course = dishaStore.state.courses.find(
    (c) => c.id === req.params.id && c.published && (c.audience === "MEMBERS_ONLY" || c.audience === "BOTH"),
  );
  if (!course) return res.status(404).json({ error: { code: "NOT_FOUND", message: "Course not found" } });
  let enrolment = dishaStore.state.enrolments.find((e) => e.courseId === course.id && e.userId === req.auth!.sub);
  if (!enrolment) {
    enrolment = {
      id: dishaStore.newId("enr"),
      courseId: course.id,
      userId: req.auth!.sub,
      completedLessons: [],
      status: "IN_PROGRESS",
      createdAt: new Date().toISOString(),
    };
    dishaStore.state.enrolments.unshift(enrolment);
    dishaStore.persist();
  }
  res.json({ enrolment });
});

router.post("/courses/:id/lessons/:lessonId/complete", (req: AuthenticatedRequest, res) => {
  const course = dishaStore.state.courses.find((c) => c.id === req.params.id);
  if (!course) return res.status(404).json({ error: { code: "NOT_FOUND", message: "Course not found" } });
  let enrolment = dishaStore.state.enrolments.find((e) => e.courseId === course.id && e.userId === req.auth!.sub);
  if (!enrolment) {
    enrolment = {
      id: dishaStore.newId("enr"),
      courseId: course.id,
      userId: req.auth!.sub,
      completedLessons: [],
      status: "IN_PROGRESS",
      createdAt: new Date().toISOString(),
    };
    dishaStore.state.enrolments.unshift(enrolment);
  }
  if (!enrolment.completedLessons.includes(String(req.params.lessonId))) {
    enrolment.completedLessons.push(String(req.params.lessonId));
  }
  const allLessons = course.modules.flatMap((m) => m.lessons.map((l) => l.id));
  if (allLessons.every((id) => enrolment!.completedLessons.includes(id))) {
    enrolment.status = "COMPLETED";
    enrolment.completedAt = new Date().toISOString();
    enrolment.certificateCode = enrolment.certificateCode || `D360-LRN-${Date.now().toString(36).toUpperCase()}`;
  }
  dishaStore.persist();
  res.json({ enrolment });
});

// Privacy Export (DPDP) & Support Tickets
router.get("/privacy/export", (req: AuthenticatedRequest, res) => {
  const userId = req.auth!.sub;
  res.json({
    exportedAt: new Date().toISOString(),
    user: dishaStore.state.users.find((u) => u.id === userId),
    profiles: dishaStore.state.profiles.filter((p) => p.userId === userId),
    guardianConsents: dishaStore.state.guardianConsents.filter((g) => g.userId === userId),
    orders: dishaStore.state.orders.filter((o) => o.userId === userId),
    reportsCount: dishaStore.state.reports.filter((r) => r.userId === userId).length,
  });
});

router.post("/support/tickets", (req: AuthenticatedRequest, res) => {
  const { subject, message } = z.object({ subject: z.string().min(3).max(120), message: z.string().min(5).max(1000) }).parse(req.body);
  const ticket = {
    id: dishaStore.newId("tkt"),
    userId: req.auth!.sub,
    subject,
    message,
    status: "OPEN" as const,
    createdAt: new Date().toISOString(),
  };
  dishaStore.state.supportTickets.unshift(ticket);
  dishaStore.persist();
  res.status(201).json({ ticket });
});

router.post("/notifications/read-all", (req: AuthenticatedRequest, res) => {
  const now = new Date().toISOString();
  for (const n of dishaStore.state.notifications) {
    if (n.userId === req.auth!.sub && !n.readAt) n.readAt = now;
  }
  dishaStore.persist();
  res.json({ ok: true });
});

export default router;
