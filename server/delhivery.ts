import * as db from './db.js';
import { secret } from './auth.js';

/**
 * Delhivery B2B (LTL) client, shared by every connected Delhivery account.
 *
 * Auth, per the official B2B spec (https://apidocs.delhivery.in, btob.yaml):
 *   POST /ums/login/ {username, password} -> 201 {jwt}
 *   every other call: Authorization: Bearer <jwt>, valid 24 hours
 *   GET /ums/logout/ ends the session
 *
 * Passwords and tokens are stored encrypted (AES-GCM) and never leave the server.
 */

export const TABLE = 'delhivery_accounts';

export const ENVIRONMENTS = {
  test: 'https://btob-api-dev.delhivery.com',
  live: 'https://btob.api.delhivery.com',
} as const;
export type DelhiveryEnv = keyof typeof ENVIRONMENTS;

const TOKEN_LIFETIME_MS = 24 * 3600 * 1000;
// Log in again this long before the token runs out, so a call never races expiry.
const REFRESH_MARGIN_MS = 30 * 60 * 1000;
const TIMEOUT_MS = 20_000;

// ---------------------------------------------------------------- encryption
const subtle = globalThis.crypto.subtle;
let keyPromise: Promise<CryptoKey> | null = null;

function encKey(): Promise<CryptoKey> {
  if (!keyPromise) {
    const material = process.env.DELHIVERY_ENC_KEY || secret();
    keyPromise = subtle
      .digest('SHA-256', new TextEncoder().encode(`delhivery:${material}`))
      .then(raw => subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']));
  }
  return keyPromise;
}

export async function encrypt(plain: string): Promise<string> {
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const ct = await subtle.encrypt({ name: 'AES-GCM', iv }, await encKey(), new TextEncoder().encode(plain));
  return `v1:${Buffer.from(iv).toString('base64')}:${Buffer.from(new Uint8Array(ct)).toString('base64')}`;
}

export async function decrypt(stored: string | null | undefined): Promise<string> {
  if (!stored) return '';
  const [v, ivB64, ctB64] = stored.split(':');
  if (v !== 'v1' || !ivB64 || !ctB64) throw new Error('Stored credential is unreadable.');
  const pt = await subtle.decrypt(
    { name: 'AES-GCM', iv: new Uint8Array(Buffer.from(ivB64, 'base64')) },
    await encKey(),
    new Uint8Array(Buffer.from(ctB64, 'base64')),
  );
  return new TextDecoder().decode(pt);
}

// ---------------------------------------------------------------- helpers
export function baseUrl(env: string): string {
  return ENVIRONMENTS[(env as DelhiveryEnv)] || ENVIRONMENTS.test;
}

/** The token's own `exp` when it is a readable JWT, else 24 hours from now. */
function tokenExpiry(jwt: string): string {
  try {
    const payload = JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString('utf-8'));
    if (typeof payload.exp === 'number') return new Date(payload.exp * 1000).toISOString();
  } catch { /* opaque token */ }
  return new Date(Date.now() + TOKEN_LIFETIME_MS).toISOString();
}

function errorText(data: any, status: number): string {
  if (!data) return `Delhivery returned HTTP ${status}.`;
  if (typeof data === 'string') return data.slice(0, 300) || `Delhivery returned HTTP ${status}.`;
  const e = data.error ?? data.message ?? data.detail ?? data;
  if (typeof e === 'string') return e;
  // {error: {username: ["This field is required."]}}
  if (e && typeof e === 'object') {
    return Object.entries(e).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(' ') : String(v)}`).join('; ');
  }
  return `Delhivery returned HTTP ${status}.`;
}

export interface RawResult { status: number; ok: boolean; data: any; ms: number; url: string }

/** One HTTP call to Delhivery. Network failures come back as status 0, never throw. */
export async function rawRequest(
  env: string, method: string, path: string, body?: any, token?: string,
): Promise<RawResult> {
  const url = baseUrl(env) + path;
  const t0 = Date.now();
  try {
    const res = await fetch(url, {
      method,
      headers: {
        Accept: 'application/json',
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const text = await res.text();
    let data: any = text;
    try { data = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
    return { status: res.status, ok: res.ok, data, ms: Date.now() - t0, url };
  } catch (e: any) {
    const reason = e?.name === 'TimeoutError' ? `no answer within ${TIMEOUT_MS / 1000}s` : e?.message || 'network error';
    return { status: 0, ok: false, data: { error: `Could not reach Delhivery (${reason}).` }, ms: Date.now() - t0, url };
  }
}

// ---------------------------------------------------------------- session
/** Log in with the stored username/password and save the fresh token. */
export async function login(account: any): Promise<{ ok: boolean; error?: string; result: RawResult }> {
  const password = await decrypt(account.password_enc);
  const result = await rawRequest(account.env, 'POST', '/ums/login/', { username: account.username, password });
  const now = new Date().toISOString();
  const jwt = result.ok && result.data && typeof result.data === 'object' ? result.data.jwt : null;

  if (!jwt) {
    const error = result.ok ? 'Delhivery accepted the login but sent no token.' : errorText(result.data, result.status);
    await db.update(TABLE, { id: `eq.${account.id}` }, {
      token_enc: null, token_expires_at: null, last_error: error, last_checked_at: now,
    });
    return { ok: false, error, result };
  }

  const patch = {
    token_enc: await encrypt(jwt),
    token_expires_at: tokenExpiry(jwt),
    last_login_at: now,
    last_checked_at: now,
    last_error: null,
  };
  await db.update(TABLE, { id: `eq.${account.id}` }, patch);
  Object.assign(account, patch);
  return { ok: true, result };
}

export async function logout(account: any): Promise<RawResult | null> {
  let result: RawResult | null = null;
  if (account.token_enc) {
    try { result = await rawRequest(account.env, 'GET', '/ums/logout/', undefined, await decrypt(account.token_enc)); } catch { /* token unreadable */ }
  }
  await db.update(TABLE, { id: `eq.${account.id}` }, { token_enc: null, token_expires_at: null });
  return result;
}

function tokenFresh(account: any): boolean {
  if (!account.token_enc || !account.token_expires_at) return false;
  return new Date(account.token_expires_at).getTime() - Date.now() > REFRESH_MARGIN_MS;
}

/**
 * Authenticated call for one account: logs in when the token is missing or near
 * expiry, and once more if Delhivery answers 401 (token revoked or password changed).
 */
export async function call(account: any, method: string, path: string, body?: any): Promise<RawResult> {
  if (!tokenFresh(account)) {
    const l = await login(account);
    if (!l.ok) return { ...l.result, ok: false, data: { error: l.error } };
  }
  let res = await rawRequest(account.env, method, path, body, await decrypt(account.token_enc));
  if (res.status === 401) {
    const l = await login(account);
    if (!l.ok) return { ...l.result, ok: false, data: { error: l.error } };
    res = await rawRequest(account.env, method, path, body, await decrypt(account.token_enc));
  }
  return res;
}

/** Account as the browser sees it: no password, no token. */
export function publicAccount(a: any) {
  const expires = a.token_expires_at ? new Date(a.token_expires_at).getTime() : 0;
  const connected = Boolean(a.token_enc) && expires > Date.now();
  return {
    id: a.id,
    name: a.name,
    env: a.env,
    username: a.username,
    connected,
    token_expires_at: connected ? a.token_expires_at : null,
    last_login_at: a.last_login_at || null,
    last_checked_at: a.last_checked_at || null,
    last_error: a.last_error || null,
    notes: a.notes || '',
    created_at: a.created_at,
  };
}
