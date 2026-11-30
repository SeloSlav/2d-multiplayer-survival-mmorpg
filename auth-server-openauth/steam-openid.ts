import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { db, type SteamLoginRequest } from './database.js';

const STEAM_ENDPOINT = 'https://steamcommunity.com/openid/login';
const OPENID = 'http://specs.openid.net/auth/2.0';
const SELECT_ID = `${OPENID}/identifier_select`;
const CALLBACK_PATH = '/auth/steam/callback';
const REQUEST_TTL_SECONDS = 600;
const randomKey = () => randomBytes(32).toString('base64url');
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const isRandomKey = (value: string | null | undefined): value is string => /^[\w-]{43}$/.test(value ?? '');
const requestCookie = (requestId: string) => `steam_login_${requestId}`;

export function readSteamLoginRequest(query: URLSearchParams, allowedOrigins: ReadonlySet<string>, clientId: string): SteamLoginRequest | null {
  const state = query.get('state');
  const challenge = query.get('code_challenge');
  const redirectUri = query.get('redirect_uri');
  if (query.get('client_id') !== clientId || query.get('code_challenge_method') !== 'S256'
      || query.get('response_type') !== 'code' || !isRandomKey(challenge)
      || !state || !/^[\w.~-]{24,128}$/.test(state) || !redirectUri) return null;
  for (const field of ['client_id', 'response_type', 'code_challenge_method', 'code_challenge', 'state', 'redirect_uri']) {
    if (query.getAll(field).length !== 1) return null;
  }
  try {
    const url = new URL(redirectUri);
    if (!allowedOrigins.has(url.origin) || redirectUri !== `${url.origin}/callback`) return null;
  } catch {
    return null;
  }
  return { clientId, codeChallenge: challenge, codeChallengeMethod: 'S256', redirectUri, state };
}

export function steamAuthorizationUrl(returnTo: string) {
  const url = new URL(STEAM_ENDPOINT);
  url.search = new URLSearchParams({
    'openid.ns': OPENID,
    'openid.mode': 'checkid_setup',
    'openid.return_to': returnTo,
    'openid.realm': new URL(returnTo).origin,
    'openid.claimed_id': SELECT_ID,
    'openid.identity': SELECT_ID,
  }).toString();
  return url.toString();
}

export async function verifySteamIdentity(query: URLSearchParams, returnTo: string, send = fetch, now = Date.now()): Promise<string | null> {
  for (const name of query.keys()) {
    if (name.startsWith('openid.') && query.getAll(name).length !== 1) return null;
  }
  const claimed = query.get('openid.claimed_id');
  const steamId = /^https?:\/\/steamcommunity\.com\/openid\/id\/([1-9]\d{16,19})$/.exec(claimed ?? '')?.[1];
  if (!steamId || BigInt(steamId) > 18_446_744_073_709_551_615n || query.get('openid.identity') !== claimed
    || query.get('openid.ns') !== OPENID || query.get('openid.mode') !== 'id_res'
    || query.get('openid.op_endpoint') !== STEAM_ENDPOINT || query.get('openid.return_to') !== returnTo
    || !query.get('openid.sig') || !query.get('openid.assoc_handle')) return null;

  const signedFields = new Set((query.get('openid.signed') ?? '').split(','));
  if (!['op_endpoint', 'claimed_id', 'identity', 'return_to', 'response_nonce', 'assoc_handle']
    .every(field => signedFields.has(field))) return null;
  const nonce = query.get('openid.response_nonce') ?? '';
  const nonceTime = Date.parse(nonce.slice(0, 20));
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z[!-~]*$/.test(nonce) || nonce.length > 255
    || !Number.isFinite(nonceTime) || now - nonceTime > REQUEST_TTL_SECONDS * 1000 || nonceTime - now > 60_000) return null;

  // Verify with Valve's fixed HTTPS endpoint. The signed return URL contains a
  // single-use request ID, so a valid assertion cannot authenticate another flow.
  const proof = new URLSearchParams();
  for (const [name, value] of query) {
    if (name.startsWith('openid.')) proof.set(name, value);
  }
  proof.set('openid.mode', 'check_authentication');
  const response = await send(STEAM_ENDPOINT, {
    method: 'POST', body: proof, redirect: 'error', signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) return null;
  const lines = (await response.text()).split(/\r?\n/);
  return lines.includes('is_valid:true') ? steamId : null;
}

export function registerSteamLogin(app: Hono, issuerUrl: string, allowedOrigins: ReadonlySet<string>, clientId: string) {
  const callbackUrl = new URL(CALLBACK_PATH, issuerUrl);
  const cookie = { path: CALLBACK_PATH, httpOnly: true, secure: callbackUrl.protocol === 'https:', sameSite: 'Lax' as const };
  const callbackFor = (requestId: string) => `${callbackUrl.href}?request=${requestId}`;

  app.get('/auth/steam/start', async (c) => {
    c.header('Cache-Control', 'no-store');
    const authorization = readSteamLoginRequest(new URL(c.req.url).searchParams, allowedOrigins, clientId);
    if (!authorization) return c.text('Invalid Steam sign-in request. Start again from the game.', 400);
    const requestId = randomKey();
    const browserKey = randomKey();
    await db.storeSteamLogin(requestId, hash(browserKey), authorization);
    setCookie(c, requestCookie(requestId), browserKey, { ...cookie, maxAge: REQUEST_TTL_SECONDS });
    return c.redirect(steamAuthorizationUrl(callbackFor(requestId)));
  });

  app.get(CALLBACK_PATH, async (c) => {
    c.header('Cache-Control', 'no-store');
    c.header('Referrer-Policy', 'no-referrer');
    const query = new URL(c.req.url).searchParams;
    const requestId = query.get('request');
    if (!isRandomKey(requestId) || query.getAll('request').length !== 1) {
      return c.text('Steam sign-in expired. Start again from the game.', 400);
    }
    const cookieName = requestCookie(requestId);
    const browserKey = getCookie(c, cookieName);
    if (!isRandomKey(browserKey)) return c.text('Steam sign-in expired. Start again from the game.', 400);
    const authorization = await db.consumeSteamLogin(requestId, hash(browserKey));
    if (!authorization) return c.text('Steam sign-in expired. Start again from the game.', 400);
    deleteCookie(c, cookieName, cookie);
    const { state, ...codeData } = authorization;
    const result = new URL(codeData.redirectUri);
    result.searchParams.set('state', state);
    if (query.get('openid.mode') === 'cancel') {
      result.searchParams.set('error', 'access_denied');
      return c.redirect(result.href);
    }
    try {
      const steamId = await verifySteamIdentity(query, callbackFor(requestId));
      if (!steamId) {
        result.searchParams.set('error', 'steam_verification_failed');
      } else {
        const code = randomUUID();
        await db.storeAuthCode(code, { ...codeData, userId: `steam:${steamId}` });
        result.searchParams.set('code', code);
      }
    } catch (error) {
      console.error('[Steam] Sign-in verification unavailable:', error instanceof Error ? error.name : 'unknown error');
      result.searchParams.set('error', 'temporarily_unavailable');
    }
    return c.redirect(result.href);
  });
}
