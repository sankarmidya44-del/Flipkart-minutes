import { z } from 'zod';

export const LoginSchema = z.object({
  email: z.string().email().max(200).trim().toLowerCase(),
  password: z.string().min(6).max(200),
});

export const RegisterSchema = z.object({
  name: z.string().min(2).max(100).trim(),
  email: z.string().email().max(200).trim().toLowerCase(),
  phone: z.string().min(7).max(25).trim().optional(),
  password: z.string().min(8).max(200),
});

export const CreateOrderSchema = z.object({
  items: z
    .array(
      z.object({
        productId: z.string().min(1).max(100),
        quantity: z.number().int().min(1).max(50),
      })
    )
    .min(1)
    .max(50),
  address: z.object({
    label: z.string().min(1).max(40).default('Home'),
    street: z.string().min(3).max(250).trim(),
    area: z.string().min(2).max(150).trim(),
    city: z.string().min(2).max(100).trim(),
    coordinates: z.object({
      lat: z.number().min(-90).max(90),
      lng: z.number().min(-180).max(180),
    }),
  }),
  deliveryInstructions: z.string().max(200).optional(),
  tipRupees: z.number().int().min(0).max(500).default(0),
  paymentProvider: z.enum(['RAZORPAY', 'STRIPE', 'COD']),
  idempotencyKey: z.string().min(8).max(120).optional(),
});

export const UpdateOrderStatusSchema = z.object({
  status: z.enum([
    'PACKING_AT_DARK_STORE',
    'OUT_FOR_DELIVERY',
    'ARRIVED_AT_LOCATION',
    'CANCELLED',
  ]),
  riderId: z.string().min(1).max(100).optional(),
  reason: z.string().max(300).optional(),
});

export const VerifyOtpSchema = z.object({
  otp: z.string().regex(/^\d{4}$/, 'OTP must be a 4-digit numeric code'),
});

export const RiderTrackingConsentSchema = z.object({
  orderId: z.string().min(1).max(100),
  consentGranted: z.boolean(),
  trackingEnabled: z.boolean(),
});

export const RiderLocationSchema = z.object({
  orderId: z.string().min(1).max(100),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  accuracyMeters: z.number().min(0).max(10_000).optional(),
  speedKmH: z.number().min(0).max(180).optional(),
  heading: z.number().min(0).max(360).optional(),
});

export const VerifyRazorpayPaymentSchema = z.object({
  orderId: z.string().min(1).max(100),
  razorpayOrderId: z.string().min(1).max(120),
  razorpayPaymentId: z.string().min(1).max(120),
  razorpaySignature: z.string().min(1).max(256),
});

