// Email notifications to agents (handoff / booking alerts). Uses Resend's HTTP API.
// If RESEND_API_KEY is not set, the alert is only written to the server log;
// agents still see it on the dashboard's Tasks page.

export async function sendEmail(to: string[], subject: string, text: string): Promise<void> {
  const key = process.env.RESEND_API_KEY;
  if (!key || to.length === 0) {
    if (process.env.NODE_ENV !== "test") console.log(`[email skipped] to=${to.join(",")} subject=${subject}`);
    return;
  }
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: process.env.EMAIL_FROM, to, subject, text }),
  });
  if (!res.ok) console.error("Email failed", res.status, await res.text().catch(() => ""));
}
