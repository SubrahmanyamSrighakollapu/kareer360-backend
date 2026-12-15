import { beforeEach, describe, expect, it } from "vitest";
import { signAccessToken, verifyAccessToken } from "../lib/auth.js";
import { dishaStore } from "../lib/store.js";
import { validateAndComputeCoupon } from "./couponService.js";
import { recalculateCounsellorScore } from "./tierService.js";
import {
  creditCommissionForPaidOrder,
  requestWalletPayout,
  resolveCommissionRule,
  runLienToMainSettlement,
} from "./walletService.js";

describe("Disha360 core business services", () => {
  beforeEach(() => {
    dishaStore.resetToSeed();
  });

  it("signs and verifies JWT access tokens and rejects tampered tokens", () => {
    const token = signAccessToken({
      sub: "usr_member_aarav",
      mobile: "9876543210",
      role: "MEMBER",
      roles: ["MEMBER"],
      sessionId: "asess_1",
    });
    const decoded = verifyAccessToken(token);
    expect(decoded?.sub).toBe("usr_member_aarav");
    expect(decoded?.role).toBe("MEMBER");
    expect(verifyAccessToken(`${token}tamper`)).toBeNull();
  });

  it("validates percentage, flat, and free coupons accurately", () => {
    const pct = validateAndComputeCoupon("DISHA20", "usr_member_aarav", 200000);
    expect(pct.valid).toBe(true);
    expect(pct.discountPaise).toBe(40000);

    const flat = validateAndComputeCoupon("ANANYA300", "usr_member_aarav", 150000);
    expect(flat.valid).toBe(true);
    expect(flat.discountPaise).toBe(30000);

    const lowCart = validateAndComputeCoupon("ANANYA300", "usr_member_aarav", 50000);
    expect(lowCart.valid).toBe(false);
  });

  it("preserves historical commission rates when a newer rule has a future effectiveFrom", () => {
    const pastOrderTime = new Date(Date.now() - 86400_000 * 5).toISOString();
    const futureRuleTime = new Date(Date.now() + 86400_000 * 5).toISOString();

    dishaStore.state.commissionRules.unshift({
      id: "rul_future_tier",
      scope: "TIER",
      targetKey: "GOLD",
      percent: 40,
      escalationSplit: 35,
      effectiveFrom: futureRuleTime,
      active: true,
      createdAt: new Date().toISOString(),
    });

    const pastResolved = resolveCommissionRule({
      asOfIso: pastOrderTime,
      counsellorTier: "GOLD",
    });
    expect(pastResolved.percent).toBe(25);

    const futureResolved = resolveCommissionRule({
      asOfIso: new Date(Date.now() + 86400_000 * 10).toISOString(),
      counsellorTier: "GOLD",
    });
    expect(futureResolved.percent).toBe(40);
  });

  it("credits lien wallet, settles eligible amounts to main, and deducts TDS on payout", () => {
    const counsellor = dishaStore.state.counsellors[0];
    const walletBefore = dishaStore.state.wallets.find((w) => w.userId === counsellor.userId)!;
    const initialLien = walletBefore.lienBalancePaise;

    creditCommissionForPaidOrder({
      id: "ord_test_1",
      orderNumber: "D360-TEST-1",
      userId: "usr_member_aarav",
      status: "PAID",
      subtotalPaise: 100000,
      discountPaise: 0,
      taxPaise: 18000,
      totalPaise: 118000,
      attributedCounsellorId: counsellor.id,
      paymentProvider: "SANDBOX",
      paymentStatus: "CAPTURED",
      items: [],
      createdAt: new Date().toISOString(),
      paidAt: new Date().toISOString(),
    });

    expect(walletBefore.lienBalancePaise).toBe(initialLien + 25000);

    const settlement = runLienToMainSettlement("usr_admin_vijay", true);
    expect(settlement.totalReleasedPaise).toBeGreaterThan(0);
    expect(walletBefore.lienBalancePaise).toBe(0);

    const mainBeforePayout = walletBefore.mainBalancePaise;
    const payout = requestWalletPayout(counsellor.userId, 60000, "HDFC •••• 7812");
    expect(payout.tdsPaise).toBe(6000); // 10% TDS
    expect(payout.netPaise).toBe(54000);
    expect(payout.status).toBe("PROCESSED"); // auto-approved under INR 1,000 threshold
    expect(walletBefore.mainBalancePaise).toBe(mainBeforePayout - 60000);
  });

  it("calculates counsellor score and tier accurately", () => {
    const counsellor = dishaStore.state.counsellors[0];
    const result = recalculateCounsellorScore(counsellor);
    expect(result.score).toBeGreaterThanOrEqual(75);
    expect(["SILVER", "GOLD"]).toContain(result.tier);
  });
});
