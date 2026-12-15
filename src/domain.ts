export const BRAND = {
  name: "Disha360",
  tagline: "Discover. Decide. Direct.",
} as const;

export const VERSIONS = {
  assessment: "k360-2023-v1",
  questions: "mi80-2023-v1",
  scoring: "excel-parity-2023-v1",
  report: "disha360-report-2026-v1",
} as const;

export type Role =
  | "MEMBER"
  | "COUNSELLOR"
  | "SENIOR_COUNSELLOR"
  | "REFERRAL_PARTNER"
  | "ADMIN"
  | "FINANCE_ADMIN"
  | "CONTENT_ADMIN"
  | "SUPPORT_ADMIN";

export type RelationshipType = "SELF" | "CHILD" | "SPOUSE" | "PARENT" | "OTHER";
export type AgeBand = "AGE_8_12" | "AGE_13_17" | "AGE_18_PLUS";
export type CounsellorTier = "BRONZE" | "SILVER" | "GOLD";

export type StudentDetails = {
  fullName: string;
  dateOfBirth: string;
  educationLevel: string;
  institution?: string;
  profession: string;
  gender: "Male" | "Female" | "Non-binary" | "Prefer not to say" | "Other";
  city: string;
  country: string;
  email: string;
  contactNumber: string;
  consentConfirmed: boolean;
};

export type IntelligenceKey =
  | "logical"
  | "musical"
  | "naturalist"
  | "verbal"
  | "interpersonal"
  | "kinesthetic"
  | "visual"
  | "intrapersonal";

export type Score = { key: string; label: string; raw: number; percent: number; rank: number };
export type RatedScore = { key: string; label: string; score: number; classification?: string };
export type CareerScore = { category: string; career: string; score: number; rank: number };

export type AssessmentResult = {
  multipleIntelligences: Score[];
  mackenzieDomains: RatedScore[];
  riasec: RatedScore[];
  careerRecommendations: CareerScore[];
  versions: typeof VERSIONS;
};

export type LearningStyleKey = "visual" | "auditory" | "kinesthetic";
export type LearningStyleScore = {
  key: LearningStyleKey;
  label: string;
  count: number;
  percent: number;
  rank: number;
};
export type LearningStyleResult = {
  scores: LearningStyleScore[];
  dominant: LearningStyleKey[];
};

export type CounsellorRemarksSnapshot = {
  counsellorName: string;
  summary: string;
  actionPlan: string;
  remarks: string;
  submittedAt: string;
};

export interface UserRecord {
  id: string;
  mobile: string;
  email?: string;
  fullName?: string;
  roles: Role[];
  activeRole: Role;
  status: "ACTIVE" | "SUSPENDED" | "DELETED";
  profileCompleted: boolean;
  twoFactorEnabled: boolean;
  referralCodeUsed?: string;
  attributedCounsellorId?: string;
  createdAt: string;
}

export interface UserProfileRecord {
  id: string;
  userId: string;
  fullName: string;
  relationship: RelationshipType;
  dateOfBirth: string;
  ageBand: AgeBand;
  gender: StudentDetails["gender"];
  educationLevel: string;
  institution?: string;
  profession: string;
  stream?: string;
  preferredLanguage: string;
  careerInterests?: string;
  goals?: string;
  city: string;
  country: string;
  isMinor: boolean;
  active: boolean;
  createdAt: string;
}

export interface GuardianConsentRecord {
  id: string;
  userId: string;
  profileId: string;
  guardianName: string;
  guardianMobile: string;
  policyVersion: string;
  ipAddress?: string;
  consentedAt: string;
}

export interface OtpRequestRecord {
  id: string;
  mobile: string;
  otpCode: string; // stored hashed/masked in prod; kept in sandbox for dev verification
  purpose: "LOGIN" | "ADMIN_2FA";
  attempts: number;
  resendCount: number;
  expiresAt: string;
  verifiedAt?: string;
  createdAt: string;
}

export interface AuthSessionRecord {
  id: string;
  userId: string;
  refreshToken: string;
  deviceLabel: string;
  ipAddress?: string;
  revokedAt?: string;
  expiresAt: string;
  createdAt: string;
}

export interface TestCatalogItem {
  id: string;
  slug: string;
  version: string;
  title: string;
  category: "PSYCHOMETRIC" | "LEARNING_STYLE" | "APTITUDE" | "EQ";
  description: string;
  benefits: string[];
  whoItIsFor: string;
  ageBands: AgeBand[];
  durationMinutes: number;
  questionCount: number;
  pricePaise: number;
  retakeDays: number;
  scoringStrategy: string;
  active: boolean;
}

export interface PlanRecord {
  id: string;
  slug: string;
  name: string;
  planType: "SINGLE_TEST" | "BUNDLE" | "FAMILY_PLAN" | "TEST_COUNSELLING";
  description: string;
  pricePaise: number;
  maxProfiles: number;
  includesCounselling: boolean;
  testSlugs: string[];
  active: boolean;
}

export interface OrderItemRecord {
  id: string;
  itemType: "TEST" | "PLAN" | "COUNSELLING" | "COURSE";
  referenceId: string;
  title: string;
  pricePaise: number;
  profileId?: string;
  consumedAt?: string;
  testSlugs?: string[];
}

export interface OrderRecord {
  id: string;
  orderNumber: string;
  userId: string;
  profileId?: string;
  status: "CREATED" | "PAID" | "FAILED" | "REFUNDED";
  subtotalPaise: number;
  discountPaise: number;
  taxPaise: number;
  totalPaise: number;
  couponCode?: string;
  attributedCounsellorId?: string;
  referralPartnerId?: string;
  paymentProvider: "SANDBOX" | "RAZORPAY" | "CASHFREE";
  paymentStatus: "PENDING" | "CAPTURED" | "FAILED" | "REFUNDED";
  providerRef?: string;
  invoiceNumber?: string;
  items: OrderItemRecord[];
  createdAt: string;
  paidAt?: string;
}

export interface CouponRecord {
  id: string;
  code: string;
  discountType: "PERCENT" | "FLAT" | "FREE_TEST";
  value: number;
  maxDiscountPaise?: number;
  minCartPaise: number;
  firstOrderOnly: boolean;
  stackable: boolean;
  usageLimit?: number;
  perUserLimit: number;
  usedCount: number;
  validFrom: string;
  validTo: string;
  counsellorId?: string;
  referralPartnerId?: string;
  active: boolean;
}

export interface SessionRecord {
  id: string;
  token: string;
  userId?: string;
  profileId?: string;
  orderItemId?: string;
  testSlug: string;
  student: StudentDetails;
  answers: Record<string, number>;
  learningStyleAnswers: Record<string, number>;
  status: "IN_PROGRESS" | "PSYCHOMETRIC_COMPLETE" | "SUBMITTED";
  result?: AssessmentResult;
  learningStyleResult?: LearningStyleResult;
  tabSwitchCount: number;
  timerEndsAt?: string;
  idempotencyKey?: string;
  learningStyleIdempotencyKey?: string;
  createdAt: string;
  submittedAt?: string;
}

export interface ReportRecord {
  id: string;
  token: string;
  sessionId: string;
  userId?: string;
  profileId?: string;
  kind: "PSYCHOMETRIC" | "LEARNING_STYLE";
  versionNumber: number;
  includesRemarks: boolean;
  counsellorRemarks?: CounsellorRemarksSnapshot;
  shareToken?: string;
  shareEnabled: boolean;
  status: "GENERATING" | "READY" | "FAILED";
  templateVersion: string;
  path?: string;
  error?: string;
  createdAt: string;
}

export interface CounsellorRecord {
  id: string;
  userId: string;
  displayName: string;
  isSenior: boolean;
  tier: CounsellorTier;
  tierScore: number;
  averageRating: number;
  reviewCount: number;
  bio: string;
  qualifications: string;
  experienceYears: number;
  specialisations: string[];
  languages: string[];
  onboardingStatus: "PENDING" | "IN_REVIEW" | "ACTIVE" | "SUSPENDED";
  kycStatus: "PENDING" | "VERIFIED" | "REJECTED";
  panMasked?: string;
  aadhaarMasked?: string;
  bankAccountMask?: string;
  ifscCode?: string;
  upiId?: string;
  agreementVersion?: string;
  agreementAcceptedAt?: string;
  inductionPassed: boolean;
  sessionFeePaise: number;
  bufferMinutes: number;
  maxSessionsPerDay: number;
  personalInviteCode: string;
  createdAt: string;
}

export interface CounsellorSlotRecord {
  id: string;
  counsellorId: string;
  startsAt: string;
  endsAt: string;
  status: "AVAILABLE" | "HELD" | "BOOKED" | "BLOCKED";
  heldUntil?: string;
  heldByUserId?: string;
}

export interface BookingRecord {
  id: string;
  counsellorId: string;
  slotId: string;
  profileId: string;
  bookedByUserId: string;
  sessionId?: string;
  startsAt: string;
  endsAt: string;
  status: "CONFIRMED" | "COMPLETED" | "CANCELLED" | "NO_SHOW";
  meetingLink: string;
  rescheduleCount: number;
  notes?: CounsellorRemarksSnapshot;
  rating?: number;
  reviewComment?: string;
  reviewFlagged?: boolean;
  createdAt: string;
}

export interface EscalationRecord {
  id: string;
  bookingId: string;
  profileId: string;
  studentName: string;
  counsellorId: string;
  seniorCounsellorId: string;
  reason: string;
  requestNote: string;
  seniorComments?: string;
  splitPercentSenior: number;
  status: "PENDING" | "ACCEPTED" | "DECLINED" | "RESOLVED";
  createdAt: string;
  resolvedAt?: string;
}

export interface StudentInvitationRecord {
  id: string;
  counsellorId: string;
  studentName: string;
  studentMobile: string;
  inviteCode: string;
  channel: "LINK" | "WHATSAPP" | "SMS" | "CSV";
  status: "SENT" | "OPENED" | "REGISTERED" | "PAID" | "TEST_COMPLETED" | "COUNSELLED";
  registeredUserId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CourseRecord {
  id: string;
  slug: string;
  title: string;
  category: string;
  audience: "MEMBERS_ONLY" | "COUNSELLORS_ONLY" | "BOTH";
  description: string;
  isMandatory: boolean;
  pricePaise: number;
  passMarkPct: number;
  published: boolean;
  modules: {
    id: string;
    ordinal: number;
    title: string;
    lessons: {
      id: string;
      ordinal: number;
      title: string;
      contentType: "VIDEO" | "PDF" | "QUIZ" | "TEXT";
      durationMin: number;
      summary: string;
    }[];
  }[];
}

export interface CourseEnrolmentRecord {
  id: string;
  courseId: string;
  userId: string;
  profileId?: string;
  completedLessons: string[];
  quizScorePct?: number;
  status: "IN_PROGRESS" | "COMPLETED";
  certificateCode?: string;
  completedAt?: string;
  createdAt: string;
}

export interface ReferralPartnerRecord {
  id: string;
  userId: string;
  displayName: string;
  partnerCode: string;
  organization: string;
  kycStatus: "PENDING" | "VERIFIED";
  commissionPct: number;
  totalClicks: number;
  totalSignups: number;
  paidConversions: number;
  createdAt: string;
}

export interface CommissionRuleRecord {
  id: string;
  scope: "GLOBAL" | "TIER" | "TEST" | "COUNSELLOR" | "PARTNER";
  targetKey?: string;
  percent: number;
  escalationSplit: number;
  effectiveFrom: string;
  active: boolean;
  createdAt: string;
}

export interface WalletRecord {
  id: string;
  userId: string;
  lienBalancePaise: number;
  mainBalancePaise: number;
  lifetimePaise: number;
  lastPayoutAt?: string;
}

export interface WalletLedgerRecord {
  id: string;
  walletId: string;
  userId: string;
  bucket: "LIEN" | "MAIN";
  entryType: "COMMISSION_CREDIT" | "LIEN_RELEASE" | "PAYOUT" | "REVERSAL" | "ADJUSTMENT";
  orderId?: string;
  studentReference?: string;
  amountPaise: number;
  balanceBeforePaise: number;
  balanceAfterPaise: number;
  status: "POSTED" | "REVERSED";
  eligibleReleaseAt?: string;
  releasedAt?: string;
  note?: string;
  createdAt: string;
}

export interface PayoutRecord {
  id: string;
  walletId: string;
  userId: string;
  amountPaise: number;
  tdsPaise: number;
  netPaise: number;
  status: "REQUESTED" | "INITIATED" | "PROCESSED" | "FAILED" | "REVERSED";
  providerRef?: string;
  destination: string;
  requestedAt: string;
  processedAt?: string;
}

export interface NotificationRecord {
  id: string;
  userId: string;
  channel: "IN_APP" | "SMS" | "EMAIL" | "WHATSAPP";
  title: string;
  body: string;
  readAt?: string;
  createdAt: string;
}

export interface SupportTicketRecord {
  id: string;
  userId: string;
  subject: string;
  message: string;
  status: "OPEN" | "IN_PROGRESS" | "RESOLVED";
  createdAt: string;
}

export interface AuditLogRecord {
  id: string;
  actorUserId?: string;
  actorName?: string;
  action: string;
  entityType: string;
  entityId: string;
  metadata?: Record<string, unknown>;
  createdAt: string;
}

export interface PlatformSettingsRecord {
  settlementDayOfMonth: number;
  refundWindowDays: number;
  minimumPayoutPaise: number;
  autoApprovePayoutUnderPaise: number;
  tdsRatePercent: number;
  maxProfilesPerAccount: number;
  freeRescheduleHours: number;
  slotHoldMinutes: number;
  tierWeights: {
    rating: number;
    students: number;
    trainings: number;
    punctuality: number;
    conversion: number;
    compliance: number;
  };
  tierThresholds: {
    silver: number;
    gold: number;
  };
}
