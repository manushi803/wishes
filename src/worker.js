/**
 * wishes.manushichoksi.com — Cloudflare Worker
 *
 *   /                         landing page
 *   /sorry/<slug>             a sorry note
 *   /birthday/<slug>          a birthday wish
 *   /letter/<slug>            a letter
 *   /admin                    your dashboard (password protected)
 *   /preview                  the viewer, fed live by /admin (no tracking)
 *   /api/...                  JSON API → proxied to your Google Apps Script
 *
 * Secrets (Cloudflare → Worker → Settings → Variables and Secrets):
 *   APPS_SCRIPT_URL     the Apps Script web-app URL (ends in /exec)
 *   APPS_SCRIPT_SECRET  the API secret shown by 💌 Wishes → Show API secret
 *   ADMIN_PASSWORD      the password for /admin
 */

/* ------------------------------------------------------------------
   SETTINGS. Values saved in Cloudflare (Variables and Secrets) win;
   if Cloudflare has none, these are used. Keep this repo PRIVATE.
   ------------------------------------------------------------------ */
const DEFAULTS = {
  APPS_SCRIPT_URL: 'https://script.google.com/macros/s/AKfycbz1lQUSRv9zN7k-qi79__uf4um2edqX5lRBd4z7amu-o1PvC5JaF0CDa_VsCZNWr3qwYA/exec',
  APPS_SCRIPT_SECRET: 'c08ac7276c70ff49b7a42a73ba0b2cc51a7d3284b081c4e4',   // must match API_SECRET in Code.gs
  ADMIN_PASSWORD: '270707'
};
function cfg(env) {
  const get = k => { const v = String(env[k] ?? '').trim(); return v || (String(DEFAULTS[k]).startsWith('PASTE_') ? '' : String(DEFAULTS[k]).trim()); };
  const src = k => String(env[k] ?? '').trim() ? 'Cloudflare' : 'worker.js';
  return { ASSETS: env.ASSETS, APPS_SCRIPT_URL: get('APPS_SCRIPT_URL'), APPS_SCRIPT_SECRET: get('APPS_SCRIPT_SECRET'), ADMIN_PASSWORD: get('ADMIN_PASSWORD'), src };
}

const NOTE_PATH = /^\/(sorry|birthday|letter)\/([a-z0-9-]{2,60})\/?$/;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ADMIN_ACTIONS = new Set(['list', 'save', 'remove', 'replies', 'reply']);
const COOKIE = 'wishes_admin';
const SESSION_DAYS = 14;
const enc = new TextEncoder();

export default {
  async fetch(req, rawEnv, ctx) {
    const env = cfg(rawEnv);
    const url = new URL(req.url);
    const p = url.pathname;
    try {
      if (p.startsWith('/api/')) return await api(req, env, ctx, url);

      if (p === '/admin' || p === '/admin/')
        return serve(env, req, '/admin.html', { 'cache-control': 'no-store', 'x-frame-options': 'DENY', 'x-robots-tag': 'noindex, nofollow' });

      if (p === '/preview')
        return serve(env, req, '/note.html', { 'cache-control': 'no-store', 'x-frame-options': 'SAMEORIGIN', 'x-robots-tag': 'noindex, nofollow' });

      if (NOTE_PATH.test(p))
        return serve(env, req, '/note.html', { 'x-robots-tag': 'noindex, nofollow', 'referrer-policy': 'no-referrer', 'x-frame-options': 'SAMEORIGIN' });

      if (/^\/(sorry|birthday|letter)\/?$/.test(p)) return Response.redirect(url.origin + '/', 302);

      if (p === '/' || p === '/index.html') return serve(env, req, '/index.html');

      if (/^\/(note|admin)\.html$/.test(p)) return new Response('Not found', { status: 404 });
      return env.ASSETS.fetch(req);
    } catch (e) {
      return json({ ok: false, error: 'server' }, 500);
    }
  }
};

/* ---------------- static files ---------------- */
async function serve(env, req, path, extra = {}) {
  const res = await env.ASSETS.fetch(new Request(new URL(path, req.url)));
  const out = new Response(res.body, res);
  out.headers.set('x-content-type-options', 'nosniff');
  for (const [k, v] of Object.entries(extra)) out.headers.set(k, v);
  return out;
}

const json = (data, status = 200, extra = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extra }
  });

async function readBody(req) {
  const t = await req.text();
  if (t.length > 40000) return null;
  try { return JSON.parse(t); } catch { return null; }
}

/* ---------------- Apps Script bridge ---------------- */
async function gas(env, action, data = {}) {
  // Apps Script answers a POST with a 302 to script.googleusercontent.com, where the result waits.
  // Follow that hop ourselves as a plain GET (more reliable than automatic redirects).
  let res = await fetch(env.APPS_SCRIPT_URL, {
    method: 'POST',
    headers: { 'content-type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ ...data, action, secret: env.APPS_SCRIPT_SECRET }),
    redirect: 'manual'
  });
  for (let hop = 0; hop < 4 && res.status >= 300 && res.status < 400; hop++) {
    const loc = res.headers.get('location');
    if (!loc) break;
    res = await fetch(new URL(loc, env.APPS_SCRIPT_URL).toString(), { method: 'GET', redirect: 'manual' });
  }
  const text = await res.text();
  try { return JSON.parse(text); } catch {
    const t = text.slice(0, 4000);
    const why =
      /accounts\.google\.com|ServiceLogin|Sign in/i.test(t) ? 'Google asked for a sign-in: set the deployment to Who has access = "Anyone" (not "Anyone with Google account")' :
      /Script function not found: doPost/i.test(t) ? 'The deployment runs old code: Deploy → Manage deployments → ✏️ → New version → Deploy' :
      /Authorization is required|authorization/i.test(t) ? 'The script needs permission: in Apps Script run any function (e.g. setup) once and click Allow, then deploy a New version' :
      /not found|404|Sorry, unable to open the file/i.test(t) || res.status === 404 ? 'The /exec URL is wrong or that deployment was deleted' :
      `Google answered with HTTP ${res.status}, not data. Page said: "${(t.match(/<title>([^<]*)/i)?.[1] || '').trim()} ${t.replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 220)}"`;
    return { ok: false, error: 'backend: ' + why };
  }
}

/* ---------------- API ---------------- */
async function api(req, env, ctx, url) {
  const p = url.pathname, m = req.method;
  let mm;

  // Health check: open /api/health in a browser to see what's missing (never shows the values)
  if (p === '/api/health') {
    const out = {
      worker: 'running',
      APPS_SCRIPT_URL: env.APPS_SCRIPT_URL ? (/^https:\/\/script\.google\.com\/macros\/s\/.+\/exec$/.test(env.APPS_SCRIPT_URL) ? `set (from ${env.src('APPS_SCRIPT_URL')})` : 'set, but it should end in /exec') : 'MISSING',
      APPS_SCRIPT_SECRET: env.APPS_SCRIPT_SECRET ? `set (from ${env.src('APPS_SCRIPT_SECRET')})` : 'MISSING: paste it into DEFAULTS in src/worker.js',
      ADMIN_PASSWORD: env.ADMIN_PASSWORD ? `set (${env.ADMIN_PASSWORD.length} characters, from ${env.src('ADMIN_PASSWORD')})` : 'MISSING'
    };
    if (env.APPS_SCRIPT_URL && env.APPS_SCRIPT_SECRET) {
      try {
        const d = await gas(env, 'ping');
        out.apps_script = d.error === 'unknown action' ? 'connected ✓'
          : d.error === 'unauthorized' ? 'reached, but APPS_SCRIPT_SECRET does not match the sheet (💌 Wishes → Show API secret)'
          : String(d.error || 'unexpected answer').startsWith('backend: ') ? 'NOT WORKING: ' + d.error.slice(9)
          : 'reached, but got an unexpected answer (' + (d.error || '?') + '): deploy a New version of the script';
      } catch (e) { out.apps_script = 'could not reach the script URL'; }
    }
    return json(out);
  }

  // Admin auth (works even before the Apps Script is connected)
  if (m === 'POST' && p === '/api/admin/login') {
    const b = await readBody(req);
    if (!env.ADMIN_PASSWORD) return json({ ok: false, error: 'no-password-set' }, 503);
    const rl = await failures(req);
    if (rl.n >= 8) return json({ ok: false, error: 'locked' }, 429);
    if (!(await same(String(b?.password || '').trim(), env.ADMIN_PASSWORD))) {
      await rl.add();
      await new Promise(r => setTimeout(r, 700));
      return json({ ok: false, error: 'wrong' }, 401);
    }
    const exp = Math.floor(Date.now() / 1000) + SESSION_DAYS * 86400;
    const tok = `${exp}.${await sign(env, String(exp))}`;
    return json({ ok: true }, 200, {
      'set-cookie': `${COOKIE}=${tok}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${SESSION_DAYS * 86400}`
    });
  }
  if (p === '/api/admin/logout')
    return json({ ok: true }, 200, { 'set-cookie': `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0` });
  if (p === '/api/admin/me') return json({ ok: await isAdmin(req, env) });

  if (!env.APPS_SCRIPT_URL || !env.APPS_SCRIPT_SECRET) return json({ ok: false, error: 'not-configured' }, 503);

  // Public: read a note
  if (m === 'GET' && (mm = p.match(/^\/api\/note\/([a-z0-9-]{2,60})$/))) {
    const d = await gas(env, 'get', { slug: mm[1] });
    return d.ok ? json({ ok: true, note: d.note }) : json({ ok: false }, 404);
  }

  // Public: visit events (open / step / choice / finish / replyseen)
  if (m === 'POST' && p === '/api/event') {
    const b = await readBody(req);
    if (!b || !SLUG.test(String(b.slug || ''))) return json({ ok: false }, 400);
    if (await isAdmin(req, env)) return json({ ok: true, skipped: 'admin' }); // your own opens never count
    ctx.waitUntil(gas(env, 'event', {
      slug: b.slug, ev: String(b.ev || '').slice(0, 20), v: String(b.v || '').slice(0, 100), dev: device(req)
    }));
    return json({ ok: true });
  }

  // Public: they write back to you
  if (m === 'POST' && p === '/api/message') {
    const b = await readBody(req);
    if (!b || !SLUG.test(String(b.slug || ''))) return json({ ok: false }, 400);
    const text = String(b.text || '').trim().slice(0, 1000);
    if (!text) return json({ ok: false, error: 'empty' }, 400);
    return json(await gas(env, 'message', {
      slug: b.slug, text, contact: String(b.contact || '').trim().slice(0, 150), dev: device(req)
    }));
  }

  // Admin actions
  if (m === 'POST' && (mm = p.match(/^\/api\/admin\/([a-z]+)$/)) && ADMIN_ACTIONS.has(mm[1])) {
    if (!(await isAdmin(req, env))) return json({ ok: false, error: 'unauthorized' }, 401);
    const b = (await readBody(req)) || {};
    delete b.secret; delete b.action;
    return json(await gas(env, mm[1], b));
  }

  return json({ ok: false, error: 'not-found' }, 404);
}

/* ---------------- auth helpers ---------------- */
// 8 wrong passwords from one network → locked out for 15 minutes
async function failures(req) {
  const ip = req.headers.get('cf-connecting-ip') || 'local';
  const key = new Request('https://login-limit.wishes/' + encodeURIComponent(ip));
  let n = 0;
  try { const hit = await caches.default.match(key); if (hit) n = Number(await hit.text()) || 0; } catch (e) {}
  return { n, add: async () => { try { await caches.default.put(key, new Response(String(n + 1), { headers: { 'cache-control': 'max-age=900' } })); } catch (e) {} } };
}
async function same(a, b) {
  const [ha, hb] = await Promise.all([a, b].map(s => crypto.subtle.digest('SHA-256', enc.encode(s))));
  return crypto.subtle.timingSafeEqual(ha, hb);
}
const hmacKey = env => crypto.subtle.importKey(
  'raw', enc.encode(`${env.ADMIN_PASSWORD}|${env.APPS_SCRIPT_SECRET}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));

async function sign(env, data) {
  return b64u(await crypto.subtle.sign('HMAC', await hmacKey(env), enc.encode(data)));
}
async function isAdmin(req, env) {
  if (!env.ADMIN_PASSWORD) return false;
  const c = (req.headers.get('cookie') || '').split(/;\s*/).find(x => x.startsWith(COOKIE + '='));
  if (!c) return false;
  const [exp, sig] = c.slice(COOKIE.length + 1).split('.');
  if (!exp || !sig || Number(exp) < Date.now() / 1000) return false;
  try { return await crypto.subtle.verify('HMAC', await hmacKey(env), unb64u(sig), enc.encode(exp)); }
  catch { return false; }
}

function device(req) {
  const u = req.headers.get('user-agent') || '';
  const os = /iPhone/.test(u) ? 'iPhone' : /iPad/.test(u) ? 'iPad' : /Android/.test(u) ? 'Android'
    : /Windows/.test(u) ? 'Windows' : /Mac OS/.test(u) ? 'Mac' : /Linux/.test(u) ? 'Linux' : 'Other';
  const br = /Instagram/.test(u) ? 'Instagram' : /WhatsApp/.test(u) ? 'WhatsApp' : /FBAN|FBAV/.test(u) ? 'Facebook'
    : /Edg\//.test(u) ? 'Edge' : /CriOS|Chrome/.test(u) ? 'Chrome' : /FxiOS|Firefox/.test(u) ? 'Firefox' : /Safari/.test(u) ? 'Safari' : '';
  return os + (br ? ' · ' + br : '');
}
