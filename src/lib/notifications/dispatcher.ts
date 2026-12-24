import { Resend } from 'resend';
import nodemailer from 'nodemailer';
import { getDb } from '@/lib/db';
import { generateId } from '@/lib/security/crypto';
import { logEvent } from '@/lib/logger';
import type { OrderView } from '@/types';

export interface NotificationProviderStatus {
  emailProvider: 'RESEND' | 'SMTP' | null;
  smsProvider: 'TWILIO' | null;
  emailConfigured: boolean;
  smsConfigured: boolean;
}

export function getNotificationProviderStatus(): NotificationProviderStatus {
  const hasResend = Boolean(process.env.RESEND_API_KEY?.trim());
  const hasSmtp = Boolean(
    process.env.SMTP_HOST?.trim() &&
      process.env.SMTP_USER?.trim() &&
      process.env.SMTP_PASS?.trim()
  );
  const hasTwilio = Boolean(
    process.env.TWILIO_ACCOUNT_SID?.trim() &&
      process.env.TWILIO_AUTH_TOKEN?.trim() &&
      process.env.TWILIO_FROM?.trim()
  );

  const emailProvider = hasResend ? 'RESEND' : hasSmtp ? 'SMTP' : null;
  const smsProvider = hasTwilio ? 'TWILIO' : null;

  return {
    emailProvider,
    smsProvider,
    emailConfigured: emailProvider !== null,
    smsConfigured: smsProvider !== null,
  };
}

function buildOrderConfirmationHtml(order: OrderView, plainOtp: string | null): string {
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';
  const itemsHtml = order.items
    .map(
      (item) => `
      <tr>
        <td style="padding:8px 0;border-bottom:1px solid #e2e8f0;">
          <strong>${escapeHtml(item.name)}</strong><br/>
          <span style="color:#64748b;font-size:12px;">Qty: ${item.quantity} &times; ₹${item.price} (${escapeHtml(item.unit)})</span>
        </td>
        <td style="padding:8px 0;border-bottom:1px solid #e2e8f0;text-align:right;font-weight:700;">
          ₹${(item.price * item.quantity).toFixed(2)}
        </td>
      </tr>`
    )
    .join('');

  const otpSection = plainOtp
    ? `<div style="margin:20px 0;padding:16px;background:#eff6ff;border:2px dashed #2874F0;border-radius:12px;text-align:center;">
         <div style="font-size:11px;font-weight:700;text-transform:uppercase;color:#1d4ed8;">Doorstep Delivery OTP</div>
         <div style="font-size:30px;font-weight:900;letter-spacing:6px;color:#0f172a;font-family:monospace;">${escapeHtml(plainOtp)}</div>
         <div style="font-size:12px;color:#475569;margin-top:4px;">Share this 4-digit code only with your assigned rider at handover.</div>
       </div>`
    : '';

  return `<!DOCTYPE html>
  <html>
  <body style="font-family:system-ui,-apple-system,sans-serif;background:#f8fafc;padding:20px;margin:0;">
    <div style="max-width:560px;margin:0 auto;background:#fff;border-radius:16px;border:1px solid #e2e8f0;overflow:hidden;">
      <div style="background:#FFE500;padding:20px;text-align:center;">
        <div style="display:inline-block;background:#2874F0;color:#fff;font-weight:800;padding:4px 12px;border-radius:6px;">Flipkart Minutes</div>
        <h2 style="margin:10px 0 4px;color:#0f172a;">Order Confirmed (${escapeHtml(order.id)})</h2>
        <p style="margin:0;color:#334155;font-size:13px;">Status: ${escapeHtml(order.status.replace(/_/g, ' '))}</p>
      </div>
      <div style="padding:20px;">
        ${otpSection}
        <table style="width:100%;border-collapse:collapse;font-size:14px;">${itemsHtml}</table>
        <div style="margin-top:16px;padding-top:12px;border-top:1px solid #cbd5e1;font-size:14px;">
          <div style="display:flex;justify-content:space-between;"><span>Items</span><span>₹${order.itemTotal.toFixed(2)}</span></div>
          <div style="display:flex;justify-content:space-between;"><span>Handling</span><span>₹${order.handlingFee.toFixed(2)}</span></div>
          <div style="display:flex;justify-content:space-between;"><span>Delivery</span><span>${order.deliveryFee === 0 ? 'FREE' : `₹${order.deliveryFee.toFixed(2)}`}</span></div>
          <div style="display:flex;justify-content:space-between;font-weight:800;font-size:16px;margin-top:8px;"><span>Total (${escapeHtml(order.paymentProvider)})</span><span>₹${order.totalAmount.toFixed(2)}</span></div>
        </div>
        <div style="margin-top:20px;text-align:center;">
          <a href="${appUrl}/order/${encodeURIComponent(order.id)}" style="display:inline-block;background:#2874F0;color:#fff;text-decoration:none;font-weight:700;padding:12px 24px;border-radius:8px;">Track Live Order</a>
        </div>
      </div>
    </div>
  </body>
  </html>`;
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function sendEmailViaConfiguredProvider(params: {
  to: string;
  subject: string;
  html: string;
}): Promise<{ provider: 'RESEND' | 'SMTP'; messageId: string }> {
  if (process.env.RESEND_API_KEY?.trim()) {
    const resend = new Resend(process.env.RESEND_API_KEY.trim());
    const from = process.env.RESEND_FROM?.trim() || 'onboarding@resend.dev';
    const result = await resend.emails.send({
      from: `Flipkart Minutes <${from}>`,
      to: params.to,
      subject: params.subject,
      html: params.html,
    });
    if (result.error) {
      throw new Error(result.error.message || 'Resend API returned an error');
    }
    return { provider: 'RESEND', messageId: result.data?.id || 'resend-sent' };
  }

  if (
    process.env.SMTP_HOST?.trim() &&
    process.env.SMTP_USER?.trim() &&
    process.env.SMTP_PASS?.trim()
  ) {
    const port = Number(process.env.SMTP_PORT || 587);
    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST.trim(),
      port,
      secure: port === 465,
      auth: {
        user: process.env.SMTP_USER.trim(),
        pass: process.env.SMTP_PASS.trim(),
      },
    });

    const info = await transporter.sendMail({
      from: process.env.SMTP_FROM?.trim() || `"Flipkart Minutes" <${process.env.SMTP_USER.trim()}>`,
      to: params.to,
      subject: params.subject,
      html: params.html,
    });
    return { provider: 'SMTP', messageId: info.messageId || 'smtp-sent' };
  }

  throw new Error('NO_EMAIL_PROVIDER_CONFIGURED');
}

async function sendSmsViaTwilio(params: {
  to: string;
  body: string;
}): Promise<{ provider: 'TWILIO'; messageId: string }> {
  const sid = process.env.TWILIO_ACCOUNT_SID?.trim();
  const token = process.env.TWILIO_AUTH_TOKEN?.trim();
  const from = process.env.TWILIO_FROM?.trim();
  if (!sid || !token || !from) {
    throw new Error('NO_SMS_PROVIDER_CONFIGURED');
  }

  const url = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`;
  const auth = Buffer.from(`${sid}:${token}`).toString('base64');
  const form = new URLSearchParams({
    To: params.to,
    From: from,
    Body: params.body,
  });

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${auth}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: form.toString(),
  });

  const data = (await res.json()) as { sid?: string; message?: string };
  if (!res.ok) {
    throw new Error(data.message || `Twilio error (${res.status})`);
  }

  return { provider: 'TWILIO', messageId: data.sid || 'twilio-sent' };
}

/**
 * Enqueues and immediately attempts delivery for order confirmation + OTP.
 * Never persists plaintext OTP in notification_jobs or logs.
 */
export async function dispatchOrderConfirmationNotification(
  order: OrderView,
  plainOtp: string | null
): Promise<Array<{ channel: 'EMAIL' | 'SMS'; status: string; provider: string | null; error?: string }>> {
  const db = await getDb();
  const statusInfo = getNotificationProviderStatus();
  const results: Array<{ channel: 'EMAIL' | 'SMS'; status: string; provider: string | null; error?: string }> = [];
  const nowIso = new Date().toISOString();

  // 1. Email Channel
  const emailJobId = generateId('notif');
  const emailSubject = `Flipkart Minutes: Order ${order.id} Confirmed`;
  const redactedPayload = { orderId: order.id, includesOtp: Boolean(plainOtp) };

  if (!statusInfo.emailConfigured) {
    await db.execute(
      `INSERT INTO notification_jobs
       (id, order_id, channel, recipient, template, subject, payload_json, provider, status, attempts, last_error, created_at, updated_at)
       VALUES ($1, $2, 'EMAIL', $3, 'ORDER_CONFIRMATION_OTP', $4, $5, NULL, 'SKIPPED_UNCONFIGURED', 0, $6, $7, $8)`,
      [
        emailJobId,
        order.id,
        order.customerEmail,
        emailSubject,
        JSON.stringify(redactedPayload),
        'Email provider not configured (set RESEND_API_KEY or SMTP_HOST/SMTP_USER/SMTP_PASS).',
        nowIso,
        nowIso,
      ]
    );
    results.push({
      channel: 'EMAIL',
      status: 'SKIPPED_UNCONFIGURED',
      provider: null,
      error: 'Email provider not configured',
    });
  } else {
    const html = buildOrderConfirmationHtml(order, plainOtp);
    try {
      const sent = await sendEmailViaConfiguredProvider({
        to: order.customerEmail,
        subject: emailSubject,
        html,
      });
      await db.execute(
        `INSERT INTO notification_jobs
         (id, order_id, channel, recipient, template, subject, payload_json, provider, status, attempts, provider_message_id, created_at, updated_at)
         VALUES ($1, $2, 'EMAIL', $3, 'ORDER_CONFIRMATION_OTP', $4, $5, $6, 'SENT', 1, $7, $8, $9)`,
        [
          emailJobId,
          order.id,
          order.customerEmail,
          emailSubject,
          JSON.stringify(redactedPayload),
          sent.provider,
          sent.messageId,
          nowIso,
          nowIso,
        ]
      );
      logEvent('info', 'notification.email_sent', {
        orderId: order.id,
        provider: sent.provider,
        jobId: emailJobId,
      });
      results.push({ channel: 'EMAIL', status: 'SENT', provider: sent.provider });
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Email send failed';
      const nextRetry = new Date(Date.now() + 30_000).toISOString();
      await db.execute(
        `INSERT INTO notification_jobs
         (id, order_id, channel, recipient, template, subject, payload_json, provider, status, attempts, last_error, next_retry_at, created_at, updated_at)
         VALUES ($1, $2, 'EMAIL', $3, 'ORDER_CONFIRMATION_OTP', $4, $5, $6, 'FAILED', 1, $7, $8, $9, $10)`,
        [
          emailJobId,
          order.id,
          order.customerEmail,
          emailSubject,
          JSON.stringify(redactedPayload),
          statusInfo.emailProvider,
          errMsg,
          nextRetry,
          nowIso,
          nowIso,
        ]
      );
      logEvent('error', 'notification.email_failed', {
        orderId: order.id,
        provider: statusInfo.emailProvider,
        error: errMsg,
      });
      results.push({
        channel: 'EMAIL',
        status: 'FAILED',
        provider: statusInfo.emailProvider,
        error: errMsg,
      });
    }
  }

  // 2. SMS Channel (only if phone looks valid and Twilio is configured)
  if (order.customerPhone && order.customerPhone !== 'Not provided') {
    const smsJobId = generateId('notif');
    if (!statusInfo.smsConfigured) {
      await db.execute(
        `INSERT INTO notification_jobs
         (id, order_id, channel, recipient, template, subject, payload_json, provider, status, attempts, last_error, created_at, updated_at)
         VALUES ($1, $2, 'SMS', $3, 'ORDER_CONFIRMATION_OTP', NULL, $4, NULL, 'SKIPPED_UNCONFIGURED', 0, $5, $6, $7)`,
        [
          smsJobId,
          order.id,
          order.customerPhone,
          JSON.stringify(redactedPayload),
          'SMS provider not configured (set TWILIO_ACCOUNT_SID/TWILIO_AUTH_TOKEN/TWILIO_FROM).',
          nowIso,
          nowIso,
        ]
      );
      results.push({
        channel: 'SMS',
        status: 'SKIPPED_UNCONFIGURED',
        provider: null,
      });
    } else if (plainOtp) {
      try {
        const sent = await sendSmsViaTwilio({
          to: order.customerPhone,
          body: `Flipkart Minutes: Order ${order.id} confirmed. Your delivery OTP is ${plainOtp}. Share only at handover.`,
        });
        await db.execute(
          `INSERT INTO notification_jobs
           (id, order_id, channel, recipient, template, subject, payload_json, provider, status, attempts, provider_message_id, created_at, updated_at)
           VALUES ($1, $2, 'SMS', $3, 'ORDER_CONFIRMATION_OTP', NULL, $4, 'TWILIO', 'SENT', 1, $5, $6, $7)`,
          [
            smsJobId,
            order.id,
            order.customerPhone,
            JSON.stringify(redactedPayload),
            sent.messageId,
            nowIso,
            nowIso,
          ]
        );
        results.push({ channel: 'SMS', status: 'SENT', provider: 'TWILIO' });
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : 'SMS send failed';
        const nextRetry = new Date(Date.now() + 30_000).toISOString();
        await db.execute(
          `INSERT INTO notification_jobs
           (id, order_id, channel, recipient, template, subject, payload_json, provider, status, attempts, last_error, next_retry_at, created_at, updated_at)
           VALUES ($1, $2, 'SMS', $3, 'ORDER_CONFIRMATION_OTP', NULL, $4, 'TWILIO', 'FAILED', 1, $5, $6, $7, $8)`,
          [
            smsJobId,
            order.id,
            order.customerPhone,
            JSON.stringify(redactedPayload),
            errMsg,
            nextRetry,
            nowIso,
            nowIso,
          ]
        );
        results.push({ channel: 'SMS', status: 'FAILED', provider: 'TWILIO', error: errMsg });
      }
    }
  }

  return results;
}

/**
 * Processes retryable non-OTP status notifications (e.g. generic order receipt/updates).
 * OTP notifications are not re-sent without explicit user action because OTPs are never stored in plaintext.
 */
export async function processRetryableNotificationJobs(): Promise<{ processed: number; succeeded: number }> {
  const db = await getDb();
  const nowIso = new Date().toISOString();
  const jobs = await db.query<{
    id: string;
    order_id: string | null;
    channel: 'EMAIL' | 'SMS';
    recipient: string;
    subject: string | null;
    payload_json: unknown;
    attempts: number;
    max_attempts: number;
  }>(
    `SELECT id, order_id, channel, recipient, subject, payload_json, attempts, max_attempts
     FROM notification_jobs
     WHERE status IN ('PENDING', 'FAILED')
       AND attempts < max_attempts
       AND (next_retry_at IS NULL OR next_retry_at <= $1)
     ORDER BY created_at ASC
     LIMIT 20`,
    [nowIso]
  );

  let succeeded = 0;
  for (const job of jobs) {
    const nextAttempts = Number(job.attempts) + 1;
    const payload =
      typeof job.payload_json === 'string'
        ? (JSON.parse(job.payload_json) as { includesOtp?: boolean; orderId?: string })
        : ((job.payload_json as { includesOtp?: boolean; orderId?: string }) || {});

    if (payload.includesOtp) {
      // Never persist plaintext OTP for background retries; require explicit OTP regeneration/resend.
      await db.execute(
        `UPDATE notification_jobs
         SET status = 'FAILED', attempts = $1, last_error = $2, updated_at = $3
         WHERE id = $4`,
        [
          nextAttempts,
          'OTP messages are never persisted for automatic replay; use Resend OTP to issue a new code.',
          nowIso,
          job.id,
        ]
      );
      continue;
    }

    if (job.channel === 'EMAIL') {
      try {
        const sent = await sendEmailViaConfiguredProvider({
          to: job.recipient,
          subject: job.subject || 'Flipkart Minutes Order Update',
          html: `<p>Your Flipkart Minutes order ${escapeHtml(job.order_id || '')} has an update.</p>`,
        });
        await db.execute(
          `UPDATE notification_jobs
           SET status = 'SENT', provider = $1, attempts = $2, provider_message_id = $3, last_error = NULL, updated_at = $4
           WHERE id = $5`,
          [sent.provider, nextAttempts, sent.messageId, nowIso, job.id]
        );
        succeeded++;
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : 'Retry failed';
        const nextRetry = new Date(Date.now() + nextAttempts * 60_000).toISOString();
        await db.execute(
          `UPDATE notification_jobs
           SET status = 'FAILED', attempts = $1, last_error = $2, next_retry_at = $3, updated_at = $4
           WHERE id = $5`,
          [nextAttempts, errMsg, nextRetry, nowIso, job.id]
        );
      }
    }
  }

  return { processed: jobs.length, succeeded };
}
