import { SECRET_ENV_KEYS } from "@/lib/env";

export type AlertPayload = {
  title: string;
  message: string;
  severity: "info" | "warning" | "error";
  provider?: string;
  runId?: string;
  details?: Record<string, unknown>;
};

/** Removes credentials and query secrets from error messages before logging/storing. */
export function sanitizeError(error: unknown): string {
  let message = error instanceof Error ? error.message : String(error);
  for (const key of SECRET_ENV_KEYS) {
    const value = process.env[key];
    if (value && value.length >= 4) {
      message = message.split(value).join("[redacted]");
    }
  }
  // Redact credentials embedded in connection strings (e.g. postgres://user:pass@host).
  message = message.replace(/(postgres(?:ql)?:\/\/[^:\s/@]+:)[^@\s/]+@/gi, "$1[redacted]@");
  message = message.replace(/([?&](?:password|app_identifier|api_key|token|key)=)[^&\s]+/gi, "$1[redacted]");
  message = message.replace(/Bearer\s+[A-Za-z0-9._\-]+/gi, "Bearer [redacted]");
  return message.slice(0, 2000);
}

/**
 * Sends an operational alert to the configured webhook (Slack/Discord/generic).
 * Never throws: alerting must not break a collection run.
 */
export async function sendAdminAlert(payload: AlertPayload): Promise<void> {
  const webhook = process.env.ADMIN_ALERT_WEBHOOK;
  const logLine = JSON.stringify({
    level: payload.severity === "error" ? "error" : payload.severity === "warning" ? "warn" : "info",
    event: "admin_alert",
    ...payload,
    timestamp: new Date().toISOString(),
  });
  console.log(logLine);
  if (!webhook) return;

  const text = `[${payload.severity.toUpperCase()}] ${payload.title}\n${payload.message}${payload.provider ? `\nProvider: ${payload.provider}` : ""}`;
  try {
    const isDiscord = /discord(app)?\.com\/api\/webhooks/i.test(webhook);
    const body = isDiscord ? { content: text } : { text, ...payload };
    await fetch(webhook, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    console.error("Failed to deliver admin alert:", sanitizeError(error));
  }
}
