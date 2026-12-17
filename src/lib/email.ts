import "server-only";

/**
 * Transactional email through Resend's HTTP API (no SDK). Optional: without RESEND_API_KEY and EMAIL_FROM nothing is
 * sent and callers fall back to showing the link to the admin, who shares it themselves.
 */
export const emailConfigured = () => Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM);

const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

export async function sendEmail(to: string, subject: string, text: string, html: string): Promise<boolean> {
  if (!emailConfigured()) return false;
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: process.env.EMAIL_FROM, to: [to], subject, text, html }),
      signal: AbortSignal.timeout(15_000)
    });
    if (!res.ok) { console.error("email send failed", res.status, (await res.text()).slice(0, 300)); return false; }
    return true;
  } catch (e) { console.error("email send failed", e); return false; }
}

export function inviteEmail(p: { organizationName: string; inviterName: string; roleLabel: string; link: string; expiresAt: number }) {
  const until = new Date(p.expiresAt).toUTCString();
  const subject = `${p.inviterName} invited you to ${p.organizationName} on Work Pulse Analyzer`;
  const text = `${p.inviterName} invited you to join ${p.organizationName} on Work Pulse Analyzer as ${p.roleLabel}.\n\nAccept the invitation: ${p.link}\n\nThe link expires on ${until}. If you weren't expecting this, ignore this email.`;
  const html = `<div style="font-family:system-ui,sans-serif;max-width:520px;margin:auto;color:#0f172a">
<h2 style="color:#0b3a8a">You're invited to ${esc(p.organizationName)}</h2>
<p>${esc(p.inviterName)} invited you to join <b>${esc(p.organizationName)}</b> on Work Pulse Analyzer as <b>${esc(p.roleLabel)}</b>.</p>
<p><a href="${esc(p.link)}" style="display:inline-block;background:#f97316;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">Accept invitation</a></p>
<p style="font-size:13px;color:#64748b">The link expires on ${esc(until)}. If you weren't expecting this, ignore this email.</p></div>`;
  return { subject, text, html };
}

/** Public base URL for links in emails. APP_URL wins over the request origin (which a proxy may rewrite). */
export function appUrl(requestOrigin: string) {
  return (process.env.APP_URL || requestOrigin).replace(/\/+$/, "");
}
