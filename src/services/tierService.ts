import { dishaStore } from "../lib/store.js";
import type { CounsellorRecord, CounsellorTier } from "../domain.js";

export function recalculateCounsellorScore(counsellor: CounsellorRecord): {
  score: number;
  tier: CounsellorTier;
  breakdown: Record<string, number>;
} {
  const weights = dishaStore.state.settings.tierWeights;
  const thresholds = dishaStore.state.settings.tierThresholds;

  const completedBookings = dishaStore.state.bookings.filter(
    (b) => b.counsellorId === counsellor.id && b.status === "COMPLETED",
  ).length;
  const totalBookings = dishaStore.state.bookings.filter((b) => b.counsellorId === counsellor.id).length;
  const noShows = dishaStore.state.bookings.filter(
    (b) => b.counsellorId === counsellor.id && b.status === "NO_SHOW",
  ).length;

  const completedTrainings = dishaStore.state.enrolments.filter(
    (e) => e.userId === counsellor.userId && e.status === "COMPLETED",
  ).length;
  const invites = dishaStore.state.invitations.filter((i) => i.counsellorId === counsellor.id);
  const convertedInvites = invites.filter((i) => ["PAID", "TEST_COMPLETED", "COUNSELLED"].includes(i.status)).length;

  const ratingNorm = counsellor.reviewCount >= 3 ? (counsellor.averageRating / 5) * 100 : 75;
  const volumeNorm = Math.min(100, (completedBookings + (counsellor.reviewCount || 0)) * 4);
  const trainingNorm = Math.min(100, completedTrainings * 50 + (counsellor.inductionPassed ? 40 : 0));
  const punctualityNorm = totalBookings > 0 ? Math.max(0, 100 - (noShows / totalBookings) * 100) : 95;
  const conversionNorm = invites.length > 0 ? Math.min(100, (convertedInvites / invites.length) * 140) : 70;
  const complianceNorm = counsellor.kycStatus === "VERIFIED" ? 100 : 40;

  const totalWeight =
    weights.rating + weights.students + weights.trainings + weights.punctuality + weights.conversion + weights.compliance || 100;

  const score = Number(
    (
      (ratingNorm * weights.rating +
        volumeNorm * weights.students +
        trainingNorm * weights.trainings +
        punctualityNorm * weights.punctuality +
        conversionNorm * weights.conversion +
        complianceNorm * weights.compliance) /
      totalWeight
    ).toFixed(1),
  );

  let tier: CounsellorTier = "BRONZE";
  if (score >= thresholds.gold) tier = "GOLD";
  else if (score >= thresholds.silver) tier = "SILVER";

  return {
    score,
    tier,
    breakdown: {
      rating: Math.round(ratingNorm),
      students: Math.round(volumeNorm),
      trainings: Math.round(trainingNorm),
      punctuality: Math.round(punctualityNorm),
      conversion: Math.round(conversionNorm),
      compliance: Math.round(complianceNorm),
    },
  };
}
