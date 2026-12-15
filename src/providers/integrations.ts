import crypto from "node:crypto";

export interface GatewayOrderResult {
  provider: "SANDBOX" | "RAZORPAY" | "CASHFREE";
  providerOrderId: string;
  checkoutMode: "SANDBOX_SIMULATION" | "HOSTED_CHECKOUT";
  notice: string;
}

export interface GatewayPayoutResult {
  providerRef: string;
  status: "PROCESSED" | "INITIATED";
  notice: string;
}

export const paymentProvider = {
  /**
   * Payment gateway adapter (deferred live credentials).
   * Swap this implementation for Razorpay / Cashfree Orders API when merchant keys are configured.
   */
  createGatewayOrder(orderId: string, amountPaise: number): GatewayOrderResult {
    return {
      provider: "SANDBOX",
      providerOrderId: `sbx_ord_${orderId.slice(0, 8)}_${Date.now().toString(36)}`,
      checkoutMode: "SANDBOX_SIMULATION",
      notice: `Sandbox checkout active for INR ${(amountPaise / 100).toFixed(2)}. Live Razorpay/Cashfree keys can be plugged in via env when ready.`,
    };
  },

  verifyWebhookSignature(_payload: unknown, _signature?: string): boolean {
    return true;
  },
};

export const payoutProvider = {
  executePayout(payoutId: string, destination: string, netPaise: number): GatewayPayoutResult {
    return {
      providerRef: `sbx_pay_${payoutId.slice(0, 8)}_${crypto.randomBytes(3).toString("hex")}`,
      status: "PROCESSED",
      notice: `Sandbox payout of INR ${(netPaise / 100).toFixed(2)} dispatched to ${destination}.`,
    };
  },
};

export const meetingProvider = {
  createMeetingLink(bookingId: string, counsellorName: string): string {
    const slug = `${counsellorName.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 14)}-${bookingId.slice(0, 6)}`;
    return `https://meet.disha360.in/${slug}`;
  },
};

export const notificationProvider = {
  sendOtp(mobile: string, otp: string, purpose: "LOGIN" | "ADMIN_2FA") {
    console.info(`[Disha360 Notification Sandbox] OTP (${purpose}) for ${mobile}: ${otp}`);
  },
  sendTransactional(channel: "SMS" | "EMAIL" | "WHATSAPP", recipient: string, title: string) {
    console.info(`[Disha360 ${channel} Sandbox] -> ${recipient}: ${title}`);
  },
};
