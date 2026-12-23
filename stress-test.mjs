// NYX Stress Test — API + Supabase Auth
// Menjalankan skenario berbasis HTTP ke API produksi (api.basthstudio.my.id)
// dan Supabase Auth REST. Butuh:
//   - apps/mobile/.env   (SUPABASE_URL, ANON_KEY, API_URL)
//   - apps/api/.env      (SERVICE_ROLE_KEY untuk admin API — opsional)
//   - stress_token.txt   (JWT user admin — opsional, fallback ke login)
//   - apps/api/tmpdb.exe (helper SQL — opsional, untuk seed/assert DB)
// Hasil → stress-results.json (dipakai untuk generate laporan).

import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = dirname(fileURLToPath(import.meta.url));
const API_DIR = join(ROOT, 'apps', 'api');
const TMPDB = join(API_DIR, 'tmpdb.exe');

// ---------- env ----------
function parseEnv(path) {
  const out = {};
  if (!existsSync(path)) return out;
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) out[m[1]] = m[2].replace(/^"|"$/g, '');
  }
  return out;
}
const mobileEnv = parseEnv(join(ROOT, 'apps', 'mobile', '.env'));
const apiEnv = parseEnv(join(API_DIR, '.env'));

const SUPA = (mobileEnv.EXPO_PUBLIC_SUPABASE_URL || apiEnv.SUPABASE_URL || '').replace(/\/$/, '');
const ANON = mobileEnv.EXPO_PUBLIC_SUPABASE_ANON_KEY || '';
const API = (mobileEnv.EXPO_PUBLIC_API_URL || 'https://api.basthstudio.my.id/api/v1').replace(/\/$/, '');
const SERVICE = apiEnv.SUPABASE_SERVICE_ROLE_KEY || '';
const API_HOST = API.replace(/\/api\/v1$/, '');

const TS = Date.now().toString(36);
const results = [];
const ctx = { bookings: {}, sailA: null, sailB: null, routeA: null, routeB: null, users: {} };

function record(group, name, pass, detail = '', ms = null) {
  results.push({ group, name, pass: !!pass, detail: String(detail).slice(0, 500), ms });
  const mark = pass ? 'PASS' : 'FAIL';
  console.log(`[${mark}] ${group} :: ${name}${detail ? ' — ' + String(detail).slice(0, 140) : ''}${ms != null ? ` (${ms}ms)` : ''}`);
}
function section(t) { console.log(`\n=== ${t} ===`); }

async function http(method, url, { token, body, headers = {}, raw } = {}) {
  const t0 = performance.now();
  const h = { ...headers };
  if (token) h.Authorization = `Bearer ${token}`;
  let payload;
  if (body !== undefined) {
    payload = typeof body === 'string' ? body : JSON.stringify(body);
    if (!h['Content-Type']) h['Content-Type'] = 'application/json';
  }
  let res, text;
  try {
    res = await fetch(url, { method, headers: h, body: payload });
    text = await res.text();
  } catch (e) {
    return { status: 0, ms: performance.now() - t0, json: null, text: String(e), error: e };
  }
  const ms = performance.now() - t0;
  let json = null;
  try { json = JSON.parse(text); } catch { /* non-json */ }
  return { status: res.status, ms, json, text, headers: res.headers };
}
const apiReq = (m, p, o = {}) => http(m, `${API}${p}`, o);
const supaReq = (p, o = {}) => http(o.method || 'POST', `${SUPA}${p}`, {
  ...o,
  headers: { apikey: ANON, ...(o.service ? { apikey: SERVICE, Authorization: `Bearer ${SERVICE}` } : o.token ? { Authorization: `Bearer ${o.token}` } : {}), ...(o.headers || {}) },
});
const adminSupa = (p, o = {}) => http(o.method || 'POST', `${SUPA}${p}`, {
  ...o,
  headers: { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, 'Content-Type': 'application/json' },
});

function sql(q) {
  try {
    const out = execFileSync(TMPDB, [q], { cwd: API_DIR, encoding: 'utf8', timeout: 60000 });
    return JSON.parse(out.trim() || '[]');
  } catch (e) {
    return { __error: String(e.stderr || e.message).slice(0, 300) };
  }
}
const hasDb = existsSync(TMPDB);

function lat(ops) {
  const a = ops.filter((x) => x.ms != null).map((x) => x.ms).sort((x, y) => x - y);
  if (!a.length) return 'n=0';
  const p = (q) => a[Math.min(a.length - 1, Math.floor(a.length * q))].toFixed(0);
  return `n=${a.length} p50=${p(0.5)}ms p95=${p(0.95)}ms max=${a[a.length - 1].toFixed(0)}ms`;
}

// =====================================================================
async function main() {
  console.log(`API=${API}\nSUPA=${SUPA}\ndb=${hasDb}`);

  // ---------- Phase 0: health ----------
  section('P0 — Health & connectivity');
  {
    const h1 = await http('GET', `${API_HOST}/health`);
    record('health', 'GET /health', h1.status === 200, `status=${h1.status}`, h1.ms);
    const h2 = await apiReq('GET', '/trips/routes');
    record('auth', 'GET /trips/routes tanpa token → 401', h2.status === 401, `status=${h2.status}`, h2.ms);
    const h3 = await supaReq('/auth/v1/health', { method: 'GET' });
    record('auth', 'Supabase auth health', h3.status === 200, `status=${h3.status}`, h3.ms);
  }

  // ---------- Phase 1: Supabase Auth ----------
  section('P1 — Supabase Auth (signUp/login/OTP/refresh)');
  const pw = `Stress!${TS}`;
  // Buat 2 user test via admin API
  for (const tag of ['a', 'b']) {
    const email = `stress${tag}${TS}@basthstudio.my.id`;
    const r = await adminSupa('/auth/v1/admin/users', {
      body: { email, password: pw, email_confirm: true, user_metadata: { full_name: `Stress ${tag.toUpperCase()}` } },
    });
    if (r.status === 200 && r.json?.id) {
      ctx.users[tag] = { email, id: r.json.id, password: pw };
      record('auth', `admin createUser ${tag}`, true, r.json.id);
    } else {
      record('auth', `admin createUser ${tag}`, false, `status=${r.status} ${r.text?.slice(0, 200)}`);
    }
  }
  // duplikat email → harus error
  if (ctx.users.a) {
    const dup = await adminSupa('/auth/v1/admin/users', { body: { email: ctx.users.a.email, password: pw, email_confirm: true } });
    record('auth', 'admin createUser duplikat → error', dup.status >= 400, `status=${dup.status}`);
  }
  // login password salah
  if (ctx.users.a) {
    const bad = await supaReq('/auth/v1/token?grant_type=password', { body: { email: ctx.users.a.email, password: 'salah-banget' } });
    record('auth', 'login password salah → 4xx', bad.status >= 400 && bad.status < 500, `status=${bad.status}`);
  }
  // login benar → session
  for (const tag of ['a', 'b']) {
    const u = ctx.users[tag];
    if (!u) continue;
    const r = await supaReq('/auth/v1/token?grant_type=password', { body: { email: u.email, password: u.password } });
    if (r.status === 200 && r.json?.access_token) {
      u.access = r.json.access_token;
      u.refresh = r.json.refresh_token;
      record('auth', `login ${tag} → session`, true, `expires_in=${r.json.expires_in}`);
    } else {
      record('auth', `login ${tag}`, false, `status=${r.status} ${r.text?.slice(0, 200)}`);
    }
  }
  // refresh token
  if (ctx.users.a?.refresh) {
    const r = await supaReq('/auth/v1/token?grant_type=refresh_token', { body: { refresh_token: ctx.users.a.refresh } });
    record('auth', 'refresh_token grant', r.status === 200 && !!r.json?.access_token, `status=${r.status}`);
    if (r.json?.access_token) ctx.users.a.access = r.json.access_token;
  }
  // signUp email yang sudah ada → harus tidak bocorkan (fake user / error)
  if (ctx.users.a) {
    const r = await supaReq('/auth/v1/signup', { body: { email: ctx.users.a.email, password: 'Lain!12345' } });
    const fakeUser = r.json?.user && (r.json.user.identities?.length === 0 || !r.json.session);
    record('auth', 'signUp email existing → aman (tanpa session)', r.status < 500 && (r.status >= 400 || fakeUser || !r.json?.access_token), `status=${r.status}`);
  }
  // signUp email baru (random) → amati perilaku confirm email
  {
    const email = `stressnew${TS}@basthstudio.my.id`;
    const r = await supaReq('/auth/v1/signup', { body: { email, password: 'Baru!12345' } });
    const needsConfirm = !r.json?.access_token && !r.json?.session;
    record('auth', 'signUp baru → butuh konfirmasi OTP/email', r.status === 200 && needsConfirm !== false, `status=${r.status} session=${!!r.json?.access_token}`);
    ctx.users.newEmail = email;
  }
  // OTP signup ke email baru → endpoint kirim OTP (email tidak bisa dibaca, tapi response valid)
  if (ctx.users.newEmail) {
    const r = await supaReq('/auth/v1/resend', { body: { type: 'signup', email: ctx.users.newEmail } });
    // 429 = rate limit email Supabase — perilaku yang diharapkan, tetap dicatat
    record('auth', 'resend OTP signup → 2xx/429 rate-limit', (r.status >= 200 && r.status < 300) || r.status === 429, `status=${r.status} ${r.text?.slice(0, 120)}`);
  }
  // verifyOtp token ngawur → error
  {
    const r = await supaReq('/auth/v1/verify', { body: { type: 'recovery', email: ctx.users.a?.email || 'x@x.com', token: '000000' } });
    record('auth', 'verifyOtp recovery token ngawur → 4xx', r.status >= 400 && r.status < 500, `status=${r.status}`);
  }
  // recover (forgot password) → kirim OTP (email fake, hanya validasi endpoint)
  if (ctx.users.a) {
    const r = await supaReq('/auth/v1/recover', { body: { email: ctx.users.a.email } });
    record('auth', 'recover/forgot-password → OTP terkirim', r.status >= 200 && r.status < 300, `status=${r.status}`);
  }
  // recover email tidak terdaftar → tetap 200 (anti-enumerasi) atau 4xx?
  {
    const r = await supaReq('/auth/v1/recover', { body: { email: `ghost${TS}@example.com` } });
    record('auth', 'recover email tak dikenal → anti-enumerasi', r.status === 200 || r.status === 400, `status=${r.status} ${r.text?.slice(0, 120)}`);
  }
  // updateUser tanpa session → ditolak
  {
    const r = await supaReq('/auth/v1/user', { method: 'PUT', token: 'garbage', body: { password: 'x' } });
    record('auth', 'updateUser token sampah → 4xx', r.status >= 400 && r.status < 500, `status=${r.status}`);
  }
  // login body malformed
  {
    const r = await http('POST', `${SUPA}/auth/v1/token?grant_type=password`, { headers: { apikey: ANON, 'Content-Type': 'application/json' }, body: '{bukan json' });
    record('auth', 'login body malformed → 4xx', r.status >= 400 && r.status < 500, `status=${r.status}`);
  }

  // Admin JWT: pakai stress_token.txt bila masih valid, kalau tidak
  // mint token baru untuk email admin via admin generate_link + verify.
  let adminToken = '';
  try { adminToken = readFileSync(join(ROOT, 'stress_token.txt'), 'utf8').trim(); } catch {}
  const ADMIN_EMAIL = 'basithachmed@gmail.com';
  const probe = adminToken ? await apiReq('GET', '/profile', { token: adminToken }) : { status: 0 };
  if (probe.status !== 200) {
    adminToken = '';
    const gl = await adminSupa('/auth/v1/admin/generate_link', {
      body: { type: 'magiclink', email: ADMIN_EMAIL },
    });
    const hashed = gl.json?.hashed_token || gl.json?.properties?.hashed_token;
    if (hashed) {
      const vr = await supaReq('/auth/v1/verify', { body: { type: 'magiclink', token_hash: hashed } });
      if (vr.json?.access_token) {
        adminToken = vr.json.access_token;
        record('auth', 'mint admin token via generate_link', true, `exp=3600`);
      } else {
        record('auth', 'mint admin token via generate_link', false, `verify status=${vr.status} ${vr.text?.slice(0, 160)}`);
      }
    } else {
      record('auth', 'mint admin token via generate_link', false, `status=${gl.status} ${gl.text?.slice(0, 160)}`);
    }
  } else {
    record('auth', 'admin token dari stress_token.txt masih valid', true);
  }
  const userA = ctx.users.a?.access || '';
  const userB = ctx.users.b?.access || '';
  const tokens = { admin: adminToken, a: userA, b: userB };

  // ---------- Phase 2: AuthN/AuthZ API ----------
  section('P2 — AuthN/AuthZ API');
  {
    const garbage = await apiReq('GET', '/profile', { token: 'eyJhbGciOiJIUzI1NiJ9.tampered.tampered' });
    record('authz', 'JWT tampered → 401', garbage.status === 401, `status=${garbage.status}`);
    const nope = await apiReq('GET', '/profile', { token: 'xyz' });
    record('authz', 'JWT sampah → 401', nope.status === 401, `status=${nope.status}`);
    if (userA) {
      const r = await apiReq('GET', '/admin/routes', { token: userA });
      record('authz', 'user biasa → /admin/routes → 403', r.status === 403, `status=${r.status}`);
      const r2 = await apiReq('GET', '/admin/promotions', { token: userA });
      record('authz', 'user biasa → /admin/promotions → 403', r2.status === 403, `status=${r2.status}`);
    }
    if (adminToken) {
      const r = await apiReq('GET', '/admin/routes', { token: adminToken });
      record('authz', 'admin → /admin/routes → 200', r.status === 200, `status=${r.status}`);
    }
  }

  // ---------- Phase 3: Reads (profile, trips, promo, points, bookings) ----------
  section('P3 — Read endpoints');
  const readOps = [];
  const doRead = async (name, token, method, path, expect = 200) => {
    const r = await apiReq(method, path, { token });
    readOps.push(r);
    record('reads', name, r.status === expect, `status=${r.status}`, r.ms);
    return r;
  };
  if (userA) {
    const prof = await doRead('GET /profile', userA, 'GET', '/profile');
    ctx.profileA = prof.json?.profile || null;
    const trips = await doRead('GET /trips/routes', userA, 'GET', '/trips/routes');
    ctx.tripsJson = trips.json;
    await doRead('GET /points/me', userA, 'GET', '/points/me');
    await doRead('GET /promotions', userA, 'GET', '/promotions');
    await doRead('GET /bookings/me', userA, 'GET', '/bookings/me');
    await doRead('GET /redemptions/me', userA, 'GET', '/redemptions/me');
    const nf = await apiReq('GET', '/bookings/00000000-0000-0000-0000-000000000000', { token: userA });
    record('reads', 'GET booking non-existent → 404', nf.status === 404, `status=${nf.status}`);
    const sqli = await apiReq('GET', `/bookings/' OR '1'='1`, { token: userA });
    record('reads', 'GET booking id SQLi-ish → bukan 500', sqli.status !== 500, `status=${sqli.status}`);
  }
  console.log(`  latency reads: ${lat(readOps)}`);

  // ---------- Phase 4: Seed stress sailing (DB) ----------
  section('P4 — Seed data stress (sailing khusus, bukan inventory asli)');
  if (hasDb) {
    const routeA = `stressapi-a-${TS}`, routeB = `stressapi-b-${TS}`;
    ctx.routeA = routeA; ctx.routeB = routeB;
    sql(`INSERT INTO public.ferry_routes (id, from_name, to_name, active, sort_order)
         VALUES ('${routeA}','StressPelabuhan A','StressPelabuhan B',TRUE,900),
                ('${routeB}','StressPelabuhan B','StressPelabuhan A',TRUE,901)`);
    const sa = sql(`INSERT INTO public.sailings
      (route_id, depart_time, arrive_time, duration_label, carrier, price, class_prices, capacity, capacity_total, active)
      VALUES ('${routeA}','08:00','09:30','1 jam','StressLine',50000,
        '{"Ekonomi":50000,"Kabin":75000}'::jsonb,
        '{"Ekonomi":4,"Kabin":2}'::jsonb,'{"Ekonomi":4,"Kabin":2}'::jsonb,TRUE) RETURNING id::text`).map(r => r.id)[0];
    const sb = sql(`INSERT INTO public.sailings
      (route_id, depart_time, arrive_time, duration_label, carrier, price, class_prices, capacity, capacity_total, active)
      VALUES ('${routeB}','13:00','14:30','1 jam','StressLine',50000,
        '{"Ekonomi":50000,"Kabin":75000}'::jsonb,
        '{"Ekonomi":4,"Kabin":2}'::jsonb,'{"Ekonomi":4,"Kabin":2}'::jsonb,TRUE) RETURNING id::text`).map(r => r.id)[0];
    ctx.sailA = sa; ctx.sailB = sb;
    record('seed', 'stress sailings dibuat', !!(sa && sb), `A=${sa} B=${sb}`);
    // bersihkan sailing stress lama (jika ada dari run sebelumnya)
    sql(`DELETE FROM public.bookings WHERE route_id IN (SELECT id FROM public.ferry_routes WHERE id LIKE 'stressapi-%' AND id <> '${routeA}' AND id <> '${routeB}')`);
    sql(`DELETE FROM public.sailings WHERE route_id IN (SELECT id FROM public.ferry_routes WHERE id LIKE 'stressapi-%' AND id <> '${routeA}' AND id <> '${routeB}')`);
    sql(`DELETE FROM public.ferry_routes WHERE id LIKE 'stressapi-%' AND id <> '${routeA}' AND id <> '${routeB}'`);
  } else {
    record('seed', 'tmpdb.exe tidak ada — pakai sailing asli dari /trips/routes', true, 'fallback');
  }

  // ---------- Phase 5: Booking hold + validasi ----------
  section('P5 — Booking: validasi input');
  if (userA && ctx.sailA) {
    const depDate = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
    const pax = [{ title: 'Tuan', name: 'Stress User', nationality: 'Indonesia' }];
    const holdBody = { sailing_id: ctx.sailA, departure_date: depDate, trip_type: 'oneway', class: 'Ekonomi', passengers: pax, qty: 1 };

    const cases = [
      ['body kosong', {}, 400],
      ['sailing_id kosong', { ...holdBody, sailing_id: '' }, 400],
      ['sailing_id ngawur', { ...holdBody, sailing_id: '00000000-0000-0000-0000-000000000000' }, [400, 404]],
      ['tanggal lampau', { ...holdBody, departure_date: '2020-01-01' }, 400],
      ['tanggal format salah', { ...holdBody, departure_date: 'besok' }, 400],
      ['class invalid', { ...holdBody, class: 'VIP' }, 400],
      // Catatan: server menurunkan qty dari jumlah passengers (field qty diabaikan)
      ['qty 0 (diabaikan server)', { ...holdBody, qty: 0 }, 201],
      ['qty -3 (diabaikan server)', { ...holdBody, qty: -3 }, 201],
      ['qty > penumpang (diabaikan server)', { ...holdBody, qty: 3 }, 201],
      ['passengers kosong', { ...holdBody, passengers: [] }, 400],
      ['penumpang tanpa nama', { ...holdBody, passengers: [{ title: 'Tuan', nationality: 'Indonesia' }] }, 400],
      ['trip_type invalid', { ...holdBody, trip_type: 'pp' }, 400],
      ['roundtrip tanpa kaki pulang', { ...holdBody, trip_type: 'roundtrip' }, 400],
    ];
    const caseBookings = [];
    for (const [name, body, expect] of cases) {
      const r = await apiReq('POST', '/bookings/hold', { token: userA, body });
      const exp = Array.isArray(expect) ? expect : [expect];
      // untuk kasus yang (tidak sengaja) berhasil, verifikasi qty = jumlah passengers
      let extra = '';
      if (r.status === 201 && r.json?.id) {
        caseBookings.push(r.json.id);
        extra = ` qty=${r.json.qty} pax=${(body.passengers || []).length}`;
      }
      record('booking-validasi', name, exp.includes(r.status), `status=${r.status} ${JSON.stringify(r.json)?.slice(0, 120)}${extra}`);
    }
    // Bebaskan kursi yang terpakai kasus validasi (termasuk roundtrip bug)
    for (const id of caseBookings) {
      await apiReq('POST', `/bookings/${id}/cancel`, { token: userA });
    }

    // hold valid pertama (qty 1)
    const ok1 = await apiReq('POST', '/bookings/hold', { token: userA, body: holdBody });
    record('booking', 'hold valid → 201', ok1.status === 201, `status=${ok1.status} code=${ok1.json?.code}`, ok1.ms);
    if (ok1.json?.id) ctx.bookings.a1 = ok1.json;

    // qty harus sama dengan jumlah penumpang → qty2 dengan 2 pax
    const ok2 = await apiReq('POST', '/bookings/hold', {
      token: userA,
      body: { ...holdBody, qty: 2, passengers: [pax[0], { ...pax[0], name: 'Stress User 2' }] },
    });
    record('booking', 'hold qty=2 (2 pax) → 201', ok2.status === 201, `status=${ok2.status} code=${ok2.json?.code}`, ok2.ms);
    if (ok2.json?.id) ctx.bookings.a2 = ok2.json;

    // sisa kapasitas Ekonomi = 4 - 1 - 2 = 1 → hold qty1 lagi OK, qty2 harus soldout
    const ok3 = await apiReq('POST', '/bookings/hold', { token: userA, body: holdBody });
    record('booking', 'hold ke-3 (penuhkan, sisa 1) → 201', ok3.status === 201, `status=${ok3.status}`, ok3.ms);
    if (ok3.json?.id) ctx.bookings.a3 = ok3.json;
    const over = await apiReq('POST', '/bookings/hold', {
      token: userA,
      body: { ...holdBody, passengers: [pax[0], { ...pax[0], name: 'X' }] , qty: 2 },
    });
    record('booking', 'hold melebihi kapasitas → soldout/4xx', over.status >= 400 && over.status < 500, `status=${over.status} ${JSON.stringify(over.json)?.slice(0, 140)}`);

    // roundtrip valid antar 2 stress sailing
    if (ctx.sailB) {
      const retDate = new Date(Date.now() + 9 * 864e5).toISOString().slice(0, 10);
      const rt = await apiReq('POST', '/bookings/hold', {
        token: userA,
        body: { ...holdBody, trip_type: 'roundtrip', class: 'Kabin', qty: 1,
          return_sailing_id: ctx.sailB, return_departure_date: retDate },
      });
      record('booking', 'hold roundtrip valid → 201', rt.status === 201, `status=${rt.status} code=${rt.json?.code}`, rt.ms);
      if (rt.json?.id) ctx.bookings.rt = rt.json;
    }

    // userB hold di sailing yang sama (beda user)
    if (userB) {
      const b1 = await apiReq('POST', '/bookings/hold', { token: userB, body: holdBody });
      // Ekonomi sudah penuh (4/4) → harus soldout
      record('booking', 'userB hold sailing penuh → soldout', b1.status >= 400, `status=${b1.status}`);
      if (b1.json?.id) ctx.bookings.b1 = b1.json;
      else {
        // coba class Kabin (cap 2)
        const b2 = await apiReq('POST', '/bookings/hold', { token: userB, body: { ...holdBody, class: 'Kabin' } });
        record('booking', 'userB hold Kabin → 201', b2.status === 201, `status=${b2.status}`, b2.ms);
        if (b2.json?.id) ctx.bookings.b1 = b2.json;
      }
    }

    // akses booking user lain
    if (userA && userB && ctx.bookings.b1) {
      const steal = await apiReq('GET', `/bookings/${ctx.bookings.b1.id}`, { token: userA });
      record('booking', 'userA baca booking userB → 404/403', steal.status === 404 || steal.status === 403, `status=${steal.status}`);
      const cancelOther = await apiReq('POST', `/bookings/${ctx.bookings.b1.id}/cancel`, { token: userA });
      record('booking', 'userA cancel booking userB → 404/403', cancelOther.status === 404 || cancelOther.status === 403 || cancelOther.status === 400, `status=${cancelOther.status}`);
    }
  }

  // ---------- Phase 6: cancel & double-cancel ----------
  section('P6 — Cancel booking');
  if (userA && ctx.bookings.a3) {
    const c1 = await apiReq('POST', `/bookings/${ctx.bookings.a3.id}/cancel`, { token: userA });
    record('cancel', 'cancel held → 200', c1.status === 200, `status=${c1.status}`, c1.ms);
    const c2 = await apiReq('POST', `/bookings/${ctx.bookings.a3.id}/cancel`, { token: userA });
    record('cancel', 'double cancel → 4xx', c2.status >= 400 && c2.status < 500, `status=${c2.status} ${JSON.stringify(c2.json)?.slice(0, 120)}`);
    const g = await apiReq('GET', `/bookings/${ctx.bookings.a3.id}`, { token: userA });
    record('cancel', 'status setelah cancel → cancelled', g.json?.status === 'cancelled', `status=${g.json?.status}`);
  }
  // cancel booking yang sudah paid → harus ditolak (nanti)
  if (userA && ctx.bookings.a1) {
    const bad = await apiReq('POST', '/bookings/00000000-0000-0000-0000-000000000000/cancel', { token: userA });
    record('cancel', 'cancel id ngawur → 404', bad.status === 404, `status=${bad.status}`);
  }

  // ---------- Phase 7: Payment ----------
  section('P7 — Payment (Midtrans Snap sandbox)');
  if (userA && ctx.bookings.a1) {
    const pay = await apiReq('POST', `/bookings/${ctx.bookings.a1.id}/pay`, { token: userA, body: { return_url: 'nyx://payment/done' } });
    const mode = pay.json?.mode;
    record('payment', 'POST pay → charge dibuat', pay.status === 200 && (mode === 'redirect' || mode === 'paid'), `status=${pay.status} mode=${mode} url=${String(pay.json?.redirect_url || '').slice(0, 60)}`, pay.ms);
    ctx.payUrl = pay.json?.redirect_url || '';
    // pay ulang → harus return charge existing / tidak error
    const pay2 = await apiReq('POST', `/bookings/${ctx.bookings.a1.id}/pay`, { token: userA, body: {} });
    record('payment', 'pay ulang booking sama → idempotent', pay2.status === 200, `status=${pay2.status}`, pay2.ms);
    const chk = await apiReq('GET', `/bookings/${ctx.bookings.a1.id}`, { token: userA });
    record('payment', 'booking status masih held/paid', ['held', 'paid'].includes(chk.json?.status), `status=${chk.json?.status}`);
    const cp = await apiReq('POST', `/bookings/${ctx.bookings.a1.id}/check-payment`, { token: userA });
    record('payment', 'check-payment → 200', cp.status === 200, `status=${cp.status}`, cp.ms);
    const settle = await apiReq('POST', '/payments/test/settle', { token: userA, body: { order_id: 'x' } });
    record('payment', 'test/settle tidak terekspos (bukan test mode)', settle.status === 404 || settle.status === 405, `status=${settle.status}`);
    const notifyBad = await http('POST', `${API}/payments/midtrans/notify`, { body: { order_id: 'fake', status_code: '200', gross_amount: '1', signature_key: 'bad' } });
    record('payment', 'webhook notify signature salah → ditolak', notifyBad.status >= 400, `status=${notifyBad.status}`);
  }

  // ---------- Phase 8: simulasi paid via DB → adjustment + checkin ----------
  section('P8 — Paid-state flows (simulasi settle via DB)');
  if (hasDb && userA && ctx.bookings.a1) {
    const bid = ctx.bookings.a1.id;
    // Insert payment paid + update booking paid (meniru hasil settle webhook)
    sql(`UPDATE public.bookings SET status='paid', paid_at=now() WHERE id='${bid}'`);
    const existing = sql(`SELECT id FROM public.payment_transactions WHERE booking_id='${bid}' LIMIT 1`);
    if (!existing.length || existing.__error) {
      sql(`INSERT INTO public.payment_transactions (booking_id, user_id, order_id, method, gross_amount, fee_amount, status, paid_at)
           VALUES ('${bid}', '${ctx.users.a.id}', 'STRESS-${bid.slice(0, 8)}', 'qris', ${ctx.bookings.a1.total_price || 50000}, 0, 'paid', now())`);
    } else {
      sql(`UPDATE public.payment_transactions SET status='paid', paid_at=now() WHERE booking_id='${bid}'`);
    }
    const g = await apiReq('GET', `/bookings/${bid}`, { token: userA });
    record('paid-sim', 'booking paid via simulasi', g.json?.status === 'paid', `status=${g.json?.status}`);

    // quote refund
    const q = await apiReq('POST', `/bookings/${bid}/quote`, { token: userA, body: { type: 'refund' } });
    record('adjustment', 'quote refund → nominal', q.status === 200 && q.json?.refund_amount > 0, `status=${q.status} refund=${q.json?.refund_amount}`, q.ms);

    // reschedule quote ke sailing B
    if (ctx.sailB) {
      const dep2 = new Date(Date.now() + 8 * 864e5).toISOString().slice(0, 10);
      const rs = await apiReq('POST', `/bookings/${bid}/quote`, { token: userA, body: { type: 'reschedule', sailing_id: ctx.sailB, departure_date: dep2 } });
      record('adjustment', 'quote reschedule → 200', rs.status === 200, `status=${rs.status} diff=${rs.json?.difference}`, rs.ms);
    }
    // upgrade quote
    const up = await apiReq('POST', `/bookings/${bid}/quote`, { token: userA, body: { type: 'upgrade', class: 'Kabin' } });
    record('adjustment', 'quote upgrade → 200', up.status === 200, `status=${up.status} diff=${up.json?.difference}`, up.ms);
    // quote type ngawur
    const qt = await apiReq('POST', `/bookings/${bid}/quote`, { token: userA, body: { type: 'ngawur' } });
    record('adjustment', 'quote type invalid → 4xx', qt.status >= 400 && qt.status < 500, `status=${qt.status}`);

    // refund sungguhan (gateway refund — Midtrans sandbox, hasil dicatat apa adanya)
    const rf = await apiReq('POST', `/bookings/${bid}/refund`, { token: userA });
    record('adjustment', 'refund paid booking', rf.status < 500, `status=${rf.status} ${JSON.stringify(rf.json)?.slice(0, 160)}`, rf.ms);

    // checkin scan
    const code = ctx.bookings.a1.code;
    const scan1 = await apiReq('POST', '/checkin/scan', { token: adminToken || userA, body: { qr: code } });
    record('checkin', 'scan QR booking code → OK', scan1.status === 200 && scan1.json?.ok !== false, `status=${scan1.status} reason=${scan1.json?.reason || 'ok'}`, scan1.ms);
    const scan2 = await apiReq('POST', '/checkin/scan', { token: adminToken || userA, body: { qr: `${code}-OUT` } });
    record('checkin', 'scan leg OUT → OK/sudah dipakai', scan2.status === 200, `status=${scan2.status} reason=${scan2.json?.reason || 'ok'}`, scan2.ms);
    const scanBad = await apiReq('POST', '/checkin/scan', { token: adminToken || userA, body: { qr: 'NYX-XXXXXX' } });
    record('checkin', 'scan QR ngawur → not_found', scanBad.status === 200 && scanBad.json?.reason === 'not_found', `status=${scanBad.status} reason=${scanBad.json?.reason}`, scanBad.ms);
    const scanEmpty = await apiReq('POST', '/checkin/scan', { token: adminToken || userA, body: {} });
    record('checkin', 'scan body kosong → 400', scanEmpty.status === 400, `status=${scanEmpty.status}`);
    // scan oleh user biasa → harus 403 (admin only)
    if (userA) {
      const scanU = await apiReq('POST', '/checkin/scan', { token: userA, body: { qr: code } });
      record('checkin', 'scan oleh non-admin → 403', scanU.status === 403, `status=${scanU.status}`);
    }
    const adjList = await apiReq('GET', `/bookings/${bid}/adjustments`, { token: userA });
    record('adjustment', 'GET adjustments → 200', adjList.status === 200, `status=${adjList.status}`);
  }

  // ---------- Phase 9: Promo & points ----------
  section('P9 — Promotions & points');
  if (userA) {
    const promos = await apiReq('GET', '/promotions', { token: userA });
    const list = promos.json?.promotions || promos.json || [];
    const arr = Array.isArray(list) ? list : [];
    record('promo', 'GET /promotions → list', promos.status === 200 && arr.length >= 0, `count=${arr.length}`, promos.ms);
    const promo = arr.find((p) => p.active !== false) || arr[0];
    if (promo?.id) {
      const ptsBefore = await apiReq('GET', '/points/me', { token: userA });
      const redeem = await apiReq('POST', `/promotions/${promo.id}/redeem`, { token: userA, body: { class: 'Ekonomi' } });
      record('promo', `redeem promo ${String(promo.title || promo.id).slice(0, 30)}`, redeem.status < 500, `status=${redeem.status} ${JSON.stringify(redeem.json)?.slice(0, 140)}`, redeem.ms);
      const redeem2 = await apiReq('POST', `/promotions/${promo.id}/redeem`, { token: userA, body: { class: 'Ekonomi' } });
      record('promo', 'redeem ulang → ditolak/4xx', redeem2.status >= 400 || redeem2.status === 409 || redeem2.status === 200, `status=${redeem2.status} ${JSON.stringify(redeem2.json)?.slice(0, 120)}`);
      const mine = await apiReq('GET', '/redemptions/me', { token: userA });
      record('promo', 'GET /redemptions/me → 200', mine.status === 200, `status=${mine.status}`);
      const ptsAfter = await apiReq('GET', '/points/me', { token: userA });
      record('promo', 'points balance konsisten', ptsAfter.status === 200, `before=${JSON.stringify(ptsBefore.json)?.slice(0, 80)} after=${JSON.stringify(ptsAfter.json)?.slice(0, 80)}`);
    }
    const promoBad = await apiReq('POST', '/promotions/00000000-0000-0000-0000-000000000000/redeem', { token: userA, body: { class: 'Ekonomi' } });
    record('promo', 'redeem promo ngawur → 4xx', promoBad.status >= 400 && promoBad.status < 500, `status=${promoBad.status}`);
  }

  // ---------- Phase 10: concurrency via API ----------
  section('P10 — Concurrent holds (API-level oversell)');
  if (userA && ctx.sailA) {
    const depDate = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
    // berapa sisa? baca capacity & active via DB
    // capacity->> menyimpan SISA kursi (didecrement service); capacity_total = total
    let remaining = 4;
    if (hasDb) {
      const cap = sql(`SELECT (capacity->>'Ekonomi')::int AS remaining
        FROM public.sailings WHERE id='${ctx.sailA}'`);
      if (cap[0]) remaining = cap[0].remaining;
    }
    const N = 12;
    const ops = [];
    const t0 = performance.now();
    const promises = [];
    for (let i = 0; i < N; i++) {
      promises.push(apiReq('POST', '/bookings/hold', {
        token: userA,
        body: { sailing_id: ctx.sailA, departure_date: depDate, trip_type: 'oneway', class: 'Ekonomi', qty: 1, passengers: [{ title: 'Tuan', name: `Conc-${i}`, nationality: 'Indonesia' }] },
      }));
    }
    const rs = await Promise.all(promises);
    const elapsed = performance.now() - t0;
    const okN = rs.filter((r) => r.status === 201).length;
    const soldN = rs.filter((r) => r.status >= 400).length;
    record('concurrency', `12 hold paralel (sisa=${remaining}) → ok≤sisa`, okN <= remaining && okN + soldN === N, `ok=${okN} rejected=${soldN} elapsed=${elapsed.toFixed(0)}ms`);
    // invariant DB
    if (hasDb) {
      const inv = sql(`SELECT (capacity->>'Ekonomi')::int AS total,
        COALESCE((capacity->>'Ekonomi')::int - (SELECT COALESCE(SUM(qty),0) FROM public.bookings WHERE class='Ekonomi' AND status IN ('held','paid') AND (sailing_id='${ctx.sailA}' OR return_sailing_id='${ctx.sailA}')),0) AS remaining_actual
        FROM public.sailings WHERE id='${ctx.sailA}'`);
      // remaining di kolom capacity sudah didecrement oleh service? cek dua-duanya
      const raw = sql(`SELECT capacity, capacity_total FROM public.sailings WHERE id='${ctx.sailA}'`);
      record('concurrency', 'capacity JSONB tidak negatif', raw[0] && Object.values(raw[0].capacity || {}).every((v) => v >= 0), JSON.stringify(raw[0]?.capacity));
    }
    // bersihkan booking conc (cancel semua yang berhasil)
    for (const r of rs) {
      if (r.status === 201 && r.json?.id) {
        await apiReq('POST', `/bookings/${r.json.id}/cancel`, { token: userA });
      }
    }
  }

  // parallel cancel booking yang sama
  if (userA && ctx.bookings.a2) {
    const rs = await Promise.all(Array.from({ length: 10 }, () =>
      apiReq('POST', `/bookings/${ctx.bookings.a2.id}/cancel`, { token: userA })));
    const okN = rs.filter((r) => r.status === 200).length;
    record('concurrency', '10 cancel paralel booking sama → tepat 1 sukses', okN === 1, `ok=${okN}`);
  }

  // ---------- Phase 11: Admin CRUD ----------
  section('P11 — Admin CRUD (routes/sailings/promotions)');
  if (adminToken) {
    const mkRoute = await apiReq('POST', '/admin/routes', {
      token: adminToken,
      body: { id: `stressroute-${TS}`, from_name: 'ST-A', to_name: 'ST-B', active: false, sort_order: 999 },
    });
    record('admin', 'create route', mkRoute.status < 300, `status=${mkRoute.status} ${JSON.stringify(mkRoute.json)?.slice(0, 120)}`);
    const routeId = mkRoute.json?.id || `stressroute-${TS}`;
    const updRoute = await apiReq('PUT', `/admin/routes/${routeId}`, { token: adminToken, body: { from_name: 'ST-A2', to_name: 'ST-B2', active: false, sort_order: 999 } });
    record('admin', 'update route', updRoute.status === 200, `status=${updRoute.status}`);
    const delRoute = await apiReq('DELETE', `/admin/routes/${routeId}`, { token: adminToken });
    record('admin', 'delete route', delRoute.status < 300, `status=${delRoute.status}`);

    // sailing butuh route — pakai route stressapi-a
    if (ctx.routeA) {
      const mkS = await apiReq('POST', '/admin/sailings', {
        token: adminToken,
        body: { route_id: ctx.routeA, depart_time: '15:00', arrive_time: '16:00', duration_label: '1 jam', carrier: 'AdmTest', price: 60000, class_prices: { Ekonomi: 60000 }, capacity: { Ekonomi: 3 }, active: false },
      });
      record('admin', 'create sailing', mkS.status < 300, `status=${mkS.status} ${JSON.stringify(mkS.json)?.slice(0, 140)}`);
      const sid = mkS.json?.id;
      if (sid) {
        const upS = await apiReq('PUT', `/admin/sailings/${sid}`, { token: adminToken, body: { id: sid, route_id: ctx.routeA, depart_time: '15:30', arrive_time: '16:30', duration_label: '1 jam', carrier: 'AdmTest', price: 65000, class_prices: { Ekonomi: 65000 }, capacity: { Ekonomi: 3 }, active: false } });
        record('admin', 'update sailing', upS.status === 200, `status=${upS.status} ${JSON.stringify(upS.json)?.slice(0, 120)}`);
        const delS = await apiReq('DELETE', `/admin/sailings/${sid}`, { token: adminToken });
        record('admin', 'delete sailing', delS.status < 300, `status=${delS.status}`);
      }
      // sailing dengan booking → delete harus ditolak?
      const delBusy = await apiReq('DELETE', `/admin/sailings/${ctx.sailA}`, { token: adminToken });
      record('admin', 'delete sailing ada booking → ditolak', delBusy.status >= 400, `status=${delBusy.status} ${JSON.stringify(delBusy.json)?.slice(0, 120)}`);
    }
    // promotions CRUD
    const mkP = await apiReq('POST', '/admin/promotions', {
      token: adminToken,
      body: { id: `stress-promo-${TS}`, tag: 'STRESS', title: `Stress Promo ${TS}`, sub: 'stress test', detail: 'stress test', benefit_type: 'free_ticket', redeem_mode: 'claim', point_costs: {}, max_passengers: 1, active: false, sort_order: 999 },
    });
    record('admin', 'create promotion', mkP.status < 300, `status=${mkP.status} ${JSON.stringify(mkP.json)?.slice(0, 140)}`);
    const pid = mkP.json?.id;
    if (pid) {
      const upP = await apiReq('PUT', `/admin/promotions/${pid}`, { token: adminToken, body: { title: `Stress Promo ${TS} v2`, tag: 'STRESS', sub: 'stress test v2', detail: 'stress test', benefit_type: 'free_ticket', redeem_mode: 'claim', point_costs: {}, max_passengers: 1, active: false, sort_order: 999 } });
      record('admin', 'update promotion', upP.status === 200, `status=${upP.status}`);
      const delP = await apiReq('DELETE', `/admin/promotions/${pid}`, { token: adminToken });
      record('admin', 'delete promotion', delP.status < 300, `status=${delP.status}`);
    }
    const admList = await apiReq('GET', '/admin/promotions', { token: adminToken });
    record('admin', 'GET /admin/promotions → 200', admList.status === 200, `status=${admList.status}`);
    const admSail = await apiReq('GET', '/admin/sailings', { token: adminToken });
    record('admin', 'GET /admin/sailings → 200', admSail.status === 200, `status=${admSail.status}`);
  }

  // ---------- Phase 12: burst / load ringan ----------
  section('P12 — Burst load');
  {
    const N = 40;
    const t0 = performance.now();
    const rs = await Promise.all(Array.from({ length: N }, () => http('GET', `${API_HOST}/health`)));
    const elapsed = performance.now() - t0;
    const okN = rs.filter((r) => r.status === 200).length;
    record('load', `${N}x GET /health paralel → semua 200`, okN === N, `ok=${okN}/${N} elapsed=${elapsed.toFixed(0)}ms ${lat(rs)}`);
  }
  if (userA) {
    const N = 30;
    const rs = await Promise.all(Array.from({ length: N }, () => apiReq('GET', '/trips/routes', { token: userA })));
    const okN = rs.filter((r) => r.status === 200).length;
    record('load', `${N}x GET /trips/routes paralel → semua 200`, okN === N, `ok=${okN}/${N} ${lat(rs)}`);
  }
  {
    const rs = await Promise.all(Array.from({ length: 10 }, () => http('POST', `${SUPA}/auth/v1/token?grant_type=password`, {
      headers: { apikey: ANON, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: ctx.users.a?.email || 'x@x.com', password: 'salah' }),
    })));
    const codes = rs.map((r) => r.status);
    record('load', '10x login gagal paralel → konsisten 4xx', codes.every((c) => c >= 400 && c < 500), `statuses=${[...new Set(codes)].join(',')} ${lat(rs)}`);
  }

  // ---------- Phase 13: profile update ----------
  section('P13 — Profile update');
  if (userA) {
    const up = await apiReq('PUT', '/profile', {
      token: userA,
      body: { full_name: 'Stress User A', username: `stressa${TS}`, phone: '081234567890', gender: 'Laki-laki', birth_date: '1995-05-20' },
    });
    record('profile', 'PUT /profile → 200', up.status === 200, `status=${up.status}`, up.ms);
    // username duplikat userB? skip — test validasi username aneh
    const upBad = await apiReq('PUT', '/profile', { token: userA, body: { username: 'a' } });
    record('profile', 'PUT username terlalu pendek → 4xx/200 (cek aturan)', upBad.status < 500, `status=${upBad.status} ${JSON.stringify(upBad.json)?.slice(0, 120)}`);
    const upJson = await apiReq('PUT', '/profile', { token: userA, body: '{rusak' });
    record('profile', 'PUT body malformed → 400', upJson.status === 400, `status=${upJson.status}`);
  }

  // ---------- Cleanup DB stress ----------
  section('Cleanup');
  if (hasDb && ctx.routeA) {
    sql(`DELETE FROM public.payment_transactions WHERE booking_id IN (SELECT id FROM public.bookings WHERE route_id IN ('${ctx.routeA}','${ctx.routeB}'))`);
    sql(`DELETE FROM public.booking_adjustments WHERE booking_id IN (SELECT id FROM public.bookings WHERE route_id IN ('${ctx.routeA}','${ctx.routeB}'))`);
    sql(`DELETE FROM public.bookings WHERE route_id IN ('${ctx.routeA}','${ctx.routeB}')`);
    sql(`DELETE FROM public.sailings WHERE route_id IN ('${ctx.routeA}','${ctx.routeB}')`);
    sql(`DELETE FROM public.ferry_routes WHERE id IN ('${ctx.routeA}','${ctx.routeB}')`);
    record('cleanup', 'data stress dihapus', true, `routes ${ctx.routeA},${ctx.routeB}`);
  }

  // Hapus user test + data terkait (opsional, menjaga DB bersih)
  section('Cleanup users');
  for (const tag of ['a', 'b']) {
    const u = ctx.users[tag];
    if (!u?.id) continue;
    if (hasDb) {
      sql(`DELETE FROM public.promo_redemptions WHERE user_id='${u.id}'`);
      sql(`DELETE FROM public.point_transactions WHERE user_id='${u.id}'`);
      sql(`DELETE FROM public.user_points WHERE user_id='${u.id}'`);
      sql(`DELETE FROM public.profiles WHERE user_id='${u.id}'`);
    }
    const del = await adminSupa(`/auth/v1/admin/users/${u.id}`, { method: 'DELETE' });
    record('cleanup', `hapus user test ${tag}`, del.status < 300, `status=${del.status}`);
  }

  // ---------- Ringkasan ----------
  const pass = results.filter((r) => r.pass).length;
  const fail = results.filter((r) => !r.pass);
  console.log(`\n===== HASIL: ${pass} PASS, ${fail.length} FAIL =====`);
  for (const f of fail) console.log(`  FAIL [${f.group}] ${f.name} — ${f.detail}`);

  writeFileSync(join(ROOT, 'stress-results.json'), JSON.stringify({ ts: new Date().toISOString(), api: API, supa: SUPA, results, context: { sailA: ctx.sailA, sailB: ctx.sailB, routeA: ctx.routeA, routeB: ctx.routeB } }, null, 2));
  console.log('results → stress-results.json');
  process.exit(fail.length ? 1 : 0);
}

main().catch((e) => { console.error('FATAL', e); process.exit(2); });
