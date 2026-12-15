import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { dishaStore } from "./lib/store.js";
import { createApp } from "./server.js";

let server: http.Server;
let baseUrl = "";

async function request(path: string, init: RequestInit = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init.headers || {}) },
  });
  const body = await res.json().catch(() => ({}));
  return { status: res.status, body };
}

describe("Disha360 HTTP API end-to-end flows", () => {
  beforeAll(async () => {
    const app = createApp();
    server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, "127.0.0.1", () => resolve(s));
    });
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  beforeEach(() => {
    dishaStore.resetToSeed();
  });

  it("serves Disha360 health metadata", async () => {
    const res = await request("/health");
    expect(res.status).toBe(200);
    expect(res.body.brand).toBe("Disha360");
  });

  it("enforces OTP + Admin 2FA and allows Member, Counsellor, Partner, and Admin dashboards", async () => {
    // 1. OTP request & verify for Member
    const otpReq = await request("/api/auth/otp/request", {
      method: "POST",
      body: JSON.stringify({ mobile: "9876543210" }),
    });
    expect(otpReq.status).toBe(200);
    expect(otpReq.body.devOtpPreview).toHaveLength(6);

    const otpVerify = await request("/api/auth/otp/verify", {
      method: "POST",
      body: JSON.stringify({ mobile: "9876543210", otp: otpReq.body.devOtpPreview }),
    });
    expect(otpVerify.status).toBe(200);
    const memberToken = otpVerify.body.accessToken as string;
    expect(memberToken).toBeTruthy();

    // 2. Member dashboard & sandbox checkout with coupon
    const memDash = await request("/api/member/dashboard", {
      headers: { Authorization: `Bearer ${memberToken}` },
    });
    expect(memDash.status).toBe(200);
    expect(memDash.body.profiles.length).toBeGreaterThanOrEqual(2);

    const checkout = await request("/api/member/checkout", {
      method: "POST",
      headers: { Authorization: `Bearer ${memberToken}` },
      body: JSON.stringify({
        profileId: memDash.body.profiles[1].id,
        itemType: "TEST",
        referenceId: "tst_psych_360",
        couponCode: "DISHA20",
        simulateSuccess: true,
      }),
    });
    expect(checkout.status).toBe(201);
    expect(checkout.body.order.status).toBe("PAID");

    // 3. Member cannot access Admin endpoints (RBAC check)
    const forbidden = await request("/api/admin/dashboard", {
      headers: { Authorization: `Bearer ${memberToken}` },
    });
    expect(forbidden.status).toBe(403);

    // 4. Admin login requires 2FA
    const adminOtp = await request("/api/auth/otp/request", {
      method: "POST",
      body: JSON.stringify({ mobile: "9900001111" }),
    });
    const adminStep1 = await request("/api/auth/otp/verify", {
      method: "POST",
      body: JSON.stringify({ mobile: "9900001111", otp: adminOtp.body.devOtpPreview }),
    });
    expect(adminStep1.body.requiresSecondFactor).toBe(true);

    const adminStep2 = await request("/api/auth/otp/verify", {
      method: "POST",
      body: JSON.stringify({
        mobile: "9900001111",
        otp: adminOtp.body.devOtpPreview,
        secondFactorOtp: "654321",
      }),
    });
    expect(adminStep2.status).toBe(200);

    const adminDash = await request("/api/admin/dashboard", {
      headers: { Authorization: `Bearer ${adminStep2.body.accessToken}` },
    });
    expect(adminDash.status).toBe(200);
    expect(adminDash.body.analytics.totalRevenuePaise).toBeGreaterThan(0);

    // 5. Counsellor & Partner demo logins + dashboards
    const cnsLogin = await request("/api/auth/demo-login", {
      method: "POST",
      body: JSON.stringify({ role: "COUNSELLOR" }),
    });
    const cnsDash = await request("/api/counsellor/dashboard", {
      headers: { Authorization: `Bearer ${cnsLogin.body.accessToken}` },
    });
    expect(cnsDash.status).toBe(200);
    expect(cnsDash.body.funnel.invited).toBeGreaterThan(0);

    const prtLogin = await request("/api/auth/demo-login", {
      method: "POST",
      body: JSON.stringify({ role: "REFERRAL_PARTNER" }),
    });
    const prtDash = await request("/api/partner/dashboard", {
      headers: { Authorization: `Bearer ${prtLogin.body.accessToken}` },
    });
    expect(prtDash.status).toBe(200);
    expect(prtDash.body.partner.partnerCode).toBe("EDUBRIDGE15");
  });
});
