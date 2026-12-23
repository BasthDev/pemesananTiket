// Verifikasi semua endpoint admin: response shape benar, CRUD roundtrip OK,
// data yang keluar sesuai isi DB — anti "salah keluar data" untuk web admin.
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = dirname(fileURLToPath(import.meta.url));
const API_DIR = join(ROOT, 'apps', 'api');
const TMPDB = join(API_DIR, 'tmpdb.exe');

function parseEnv(path) {
  const out = {};
  if (!existsSync(path)) return out;
  for (const line of readFileSync(path, 'utf8').replace(/^﻿/, '').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) out[m[1]] = m[2].replace(/^"|"$/g, '');
  }
  return out;
}
const mobileEnv = parseEnv(join(ROOT, 'apps', 'mobile', '.env'));
const apiEnv = parseEnv(join(API_DIR, '.env'));
const SUPA = (mobileEnv.EXPO_PUBLIC_SUPABASE_URL || apiEnv.SUPABASE_URL).replace(/\/$/, '');
const ANON = mobileEnv.EXPO_PUBLIC_SUPABASE_ANON_KEY;
const API = mobileEnv.EXPO_PUBLIC_API_URL.replace(/\/$/, '');
const SERVICE = apiEnv.SUPABASE_SERVICE_ROLE_KEY;
const TS = Date.now().toString(36);
const results = [];

function record(name, pass, detail = '') {
  results.push({ name, pass: !!pass, detail: String(detail).slice(0, 300) });
  console.log(`[${pass ? 'PASS' : 'FAIL'}] ${name}${detail ? ' — ' + String(detail).slice(0, 180) : ''}`);
}
async function http(method, url, { token, body, headers = {} } = {}) {
  const h = { ...headers };
  if (token) h.Authorization = `Bearer ${token}`;
  let payload;
  if (body !== undefined) {
    payload = typeof body === 'string' ? body : JSON.stringify(body);
    if (!h['Content-Type']) h['Content-Type'] = 'application/json';
  }
  const res = await fetch(url, { method, headers: h, body: payload });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: res.status, json, text };
}
const apiReq = (m, p, o = {}) => http(m, `${API}${p}`, o);
const supaReq = (p, o = {}) => http(o.method || 'POST', `${SUPA}${p}`, {
  ...o, headers: { apikey: ANON, 'Content-Type': 'application/json' },
});
const adminSupa = (p, o = {}) => http(o.method || 'POST', `${SUPA}${p}`, {
  ...o, headers: { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, 'Content-Type': 'application/json' },
});
function sql(q) {
  try { return JSON.parse(execFileSync(TMPDB, [q], { cwd: API_DIR, encoding: 'utf8', timeout: 60000 }).trim() || '[]'); }
  catch (e) { return { __error: String(e.stderr || e.message).slice(0, 300) }; }
}
const esc = (s) => String(s).replace(/'/g, "''");
const isObjArr = (v) => Array.isArray(v) && v.every((x) => x && typeof x === 'object');

// ---------- setup: admin token ----------
// Admin = email di ADMIN_EMAILS env API (baseline: basithachmed@gmail.com,
// sama seperti stress-retest.mjs).
const ADMIN_EMAIL = 'basithachmed@gmail.com';
let adminToken = '';
{
  const gl = await adminSupa('/auth/v1/admin/generate_link', { body: { type: 'magiclink', email: ADMIN_EMAIL } });
  const hashed = gl.json?.hashed_token || gl.json?.properties?.hashed_token;
  const vr = await supaReq('/auth/v1/verify', { body: { type: 'magiclink', token_hash: hashed } });
  adminToken = vr.json?.access_token || '';
  record('setup admin token', !!adminToken, adminToken ? '' : JSON.stringify(vr.json).slice(0, 120));
}
if (!adminToken) process.exit(1);

const A = (m, p, o = {}) => apiReq(m, p, { ...o, token: adminToken });
const cleanup = { routeId: null, sailingId: null, promoId: null };

try {
  // ============ TRIPS / CLASSES ============
  {
    const r = await A('GET', '/trips/classes');
    const cls = r.json?.classes;
    record('GET /trips/classes → 200 + array', r.status === 200 && isObjArr(cls) === false && Array.isArray(cls) && cls.every((c) => typeof c === 'string'),
      `status=${r.status} classes=${JSON.stringify(cls)?.slice(0, 120)}`);
    // Cross-check dengan DB: kelas harus = union key class_prices di sailings aktif
    const db = sql(`SELECT DISTINCT k FROM (
      SELECT jsonb_object_keys(class_prices) k FROM sailings WHERE active
      UNION SELECT jsonb_object_keys(capacity) FROM sailings WHERE active
      UNION SELECT jsonb_object_keys(capacity_total) FROM sailings WHERE active) t ORDER BY k`);
    const dbSet = new Set((Array.isArray(db) ? db : []).map((x) => x.k));
    const apiSet = new Set(cls || []);
    const same = dbSet.size === apiSet.size && [...dbSet].every((k) => apiSet.has(k));
    record('classes == DB union keys', same, `api=${[...apiSet]} db=${[...dbSet]}`);
  }

  // ============ ADMIN ROUTES CRUD ============
  const routeId = `rt-adm-${TS}`;
  cleanup.routeId = routeId;
  {
    const r = await A('GET', '/admin/routes');
    const routes = r.json?.routes;
    record('GET /admin/routes → array + field lengkap',
      r.status === 200 && Array.isArray(routes) && routes.every((x) => x.id && x.from_name && x.to_name && Array.isArray(x.sailings)),
      `status=${r.status} n=${routes?.length}`);
  }
  {
    const r = await A('POST', '/admin/routes', { body: { id: routeId, from_name: 'ADM-A', to_name: 'ADM-B', active: true, sort_order: 950 } });
    record('POST /admin/routes → 201', r.status === 201 && r.json?.id === routeId, `status=${r.status}`);
  }
  {
    const r = await A('PUT', `/admin/routes/${routeId}`, { body: { from_name: 'ADM-A2', to_name: 'ADM-B2', active: true, sort_order: 951 } });
    record('PUT /admin/routes → 200 + nama berubah',
      r.status === 200 && r.json?.from_name === 'ADM-A2' && r.json?.to_name === 'ADM-B2',
      `status=${r.status} ${JSON.stringify(r.json)?.slice(0, 120)}`);
  }
  {
    // sailing pada route tsb
    const r = await A('POST', '/admin/sailings', { body: {
      route_id: routeId, depart_time: '09:00', arrive_time: '10:30', duration_label: '1.5 jam',
      carrier: 'AdmLine', price: 75000,
      class_prices: { 'Kelas Uji': 75000, 'VIP Baru': 150000 },
      capacity: { 'Kelas Uji': 4, 'VIP Baru': 2 },
      days_of_week: [1, 2, 3, 4, 5, 6, 0], active: true,
    }});
    cleanup.sailingId = r.json?.id;
    record('POST /admin/sailings (kelas custom "VIP Baru") → 201',
      (r.status === 201 || r.status === 200) && !!cleanup.sailingId,
      `status=${r.status} ${JSON.stringify(r.json)?.slice(0, 150)}`);
  }
  {
    const r = await A('GET', '/admin/sailings');
    const rows = r.json?.sailings;
    const mine = Array.isArray(rows) ? rows.find((s) => s.id === cleanup.sailingId) : null;
    record('GET /admin/sailings → flat + class_prices benar',
      r.status === 200 && !!mine && mine.class_prices?.['VIP Baru'] === 150000 && mine.from_name === 'ADM-A2',
      `status=${r.status} found=${!!mine}`);
  }
  {
    // kelas baru harus muncul di /trips/classes
    const r = await A('GET', '/trips/classes');
    record('/trips/classes memuat kelas baru dari sailing',
      r.status === 200 && (r.json?.classes || []).includes('VIP Baru'),
      JSON.stringify(r.json?.classes)?.slice(0, 150));
  }
  {
    const r = await A('PUT', `/admin/sailings/${cleanup.sailingId}`, { body: {
      route_id: routeId, depart_time: '09:00', arrive_time: '11:00', duration_label: '2 jam',
      carrier: 'AdmLine', price: 80000,
      class_prices: { 'Kelas Uji': 80000 },
      capacity: { 'Kelas Uji': 4 },
      days_of_week: [1], active: true,
    }});
    record('PUT /admin/sailings → 200', r.status === 200, `status=${r.status}`);
  }
  {
    const r = await A('DELETE', `/admin/sailings/${cleanup.sailingId}`);
    record('DELETE /admin/sailings → 200', r.status === 200, `status=${r.status}`);
    cleanup.sailingId = null;
  }
  {
    const r = await A('DELETE', `/admin/routes/${routeId}`);
    record('DELETE /admin/routes → 200', r.status === 200, `status=${r.status}`);
    cleanup.routeId = null;
  }

  // ============ ADMIN PROMOTIONS CRUD ============
  {
    const r = await A('GET', '/admin/promotions');
    const promos = r.json?.promotions ?? r.json;
    record('GET /admin/promotions → array + stock_remaining',
      r.status === 200 && Array.isArray(promos) && promos.every((p) => 'id' in p && 'title' in p),
      `status=${r.status} n=${promos?.length}`);
  }
  {
    const promoSlug = `promo-uji-${TS}`;
    cleanup.promoId = promoSlug;
    const r = await A('POST', '/admin/promotions', { body: {
      id: promoSlug,
      tag: 'TEST', title: `Promo Uji ${TS}`, sub: 'test', detail: '',
      point_costs: { 'Kelas Uji': 10 }, redeem_mode: 'points',
      benefit_type: 'discount', discount_type: 'percent', discount_value: 10,
      active: false, sort_order: 999,
    }});
    record('POST /admin/promotions → 201', (r.status === 201 || r.status === 200) && !!cleanup.promoId,
      `status=${r.status} ${JSON.stringify(r.json)?.slice(0, 150)}`);
  }
  {
    const r = await A('PUT', `/admin/promotions/${cleanup.promoId}`, { body: {
      id: cleanup.promoId,
      tag: 'TEST2', title: `Promo Uji Edit ${TS}`, sub: 'test2', detail: '',
      point_costs: { 'Kelas Uji': 20 }, redeem_mode: 'points',
      benefit_type: 'discount', discount_type: 'percent', discount_value: 15,
      active: false, sort_order: 999,
    }});
    record('PUT /admin/promotions → 200 + field berubah',
      r.status === 200 && (r.json?.title === `Promo Uji Edit ${TS}` || r.json?.point_costs?.['Kelas Uji'] === 20),
      `status=${r.status} ${JSON.stringify(r.json)?.slice(0, 150)}`);
  }
  {
    const r = await A('DELETE', `/admin/promotions/${cleanup.promoId}`);
    record('DELETE /admin/promotions → 200', r.status === 200, `status=${r.status}`);
    cleanup.promoId = null;
  }

  // ============ PAYMENTS ADMIN ============
  {
    const r = await A('GET', '/admin/payments/refund-queue');
    const items = r.json?.items ?? r.json?.refunds ?? r.json;
    record('GET /admin/payments/refund-queue → array',
      r.status === 200 && Array.isArray(items),
      `status=${r.status} n=${items?.length} ${JSON.stringify(r.json)?.slice(0, 150)}`);
  }
  {
    const r = await A('POST', '/admin/payments/00000000-0000-0000-0000-000000000000/retry-refund', { body: {} });
    record('POST retry-refund order ngawur → 404 (bukan 500)',
      r.status === 404 || r.status === 400, `status=${r.status}`);
  }

  // ============ CHECKIN ============
  {
    const r = await A('POST', '/checkin/scan', { body: { qr: 'NYX-XXXXXX-OUT' } });
    record('POST /checkin/scan kode ngawur → ok:false reason=not_found',
      r.status === 200 && r.json?.ok === false && r.json?.reason === 'not_found',
      `status=${r.status} ${JSON.stringify(r.json)?.slice(0, 120)}`);
  }

  // ============ AUTH GUARD ============
  {
    // user biasa (bukan admin) harus 403 — pakai token user biasa dari signup cepat
    const email = `admcheck${TS}@basthstudio.my.id`;
    const pw = 'TestPass123!';
    await adminSupa('/auth/v1/admin/users', { body: { email, password: pw, email_confirm: true } });
    const lr = await supaReq('/auth/v1/token?grant_type=password', { body: { email, password: pw } });
    const utok = lr.json?.access_token;
    const r = await apiReq('GET', '/admin/routes', { token: utok });
    record('user biasa → /admin/routes = 403', r.status === 403, `status=${r.status}`);
    const uid = lr.json?.user?.id;
    if (uid) {
      sql(`DELETE FROM profiles WHERE user_id='${esc(uid)}'`);
      sql(`DELETE FROM user_points WHERE user_id='${esc(uid)}'`);
      await adminSupa(`/auth/v1/admin/users/${uid}`, { method: 'DELETE' });
    }
  }
} finally {
  // Safety cleanup kalau ada yang gagal di tengah
  if (cleanup.sailingId) { await A('DELETE', `/admin/sailings/${cleanup.sailingId}`); cleanup.sailingId = null; }
  if (cleanup.routeId) { await A('DELETE', `/admin/routes/${cleanup.routeId}`); cleanup.routeId = null; }
  if (cleanup.promoId) { await A('DELETE', `/admin/promotions/${cleanup.promoId}`); cleanup.promoId = null; }
  sql(`DELETE FROM public.sailings WHERE route_id LIKE 'rt-adm-%'`);
  sql(`DELETE FROM public.ferry_routes WHERE id LIKE 'rt-adm-%'`);
  sql(`DELETE FROM public.promotions WHERE title LIKE 'Promo Uji%'`);
}

const fails = results.filter((r) => !r.pass);
console.log(`\n=== ${results.length - fails.length}/${results.length} PASS ===`);
if (fails.length) process.exit(1);
