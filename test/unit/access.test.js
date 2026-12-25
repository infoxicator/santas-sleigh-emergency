import { describe, it, expect, afterEach } from 'vitest';
import { checkAccess, readCookie, publicOrigin, COOKIE } from '../../server/access.js';

const req = (headers = {}) => ({ headers, socket: {} });
const u = (p) => new URL(p, 'http://host');

describe('access gate', () => {
  afterEach(() => {
    delete process.env.PUBLIC_URL;
    delete process.env.RENDER_EXTERNAL_URL;
  });

  it('is wide open when no key is configured (local/LAN use)', () => {
    expect(checkAccess(req(), u('/parent'), '')).toEqual({ ok: true });
  });

  it('locks pages, APIs and sockets without the cookie', () => {
    expect(checkAccess(req(), u('/'), 'elf').ok).toBe(false);
    expect(checkAccess(req(), u('/api/config'), 'elf').ok).toBe(false);
    expect(checkAccess(req({ cookie: `${COOKIE}=nope` }), u('/ws?room=x'), 'elf').ok).toBe(false);
  });

  it('keeps the health check open for the host', () => {
    expect(checkAccess(req(), u('/api/health'), 'elf').ok).toBe(true);
  });

  it('magic link sets a secure cookie and redirects to the clean URL, keeping other params', () => {
    const r = checkAccess(req({ 'x-forwarded-proto': 'https' }), u('/parent?key=elf&room=tree'), 'elf');
    expect(r.ok).toBe(false);
    expect(r.redirect).toBe('/parent?room=tree');
    expect(r.setCookie).toMatch(/^santa_k=elf;.*HttpOnly.*SameSite=Lax; Secure$/);
  });

  it('rejects a wrong magic key without setting a cookie', () => {
    const r = checkAccess(req(), u('/?key=grinch'), 'elf');
    expect(r).toEqual({ ok: false });
  });

  it('accepts the cookie among others', () => {
    expect(checkAccess(req({ cookie: `a=1; ${COOKIE}=elf; b=2` }), u('/'), 'elf').ok).toBe(true);
    expect(readCookie('x=1;santa_k=a%20b')).toBe('a b');
  });

  it('works out the public origin behind a proxy', () => {
    expect(publicOrigin(req({ host: 'localhost:5173' }))).toBeNull();
    expect(publicOrigin(req({ host: 'santa.onrender.com', 'x-forwarded-proto': 'https' }))).toBe('https://santa.onrender.com');
    process.env.RENDER_EXTERNAL_URL = 'https://sleigh.onrender.com/';
    expect(publicOrigin(req())).toBe('https://sleigh.onrender.com');
  });
});
