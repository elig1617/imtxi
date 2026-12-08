import "server-only";

/**
 * Sends the sign-in email. Postmark when POSTMARK_SERVER_TOKEN is set.
 * Outside production with no provider configured, the link is printed to
 * the server console instead, for local development.
 */
export async function sendMagicLink(to: string, link: string): Promise<void> {
  const token = process.env.POSTMARK_SERVER_TOKEN;
  const from = process.env.EMAIL_FROM;
  if (!token || !from) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("POSTMARK_SERVER_TOKEN and EMAIL_FROM must be set in production");
    }
    console.log(`[dev] sign-in link for ${to}: ${link}`);
    return;
  }
  const text = [
    "Use this link to sign in to the Northcoast Orthopedic Sales customer portal.",
    "",
    link,
    "",
    "The link works once and expires in 15 minutes.",
    "If you did not ask for it, you can ignore this email.",
  ].join("\n");
  const res = await fetch("https://api.postmarkapp.com/email", {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      "X-Postmark-Server-Token": token,
    },
    body: JSON.stringify({
      From: from,
      To: to,
      Subject: "Your sign-in link",
      TextBody: text,
      MessageStream: process.env.POSTMARK_STREAM ?? "outbound",
      TrackOpens: false,
      TrackLinks: "None", // tracking would rewrite the one-time link
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Postmark send failed: HTTP ${res.status}`);
}
