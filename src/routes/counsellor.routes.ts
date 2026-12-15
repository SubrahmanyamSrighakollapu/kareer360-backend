import express from "express";
import { z } from "zod";
import { requireAuth, requireRoles, type AuthenticatedRequest } from "../lib/auth.js";
import { dishaStore } from "../lib/store.js";
import { requestWalletPayout } from "../services/walletService.js";
import { recalculateCounsellorScore } from "../services/tierService.js";
import { runPdfGeneration } from "./assessments.routes.js";
import { VERSIONS } from "../domain.js";

const router = express.Router();
router.use(requireAuth, requireRoles("COUNSELLOR", "SENIOR_COUNSELLOR", "ADMIN"));

function resolveCounsellor(userId: string) {
  return dishaStore.state.counsellors.find((c) => c.userId === userId) || dishaStore.state.counsellors[0];
}

// Counsellor Dashboard + KPIs + Funnel + Escalations + Trainings + Wallet (Spec 4.9 - 4.13)
router.get("/dashboard", (req: AuthenticatedRequest, res) => {
  const counsellor = resolveCounsellor(req.auth!.sub);
  if (!counsellor) return res.status(404).json({ error: { code: "NOT_FOUND", message: "Counsellor profile not found" } });

  const invitations = dishaStore.state.invitations.filter((i) => i.counsellorId === counsellor.id);
  const bookings = dishaStore.state.bookings
    .filter((b) => b.counsellorId === counsellor.id)
    .map((b) => {
      const profile = dishaStore.state.profiles.find((p) => p.id === b.profileId);
      const sess = dishaStore.state.sessions.find((s) => s.id === b.sessionId || s.profileId === b.profileId);
      const reports = dishaStore.state.reports.filter((r) => r.sessionId === sess?.id);
      return {
        ...b,
        studentName: profile?.fullName || sess?.student.fullName || "Student",
        educationLevel: profile?.educationLevel || sess?.student.educationLevel,
        reports,
        result: sess?.result,
      };
    });

  const slots = dishaStore.state.slots.filter((s) => s.counsellorId === counsellor.id);
  const wallet = dishaStore.state.wallets.find((w) => w.userId === counsellor.userId) || {
    id: "none",
    userId: counsellor.userId,
    lienBalancePaise: 0,
    mainBalancePaise: 0,
    lifetimePaise: 0,
  };
  const ledger = dishaStore.state.walletLedger.filter((l) => l.userId === counsellor.userId);
  const payouts = dishaStore.state.payouts.filter((p) => p.userId === counsellor.userId);

  const trainings = dishaStore.state.courses
    .filter((c) => c.published && (c.audience === "COUNSELLORS_ONLY" || c.audience === "BOTH"))
    .map((c) => ({
      ...c,
      enrolment: dishaStore.state.enrolments.find((e) => e.courseId === c.id && e.userId === counsellor.userId),
    }));

  const escalationsSent = dishaStore.state.escalations.filter((e) => e.counsellorId === counsellor.id);
  const escalationsInbox = dishaStore.state.escalations.filter((e) => e.seniorCounsellorId === counsellor.id);
  const seniorCounsellors = dishaStore.state.counsellors.filter((c) => c.isSenior && c.id !== counsellor.id);

  // Assigned students (spec 4.9: view access limited to assigned students)
  const assignedUsers = dishaStore.state.users.filter((u) => u.attributedCounsellorId === counsellor.id);
  const assignedStudents = assignedUsers.flatMap((u) =>
    dishaStore.state.profiles
      .filter((p) => p.userId === u.id && p.active)
      .map((p) => {
        const sess = dishaStore.state.sessions.find((s) => s.profileId === p.id);
        const reports = sess ? dishaStore.state.reports.filter((r) => r.sessionId === sess.id) : [];
        return {
          profile: p,
          testStatus: sess?.status || "NOT_STARTED",
          sessionId: sess?.id,
          reports,
          topStrengths: sess?.result
            ? [...sess.result.multipleIntelligences].sort((a, b) => a.rank - b.rank).slice(0, 3)
            : [],
        };
      }),
  );

  const funnel = {
    invited: invitations.length,
    registered: invitations.filter((i) => ["REGISTERED", "PAID", "TEST_COMPLETED", "COUNSELLED"].includes(i.status)).length,
    paid: invitations.filter((i) => ["PAID", "TEST_COMPLETED", "COUNSELLED"].includes(i.status)).length,
    testCompleted: invitations.filter((i) => ["TEST_COMPLETED", "COUNSELLED"].includes(i.status)).length,
    counselled: invitations.filter((i) => i.status === "COUNSELLED").length,
  };

  const scoreDetails = recalculateCounsellorScore(counsellor);

  res.json({
    counsellor,
    scoreDetails,
    kpis: {
      invitationsSent: invitations.length,
      invitationsAccepted: funnel.registered,
      testsCompleted: funnel.testCompleted,
      sessionsScheduled: bookings.filter((b) => b.status === "CONFIRMED").length,
      sessionsCompleted: bookings.filter((b) => b.status === "COMPLETED").length,
      sessionsCancelled: bookings.filter((b) => b.status === "CANCELLED").length,
      trainingsCompleted: trainings.filter((t) => t.enrolment?.status === "COMPLETED").length,
      trainingsPending: trainings.filter((t) => t.enrolment?.status !== "COMPLETED").length,
    },
    funnel,
    invitations,
    assignedStudents,
    slots,
    bookings,
    escalationsSent,
    escalationsInbox,
    seniorCounsellors,
    trainings,
    wallet,
    ledger,
    payouts,
  });
});

// Onboarding & KYC (Spec 4.10)
router.post("/onboarding/kyc", (req: AuthenticatedRequest, res) => {
  const counsellor = resolveCounsellor(req.auth!.sub);
  if (!counsellor) return res.status(404).json({ error: { code: "NOT_FOUND", message: "Counsellor not found" } });
  const body = z
    .object({
      bio: z.string().min(10).optional(),
      qualifications: z.string().min(3).optional(),
      panNumber: z.string().min(10).max(10).optional(),
      aadhaarLast4: z.string().length(4).optional(),
      bankAccountLast4: z.string().length(4).optional(),
      ifscCode: z.string().min(8).optional(),
      upiId: z.string().optional(),
      acceptAgreement: z.boolean().optional(),
    })
    .parse(req.body);

  if (body.bio) counsellor.bio = body.bio;
  if (body.qualifications) counsellor.qualifications = body.qualifications;
  if (body.panNumber) counsellor.panMasked = `${body.panNumber.slice(0, 5)}****${body.panNumber.slice(-1)}`;
  if (body.aadhaarLast4) counsellor.aadhaarMasked = `XXXX-XXXX-${body.aadhaarLast4}`;
  if (body.bankAccountLast4) counsellor.bankAccountMask = `BANK •••• ${body.bankAccountLast4}`;
  if (body.ifscCode) counsellor.ifscCode = body.ifscCode.toUpperCase();
  if (body.upiId) counsellor.upiId = body.upiId;
  if (body.acceptAgreement) {
    counsellor.agreementVersion = "cns-agreement-2026-v1";
    counsellor.agreementAcceptedAt = new Date().toISOString();
  }
  dishaStore.persist();
  res.json({ counsellor });
});

// Student Invitations (Single & CSV Bulk)
router.post("/invitations", (req: AuthenticatedRequest, res) => {
  const counsellor = resolveCounsellor(req.auth!.sub);
  if (!counsellor) return res.status(404).json({ error: { code: "NOT_FOUND", message: "Counsellor not found" } });

  const { invites } = z
    .object({
      invites: z
        .array(
          z.object({
            studentName: z.string().trim().min(2),
            studentMobile: z.string().trim().min(10),
            channel: z.enum(["LINK", "WHATSAPP", "SMS", "CSV"]).default("WHATSAPP"),
          }),
        )
        .min(1)
        .max(100),
    })
    .parse(req.body);

  const created = invites.map((inv) => {
    const record = {
      id: dishaStore.newId("inv"),
      counsellorId: counsellor.id,
      studentName: inv.studentName,
      studentMobile: inv.studentMobile,
      inviteCode: `INV-${counsellor.personalInviteCode.slice(0, 3)}-${Math.floor(1000 + Math.random() * 9000)}`,
      channel: inv.channel,
      status: "SENT" as const,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    dishaStore.state.invitations.unshift(record);
    return record;
  });

  dishaStore.persist();
  res.status(201).json({ created });
});

// Slot Publishing & Blocking (Spec 4.8)
router.post("/slots", (req: AuthenticatedRequest, res) => {
  const counsellor = resolveCounsellor(req.auth!.sub);
  if (!counsellor) return res.status(404).json({ error: { code: "NOT_FOUND", message: "Counsellor not found" } });
  const { startsAt, endsAt } = z.object({ startsAt: z.string(), endsAt: z.string() }).parse(req.body);
  const slot = {
    id: dishaStore.newId("slt"),
    counsellorId: counsellor.id,
    startsAt,
    endsAt,
    status: "AVAILABLE" as const,
  };
  dishaStore.state.slots.unshift(slot);
  dishaStore.persist();
  res.status(201).json({ slot });
});

router.patch("/slots/:id", (req: AuthenticatedRequest, res) => {
  const counsellor = resolveCounsellor(req.auth!.sub);
  const slot = dishaStore.state.slots.find((s) => s.id === req.params.id && s.counsellorId === counsellor?.id);
  if (!slot) return res.status(404).json({ error: { code: "NOT_FOUND", message: "Slot not found" } });
  const { status } = z.object({ status: z.enum(["AVAILABLE", "BLOCKED"]) }).parse(req.body);
  if (slot.status === "BOOKED") return res.status(409).json({ error: { code: "BOOKED", message: "Booked slot cannot be altered" } });
  slot.status = status;
  dishaStore.persist();
  res.json({ slot });
});

// Submit Session Notes + Action Plan + Generate Version 2 Report PDF (Spec 4.5 & 4.8)
router.post("/bookings/:id/notes", (req: AuthenticatedRequest, res) => {
  const counsellor = resolveCounsellor(req.auth!.sub);
  const booking = dishaStore.state.bookings.find((b) => b.id === req.params.id && b.counsellorId === counsellor?.id);
  if (!booking) return res.status(404).json({ error: { code: "NOT_FOUND", message: "Booking not found" } });

  const { summary, actionPlan, remarks } = z
    .object({ summary: z.string().min(5), actionPlan: z.string().min(5), remarks: z.string().min(5) })
    .parse(req.body);

  const notes = {
    counsellorName: counsellor!.displayName,
    summary,
    actionPlan,
    remarks,
    submittedAt: new Date().toISOString(),
  };
  booking.notes = notes;
  booking.status = "COMPLETED";

  // Create Version +1 of the Psychometric Report with Counsellor Remarks appended (Version 1 remains intact!)
  const session = dishaStore.state.sessions.find((s) => s.id === booking.sessionId || s.profileId === booking.profileId);
  let newReport = undefined;
  if (session && session.result) {
    const existingVersions = dishaStore.state.reports.filter(
      (r) => r.sessionId === session.id && r.kind === "PSYCHOMETRIC",
    );
    const nextVersion = existingVersions.reduce((max, r) => Math.max(max, r.versionNumber), 0) + 1;
    newReport = {
      id: dishaStore.newId("rep"),
      token: dishaStore.newId("rtok"),
      sessionId: session.id,
      userId: session.userId,
      profileId: session.profileId,
      kind: "PSYCHOMETRIC" as const,
      versionNumber: nextVersion,
      includesRemarks: true,
      counsellorRemarks: notes,
      shareEnabled: false,
      status: "GENERATING" as const,
      templateVersion: VERSIONS.report,
      createdAt: new Date().toISOString(),
    };
    dishaStore.state.reports.unshift(newReport);
    void runPdfGeneration(newReport.id);
    if (session.userId) {
      dishaStore.notify(
        session.userId,
        `Report v${nextVersion} Ready with Counsellor Remarks`,
        `${counsellor!.displayName} added your post-session action plan & remarks.`,
      );
    }
  }

  const invite = dishaStore.state.invitations.find((i) => i.registeredUserId === booking.bookedByUserId);
  if (invite) {
    invite.status = "COUNSELLED";
    invite.updatedAt = new Date().toISOString();
  }

  dishaStore.persist();
  res.json({ booking, generatedReportVersion: newReport });
});

// Senior Counsellor Escalation (Spec 4.9)
router.post("/escalations", (req: AuthenticatedRequest, res) => {
  const counsellor = resolveCounsellor(req.auth!.sub);
  if (!counsellor) return res.status(404).json({ error: { code: "NOT_FOUND", message: "Counsellor not found" } });
  const { bookingId, seniorCounsellorId, reason, requestNote } = z
    .object({
      bookingId: z.string(),
      seniorCounsellorId: z.string(),
      reason: z.string().min(4),
      requestNote: z.string().min(5),
    })
    .parse(req.body);

  const booking = dishaStore.state.bookings.find((b) => b.id === bookingId && b.counsellorId === counsellor.id);
  if (!booking) return res.status(404).json({ error: { code: "NOT_FOUND", message: "Booking not found" } });
  const profile = dishaStore.state.profiles.find((p) => p.id === booking.profileId);

  const escalation = {
    id: dishaStore.newId("esc"),
    bookingId,
    profileId: booking.profileId,
    studentName: profile?.fullName || "Student",
    counsellorId: counsellor.id,
    seniorCounsellorId,
    reason,
    requestNote,
    splitPercentSenior: 35,
    status: "PENDING" as const,
    createdAt: new Date().toISOString(),
  };
  dishaStore.state.escalations.unshift(escalation);
  const senior = dishaStore.state.counsellors.find((c) => c.id === seniorCounsellorId);
  if (senior) {
    dishaStore.notify(senior.userId, "New Senior Escalation Request", `${counsellor.displayName} requested a second opinion for ${escalation.studentName}.`);
  }
  dishaStore.persist();
  res.status(201).json({ escalation });
});

router.post("/escalations/:id/respond", (req: AuthenticatedRequest, res) => {
  const senior = resolveCounsellor(req.auth!.sub);
  const esc = dishaStore.state.escalations.find((e) => e.id === req.params.id && e.seniorCounsellorId === senior?.id);
  if (!esc) return res.status(404).json({ error: { code: "NOT_FOUND", message: "Escalation not found" } });
  const { action, seniorComments } = z
    .object({ action: z.enum(["ACCEPTED", "DECLINED", "RESOLVED"]), seniorComments: z.string().optional() })
    .parse(req.body);

  esc.status = action;
  if (seniorComments) esc.seniorComments = seniorComments;
  if (action === "RESOLVED") esc.resolvedAt = new Date().toISOString();
  dishaStore.persist();
  res.json({ escalation: esc });
});

// Counsellor Training Completion & Certification
router.post("/trainings/:courseId/complete", (req: AuthenticatedRequest, res) => {
  const counsellor = resolveCounsellor(req.auth!.sub);
  if (!counsellor) return res.status(404).json({ error: { code: "NOT_FOUND", message: "Counsellor not found" } });
  const course = dishaStore.state.courses.find((c) => c.id === req.params.courseId);
  if (!course) return res.status(404).json({ error: { code: "NOT_FOUND", message: "Training not found" } });
  const { quizScorePct } = z.object({ quizScorePct: z.number().int().min(0).max(100).default(90) }).parse(req.body);
  const passed = quizScorePct >= course.passMarkPct;

  let enrolment = dishaStore.state.enrolments.find((e) => e.courseId === course.id && e.userId === counsellor.userId);
  if (!enrolment) {
    enrolment = {
      id: dishaStore.newId("enr"),
      courseId: course.id,
      userId: counsellor.userId,
      completedLessons: [],
      status: "IN_PROGRESS",
      createdAt: new Date().toISOString(),
    };
    dishaStore.state.enrolments.unshift(enrolment);
  }
  enrolment.completedLessons = course.modules.flatMap((m) => m.lessons.map((l) => l.id));
  enrolment.quizScorePct = quizScorePct;
  if (passed) {
    enrolment.status = "COMPLETED";
    enrolment.completedAt = new Date().toISOString();
    enrolment.certificateCode = enrolment.certificateCode || `D360-CERT-${Date.now().toString(36).toUpperCase()}`;
    if (course.isMandatory) counsellor.inductionPassed = true;
  }
  dishaStore.persist();
  res.json({ enrolment, passed });
});

// Counsellor Payout Request
router.post("/payouts", (req: AuthenticatedRequest, res) => {
  const counsellor = resolveCounsellor(req.auth!.sub);
  if (!counsellor) return res.status(404).json({ error: { code: "NOT_FOUND", message: "Counsellor not found" } });
  const { amountPaise } = z.object({ amountPaise: z.number().int().positive() }).parse(req.body);
  try {
    const payout = requestWalletPayout(
      counsellor.userId,
      amountPaise,
      counsellor.bankAccountMask || counsellor.upiId || "Verified Bank Account",
    );
    res.status(201).json({ payout });
  } catch (err) {
    res.status(422).json({ error: { code: "PAYOUT_ERROR", message: err instanceof Error ? err.message : "Payout failed" } });
  }
});

export default router;
