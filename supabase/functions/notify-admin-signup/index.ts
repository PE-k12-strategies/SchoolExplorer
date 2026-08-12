import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {
  escapeHtml,
  getAdminNotifyEmail,
  sendAdminEmail,
} from "../_shared/mail.ts";

// Who can approve on admin.html (Supabase Auth password — not Outlook).
const ADMIN_EMAIL = "k12strategies@perkinseastman.com";

const NOTIFY_SECRET = Deno.env.get("NOTIFY_SECRET");
const ADMIN_PAGE_URL = Deno.env.get("ADMIN_PAGE_URL") ?? "";

interface SignupPayload {
  name?: string;
  email?: string;
  title?: string;
  role?: string;
  user_id?: number;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") {
    return new Response("Method not allowed", { status: 405 });
  }

  const secret = req.headers.get("x-notify-secret");
  if (!NOTIFY_SECRET || secret !== NOTIFY_SECRET) {
    return new Response("Unauthorized", { status: 401 });
  }

  let body: SignupPayload;
  try {
    body = await req.json();
  } catch {
    return new Response("Invalid JSON body", { status: 400 });
  }

  const name = body.name?.trim() || "Unknown";
  const email = body.email?.trim() || "Unknown";
  const title = body.title?.trim() || "—";
  const role = body.role?.trim() || "—";
  const notifyEmail = getAdminNotifyEmail();

  const reviewBlock = ADMIN_PAGE_URL
    ? `<p><a href="${escapeHtml(ADMIN_PAGE_URL)}">Open admin page</a></p>`
    : "<p>Open admin.html to approve or reject.</p>";

  const html = `
    <h2>New dashboard access request</h2>
    <p>Someone requested access to the Perkins Eastman District Explorer.</p>
    <table cellpadding="6" cellspacing="0" border="0">
      <tr><td><strong>Name</strong></td><td>${escapeHtml(name)}</td></tr>
      <tr><td><strong>Email</strong></td><td>${escapeHtml(email)}</td></tr>
      <tr><td><strong>Title</strong></td><td>${escapeHtml(title)}</td></tr>
      <tr><td><strong>Role</strong></td><td>${escapeHtml(role)}</td></tr>
    </table>
    ${reviewBlock}
    <p>Sign in on admin.html as <strong>${ADMIN_EMAIL}</strong> (Supabase password — not Outlook).</p>
  `;

  const result = await sendAdminEmail(
    notifyEmail,
    `New dashboard access request: ${name}`,
    html,
  );

  if (!result.ok) {
    console.error("Admin signup notify failed:", result.error);
    return new Response(result.error, { status: 502 });
  }

  return new Response(
    JSON.stringify({
      ok: true,
      to: notifyEmail,
      admin: ADMIN_EMAIL,
      via: result.via,
      id: "id" in result ? result.id : undefined,
    }),
    { headers: { "Content-Type": "application/json" } },
  );
});
