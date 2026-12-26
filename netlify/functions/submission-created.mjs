// Netlify runs this automatically for every verified (non-spam) form submission.
// Sends a notification email through Resend.
//
// Netlify environment variables (Site configuration → Environment variables):
//   RESEND_API_KEY  required  Resend API key. Never commit it.
//   NOTIFY_TO       required  Inbox that gets the notifications (comma-separate for several)
//   RESEND_FROM     optional  Sender; its domain must be verified in Resend
//                             (default "nustart. forms <forms@nustart.ai>")

const LABELS = {
  name: "Name",
  company: "Company",
  email: "Email",
  message: "Message",
};
const SKIP = new Set(["form-name", "bot-field", "ip", "user_agent", "referrer"]);

const esc = (v) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

export const handler = async (event) => {
  const key = process.env.RESEND_API_KEY;
  if (!key) {
    console.error("RESEND_API_KEY is not set; skipping notification.");
    return { statusCode: 200, body: "No Resend key configured" };
  }

  const to = (process.env.NOTIFY_TO || "").split(",").map((s) => s.trim()).filter(Boolean);
  if (!to.length) {
    console.error("NOTIFY_TO is not set; skipping notification. The submission is still saved in Netlify Forms.");
    return { statusCode: 200, body: "No recipient configured" };
  }

  let payload;
  try {
    payload = JSON.parse(event.body).payload;
  } catch {
    return { statusCode: 400, body: "Bad payload" };
  }

  const data = payload.data || {};
  const formName = payload.form_name || data["form-name"] || "form";
  const fields = Object.keys(data).filter((k) => !SKIP.has(k));
  const ordered = [...Object.keys(LABELS).filter((k) => fields.includes(k)), ...fields.filter((k) => !(k in LABELS))];

  const rows = ordered
    .map(
      (k) => `<tr><td style="padding:8px 16px 8px 0;color:#71717a;vertical-align:top;white-space:nowrap">${esc(LABELS[k] || k)}</td>
<td style="padding:8px 0;color:#0a0a0b;white-space:pre-wrap">${esc(data[k]) || "—"}</td></tr>`
    )
    .join("");
  const text = ordered.map((k) => `${LABELS[k] || k}: ${data[k] ?? ""}`).join("\n");

  const who = (data.company || data.name || data.email || "someone").toString().slice(0, 80);
  const replyTo = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email || "") ? data.email : undefined;

  const html = `<div style="font-family:Inter,Segoe UI,Arial,sans-serif;max-width:600px;margin:0 auto;padding:24px">
<p style="margin:0 0 4px;font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:#4cb811">New-start intake · ${esc(formName)}</p>
<h1 style="margin:0 0 20px;font-size:22px;color:#0a0a0b">New start: ${esc(who)}</h1>
<table style="border-collapse:collapse;font-size:15px;line-height:1.5">${rows}</table>
<p style="margin:24px 0 0;font-size:12px;color:#a1a1aa">Sent from nustart.ai · ${esc(payload.created_at || new Date().toISOString())}${replyTo ? " · Reply to this email to answer them directly." : ""}</p>
</div>`;

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: process.env.RESEND_FROM || "nustart. forms <forms@nustart.ai>",
      to,
      subject: `New start: ${who}`,
      html,
      text,
      ...(replyTo && { reply_to: replyTo }),
    }),
  });

  if (!res.ok) {
    // Log, but return 200 so the submission itself is still accepted by Netlify.
    console.error("Resend error", res.status, await res.text());
    return { statusCode: 200, body: "Notification failed" };
  }
  return { statusCode: 200, body: "Notification sent" };
};
