import { dishaStore } from "../lib/store.js";
import type { CouponRecord } from "../domain.js";

export interface CouponValidationResult {
  valid: boolean;
  reason?: string;
  coupon?: CouponRecord;
  discountPaise: number;
}

export function validateAndComputeCoupon(
  rawCode: string,
  userId: string,
  subtotalPaise: number,
): CouponValidationResult {
  const code = rawCode.trim().toUpperCase();
  const coupon = dishaStore.state.coupons.find((c) => c.code.toUpperCase() === code && c.active);
  if (!coupon) {
    return { valid: false, reason: "Coupon code is invalid or inactive", discountPaise: 0 };
  }

  const now = Date.now();
  if (now < new Date(coupon.validFrom).getTime() || now > new Date(coupon.validTo).getTime()) {
    return { valid: false, reason: "This coupon has expired or is not yet active", discountPaise: 0 };
  }

  if (coupon.usageLimit !== undefined && coupon.usedCount >= coupon.usageLimit) {
    return { valid: false, reason: "Coupon usage limit has been reached", discountPaise: 0 };
  }

  const userOrders = dishaStore.state.orders.filter((o) => o.userId === userId && o.status === "PAID");
  if (coupon.firstOrderOnly && userOrders.length > 0) {
    return { valid: false, reason: "This coupon applies to first orders only", discountPaise: 0 };
  }

  const userUses = userOrders.filter((o) => o.couponCode?.toUpperCase() === code).length;
  if (userUses >= coupon.perUserLimit) {
    return { valid: false, reason: "You have already reached the usage limit for this coupon", discountPaise: 0 };
  }

  if (subtotalPaise < coupon.minCartPaise) {
    return {
      valid: false,
      reason: `Minimum order value is INR ${(coupon.minCartPaise / 100).toFixed(0)}`,
      discountPaise: 0,
    };
  }

  let discountPaise = 0;
  if (coupon.discountType === "FREE_TEST") {
    discountPaise = subtotalPaise;
  } else if (coupon.discountType === "FLAT") {
    discountPaise = Math.min(subtotalPaise, coupon.value);
  } else if (coupon.discountType === "PERCENT") {
    discountPaise = Math.round((subtotalPaise * coupon.value) / 100);
    if (coupon.maxDiscountPaise !== undefined) {
      discountPaise = Math.min(discountPaise, coupon.maxDiscountPaise);
    }
    discountPaise = Math.min(subtotalPaise, discountPaise);
  }

  return { valid: true, coupon, discountPaise };
}
