import { dishaStore } from "../lib/store.js";
import { payoutProvider } from "../providers/integrations.js";
import type { CommissionRuleRecord, CounsellorTier, OrderRecord, WalletRecord } from "../domain.js";

function ensureWallet(userId: string): WalletRecord {
  let wallet = dishaStore.state.wallets.find((w) => w.userId === userId);
  if (!wallet) {
    wallet = {
      id: dishaStore.newId("wal"),
      userId,
      lienBalancePaise: 0,
      mainBalancePaise: 0,
      lifetimePaise: 0,
    };
    dishaStore.state.wallets.push(wallet);
  }
  return wallet;
}

/**
 * Resolves the commission rule active at a given order timestamp (changes affect future orders only).
 * Precedence: COUNSELLOR/PARTNER override -> TEST override -> TIER -> GLOBAL default.
 */
export function resolveCommissionRule(options: {
  asOfIso: string;
  counsellorId?: string;
  counsellorTier?: CounsellorTier;
  partnerId?: string;
  testId?: string;
}): CommissionRuleRecord {
  const asOf = new Date(options.asOfIso).getTime();
  const eligible = dishaStore.state.commissionRules
    .filter((r) => r.active && new Date(r.effectiveFrom).getTime() <= asOf)
    .sort((a, b) => new Date(b.effectiveFrom).getTime() - new Date(a.effectiveFrom).getTime());

  const byScope = (scope: CommissionRuleRecord["scope"], key?: string) =>
    eligible.find((r) => r.scope === scope && (!key || r.targetKey === key));

  if (options.partnerId) {
    const specific = byScope("PARTNER", options.partnerId);
    if (specific) return specific;
  }
  if (options.counsellorId) {
    const specific = byScope("COUNSELLOR", options.counsellorId);
    if (specific) return specific;
  }
  if (options.testId) {
    const specific = byScope("TEST", options.testId);
    if (specific) return specific;
  }
  if (options.counsellorTier) {
    const specific = byScope("TIER", options.counsellorTier);
    if (specific) return specific;
  }
  return (
    byScope("GLOBAL") || {
      id: "fallback_global",
      scope: "GLOBAL",
      percent: 20,
      escalationSplit: 35,
      effectiveFrom: options.asOfIso,
      active: true,
      createdAt: options.asOfIso,
    }
  );
}

export function creditCommissionForPaidOrder(order: OrderRecord) {
  if (order.totalPaise <= 0) return;

  const refundWindowDays = dishaStore.state.settings.refundWindowDays;
  const eligibleDate = new Date(order.paidAt || order.createdAt);
  eligibleDate.setDate(eligibleDate.getDate() + refundWindowDays);
  const eligibleReleaseAt = eligibleDate.toISOString();
  const baseCommissionablePaise = Math.max(0, order.subtotalPaise - order.discountPaise);
  const user = dishaStore.state.users.find((u) => u.id === order.userId);
  const studentRef = user
    ? `${user.fullName || "Member"} (•••${user.mobile.slice(-4)})`
    : `User ${order.userId.slice(-4)}`;

  if (order.attributedCounsellorId) {
    const counsellor = dishaStore.state.counsellors.find((c) => c.id === order.attributedCounsellorId);
    if (counsellor) {
      const rule = resolveCommissionRule({
        asOfIso: order.createdAt,
        counsellorId: counsellor.id,
        counsellorTier: counsellor.tier,
        testId: order.items[0]?.referenceId,
      });
      const amountPaise = Math.round((baseCommissionablePaise * rule.percent) / 100);
      if (amountPaise > 0) {
        const wallet = ensureWallet(counsellor.userId);
        const before = wallet.lienBalancePaise;
        wallet.lienBalancePaise += amountPaise;
        wallet.lifetimePaise += amountPaise;
        dishaStore.state.walletLedger.unshift({
          id: dishaStore.newId("led"),
          walletId: wallet.id,
          userId: counsellor.userId,
          bucket: "LIEN",
          entryType: "COMMISSION_CREDIT",
          orderId: order.id,
          studentReference: studentRef,
          amountPaise,
          balanceBeforePaise: before,
          balanceAfterPaise: wallet.lienBalancePaise,
          status: "POSTED",
          eligibleReleaseAt,
          note: `${rule.percent}% (${rule.scope}) commission on ${order.orderNumber}`,
          createdAt: new Date().toISOString(),
        });
        dishaStore.notify(
          counsellor.userId,
          "Commission Credited to Lien Wallet",
          `INR ${(amountPaise / 100).toFixed(2)} credited as pending commission for order ${order.orderNumber}.`,
        );
      }
    }
  } else if (order.referralPartnerId) {
    const partner = dishaStore.state.referralPartners.find((p) => p.id === order.referralPartnerId);
    if (partner) {
      const rule = resolveCommissionRule({
        asOfIso: order.createdAt,
        partnerId: partner.id,
      });
      const pct = rule.scope === "PARTNER" ? rule.percent : partner.commissionPct;
      const amountPaise = Math.round((baseCommissionablePaise * pct) / 100);
      if (amountPaise > 0) {
        const wallet = ensureWallet(partner.userId);
        const before = wallet.lienBalancePaise;
        wallet.lienBalancePaise += amountPaise;
        wallet.lifetimePaise += amountPaise;
        partner.paidConversions += 1;
        dishaStore.state.walletLedger.unshift({
          id: dishaStore.newId("led"),
          walletId: wallet.id,
          userId: partner.userId,
          bucket: "LIEN",
          entryType: "COMMISSION_CREDIT",
          orderId: order.id,
          studentReference: studentRef,
          amountPaise,
          balanceBeforePaise: before,
          balanceAfterPaise: wallet.lienBalancePaise,
          status: "POSTED",
          eligibleReleaseAt,
          note: `${pct}% Partner referral commission on ${order.orderNumber}`,
          createdAt: new Date().toISOString(),
        });
      }
    }
  }
}

export function reverseCommissionForOrder(orderId: string, reason: string, actorUserId?: string) {
  const credits = dishaStore.state.walletLedger.filter(
    (l) => l.orderId === orderId && l.entryType === "COMMISSION_CREDIT" && l.status === "POSTED",
  );
  for (const credit of credits) {
    const wallet = ensureWallet(credit.userId);
    credit.status = "REVERSED";
    if (!credit.releasedAt && wallet.lienBalancePaise >= credit.amountPaise) {
      const before = wallet.lienBalancePaise;
      wallet.lienBalancePaise -= credit.amountPaise;
      wallet.lifetimePaise = Math.max(0, wallet.lifetimePaise - credit.amountPaise);
      dishaStore.state.walletLedger.unshift({
        id: dishaStore.newId("led"),
        walletId: wallet.id,
        userId: credit.userId,
        bucket: "LIEN",
        entryType: "REVERSAL",
        orderId,
        studentReference: credit.studentReference,
        amountPaise: -credit.amountPaise,
        balanceBeforePaise: before,
        balanceAfterPaise: wallet.lienBalancePaise,
        status: "POSTED",
        note: `Commission reversed: ${reason}`,
        createdAt: new Date().toISOString(),
      });
    } else {
      const before = wallet.mainBalancePaise;
      wallet.mainBalancePaise = Math.max(0, wallet.mainBalancePaise - credit.amountPaise);
      dishaStore.state.walletLedger.unshift({
        id: dishaStore.newId("led"),
        walletId: wallet.id,
        userId: credit.userId,
        bucket: "MAIN",
        entryType: "REVERSAL",
        orderId,
        studentReference: credit.studentReference,
        amountPaise: -credit.amountPaise,
        balanceBeforePaise: before,
        balanceAfterPaise: wallet.mainBalancePaise,
        status: "POSTED",
        note: `Post-settlement reversal: ${reason}`,
        createdAt: new Date().toISOString(),
      });
    }
  }
  dishaStore.logAudit("ORDER_COMMISSION_REVERSED", "Order", orderId, actorUserId, { reason });
}

export function runLienToMainSettlement(actorUserId?: string, forceAll = false) {
  const now = Date.now();
  let totalReleasedPaise = 0;
  let releasedCount = 0;

  for (const wallet of dishaStore.state.wallets) {
    const eligibleEntries = dishaStore.state.walletLedger.filter(
      (l) =>
        l.walletId === wallet.id &&
        l.bucket === "LIEN" &&
        l.entryType === "COMMISSION_CREDIT" &&
        l.status === "POSTED" &&
        !l.releasedAt &&
        (forceAll || !l.eligibleReleaseAt || new Date(l.eligibleReleaseAt).getTime() <= now),
    );
    const amountToMove = eligibleEntries.reduce((sum, entry) => sum + entry.amountPaise, 0);
    if (amountToMove <= 0 || wallet.lienBalancePaise < amountToMove) continue;

    const lienBefore = wallet.lienBalancePaise;
    const mainBefore = wallet.mainBalancePaise;
    wallet.lienBalancePaise -= amountToMove;
    wallet.mainBalancePaise += amountToMove;

    const nowIso = new Date().toISOString();
    for (const entry of eligibleEntries) entry.releasedAt = nowIso;

    dishaStore.state.walletLedger.unshift({
      id: dishaStore.newId("led"),
      walletId: wallet.id,
      userId: wallet.userId,
      bucket: "LIEN",
      entryType: "LIEN_RELEASE",
      studentReference: "Scheduled Settlement",
      amountPaise: -amountToMove,
      balanceBeforePaise: lienBefore,
      balanceAfterPaise: wallet.lienBalancePaise,
      status: "POSTED",
      note: `Released ${eligibleEntries.length} commission item(s) to Main Wallet`,
      createdAt: nowIso,
    });

    dishaStore.state.walletLedger.unshift({
      id: dishaStore.newId("led"),
      walletId: wallet.id,
      userId: wallet.userId,
      bucket: "MAIN",
      entryType: "LIEN_RELEASE",
      studentReference: "Scheduled Settlement",
      amountPaise: amountToMove,
      balanceBeforePaise: mainBefore,
      balanceAfterPaise: wallet.mainBalancePaise,
      status: "POSTED",
      note: `Credited from Lien Wallet settlement`,
      createdAt: nowIso,
    });

    dishaStore.notify(
      wallet.userId,
      "Monthly Settlement Released",
      `INR ${(amountToMove / 100).toFixed(2)} moved from Lien to your Main withdrawable wallet.`,
    );

    totalReleasedPaise += amountToMove;
    releasedCount += eligibleEntries.length;
  }

  dishaStore.logAudit("SETTLEMENT_RUN", "WalletSettlement", dishaStore.newId("stl"), actorUserId, {
    totalReleasedPaise,
    releasedCount,
    forceAll,
  });
  dishaStore.persist();
  return { totalReleasedPaise, releasedCount };
}

export function requestWalletPayout(userId: string, amountPaise: number, destination: string) {
  const settings = dishaStore.state.settings;
  if (amountPaise < settings.minimumPayoutPaise) {
    throw new Error(`Minimum payout amount is INR ${(settings.minimumPayoutPaise / 100).toFixed(0)}`);
  }
  const wallet = ensureWallet(userId);
  if (wallet.mainBalancePaise < amountPaise) {
    throw new Error("Insufficient Main Wallet balance for this payout");
  }

  const tdsPaise = Math.round((amountPaise * settings.tdsRatePercent) / 100);
  const netPaise = amountPaise - tdsPaise;
  const before = wallet.mainBalancePaise;
  wallet.mainBalancePaise -= amountPaise;

  const payoutId = dishaStore.newId("pay");
  const autoApprove = amountPaise <= settings.autoApprovePayoutUnderPaise;
  let status: "REQUESTED" | "PROCESSED" = "REQUESTED";
  let providerRef: string | undefined;
  let processedAt: string | undefined;

  if (autoApprove) {
    const res = payoutProvider.executePayout(payoutId, destination, netPaise);
    status = "PROCESSED";
    providerRef = res.providerRef;
    processedAt = new Date().toISOString();
    wallet.lastPayoutAt = processedAt;
  }

  const payout = {
    id: payoutId,
    walletId: wallet.id,
    userId,
    amountPaise,
    tdsPaise,
    netPaise,
    status,
    providerRef,
    destination,
    requestedAt: new Date().toISOString(),
    processedAt,
  };
  dishaStore.state.payouts.unshift(payout);

  dishaStore.state.walletLedger.unshift({
    id: dishaStore.newId("led"),
    walletId: wallet.id,
    userId,
    bucket: "MAIN",
    entryType: "PAYOUT",
    studentReference: destination,
    amountPaise: -amountPaise,
    balanceBeforePaise: before,
    balanceAfterPaise: wallet.mainBalancePaise,
    status: "POSTED",
    note: `Payout ${payoutId} (TDS ${settings.tdsRatePercent}%: INR ${(tdsPaise / 100).toFixed(2)})`,
    createdAt: new Date().toISOString(),
  });

  dishaStore.persist();
  return payout;
}

export function processPayoutAction(payoutId: string, approve: boolean, actorUserId: string) {
  const payout = dishaStore.state.payouts.find((p) => p.id === payoutId);
  if (!payout) throw new Error("Payout request not found");
  if (payout.status !== "REQUESTED") throw new Error("Payout is already finalized");

  const wallet = ensureWallet(payout.userId);
  if (approve) {
    const res = payoutProvider.executePayout(payout.id, payout.destination, payout.netPaise);
    payout.status = "PROCESSED";
    payout.providerRef = res.providerRef;
    payout.processedAt = new Date().toISOString();
    wallet.lastPayoutAt = payout.processedAt;
    dishaStore.notify(
      payout.userId,
      "Payout Processed",
      `Net INR ${(payout.netPaise / 100).toFixed(2)} sent to ${payout.destination}. Ref: ${res.providerRef}`,
    );
  } else {
    payout.status = "REVERSED";
    payout.processedAt = new Date().toISOString();
    const before = wallet.mainBalancePaise;
    wallet.mainBalancePaise += payout.amountPaise;
    dishaStore.state.walletLedger.unshift({
      id: dishaStore.newId("led"),
      walletId: wallet.id,
      userId: payout.userId,
      bucket: "MAIN",
      entryType: "REVERSAL",
      studentReference: payout.destination,
      amountPaise: payout.amountPaise,
      balanceBeforePaise: before,
      balanceAfterPaise: wallet.mainBalancePaise,
      status: "POSTED",
      note: `Payout ${payout.id} declined/reversed to Main Wallet`,
      createdAt: new Date().toISOString(),
    });
  }

  dishaStore.logAudit(approve ? "PAYOUT_APPROVED" : "PAYOUT_REVERSED", "Payout", payout.id, actorUserId);
  dishaStore.persist();
  return payout;
}

export function adjustWalletBalance(
  userId: string,
  bucket: "LIEN" | "MAIN",
  deltaPaise: number,
  reason: string,
  actorUserId: string,
) {
  const wallet = ensureWallet(userId);
  const before = bucket === "LIEN" ? wallet.lienBalancePaise : wallet.mainBalancePaise;
  const after = Math.max(0, before + deltaPaise);
  if (bucket === "LIEN") wallet.lienBalancePaise = after;
  else wallet.mainBalancePaise = after;
  if (deltaPaise > 0) wallet.lifetimePaise += deltaPaise;

  const entry = {
    id: dishaStore.newId("led"),
    walletId: wallet.id,
    userId,
    bucket,
    entryType: "ADJUSTMENT" as const,
    studentReference: "Admin Adjustment",
    amountPaise: after - before,
    balanceBeforePaise: before,
    balanceAfterPaise: after,
    status: "POSTED" as const,
    note: reason,
    createdAt: new Date().toISOString(),
  };
  dishaStore.state.walletLedger.unshift(entry);
  dishaStore.logAudit("WALLET_ADJUSTED", "Wallet", wallet.id, actorUserId, { bucket, deltaPaise, reason });
  dishaStore.persist();
  return { wallet, entry };
}
