// Optional access gate for internet deployments.
// Set SANTA_ACCESS_KEY and every page, API call and WebSocket needs it. Open the "magic link"
// (…/?key=SECRET) once per device: it sets a long-lived cookie and redirects to the clean URL.
// Without SANTA_ACCESS_KEY (local / LAN use) everything stays open, exactly as before.
import crypto from 'node:crypto';

export const COOKIE = 'santa_k';

function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

export function readCookie(header, name = COOKIE) {
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) {
      try {
        return decodeURIComponent(part.slice(i + 1).trim());
      } catch {
        return '';
      }
    }
  }
  return '';
}

export function isHttps(req) {
  return String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https' || !!req.socket?.encrypted;
}

/** Public origin as the browser sees it (behind Render/Fly/etc. proxies), or null when not proxied. */
export function publicOrigin(req) {
  const env = process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL;
  if (env) return env.replace(/\/+$/, '');
  const fwdHost = req.headers['x-forwarded-host'] || (req.headers['x-forwarded-proto'] ? req.headers.host : '');
  if (!fwdHost) return null;
  return `${isHttps(req) ? 'https' : 'http'}://${String(fwdHost).split(',')[0].trim()}`;
}

/**
 * Decide what to do with a request.
 * @returns {{ok:true} | {ok:false, redirect?:string, setCookie?:string}}
 */
export function checkAccess(req, url, key = process.env.SANTA_ACCESS_KEY || '') {
  if (!key) return { ok: true };
  if (url.pathname === '/api/health') return { ok: true };
  const given = url.searchParams.get('key');
  if (given != null) {
    if (!safeEqual(given, key)) return { ok: false };
    url.searchParams.delete('key');
    const qs = url.searchParams.toString();
    const cookie = `${COOKIE}=${encodeURIComponent(key)}; Path=/; Max-Age=${60 * 60 * 24 * 60}; HttpOnly; SameSite=Lax${isHttps(req) ? '; Secure' : ''}`;
    return { ok: false, redirect: `${url.pathname}${qs ? `?${qs}` : ''}`, setCookie: cookie };
  }
  return safeEqual(readCookie(req.headers.cookie), key) ? { ok: true } : { ok: false };
}

export const LOCKED_PAGE = `<!doctype html><meta name=viewport content="width=device-width,initial-scale=1">
<title>North Pole 🔒</title><body style="margin:0;display:grid;place-items:center;height:100vh;background:#0b1d3a;color:#fff8e7;font:20px system-ui;text-align:center">
<div><div style="font-size:80px">🎅🔒</div><p>The North Pole is locked.<br>Open the <b>magic link</b> (the one with <code>?key=</code>) on this device.</p></div>`;
