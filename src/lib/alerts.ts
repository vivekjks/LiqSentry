import {
  ALERT_COOLDOWN_MS,
  TELEGRAM_API_BASE_URL,
  TELEGRAM_BOT_TOKEN,
  TELEGRAM_CHAT_ID
} from "@/lib/config";
import type { AlertItem } from "@/lib/types";

const sentAt = new Map<string, number>();

export function telegramConfigured() {
  return Boolean(TELEGRAM_BOT_TOKEN && TELEGRAM_CHAT_ID);
}

export async function dispatchTelegramAlerts(alerts: AlertItem[]) {
  if (!telegramConfigured() || !alerts.length) {
    return;
  }

  for (const alert of alerts) {
    if (!shouldSend(alert)) {
      continue;
    }

    await sendTelegramAlert(alert);
  }
}

function shouldSend(alert: AlertItem) {
  const key = `${alert.asset}:${alert.severity}`;
  const previous = sentAt.get(key) ?? 0;

  if (Date.now() - previous < ALERT_COOLDOWN_MS) {
    return false;
  }

  sentAt.set(key, Date.now());
  return true;
}

async function sendTelegramAlert(alert: AlertItem) {
  const response = await fetch(`${TELEGRAM_API_BASE_URL}/bot${TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      chat_id: TELEGRAM_CHAT_ID,
      disable_web_page_preview: true,
      text: [
        `LiqSentry ${alert.severity}: ${alert.asset}`,
        `Score: ${alert.score}`,
        alert.message
      ].join("\n")
    })
  });

  if (!response.ok) {
    throw new Error(`Telegram returned HTTP ${response.status}`);
  }
}
