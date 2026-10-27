import fs from 'fs';
import jwt from 'jsonwebtoken';
import { env } from '../../config/env';
import { logger } from '../../config/logger';

/**
 * Firebase Cloud Messaging (HTTP v1) push transport — Batch J (SR 28/36).
 *
 * No firebase-admin dependency: the service account's private key signs an RS256 JWT (existing
 * `jsonwebtoken`), which is exchanged for an OAuth access token (cached ~55 min) and used on
 * `POST https://fcm.googleapis.com/v1/projects/{project}/messages:send`. Mirrors the ZeptoMail transport:
 * when no service account is configured, `pushEnabled()` is false and callers skip push silently.
 */

interface ServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
}

export interface PushMessage {
  title: string;
  body?: string | null;
  /** Deep-link data. FCM requires string values — everything is stringified here. */
  data?: Record<string, unknown>;
}

let account: ServiceAccount | null | undefined; // undefined = not loaded yet
let cachedToken: { value: string; expiresAt: number } | null = null;

function loadAccount(): ServiceAccount | null {
  if (account !== undefined) return account;
  account = null;
  try {
    let raw = env.firebaseServiceAccountJson.trim();
    if (!raw && env.firebaseServiceAccountPath) raw = fs.readFileSync(env.firebaseServiceAccountPath, 'utf8');
    if (!raw) return null;
    if (!raw.startsWith('{')) raw = Buffer.from(raw, 'base64').toString('utf8');
    const parsed = JSON.parse(raw) as Partial<ServiceAccount>;
    if (parsed.project_id && parsed.client_email && parsed.private_key) {
      account = { project_id: parsed.project_id, client_email: parsed.client_email, private_key: parsed.private_key };
    } else {
      logger.warn('Firebase service account is missing project_id / client_email / private_key — push disabled');
    }
  } catch (err) {
    logger.warn({ err }, 'Could not load the Firebase service account — push disabled');
  }
  return account;
}

/** True when a Firebase service account is configured, i.e. push can be sent. */
export function pushEnabled(): boolean {
  return loadAccount() !== null;
}

async function accessToken(sa: ServiceAccount): Promise<string> {
  if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) return cachedToken.value;
  const now = Math.floor(Date.now() / 1000);
  const assertion = jwt.sign(
    {
      iss: sa.client_email,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: 'https://oauth2.googleapis.com/token',
      iat: now,
      exp: now + 3600,
    },
    sa.private_key,
    { algorithm: 'RS256' },
  );
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
  });
  if (!res.ok) throw new Error(`FCM auth failed: HTTP ${res.status} ${await res.text()}`);
  const json = (await res.json()) as { access_token: string; expires_in?: number };
  cachedToken = { value: json.access_token, expiresAt: Date.now() + (json.expires_in ?? 3600) * 1000 };
  return json.access_token;
}

const stringify = (data: Record<string, unknown> = {}) =>
  Object.fromEntries(
    Object.entries(data)
      .filter(([, v]) => v !== undefined && v !== null)
      .map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)]),
  );

/**
 * Send one message to each device token. Never throws. Returns the tokens FCM reported as dead
 * (uninstalled app / rotated token) so the caller can delete them.
 */
export async function sendPush(tokens: string[], message: PushMessage): Promise<{ sent: number; dead: string[] }> {
  const sa = loadAccount();
  if (!sa || !tokens.length) return { sent: 0, dead: [] };
  let bearer: string;
  try {
    bearer = await accessToken(sa);
  } catch (err) {
    logger.warn({ err }, 'FCM access token request failed — push skipped');
    return { sent: 0, dead: [] };
  }
  const url = `https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`;
  const data = stringify(message.data);
  let sent = 0;
  const dead: string[] = [];
  await Promise.all(
    tokens.map(async (token) => {
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { Authorization: `Bearer ${bearer}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: {
              token,
              notification: { title: message.title, ...(message.body ? { body: message.body } : {}) },
              data,
              android: { priority: 'HIGH', notification: { channel_id: 'placeready_default' } },
              apns: { payload: { aps: { sound: 'default' } } },
            },
          }),
        });
        if (res.ok) {
          sent += 1;
          return;
        }
        const text = await res.text();
        // 404 UNREGISTERED / 400 INVALID_ARGUMENT on the token → the token is no longer valid.
        if (res.status === 404 || /UNREGISTERED|registration-token-not-registered|INVALID_ARGUMENT/.test(text)) dead.push(token);
        else logger.warn({ status: res.status, body: text.slice(0, 300) }, 'FCM send failed');
      } catch (err) {
        logger.warn({ err }, 'FCM send error');
      }
    }),
  );
  return { sent, dead };
}
