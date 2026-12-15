import express from "express";
import { z } from "zod";
import { requireAuth, requireRoles, type AuthenticatedRequest } from "../lib/auth.js";
import { dishaStore } from "../lib/store.js";
import { requestWalletPayout } from "../services/walletService.js";

const router = express.Router();
router.use(requireAuth, requireRoles("REFERRAL_PARTNER", "ADMIN"));

router.get("/dashboard", (req: AuthenticatedRequest, res) => {
  const partner =
    dishaStore.state.referralPartners.find((p) => p.userId === req.auth!.sub) ||
    dishaStore.state.referralPartners[0];
  if (!partner) return res.status(404).json({ error: { code: "NOT_FOUND", message: "Partner account not found" } });

  const wallet = dishaStore.state.wallets.find((w) => w.userId === partner.userId) || {
    id: "none",
    userId: partner.userId,
    lienBalancePaise: 0,
    mainBalancePaise: 0,
    lifetimePaise: 0,
  };
  const ledger = dishaStore.state.walletLedger.filter((l) => l.userId === partner.userId);
  const payouts = dishaStore.state.payouts.filter((p) => p.userId === partner.userId);
  const orders = dishaStore.state.orders
    .filter((o) => o.referralPartnerId === partner.id)
    .map((o) => ({
      id: o.id,
      orderNumber: o.orderNumber,
      totalPaise: o.totalPaise,
      status: o.status,
      createdAt: o.createdAt,
    }));

  const conversionRate =
    partner.totalSignups > 0 ? Number(((partner.paidConversions / partner.totalSignups) * 100).toFixed(1)) : 0;

  res.json({
    partner,
    conversionRate,
    slabNextTarget: 50,
    slabBonusPct: 18,
    wallet,
    ledger,
    payouts,
    orders,
  });
});

router.post("/payouts", (req: AuthenticatedRequest, res) => {
  const partner =
    dishaStore.state.referralPartners.find((p) => p.userId === req.auth!.sub) ||
    dishaStore.state.referralPartners[0];
  if (!partner) return res.status(404).json({ error: { code: "NOT_FOUND", message: "Partner not found" } });
  const { amountPaise } = z.object({ amountPaise: z.number().int().positive() }).parse(req.body);
  try {
    const payout = requestWalletPayout(partner.userId, amountPaise, `${partner.organization} Verified Bank`);
    res.status(201).json({ payout });
  } catch (err) {
    res.status(422).json({ error: { code: "PAYOUT_ERROR", message: err instanceof Error ? err.message : "Payout failed" } });
  }
});

export default router;
