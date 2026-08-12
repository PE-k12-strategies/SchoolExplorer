import { SMTPClient } from "https://deno.land/x/denomailer@1.6.0/mod.ts";

const ADMIN_NOTIFY_EMAIL = "k12strategies@perkinseastman.com";

export function getAdminNotifyEmail(): string {
  return Deno.env.get("NOTIFY_EMAIL")?.trim() || ADMIN_NOTIFY_EMAIL;
}

export function escapeHtml(value: string): string {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

async function sendViaSmtp(to: string, subject: string, html: string) {
  const host = Deno.env.get("SMTP_HOST")?.trim();
  const user = Deno.env.get("SMTP_USER")?.trim();
  const pass = Deno.env.get("SMTP_PASS")?.trim();
  if (!host || !user || !pass) {
    return { ok: false as const, error: "SMTP is not configured" };
  }

  const port = Number(Deno.env.get("SMTP_PORT") ?? "587");
  const from = Deno.env.get("SMTP_FROM")?.trim() || user;

  const client = new SMTPClient({
    connection: {
      hostname: host,
      port,
      tls: true,
      auth: { username: user, password: pass },
    },
  });

  try {
    await client.send({
      from,
      to,
      subject,
      content: "auto",
      html,
    });
    await client.close();
    return { ok: true as const, via: "smtp" as const };
  } catch (err) {
    try {
      await client.close();
    } catch {
      /* ignore */
    }
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false as const, error: message };
  }
}

async function sendViaResend(to: string, subject: string, html: string) {
  const apiKey = Deno.env.get("RESEND_API_KEY")?.trim();
  if (!apiKey) {
    return { ok: false as const, error: "RESEND_API_KEY is not configured" };
  }

  const from = Deno.env.get("FROM_EMAIL")?.trim() ||
    "PE Dashboards <onboarding@resend.dev>";

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ from, to: [to], subject, html }),
  });

  if (!res.ok) {
    return { ok: false as const, error: await res.text() };
  }

  const data = await res.json();
  return { ok: true as const, via: "resend" as const, id: data.id };
}

/** Prefer Resend when configured; fall back to Office 365 SMTP. */
export async function sendMail(to: string, subject: string, html: string) {
  let resendError = "RESEND_API_KEY is not configured";
  const resendKey = Deno.env.get("RESEND_API_KEY")?.trim();
  if (resendKey) {
    const resend = await sendViaResend(to, subject, html);
    if (resend.ok) return resend;
    resendError = resend.error;
  }

  const smtp = await sendViaSmtp(to, subject, html);
  if (smtp.ok) return smtp;

  return {
    ok: false as const,
    error: `Resend: ${resendError}; SMTP: ${smtp.error}`,
  };
}

export function sendAdminEmail(to: string, subject: string, html: string) {
  return sendMail(to, subject, html);
}
