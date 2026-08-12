import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.8";
import {
  escapeHtml,
  getAdminNotifyEmail,
  sendMail,
} from "../_shared/mail.ts";

const ADMIN_EMAIL = "k12strategies@perkinseastman.com";
const NOTIFY_SECRET = Deno.env.get("NOTIFY_SECRET");
const APP_BASE =
  (Deno.env.get("APP_BASE_URL") ?? Deno.env.get("INDEX_PAGE_URL") ??
    "https://pe-k12-strategies.github.io/SchoolExplorer").replace(/\/$/, "");
const INDEX_PAGE_URL = Deno.env.get("INDEX_PAGE_URL") || `${APP_BASE}/index.html`;
const DASHBOARD_URL = Deno.env.get("DASHBOARD_URL") || `${APP_BASE}/nces.html`;

interface ChangeRow {
  field?: string;
  old_value?: string;
  new_value?: string;
}

interface UserUpdatePayload {
  name?: string;
  email?: string;
  updated_by?: string;
  changes?: ChangeRow[];
}

async function isAuthorized(req: Request): Promise<boolean> {
  const secret = req.headers.get("x-notify-secret");
  if (NOTIFY_SECRET && secret === NOTIFY_SECRET) return true;

  const authHeader = req.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) return false;

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_ANON_KEY") ?? "",
    { global: { headers: { Authorization: authHeader } } },
  );

  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return false;
  return user.email === ADMIN_EMAIL;
}

function isApproved(changes: ChangeRow[]): boolean {
  return changes.some(
    (c) =>
      String(c.field || "").toLowerCase().includes("access") &&
      String(c.new_value || "").toLowerCase() === "approved",
  );
}

function linksBlock(): string {
  return `
    <p style="margin-top:20px;">
      <a href="${escapeHtml(INDEX_PAGE_URL)}" style="display:inline-block;margin:0 12px 8px 0;">Sign in</a>
      <a href="${escapeHtml(DASHBOARD_URL)}" style="display:inline-block;margin:0 12px 8px 0;">Open District Explorer dashboard</a>
    </p>
    <p style="color:#555;font-size:13px;">
      Sign-in page: ${escapeHtml(INDEX_PAGE_URL)}<br>
      Dashboard: ${escapeHtml(DASHBOARD_URL)}
    </p>
  `;
}

function buildUserEmail(body: UserUpdatePayload) {
  const name = body.name?.trim() || "there";
  const updatedBy = body.updated_by?.trim() || "an administrator";
  const changes = body.changes ?? [];
  const approved = isApproved(changes);

  const rows = changes.map(
    (c) =>
      `<tr><td><strong>${escapeHtml(c.field ?? "Field")}</strong></td><td>${escapeHtml(c.old_value ?? "—")}</td><td>${escapeHtml(c.new_value ?? "—")}</td></tr>`,
  ).join("");

  if (approved) {
    return {
      subject: "Your District Explorer access was approved",
      html: `
        <h2>Your access was approved</h2>
        <p>Hi ${escapeHtml(name)},</p>
        <p>
          ${escapeHtml(updatedBy)} approved your Perkins Eastman District Explorer account.
          Sign in with the email and password you created, then open the dashboard:
        </p>
        ${linksBlock()}
      `,
    };
  }

  return {
    subject: "Your dashboard profile was updated",
    html: `
      <h2>Your dashboard profile was updated</h2>
      <p>Hi ${escapeHtml(name)},</p>
      <p>Your Perkins Eastman dashboard account was updated by ${escapeHtml(updatedBy)}.</p>
      <table cellpadding="6" cellspacing="0" border="0">
        <tr><td><strong>Field</strong></td><td><strong>Previous</strong></td><td><strong>New</strong></td></tr>
        ${rows}
      </table>
      ${linksBlock()}
    `,
  };
}

Deno.serve(async (req) => {
  if (req.method !== "POST") {
    return new Response("Method not allowed", { status: 405 });
  }

  if (!(await isAuthorized(req))) {
    return new Response("Unauthorized", { status: 401 });
  }

  let body: UserUpdatePayload;
  try {
    body = await req.json();
  } catch {
    return new Response("Invalid JSON body", { status: 400 });
  }

  const toEmail = body.email?.trim();
  if (!toEmail) {
    return new Response("Recipient email is required", { status: 400 });
  }

  if (!body.changes?.length) {
    return new Response(JSON.stringify({ ok: true, skipped: true }), {
      headers: { "Content-Type": "application/json" },
    });
  }

  const { subject, html } = buildUserEmail(body);
  const userResult = await sendMail(toEmail, subject, html);

  if (userResult.ok) {
    return new Response(
      JSON.stringify({ ok: true, to: toEmail, via: userResult.via }),
      { headers: { "Content-Type": "application/json" } },
    );
  }

  console.error("User notify failed:", userResult.error, "to:", toEmail);

  const adminEmail = getAdminNotifyEmail();
  const fallbackHtml = `
    <h2>Profile update (could not deliver to user)</h2>
    <p>Could not email <strong>${escapeHtml(toEmail)}</strong>. Please forward this to them.</p>
    ${html}
    <p style="color:#666;font-size:12px;">Error: ${escapeHtml(userResult.error)}</p>
  `;

  const fallbackResult = await sendMail(
    adminEmail,
    `[Forward to ${toEmail}] ${subject}`,
    fallbackHtml,
  );

  if (fallbackResult.ok) {
    return new Response(
      JSON.stringify({
        ok: true,
        to: toEmail,
        delivered_to: adminEmail,
        forwarded: true,
        via: fallbackResult.via,
      }),
      { headers: { "Content-Type": "application/json" } },
    );
  }

  return new Response(userResult.error, { status: 502 });
});
