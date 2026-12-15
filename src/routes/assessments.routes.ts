import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import express from "express";
import { z } from "zod";
import { questions } from "../data/questions.js";
import { learningStyleQuestions } from "../data/learningStyleQuestions.js";
import { VERSIONS, type AssessmentResult, type LearningStyleResult, type StudentDetails } from "../domain.js";
import { extractBearer, optionalAuth, randomToken, safeEqual, type AuthenticatedRequest } from "../lib/auth.js";
import { dishaStore } from "../lib/store.js";
import { scoreAssessment } from "../scoring/engine.js";
import { scoreLearningStyle } from "../scoring/learningStyle.js";
import { answersSchema, learningStyleAnswersSchema, studentSchema, submitSchema } from "../validation.js";
import { generateReferencePdf } from "../report/referenceGenerator.js";
import { renderReferenceReport } from "../report/referenceTemplate.js";
import { generateLearningStylePdf } from "../report/learningStyleGenerator.js";

const router = express.Router();
const PSYCHOMETRIC = "PSYCHOMETRIC";
const LEARNING_STYLE = "LEARNING_STYLE";

function canAccessSession(session: (typeof dishaStore.state.sessions)[number], req: AuthenticatedRequest) {
  if (req.auth && (session.userId === req.auth.sub || req.auth.role === "ADMIN" || req.auth.role === "COUNSELLOR" || req.auth.role === "SENIOR_COUNSELLOR")) {
    return true;
  }
  const token = extractBearer(req);
  return Boolean(token && safeEqual(session.token, token));
}

function canAccessReport(report: (typeof dishaStore.state.reports)[number], req: AuthenticatedRequest) {
  if (req.auth && (report.userId === req.auth.sub || ["ADMIN", "COUNSELLOR", "SENIOR_COUNSELLOR"].includes(req.auth.role))) {
    return true;
  }
  const token = extractBearer(req);
  if (token && safeEqual(report.token, token)) return true;
  if (report.shareEnabled && report.shareToken && token && safeEqual(report.shareToken, token)) return true;
  return false;
}

function reportRef(r?: (typeof dishaStore.state.reports)[number]) {
  return r
    ? {
        id: r.id,
        token: r.token,
        kind: r.kind,
        versionNumber: r.versionNumber,
        includesRemarks: r.includesRemarks,
        status: r.status,
        error: r.error,
        shareEnabled: r.shareEnabled,
        shareToken: r.shareToken,
      }
    : undefined;
}

export async function runPdfGeneration(reportId: string) {
  const report = dishaStore.state.reports.find((r) => r.id === reportId);
  if (!report) return;
  const session = dishaStore.state.sessions.find((s) => s.id === report.sessionId);
  if (!session) return;

  try {
    let storagePath: string;
    if (report.kind === PSYCHOMETRIC && session.result) {
      storagePath = await generateReferencePdf(
        {
          student: session.student,
          result: session.result,
          assessmentDate: session.submittedAt || session.createdAt,
          counsellorRemarks: report.counsellorRemarks,
          versionNumber: report.versionNumber,
        },
        report.id,
      );
    } else if (report.kind === LEARNING_STYLE && session.learningStyleResult) {
      storagePath = await generateLearningStylePdf(
        {
          student: session.student,
          result: session.learningStyleResult,
          assessmentDate: session.submittedAt || session.createdAt,
        },
        report.id,
      );
    } else {
      throw new Error("Scored assessment result unavailable");
    }
    report.path = storagePath;
    report.status = "READY";
    report.error = undefined;
    dishaStore.persist();
  } catch (err) {
    report.status = "FAILED";
    report.error = err instanceof Error ? err.message : "PDF generation failed";
    dishaStore.persist();
  }
}

// Public / Member Catalog
router.get("/catalog", (_req, res) => {
  res.json({
    tests: dishaStore.state.tests.filter((t) => t.active),
    plans: dishaStore.state.plans.filter((p) => p.active),
  });
});

// Start session — works both for authenticated Member profile + entitlement OR legacy direct student details
router.post("/assessments/start", optionalAuth, (req: AuthenticatedRequest, res) => {
  let student: StudentDetails;
  let userId: string | undefined;
  let profileId: string | undefined;
  let orderItemId: string | undefined;
  const testSlug = typeof req.body?.testSlug === "string" ? req.body.testSlug : "psychometric-360";

  if (req.auth && typeof req.body?.profileId === "string") {
    const profile = dishaStore.state.profiles.find(
      (p) => p.id === req.body.profileId && p.userId === req.auth!.sub && p.active,
    );
    if (!profile) {
      return res.status(404).json({ error: { code: "PROFILE_NOT_FOUND", message: "Family profile not found" } });
    }
    const test = dishaStore.state.tests.find((t) => t.slug === testSlug);
    if (test && !test.ageBands.includes(profile.ageBand)) {
      return res.status(422).json({
        error: {
          code: "AGE_BAND_INELIGIBLE",
          message: `${profile.fullName} (${profile.ageBand}) is outside the recommended age band for ${test.title}.`,
        },
      });
    }

    // Check active incomplete session first (one active attempt per profile per test per spec 4.4)
    const active = dishaStore.state.sessions.find(
      (s) => s.profileId === profile.id && s.testSlug === testSlug && s.status !== "SUBMITTED",
    );
    if (active) {
      return res.json({
        sessionId: active.id,
        accessToken: active.token,
        student: active.student,
        questions,
        learningStyleQuestions,
        answers: active.answers,
        learningStyleAnswers: active.learningStyleAnswers,
        status: active.status,
        versions: VERSIONS,
      });
    }

    // Verify paid entitlement (unless free / test tools enabled)
    if (typeof req.body?.orderItemId === "string") {
      orderItemId = req.body.orderItemId;
    } else {
      const paidOrder = dishaStore.state.orders.find(
        (o) =>
          o.userId === req.auth!.sub &&
          o.status === "PAID" &&
          o.items.some((i) => !i.consumedAt && (!i.profileId || i.profileId === profile.id) && (i.testSlugs?.includes(testSlug) || i.itemType === "PLAN")),
      );
      const item = paidOrder?.items.find((i) => !i.consumedAt && (i.testSlugs?.includes(testSlug) || i.itemType === "PLAN"));
      if (item) {
        orderItemId = item.id;
        item.consumedAt = new Date().toISOString();
        item.profileId = profile.id;
      }
    }

    const user = dishaStore.state.users.find((u) => u.id === req.auth!.sub)!;
    userId = user.id;
    profileId = profile.id;
    student = {
      fullName: profile.fullName,
      dateOfBirth: profile.dateOfBirth,
      educationLevel: profile.educationLevel,
      institution: profile.institution,
      profession: profile.profession,
      gender: profile.gender,
      city: profile.city,
      country: profile.country,
      email: user.email || "member@disha360.in",
      contactNumber: user.mobile,
      consentConfirmed: true,
    };
  } else {
    student = studentSchema.parse(req.body);
  }

  const session = {
    id: crypto.randomUUID(),
    token: randomToken(),
    userId,
    profileId,
    orderItemId,
    testSlug,
    student,
    answers: {},
    learningStyleAnswers: {},
    status: "IN_PROGRESS" as const,
    tabSwitchCount: 0,
    timerEndsAt: new Date(Date.now() + 25 * 60 * 1000).toISOString(),
    createdAt: new Date().toISOString(),
  };
  dishaStore.state.sessions.unshift(session);
  dishaStore.persist();

  res.status(201).json({
    sessionId: session.id,
    accessToken: session.token,
    student: session.student,
    questions,
    learningStyleQuestions,
    answers: {},
    learningStyleAnswers: {},
    status: session.status,
    timerEndsAt: session.timerEndsAt,
    versions: VERSIONS,
  });
});

router.get("/assessments/:id", optionalAuth, (req: AuthenticatedRequest, res) => {
  const session = dishaStore.state.sessions.find((s) => s.id === req.params.id);
  if (!session || !canAccessSession(session, req)) {
    return res.status(404).json({ error: { code: "NOT_FOUND", message: "Assessment session not found" } });
  }
  const psychReports = dishaStore.state.reports
    .filter((r) => r.sessionId === session.id && r.kind === PSYCHOMETRIC)
    .sort((a, b) => b.versionNumber - a.versionNumber);
  const lsReports = dishaStore.state.reports
    .filter((r) => r.sessionId === session.id && r.kind === LEARNING_STYLE)
    .sort((a, b) => b.versionNumber - a.versionNumber);

  res.json({
    sessionId: session.id,
    profileId: session.profileId,
    student: session.student,
    questions,
    learningStyleQuestions,
    answers: session.answers,
    learningStyleAnswers: session.learningStyleAnswers,
    status: session.status,
    tabSwitchCount: session.tabSwitchCount,
    timerEndsAt: session.timerEndsAt,
    psychometricReport: reportRef(psychReports[0]),
    learningStyleReport: reportRef(lsReports[0]),
    result: session.result,
    learningStyleResult: session.learningStyleResult,
  });
});

router.post("/assessments/:id/telemetry", optionalAuth, (req: AuthenticatedRequest, res) => {
  const session = dishaStore.state.sessions.find((s) => s.id === req.params.id);
  if (!session || !canAccessSession(session, req)) {
    return res.status(404).json({ error: { code: "NOT_FOUND", message: "Session not found" } });
  }
  const { event } = z.object({ event: z.enum(["TAB_SWITCH"]) }).parse(req.body);
  if (event === "TAB_SWITCH") session.tabSwitchCount += 1;
  dishaStore.persist();
  res.json({ tabSwitchCount: session.tabSwitchCount });
});

router.put("/assessments/:id/answers", optionalAuth, (req: AuthenticatedRequest, res) => {
  const session = dishaStore.state.sessions.find((s) => s.id === req.params.id);
  if (!session || !canAccessSession(session, req)) {
    return res.status(404).json({ error: { code: "NOT_FOUND", message: "Assessment session not found" } });
  }
  if (session.status !== "IN_PROGRESS") {
    return res.status(409).json({
      error: { code: "PSYCHOMETRIC_COMPLETE", message: "The psychometric assessment has already been submitted" },
    });
  }
  const { answers } = answersSchema.parse(req.body);
  for (const ans of answers) session.answers[ans.questionId] = ans.value;
  dishaStore.persist();
  res.json({ saved: true, answered: Object.keys(session.answers).length });
});

router.post("/assessments/:id/submit", optionalAuth, (req: AuthenticatedRequest, res) => {
  const session = dishaStore.state.sessions.find((s) => s.id === req.params.id);
  if (!session || !canAccessSession(session, req)) {
    return res.status(404).json({ error: { code: "NOT_FOUND", message: "Assessment session not found" } });
  }
  const { idempotencyKey } = submitSchema.parse(req.body);
  if (session.status !== "IN_PROGRESS") {
    const existing = dishaStore.state.reports.find((r) => r.sessionId === session.id && r.kind === PSYCHOMETRIC);
    return res.json({
      reportId: existing?.id,
      reportToken: existing?.token,
      status: existing?.status || "GENERATING",
      nextAssessment: LEARNING_STYLE,
    });
  }

  const values = questions.map((q) => session.answers[q.id]);
  if (values.some((v) => v === undefined)) {
    return res.status(422).json({
      error: {
        code: "INCOMPLETE_ASSESSMENT",
        message: "Answer all 80 questions before submitting",
        details: { answered: Object.keys(session.answers).length },
      },
    });
  }

  const result: AssessmentResult = scoreAssessment(values as number[]);
  session.result = result;
  session.status = "PSYCHOMETRIC_COMPLETE";
  session.idempotencyKey = idempotencyKey;
  session.submittedAt = new Date().toISOString();

  const report = {
    id: crypto.randomUUID(),
    token: randomToken(),
    sessionId: session.id,
    userId: session.userId,
    profileId: session.profileId,
    kind: PSYCHOMETRIC as "PSYCHOMETRIC",
    versionNumber: 1,
    includesRemarks: false,
    shareEnabled: false,
    status: "GENERATING" as const,
    templateVersion: VERSIONS.report,
    createdAt: new Date().toISOString(),
  };
  dishaStore.state.reports.unshift(report);
  dishaStore.persist();

  void runPdfGeneration(report.id);

  res.status(202).json({
    reportId: report.id,
    reportToken: report.token,
    status: report.status,
    nextAssessment: LEARNING_STYLE,
  });
});

router.put("/assessments/:id/learning-style/answers", optionalAuth, (req: AuthenticatedRequest, res) => {
  const session = dishaStore.state.sessions.find((s) => s.id === req.params.id);
  if (!session || !canAccessSession(session, req)) {
    return res.status(404).json({ error: { code: "NOT_FOUND", message: "Assessment session not found" } });
  }
  if (session.status === "IN_PROGRESS") {
    return res.status(423).json({ error: { code: "LOCKED", message: "Complete the psychometric assessment first" } });
  }
  if (session.status === "SUBMITTED") {
    return res.status(409).json({
      error: { code: "ALREADY_SUBMITTED", message: "The learning styles assessment has already been submitted" },
    });
  }
  const { answers } = learningStyleAnswersSchema.parse(req.body);
  for (const ans of answers) session.learningStyleAnswers[ans.questionId] = ans.value;
  dishaStore.persist();
  res.json({ saved: true, answered: Object.keys(session.learningStyleAnswers).length });
});

router.post("/assessments/:id/learning-style/submit", optionalAuth, (req: AuthenticatedRequest, res) => {
  const session = dishaStore.state.sessions.find((s) => s.id === req.params.id);
  if (!session || !canAccessSession(session, req)) {
    return res.status(404).json({ error: { code: "NOT_FOUND", message: "Assessment session not found" } });
  }
  const { idempotencyKey } = submitSchema.parse(req.body);
  if (session.status === "IN_PROGRESS") {
    return res.status(423).json({ error: { code: "LOCKED", message: "Complete the psychometric assessment first" } });
  }
  if (session.status === "SUBMITTED") {
    const lsRep = dishaStore.state.reports.find((r) => r.sessionId === session.id && r.kind === LEARNING_STYLE);
    const psychRep = dishaStore.state.reports.find((r) => r.sessionId === session.id && r.kind === PSYCHOMETRIC);
    return res.json({
      reportId: lsRep?.id,
      reportToken: lsRep?.token,
      status: lsRep?.status || "GENERATING",
      psychometricReport: reportRef(psychRep),
    });
  }

  const values = learningStyleQuestions.map((q) => session.learningStyleAnswers[q.id]);
  if (values.some((v) => v === undefined)) {
    return res.status(422).json({
      error: {
        code: "INCOMPLETE_ASSESSMENT",
        message: "Answer all 30 learning-style questions before submitting",
        details: { answered: Object.keys(session.learningStyleAnswers).length },
      },
    });
  }

  const result: LearningStyleResult = scoreLearningStyle(values as number[]);
  session.learningStyleResult = result;
  session.status = "SUBMITTED";
  session.learningStyleIdempotencyKey = idempotencyKey;

  // Update counsellor invitation funnel if linked
  if (session.userId) {
    const invite = dishaStore.state.invitations.find(
      (i) => i.registeredUserId === session.userId && i.status !== "COUNSELLED",
    );
    if (invite) {
      invite.status = "TEST_COMPLETED";
      invite.updatedAt = new Date().toISOString();
    }
    dishaStore.notify(
      session.userId,
      "Assessment Reports Ready",
      `Both Psychometric & Learning Styles reports for ${session.student.fullName} are being generated.`,
    );
  }

  const report = {
    id: crypto.randomUUID(),
    token: randomToken(),
    sessionId: session.id,
    userId: session.userId,
    profileId: session.profileId,
    kind: LEARNING_STYLE as "LEARNING_STYLE",
    versionNumber: 1,
    includesRemarks: false,
    shareEnabled: false,
    status: "GENERATING" as const,
    templateVersion: VERSIONS.report,
    createdAt: new Date().toISOString(),
  };
  dishaStore.state.reports.unshift(report);
  dishaStore.persist();

  void runPdfGeneration(report.id);

  const psychRep = dishaStore.state.reports.find((r) => r.sessionId === session.id && r.kind === PSYCHOMETRIC);
  res.status(202).json({
    reportId: report.id,
    reportToken: report.token,
    status: report.status,
    psychometricReport: reportRef(psychRep),
  });
});

// Reports endpoints (status, retry, preview, download, regenerate version, share toggle)
router.get("/reports/:id/status", optionalAuth, (req: AuthenticatedRequest, res) => {
  const report = dishaStore.state.reports.find((r) => r.id === req.params.id);
  if (!report || !canAccessReport(report, req)) {
    return res.status(404).json({ error: { code: "NOT_FOUND", message: "Report not found" } });
  }
  res.json({ reportId: report.id, status: report.status, error: report.error });
});

router.post("/reports/:id/retry", optionalAuth, (req: AuthenticatedRequest, res) => {
  const report = dishaStore.state.reports.find((r) => r.id === req.params.id);
  if (!report || !canAccessReport(report, req)) {
    return res.status(404).json({ error: { code: "NOT_FOUND", message: "Report not found" } });
  }
  if (report.status === "GENERATING") {
    return res.status(202).json({ reportId: report.id, status: report.status });
  }
  report.status = "GENERATING";
  report.error = undefined;
  dishaStore.persist();
  void runPdfGeneration(report.id);
  res.status(202).json({ reportId: report.id, status: "GENERATING" });
});

router.get("/reports/:id/preview", optionalAuth, (req: AuthenticatedRequest, res) => {
  const report = dishaStore.state.reports.find((r) => r.id === req.params.id);
  if (!report || !canAccessReport(report, req)) return res.status(404).send("Report not found");
  const session = dishaStore.state.sessions.find((s) => s.id === report.sessionId);
  if (!session || report.kind !== PSYCHOMETRIC || !session.result) {
    return res.status(409).send("Preview available for psychometric reports only.");
  }
  res.type("html").send(
    renderReferenceReport({
      student: session.student,
      result: session.result,
      assessmentDate: session.submittedAt || session.createdAt,
      counsellorRemarks: report.counsellorRemarks,
      versionNumber: report.versionNumber,
    }),
  );
});

router.get("/reports/:id/download", optionalAuth, async (req: AuthenticatedRequest, res) => {
  const report = dishaStore.state.reports.find((r) => r.id === req.params.id);
  if (!report || !canAccessReport(report, req)) {
    return res.status(404).json({ error: { code: "NOT_FOUND", message: "Report not found" } });
  }
  // If seeded report hasn't been materialized to disk yet, render on demand cleanly
  if (!report.path || !fs.existsSync(report.path)) {
    await runPdfGeneration(report.id);
  }
  if (report.status !== "READY" || !report.path || !fs.existsSync(report.path)) {
    return res.status(409).json({ error: { code: "NOT_READY", message: "Report is not ready" } });
  }
  res.download(report.path, path.basename(report.path));
});

router.post("/reports/:id/share", optionalAuth, (req: AuthenticatedRequest, res) => {
  const report = dishaStore.state.reports.find((r) => r.id === req.params.id);
  if (!report || !canAccessReport(report, req)) {
    return res.status(404).json({ error: { code: "NOT_FOUND", message: "Report not found" } });
  }
  const { enabled } = z.object({ enabled: z.boolean() }).parse(req.body);
  report.shareEnabled = enabled;
  if (enabled && !report.shareToken) report.shareToken = randomToken(16);
  dishaStore.persist();
  res.json({ shareEnabled: report.shareEnabled, shareToken: report.shareToken });
});

router.get("/reports/shared/:shareToken", (req, res) => {
  const report = dishaStore.state.reports.find(
    (r) => r.shareEnabled && r.shareToken === req.params.shareToken,
  );
  if (!report) return res.status(404).json({ error: { code: "NOT_FOUND", message: "Shared report link invalid or disabled" } });
  const session = dishaStore.state.sessions.find((s) => s.id === report.sessionId);
  if (!session) return res.status(404).json({ error: { code: "NOT_FOUND", message: "Session not found" } });
  res.json({
    studentName: session.student.fullName,
    kind: report.kind,
    versionNumber: report.versionNumber,
    submittedAt: session.submittedAt || session.createdAt,
    result: session.result,
    learningStyleResult: session.learningStyleResult,
    counsellorRemarks: report.counsellorRemarks,
  });
});

export default router;
