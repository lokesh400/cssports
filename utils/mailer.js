/**
 * Shared email sender powered by Brevo Transactional Email v3 API.
 */

const BREVO_ENDPOINT = "https://api.brevo.com/v3/smtp/email";

function normalizeRecipients(to) {
  const list = Array.isArray(to) ? to : [to];
  return list
    .map((entry) => {
      if (!entry) return null;
      if (typeof entry === "string") {
        const email = entry.trim();
        return email ? { email } : null;
      }
      if (typeof entry === "object" && entry.email) {
        const email = String(entry.email).trim();
        if (!email) return null;
        return entry.name ? { email, name: String(entry.name).trim() } : { email };
      }
      return null;
    })
    .filter(Boolean);
}

/**
 * Send a transactional email via Brevo v3 REST API.
 * @param {object} options
 * @param {string|string[]|object|object[]} options.to
 * @param {string} options.subject
 * @param {string} [options.html]
 * @param {string} [options.text]
 * @param {{email: string, name?: string}} [options.sender]
 * @param {{email: string, name?: string}} [options.replyTo]
 */
async function sendEmail({ to, subject, html, text, sender, replyTo }) {
  const apiKey = (process.env.BREVO_KEY || process.env.BREVO_API_KEY || "").trim();
  if (!apiKey) {
    throw new Error("BREVO_KEY is not configured in environment variables.");
  }

  const recipients = normalizeRecipients(to);
  if (recipients.length === 0) {
    throw new Error("At least one valid recipient email address is required.");
  }

  const senderEmail =
    (sender && sender.email) ||
    process.env.BREVO_SENDER_EMAIL ||
    "official.csnutrition@gmail.com";
  const senderName =
    (sender && sender.name) ||
    process.env.BREVO_SENDER_NAME ||
    "CS Sports & Nutrition";

  const payload = {
    sender: {
      name: senderName,
      email: senderEmail,
    },
    to: recipients,
    subject: String(subject || "CS Sports & Nutrition"),
  };

  if (html) payload.htmlContent = html;
  if (text) payload.textContent = text;
  if (replyTo && replyTo.email) payload.replyTo = replyTo;

  const response = await fetch(BREVO_ENDPOINT, {
    method: "POST",
    headers: {
      accept: "application/json",
      "content-type": "application/json",
      "api-key": apiKey,
    },
    body: JSON.stringify(payload),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const errMsg = data?.message || data?.code || response.statusText || "Brevo API request failed";
    throw new Error(`Brevo email failed (${response.status}): ${errMsg}`);
  }

  return data;
}

module.exports = { sendEmail };
