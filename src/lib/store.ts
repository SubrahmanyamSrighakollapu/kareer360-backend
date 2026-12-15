import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  VERSIONS,
  type AgeBand,
  type AuditLogRecord,
  type AuthSessionRecord,
  type BookingRecord,
  type CommissionRuleRecord,
  type CounsellorRecord,
  type CounsellorSlotRecord,
  type CourseEnrolmentRecord,
  type CourseRecord,
  type CouponRecord,
  type EscalationRecord,
  type GuardianConsentRecord,
  type NotificationRecord,
  type OrderRecord,
  type OtpRequestRecord,
  type PayoutRecord,
  type PlanRecord,
  type PlatformSettingsRecord,
  type ReferralPartnerRecord,
  type ReportRecord,
  type Role,
  type SessionRecord,
  type StudentInvitationRecord,
  type SupportTicketRecord,
  type TestCatalogItem,
  type UserProfileRecord,
  type UserRecord,
  type WalletLedgerRecord,
  type WalletRecord,
} from "../domain.js";
import { scoreAssessment } from "../scoring/engine.js";
import { scoreLearningStyle } from "../scoring/learningStyle.js";

export interface DishaStoreState {
  users: UserRecord[];
  profiles: UserProfileRecord[];
  guardianConsents: GuardianConsentRecord[];
  otpRequests: OtpRequestRecord[];
  authSessions: AuthSessionRecord[];
  tests: TestCatalogItem[];
  plans: PlanRecord[];
  coupons: CouponRecord[];
  orders: OrderRecord[];
  sessions: SessionRecord[];
  reports: ReportRecord[];
  counsellors: CounsellorRecord[];
  slots: CounsellorSlotRecord[];
  bookings: BookingRecord[];
  escalations: EscalationRecord[];
  invitations: StudentInvitationRecord[];
  courses: CourseRecord[];
  enrolments: CourseEnrolmentRecord[];
  referralPartners: ReferralPartnerRecord[];
  commissionRules: CommissionRuleRecord[];
  wallets: WalletRecord[];
  walletLedger: WalletLedgerRecord[];
  payouts: PayoutRecord[];
  notifications: NotificationRecord[];
  supportTickets: SupportTicketRecord[];
  auditLogs: AuditLogRecord[];
  settings: PlatformSettingsRecord;
}

const DATA_FILE = path.resolve(process.env.DEV_STORE_PATH || ".data/disha360-store.json");

export function computeAgeBand(dobIso: string): { ageBand: AgeBand; isMinor: boolean } {
  const dob = new Date(dobIso);
  const now = new Date();
  let age = now.getFullYear() - dob.getFullYear();
  const m = now.getMonth() - dob.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < dob.getDate())) age--;
  const isMinor = age < 18;
  if (age <= 12) return { ageBand: "AGE_8_12", isMinor };
  if (age <= 17) return { ageBand: "AGE_13_17", isMinor };
  return { ageBand: "AGE_18_PLUS", isMinor };
}

function isoOffsetDays(days: number, hour = 10): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  d.setHours(hour, 0, 0, 0);
  return d.toISOString();
}

function buildSeedState(): DishaStoreState {
  const samplePsychAnswers = [
    4, 1, 3, 3, 1, 2, 2, 3, 3, 3, 4, 2, 4, 1, 2, 2, 3, 2, 3, 3,
    3, 2, 4, 2, 2, 3, 3, 4, 4, 1, 2, 1, 1, 1, 2, 3, 2, 4, 2, 4,
    2, 4, 3, 3, 4, 3, 1, 3, 3, 1, 2, 2, 2, 1, 3, 3, 1, 4, 3, 2,
    3, 1, 3, 3, 1, 2, 4, 3, 3, 4, 3, 3, 3, 2, 2, 3, 4, 4, 4, 4,
  ];
  const psychResult = scoreAssessment(samplePsychAnswers);
  const lsAnswers = Array.from({ length: 30 }, (_, i) => (i % 3) + 1);
  const lsResult = scoreLearningStyle(lsAnswers);

  const memberUser: UserRecord = {
    id: "usr_member_aarav",
    mobile: "9876543210",
    email: "priya.sharma@example.in",
    fullName: "Priya Sharma",
    roles: ["MEMBER"],
    activeRole: "MEMBER",
    status: "ACTIVE",
    profileCompleted: true,
    twoFactorEnabled: false,
    attributedCounsellorId: "cns_ananya",
    createdAt: isoOffsetDays(-25),
  };

  const counsellorUser: UserRecord = {
    id: "usr_counsellor_ananya",
    mobile: "9811112222",
    email: "ananya.rao@disha360.in",
    fullName: "Dr. Ananya Rao",
    roles: ["COUNSELLOR", "MEMBER"],
    activeRole: "COUNSELLOR",
    status: "ACTIVE",
    profileCompleted: true,
    twoFactorEnabled: false,
    createdAt: isoOffsetDays(-120),
  };

  const seniorUser: UserRecord = {
    id: "usr_senior_vikram",
    mobile: "9822223333",
    email: "vikram.menon@disha360.in",
    fullName: "Vikram Menon",
    roles: ["SENIOR_COUNSELLOR", "COUNSELLOR"],
    activeRole: "SENIOR_COUNSELLOR",
    status: "ACTIVE",
    profileCompleted: true,
    twoFactorEnabled: false,
    createdAt: isoOffsetDays(-200),
  };

  const partnerUser: UserRecord = {
    id: "usr_partner_kiran",
    mobile: "9833334444",
    email: "kiran@edubridge.in",
    fullName: "Kiran Deshmukh",
    roles: ["REFERRAL_PARTNER"],
    activeRole: "REFERRAL_PARTNER",
    status: "ACTIVE",
    profileCompleted: true,
    twoFactorEnabled: false,
    createdAt: isoOffsetDays(-90),
  };

  const adminUser: UserRecord = {
    id: "usr_admin_vijay",
    mobile: "9900001111",
    email: "admin@disha360.in",
    fullName: "Vijay Kumar",
    roles: ["ADMIN", "FINANCE_ADMIN", "CONTENT_ADMIN", "SUPPORT_ADMIN"],
    activeRole: "ADMIN",
    status: "ACTIVE",
    profileCompleted: true,
    twoFactorEnabled: true,
    createdAt: isoOffsetDays(-365),
  };

  const financeAdminUser: UserRecord = {
    id: "usr_finance_neha",
    mobile: "9900002222",
    email: "finance@disha360.in",
    fullName: "Neha Kulkarni",
    roles: ["FINANCE_ADMIN"],
    activeRole: "FINANCE_ADMIN",
    status: "ACTIVE",
    profileCompleted: true,
    twoFactorEnabled: true,
    createdAt: isoOffsetDays(-180),
  };

  const selfProfile: UserProfileRecord = {
    id: "prof_priya_self",
    userId: memberUser.id,
    fullName: "Priya Sharma",
    relationship: "SELF",
    dateOfBirth: "1986-05-14",
    ageBand: "AGE_18_PLUS",
    gender: "Female",
    educationLevel: "MBA",
    institution: "Osmania University",
    profession: "Parent / Product Lead",
    preferredLanguage: "en",
    careerInterests: "Leadership, EdTech",
    goals: "Support children's stream selection",
    city: "Hyderabad",
    country: "India",
    isMinor: false,
    active: true,
    createdAt: isoOffsetDays(-25),
  };

  const childProfile: UserProfileRecord = {
    id: "prof_aarav_child",
    userId: memberUser.id,
    fullName: "Aarav Sharma",
    relationship: "CHILD",
    dateOfBirth: "2010-08-22",
    ageBand: "AGE_13_17",
    gender: "Male",
    educationLevel: "Class 10",
    institution: "Oakridge International School",
    profession: "Student",
    stream: "Science & Computing",
    preferredLanguage: "en",
    careerInterests: "Robotics, Product Design, Data Science",
    goals: "Select Class 11–12 stream confidently",
    city: "Hyderabad",
    country: "India",
    isMinor: true,
    active: true,
    createdAt: isoOffsetDays(-24),
  };

  const youngChildProfile: UserProfileRecord = {
    id: "prof_diya_child",
    userId: memberUser.id,
    fullName: "Diya Sharma",
    relationship: "CHILD",
    dateOfBirth: "2016-02-11",
    ageBand: "AGE_8_12",
    gender: "Female",
    educationLevel: "Class 5",
    institution: "Oakridge International School",
    profession: "Student",
    preferredLanguage: "en",
    careerInterests: "Storytelling, Music, Nature",
    goals: "Discover early creative strengths",
    city: "Hyderabad",
    country: "India",
    isMinor: true,
    active: true,
    createdAt: isoOffsetDays(-20),
  };

  const tests: TestCatalogItem[] = [
    {
      id: "tst_psych_360",
      slug: "psychometric-360",
      version: VERSIONS.assessment,
      title: "Disha360 Complete Psychometric & Career Discovery",
      category: "PSYCHOMETRIC",
      description:
        "80-statement validated assessment mapping Gardner's 8 Multiple Intelligences, Mackenzie Domains, Holland RIASEC themes, and 40+ career pathways.",
      benefits: [
        "Detailed 8-dimension Multiple Intelligence radar & percentile ranking",
        "RIASEC personality & work-environment compatibility profile",
        "Top career clusters, stream advice & counsellor-ready PDF report",
      ],
      whoItIsFor: "Students (Class 8–12), college learners, and early-career professionals",
      ageBands: ["AGE_13_17", "AGE_18_PLUS"],
      durationMinutes: 20,
      questionCount: 80,
      pricePaise: 149900,
      retakeDays: 90,
      scoringStrategy: VERSIONS.assessment,
      active: true,
    },
    {
      id: "tst_learning_vak",
      slug: "learning-styles-vak",
      version: "ls30-2026-v1",
      title: "Learning Styles & Study Strategy Diagnostic (VAK)",
      category: "LEARNING_STYLE",
      description:
        "30-question diagnostic uncovering Visual, Auditory, and Kinesthetic preferences with practical exam and classroom techniques.",
      benefits: [
        "Pinpoints dominant & secondary learning modalities",
        "Tailored study tips, best/worst exam formats, and recall strategies",
        "Instant downloadable PDF report",
      ],
      whoItIsFor: "School students (ages 8–18+) and competitive exam aspirants",
      ageBands: ["AGE_8_12", "AGE_13_17", "AGE_18_PLUS"],
      durationMinutes: 10,
      questionCount: 30,
      pricePaise: 69900,
      retakeDays: 90,
      scoringStrategy: "learning-style-v1",
      active: true,
    },
    {
      id: "tst_junior_spark",
      slug: "junior-strengths-spark",
      version: "jr-2026-v1",
      title: "Junior Strengths & Curiosity Explorer (Ages 8–12)",
      category: "APTITUDE",
      description:
        "Age-appropriate strengths and learning preference discovery designed for young learners and parents.",
      benefits: [
        "Parent-friendly visual summary of curiosity & play strengths",
        "Activity & hobby roadmap without academic pressure",
      ],
      whoItIsFor: "Students in Classes 3–7 (Ages 8–12)",
      ageBands: ["AGE_8_12"],
      durationMinutes: 12,
      questionCount: 30,
      pricePaise: 79900,
      retakeDays: 90,
      scoringStrategy: "learning-style-v1",
      active: true,
    },
  ];

  const plans: PlanRecord[] = [
    {
      id: "pln_complete_suite",
      slug: "complete-discovery-suite",
      name: "Disha360 Complete Discovery + Counselling",
      planType: "TEST_COUNSELLING",
      description: "Psychometric 360 + Learning Styles VAK + one 45-min 1:1 session with a certified Disha360 counsellor.",
      pricePaise: 249900,
      maxProfiles: 1,
      includesCounselling: true,
      testSlugs: ["psychometric-360", "learning-styles-vak"],
      active: true,
    },
    {
      id: "pln_family_pack",
      slug: "family-360-pack",
      name: "Family 360 Discovery Pack (Up to 4 Profiles)",
      planType: "FAMILY_PLAN",
      description: "Assess up to 4 family members with full Psychometric & Learning Style reports and family comparison insights.",
      pricePaise: 399900,
      maxProfiles: 4,
      includesCounselling: false,
      testSlugs: ["psychometric-360", "learning-styles-vak"],
      active: true,
    },
  ];

  const coupons: CouponRecord[] = [
    {
      id: "cpn_disha20",
      code: "DISHA20",
      discountType: "PERCENT",
      value: 20,
      maxDiscountPaise: 60000,
      minCartPaise: 50000,
      firstOrderOnly: false,
      stackable: false,
      usageLimit: 500,
      perUserLimit: 3,
      usedCount: 14,
      validFrom: isoOffsetDays(-30),
      validTo: isoOffsetDays(180),
      active: true,
    },
    {
      id: "cpn_ananya300",
      code: "ANANYA300",
      discountType: "FLAT",
      value: 30000,
      minCartPaise: 99900,
      firstOrderOnly: false,
      stackable: false,
      usageLimit: 200,
      perUserLimit: 2,
      usedCount: 6,
      validFrom: isoOffsetDays(-30),
      validTo: isoOffsetDays(180),
      counsellorId: "cns_ananya",
      active: true,
    },
    {
      id: "cpn_free_demo",
      code: "DISHA100FREE",
      discountType: "FREE_TEST",
      value: 100,
      minCartPaise: 0,
      firstOrderOnly: false,
      stackable: false,
      usageLimit: 100,
      perUserLimit: 5,
      usedCount: 2,
      validFrom: isoOffsetDays(-10),
      validTo: isoOffsetDays(365),
      active: true,
    },
  ];

  const seededOrder: OrderRecord = {
    id: "ord_aarav_01",
    orderNumber: "D360-2026-1001",
    userId: memberUser.id,
    profileId: childProfile.id,
    status: "PAID",
    subtotalPaise: 249900,
    discountPaise: 30000,
    taxPaise: 39582,
    totalPaise: 259482,
    couponCode: "ANANYA300",
    attributedCounsellorId: "cns_ananya",
    paymentProvider: "SANDBOX",
    paymentStatus: "CAPTURED",
    providerRef: "sbx_pay_seeded_1001",
    invoiceNumber: "INV-D360-2026-1001",
    items: [
      {
        id: "oi_aarav_psych",
        itemType: "TEST",
        referenceId: "tst_psych_360",
        title: "Disha360 Complete Psychometric & Career Discovery",
        pricePaise: 149900,
        profileId: childProfile.id,
        consumedAt: isoOffsetDays(-14),
        testSlugs: ["psychometric-360"],
      },
      {
        id: "oi_aarav_ls",
        itemType: "TEST",
        referenceId: "tst_learning_vak",
        title: "Learning Styles & Study Strategy Diagnostic (VAK)",
        pricePaise: 69900,
        profileId: childProfile.id,
        consumedAt: isoOffsetDays(-14),
        testSlugs: ["learning-styles-vak"],
      },
      {
        id: "oi_aarav_cns",
        itemType: "COUNSELLING",
        referenceId: "cns_session",
        title: "1:1 Certified Career Counselling Session",
        pricePaise: 30100,
        profileId: childProfile.id,
        consumedAt: isoOffsetDays(-10),
      },
    ],
    createdAt: isoOffsetDays(-15),
    paidAt: isoOffsetDays(-15),
  };

  const seededSession: SessionRecord = {
    id: "sess_aarav_01",
    token: "tok_seeded_aarav_01",
    userId: memberUser.id,
    profileId: childProfile.id,
    orderItemId: "oi_aarav_psych",
    testSlug: "psychometric-360",
    student: {
      fullName: childProfile.fullName,
      dateOfBirth: childProfile.dateOfBirth,
      educationLevel: childProfile.educationLevel,
      institution: childProfile.institution,
      profession: childProfile.profession,
      gender: childProfile.gender,
      city: childProfile.city,
      country: childProfile.country,
      email: memberUser.email || "priya.sharma@example.in",
      contactNumber: memberUser.mobile,
      consentConfirmed: true,
    },
    answers: Object.fromEntries(samplePsychAnswers.map((v, i) => [`q${i + 1}`, v])),
    learningStyleAnswers: Object.fromEntries(lsAnswers.map((v, i) => [`ls${i + 1}`, v])),
    status: "SUBMITTED",
    result: psychResult,
    learningStyleResult: lsResult,
    tabSwitchCount: 0,
    createdAt: isoOffsetDays(-14),
    submittedAt: isoOffsetDays(-14),
  };

  const seededReports: ReportRecord[] = [
    {
      id: "rep_aarav_psych_v1",
      token: "rep_tok_aarav_psych_v1",
      sessionId: seededSession.id,
      userId: memberUser.id,
      profileId: childProfile.id,
      kind: "PSYCHOMETRIC",
      versionNumber: 1,
      includesRemarks: false,
      shareToken: "share_aarav_psych_v1",
      shareEnabled: true,
      status: "READY",
      templateVersion: VERSIONS.report,
      createdAt: isoOffsetDays(-14),
    },
    {
      id: "rep_aarav_psych_v2",
      token: "rep_tok_aarav_psych_v2",
      sessionId: seededSession.id,
      userId: memberUser.id,
      profileId: childProfile.id,
      kind: "PSYCHOMETRIC",
      versionNumber: 2,
      includesRemarks: true,
      counsellorRemarks: {
        counsellorName: "Dr. Ananya Rao",
        summary: "Aarav exhibits strong Spatial-Visual and Naturalist-Logical balance with high Artistic & Realistic RIASEC themes.",
        actionPlan: "1. Choose PCM + Computer Science / Design elective in Class 11.\n2. Join a robotics or product prototyping club this semester.\n3. Shadow an industrial/UX designer for one weekend workshop.",
        remarks: "High curiosity and independent problem solving; encourage hands-on portfolio projects alongside academics.",
        submittedAt: isoOffsetDays(-9),
      },
      shareToken: "share_aarav_psych_v2",
      shareEnabled: true,
      status: "READY",
      templateVersion: VERSIONS.report,
      createdAt: isoOffsetDays(-9),
    },
    {
      id: "rep_aarav_ls_v1",
      token: "rep_tok_aarav_ls_v1",
      sessionId: seededSession.id,
      userId: memberUser.id,
      profileId: childProfile.id,
      kind: "LEARNING_STYLE",
      versionNumber: 1,
      includesRemarks: false,
      shareEnabled: false,
      status: "READY",
      templateVersion: VERSIONS.report,
      createdAt: isoOffsetDays(-14),
    },
  ];

  const counsellors: CounsellorRecord[] = [
    {
      id: "cns_ananya",
      userId: counsellorUser.id,
      displayName: "Dr. Ananya Rao",
      isSenior: false,
      tier: "GOLD",
      tierScore: 86,
      averageRating: 4.9,
      reviewCount: 38,
      bio: "Certified career psychologist specialising in STEM vs. Design stream choices, Class 9–12 mentoring, and family alignment.",
      qualifications: "PhD Counselling Psychology, Certified Career Analyst",
      experienceYears: 9,
      specialisations: ["Class 9–12 Stream Selection", "STEM & Design Pathways", "Learning Diagnostics"],
      languages: ["English", "Telugu", "Hindi"],
      onboardingStatus: "ACTIVE",
      kycStatus: "VERIFIED",
      panMasked: "ABCPR****4K",
      aadhaarMasked: "XXXX-XXXX-8421",
      bankAccountMask: "HDFC •••• 7812",
      ifscCode: "HDFC0000142",
      upiId: "ananya.rao@okhdfcbank",
      agreementVersion: "cns-agreement-2026-v1",
      agreementAcceptedAt: isoOffsetDays(-115),
      inductionPassed: true,
      sessionFeePaise: 99900,
      bufferMinutes: 15,
      maxSessionsPerDay: 6,
      personalInviteCode: "ANANYA360",
      createdAt: isoOffsetDays(-120),
    },
    {
      id: "cns_vikram",
      userId: seniorUser.id,
      displayName: "Vikram Menon",
      isSenior: true,
      tier: "GOLD",
      tierScore: 93,
      averageRating: 4.95,
      reviewCount: 74,
      bio: "Senior Career Strategist & Advisor for complex multi-interest profiles, international admissions, and second-opinion escalations.",
      qualifications: "M.Sc Applied Psychology, Global Career Development Facilitator",
      experienceYears: 14,
      specialisations: ["Senior Escalations", "Global Universities", "Executive Transitions"],
      languages: ["English", "Hindi", "Malayalam"],
      onboardingStatus: "ACTIVE",
      kycStatus: "VERIFIED",
      panMasked: "BCVPM****9L",
      aadhaarMasked: "XXXX-XXXX-3109",
      bankAccountMask: "ICIC •••• 4490",
      ifscCode: "ICIC0000024",
      agreementVersion: "cns-agreement-2026-v1",
      agreementAcceptedAt: isoOffsetDays(-195),
      inductionPassed: true,
      sessionFeePaise: 149900,
      bufferMinutes: 15,
      maxSessionsPerDay: 4,
      personalInviteCode: "VIKRAMSR",
      createdAt: isoOffsetDays(-200),
    },
  ];

  const slots: CounsellorSlotRecord[] = [
    { id: "slt_01", counsellorId: "cns_ananya", startsAt: isoOffsetDays(-10, 11), endsAt: isoOffsetDays(-10, 12), status: "BOOKED" },
    { id: "slt_02", counsellorId: "cns_ananya", startsAt: isoOffsetDays(1, 10), endsAt: isoOffsetDays(1, 11), status: "AVAILABLE" },
    { id: "slt_03", counsellorId: "cns_ananya", startsAt: isoOffsetDays(1, 16), endsAt: isoOffsetDays(1, 17), status: "AVAILABLE" },
    { id: "slt_04", counsellorId: "cns_ananya", startsAt: isoOffsetDays(2, 11), endsAt: isoOffsetDays(2, 12), status: "AVAILABLE" },
    { id: "slt_05", counsellorId: "cns_vikram", startsAt: isoOffsetDays(2, 15), endsAt: isoOffsetDays(2, 16), status: "AVAILABLE" },
    { id: "slt_06", counsellorId: "cns_vikram", startsAt: isoOffsetDays(3, 11), endsAt: isoOffsetDays(3, 12), status: "AVAILABLE" },
  ];

  const bookings: BookingRecord[] = [
    {
      id: "bkg_aarav_01",
      counsellorId: "cns_ananya",
      slotId: "slt_01",
      profileId: childProfile.id,
      bookedByUserId: memberUser.id,
      sessionId: seededSession.id,
      startsAt: isoOffsetDays(-10, 11),
      endsAt: isoOffsetDays(-10, 12),
      status: "COMPLETED",
      meetingLink: "https://meet.disha360.in/dr-ananya-bkg01",
      rescheduleCount: 0,
      notes: seededReports[1].counsellorRemarks,
      rating: 5,
      reviewComment: "Clear, structured guidance that helped our entire family agree on Aarav's Class 11 subjects.",
      createdAt: isoOffsetDays(-12),
    },
  ];

  const escalations: EscalationRecord[] = [
    {
      id: "esc_01",
      bookingId: "bkg_aarav_01",
      profileId: childProfile.id,
      studentName: "Aarav Sharma",
      counsellorId: "cns_ananya",
      seniorCounsellorId: "cns_vikram",
      reason: "Dual interest in Robotics Engineering and Industrial Design",
      requestNote: "Requesting second opinion on B.Des vs B.Tech Robotics dual-track portfolios for Class 11–12.",
      seniorComments: "Recommend PCM + Design thinking portfolio; target NID/UCEED alongside JEE Paper 2.",
      splitPercentSenior: 35,
      status: "RESOLVED",
      createdAt: isoOffsetDays(-9),
      resolvedAt: isoOffsetDays(-8),
    },
  ];

  const invitations: StudentInvitationRecord[] = [
    {
      id: "inv_01",
      counsellorId: "cns_ananya",
      studentName: "Aarav Sharma",
      studentMobile: "9876543210",
      inviteCode: "INV-AN-8812",
      channel: "WHATSAPP",
      status: "COUNSELLED",
      registeredUserId: memberUser.id,
      createdAt: isoOffsetDays(-26),
      updatedAt: isoOffsetDays(-9),
    },
    {
      id: "inv_02",
      counsellorId: "cns_ananya",
      studentName: "Rohan Verma",
      studentMobile: "9845011223",
      inviteCode: "INV-AN-8819",
      channel: "LINK",
      status: "TEST_COMPLETED",
      createdAt: isoOffsetDays(-5),
      updatedAt: isoOffsetDays(-2),
    },
    {
      id: "inv_03",
      counsellorId: "cns_ananya",
      studentName: "Meera Nair",
      studentMobile: "9845099887",
      inviteCode: "INV-AN-8824",
      channel: "SMS",
      status: "REGISTERED",
      createdAt: isoOffsetDays(-3),
      updatedAt: isoOffsetDays(-1),
    },
    {
      id: "inv_04",
      counsellorId: "cns_ananya",
      studentName: "Kabir Patel",
      studentMobile: "9845044556",
      inviteCode: "INV-AN-8831",
      channel: "CSV",
      status: "SENT",
      createdAt: isoOffsetDays(-1),
      updatedAt: isoOffsetDays(-1),
    },
  ];

  const courses: CourseRecord[] = [
    {
      id: "crs_mem_stream",
      slug: "stream-selection-blueprint",
      title: "Class 10–12 Stream & Career Blueprint",
      category: "Career Clarity",
      audience: "MEMBERS_ONLY",
      description: "Interpret your Multiple Intelligence and RIASEC report to shortlist subjects, entrance exams, and colleges.",
      isMandatory: false,
      pricePaise: 0,
      passMarkPct: 70,
      published: true,
      modules: [
        {
          id: "mod_m1",
          ordinal: 1,
          title: "Reading Your Psychometric Profile",
          lessons: [
            { id: "les_m1_1", ordinal: 1, title: "Connecting MI Scores to Real Careers", contentType: "VIDEO", durationMin: 12, summary: "Walkthrough of your top 3 intelligences and career clusters." },
            { id: "les_m1_2", ordinal: 2, title: "Subject Combination Matrix (CBSE/ICSE/IB)", contentType: "PDF", durationMin: 8, summary: "Downloadable guide for PCM, PCB, Commerce, and Humanities paths." },
          ],
        },
        {
          id: "mod_m2",
          ordinal: 2,
          title: "90-Day Exploration Action Plan",
          lessons: [
            { id: "les_m2_1", ordinal: 1, title: "Building Mini-Projects & Portfolios", contentType: "TEXT", durationMin: 10, summary: "Hands-on weekend exploration checklist." },
            { id: "les_m2_2", ordinal: 2, title: "Readiness Check Quiz", contentType: "QUIZ", durationMin: 5, summary: "Short reflection check to unlock your certificate." },
          ],
        },
      ],
    },
    {
      id: "crs_cns_induction",
      slug: "disha360-counsellor-induction",
      title: "Disha360 Certified Counsellor Induction & Ethics",
      category: "Certification",
      audience: "COUNSELLORS_ONLY",
      description: "Mandatory onboarding certification covering psychometric interpretation, DPDP minor ethics, and structured debriefing.",
      isMandatory: true,
      pricePaise: 0,
      passMarkPct: 80,
      published: true,
      modules: [
        {
          id: "mod_c1",
          ordinal: 1,
          title: "Psychometric & VAK Interpretation Mastery",
          lessons: [
            { id: "les_c1_1", ordinal: 1, title: "Avoiding Score Labelling & Bias", contentType: "VIDEO", durationMin: 18, summary: "How to frame strengths & growth areas constructively." },
            { id: "les_c1_2", ordinal: 2, title: "DPDP 2023 & Minor Consent Protocol", contentType: "PDF", durationMin: 10, summary: "Compliance rules for handling student reports and recordings." },
            { id: "les_c1_3", ordinal: 3, title: "Certification Assessment", contentType: "QUIZ", durationMin: 10, summary: "Pass mark 80% required for active counsellor certification." },
          ],
        },
      ],
    },
    {
      id: "crs_both_study",
      slug: "high-retention-study-habits",
      title: "High-Retention Study Systems for VAK Learners",
      category: "Study Skills",
      audience: "BOTH",
      description: "Practical memory, note-taking, and exam-temperament techniques aligned with Visual, Auditory, and Kinesthetic profiles.",
      isMandatory: false,
      pricePaise: 49900,
      passMarkPct: 70,
      published: true,
      modules: [
        {
          id: "mod_b1",
          ordinal: 1,
          title: "Active Recall by Modality",
          lessons: [
            { id: "les_b1_1", ordinal: 1, title: "Mind-Maps, Feynman Voice Notes & Tactile Labs", contentType: "VIDEO", durationMin: 14, summary: "Matching study workflows to your VAK result." },
          ],
        },
      ],
    },
  ];

  const enrolments: CourseEnrolmentRecord[] = [
    {
      id: "enr_aarav_01",
      courseId: "crs_mem_stream",
      userId: memberUser.id,
      profileId: childProfile.id,
      completedLessons: ["les_m1_1"],
      status: "IN_PROGRESS",
      createdAt: isoOffsetDays(-8),
    },
    {
      id: "enr_ananya_cert",
      courseId: "crs_cns_induction",
      userId: counsellorUser.id,
      completedLessons: ["les_c1_1", "les_c1_2", "les_c1_3"],
      quizScorePct: 92,
      status: "COMPLETED",
      certificateCode: "D360-CERT-2026-0042",
      completedAt: isoOffsetDays(-110),
      createdAt: isoOffsetDays(-115),
    },
  ];

  const referralPartners: ReferralPartnerRecord[] = [
    {
      id: "prt_edubridge",
      userId: partnerUser.id,
      displayName: "Kiran Deshmukh (EduBridge)",
      partnerCode: "EDUBRIDGE15",
      organization: "EduBridge Coaching Network",
      kycStatus: "VERIFIED",
      commissionPct: 15,
      totalClicks: 342,
      totalSignups: 48,
      paidConversions: 27,
      createdAt: isoOffsetDays(-90),
    },
  ];

  const commissionRules: CommissionRuleRecord[] = [
    { id: "rul_global", scope: "GLOBAL", percent: 20, escalationSplit: 35, effectiveFrom: isoOffsetDays(-365), active: true, createdAt: isoOffsetDays(-365) },
    { id: "rul_gold", scope: "TIER", targetKey: "GOLD", percent: 25, escalationSplit: 35, effectiveFrom: isoOffsetDays(-180), active: true, createdAt: isoOffsetDays(-180) },
    { id: "rul_silver", scope: "TIER", targetKey: "SILVER", percent: 22, escalationSplit: 35, effectiveFrom: isoOffsetDays(-180), active: true, createdAt: isoOffsetDays(-180) },
    { id: "rul_partner", scope: "PARTNER", targetKey: "prt_edubridge", percent: 15, escalationSplit: 0, effectiveFrom: isoOffsetDays(-90), active: true, createdAt: isoOffsetDays(-90) },
  ];

  const wallets: WalletRecord[] = [
    { id: "wal_ananya", userId: counsellorUser.id, lienBalancePaise: 62475, mainBalancePaise: 185000, lifetimePaise: 422475, lastPayoutAt: isoOffsetDays(-20) },
    { id: "wal_vikram", userId: seniorUser.id, lienBalancePaise: 21866, mainBalancePaise: 245000, lifetimePaise: 689000, lastPayoutAt: isoOffsetDays(-18) },
    { id: "wal_kiran", userId: partnerUser.id, lienBalancePaise: 44985, mainBalancePaise: 135000, lifetimePaise: 314985, lastPayoutAt: isoOffsetDays(-25) },
  ];

  const walletLedger: WalletLedgerRecord[] = [
    {
      id: "led_01",
      walletId: "wal_ananya",
      userId: counsellorUser.id,
      bucket: "LIEN",
      entryType: "COMMISSION_CREDIT",
      orderId: seededOrder.id,
      studentReference: "Aarav S. (•••3210)",
      amountPaise: 62475,
      balanceBeforePaise: 0,
      balanceAfterPaise: 62475,
      status: "POSTED",
      eligibleReleaseAt: isoOffsetDays(-8),
      note: "25% Gold Tier commission on Order D360-2026-1001",
      createdAt: isoOffsetDays(-15),
    },
    {
      id: "led_02",
      walletId: "wal_ananya",
      userId: counsellorUser.id,
      bucket: "MAIN",
      entryType: "LIEN_RELEASE",
      studentReference: "Batch Settlement",
      amountPaise: 185000,
      balanceBeforePaise: 0,
      balanceAfterPaise: 185000,
      status: "POSTED",
      releasedAt: isoOffsetDays(-20),
      note: "Monthly automated lien-to-main settlement",
      createdAt: isoOffsetDays(-20),
    },
    {
      id: "led_03",
      walletId: "wal_kiran",
      userId: partnerUser.id,
      bucket: "LIEN",
      entryType: "COMMISSION_CREDIT",
      studentReference: "Lead #4412 (•••7741)",
      amountPaise: 44985,
      balanceBeforePaise: 0,
      balanceAfterPaise: 44985,
      status: "POSTED",
      eligibleReleaseAt: isoOffsetDays(-3),
      note: "15% Referral Partner commission",
      createdAt: isoOffsetDays(-10),
    },
  ];

  const payouts: PayoutRecord[] = [
    {
      id: "pay_01",
      walletId: "wal_ananya",
      userId: counsellorUser.id,
      amountPaise: 150000,
      tdsPaise: 15000,
      netPaise: 135000,
      status: "PROCESSED",
      providerRef: "sbx_pay_hist_901",
      destination: "HDFC •••• 7812 (ananya.rao@okhdfcbank)",
      requestedAt: isoOffsetDays(-22),
      processedAt: isoOffsetDays(-20),
    },
  ];

  const notifications: NotificationRecord[] = [
    {
      id: "ntf_01",
      userId: memberUser.id,
      channel: "IN_APP",
      title: "Report v2 Ready with Counsellor Remarks",
      body: "Dr. Ananya Rao added action plan & remarks to Aarav Sharma's Psychometric Report.",
      createdAt: isoOffsetDays(-9),
    },
    {
      id: "ntf_02",
      userId: counsellorUser.id,
      channel: "IN_APP",
      title: "Gold Tier Retained (Score 86/100)",
      body: "You qualify for 25% commission and priority listing this month.",
      createdAt: isoOffsetDays(-2),
    },
  ];

  const auditLogs: AuditLogRecord[] = [
    {
      id: "aud_01",
      actorUserId: adminUser.id,
      actorName: adminUser.fullName,
      action: "COUNSELLOR_KYC_APPROVED",
      entityType: "Counsellor",
      entityId: "cns_ananya",
      metadata: { tier: "GOLD" },
      createdAt: isoOffsetDays(-115),
    },
    {
      id: "aud_02",
      actorUserId: financeAdminUser.id,
      actorName: financeAdminUser.fullName,
      action: "SETTLEMENT_EXECUTED",
      entityType: "Settlement",
      entityId: "stl_last_month",
      metadata: { totalReleasedPaise: 185000 },
      createdAt: isoOffsetDays(-20),
    },
  ];

  return {
    users: [memberUser, counsellorUser, seniorUser, partnerUser, adminUser, financeAdminUser],
    profiles: [selfProfile, childProfile, youngChildProfile],
    guardianConsents: [
      {
        id: "gc_01",
        userId: memberUser.id,
        profileId: childProfile.id,
        guardianName: "Priya Sharma",
        guardianMobile: "9876543210",
        policyVersion: "dpdp-2026-v1",
        consentedAt: isoOffsetDays(-24),
      },
      {
        id: "gc_02",
        userId: memberUser.id,
        profileId: youngChildProfile.id,
        guardianName: "Priya Sharma",
        guardianMobile: "9876543210",
        policyVersion: "dpdp-2026-v1",
        consentedAt: isoOffsetDays(-20),
      },
    ],
    otpRequests: [],
    authSessions: [],
    tests,
    plans,
    coupons,
    orders: [seededOrder],
    sessions: [seededSession],
    reports: seededReports,
    counsellors,
    slots,
    bookings,
    escalations,
    invitations,
    courses,
    enrolments,
    referralPartners,
    commissionRules,
    wallets,
    walletLedger,
    payouts,
    notifications,
    supportTickets: [],
    auditLogs,
    settings: {
      settlementDayOfMonth: 5,
      refundWindowDays: 7,
      minimumPayoutPaise: 50000,
      autoApprovePayoutUnderPaise: 100000,
      tdsRatePercent: 10,
      maxProfilesPerAccount: 6,
      freeRescheduleHours: 24,
      slotHoldMinutes: 10,
      tierWeights: {
        rating: 30,
        students: 20,
        trainings: 20,
        punctuality: 15,
        conversion: 10,
        compliance: 5,
      },
      tierThresholds: { silver: 60, gold: 80 },
    },
  };
}

class DishaStore {
  public state: DishaStoreState;

  constructor() {
    this.state = this.load();
  }

  private load(): DishaStoreState {
    try {
      if (fs.existsSync(DATA_FILE)) {
        const raw = fs.readFileSync(DATA_FILE, "utf8");
        const parsed = JSON.parse(raw) as DishaStoreState;
        if (parsed && Array.isArray(parsed.users) && Array.isArray(parsed.tests)) {
          return parsed;
        }
      }
    } catch (err) {
      console.warn("[DishaStore] Failed to load persisted state, regenerating seed:", err);
    }
    const seeded = buildSeedState();
    this.persist(seeded);
    return seeded;
  }

  public persist(next: DishaStoreState = this.state) {
    try {
      fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
      const tmp = `${DATA_FILE}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(next, null, 2), "utf8");
      fs.renameSync(tmp, DATA_FILE);
    } catch (err) {
      console.warn("[DishaStore] Persist warning:", err);
    }
  }

  public resetToSeed() {
    this.state = buildSeedState();
    this.persist();
  }

  public newId(prefix: string): string {
    return `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
  }

  public logAudit(
    action: string,
    entityType: string,
    entityId: string,
    actorUserId?: string,
    metadata?: Record<string, unknown>,
  ) {
    const actor = actorUserId ? this.state.users.find((u) => u.id === actorUserId) : undefined;
    this.state.auditLogs.unshift({
      id: this.newId("aud"),
      actorUserId,
      actorName: actor?.fullName || actor?.mobile || "System",
      action,
      entityType,
      entityId,
      metadata,
      createdAt: new Date().toISOString(),
    });
    if (this.state.auditLogs.length > 500) this.state.auditLogs.length = 500;
  }

  public notify(userId: string, title: string, body: string, channel: NotificationRecord["channel"] = "IN_APP") {
    this.state.notifications.unshift({
      id: this.newId("ntf"),
      userId,
      channel,
      title,
      body,
      createdAt: new Date().toISOString(),
    });
  }
}

export const dishaStore = new DishaStore();
