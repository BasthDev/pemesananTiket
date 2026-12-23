// Verifikasi: nama penumpang di booking selalu = profile.full_name user login.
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
const adminSupa = (p, o = {}) => http(o.method || 'POST', `${SUPA}${p}`, {
  ...o, headers: { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, 'Content-Type': 'application/json' },
});
const supaReq = (p, o = {}) => http(o.method || 'POST', `${SUPA}${p}`, {
  ...o, headers: { apikey: ANON, 'Content-Type': 'application/json' },
});
function sql(q) {
  try { return JSON.parse(execFileSync(TMPDB, [q], { cwd: API_DIR, encoding: 'utf8', timeout: 60000 }).trim() || '[]'); }
  catch (e) { return { __error: String(e.stderr || e.message).slice(0, 300) }; }
}
const esc = (s) => String(s).replace(/'/g, "''");

const email = `paxname${TS}@basthstudio.my.id`;
const pw = 'TestPass123!';
const PROFILE_NAME = 'Nama Profil Resmi';
let userId = '', token = '', bookingId = '';
const routeId = `rt-pax-${TS}`;
let sailingId = '';

try {
  // 1. Buat user + login
  let r = await adminSupa('/auth/v1/admin/users', { body: { email, password: pw, email_confirm: true } });
  userId = r.json?.id || r.json?.user?.id;
  r = await supaReq('/auth/v1/token?grant_type=password', { body: { email, password: pw } });
  token = r.json?.access_token;
  console.log('user:', userId ? 'OK' : 'FAIL', 'token:', token ? 'OK' : 'FAIL');

  // 2. Set full_name profil
  r = await apiReq('PUT', '/profile', { token, body: { full_name: PROFILE_NAME } });
  console.log('set profile:', r.status, JSON.stringify(r.json?.full_name ?? r.json).slice(0, 120));

  // 3. Seed route + sailing
  sql(`INSERT INTO public.ferry_routes (id, from_name, to_name, active, sort_order)
       VALUES ('${routeId}','PAX-A','PAX-B',TRUE,920)`);
  sailingId = sql(`INSERT INTO public.sailings
    (route_id, depart_time, arrive_time, duration_label, carrier, price, class_prices, capacity, capacity_total, active)
    VALUES ('${routeId}','08:00','09:30','1 jam','PaxLine',50000,
      '{"Ekonomi":50000}'::jsonb,'{"Ekonomi":5}'::jsonb,'{"Ekonomi":5}'::jsonb,TRUE) RETURNING id::text`).map(x => x.id)[0];
  console.log('sailing:', sailingId ? 'OK' : 'FAIL');

  // 4. Hold booking dengan NAMA PALSU di payload
  const depDate = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
  r = await apiReq('POST', '/bookings/hold', {
    token,
    body: {
      sailing_id: sailingId,
      departure_date: depDate,
      trip_type: 'oneway',
      class: 'Ekonomi',
      passengers: [
        { title: 'Tuan', name: 'PENUMPANG PALSU', nationality: 'Indonesia', passport: '' },
        { title: 'Nyonya', name: '', nationality: 'Indonesia', passport: '' },
      ],
    },
  });
  bookingId = r.json?.id;
  console.log('hold:', r.status, 'booking:', bookingId ? 'OK' : 'FAIL', JSON.stringify(r.json?.passengers ?? r.json).slice(0, 200));

  // 5. Cek nama tersimpan di response & DB
  const names = (r.json?.passengers || []).map((p) => p.name);
  const allProfile = names.length === 2 && names.every((n) => n === PROFILE_NAME);
  console.log('response names:', JSON.stringify(names), '=>', allProfile ? 'PASS (semua = profile)' : 'FAIL');

  const dbRows = sql(`SELECT passengers::text FROM bookings WHERE id='${esc(bookingId)}'`);
  const dbNames = JSON.stringify(dbRows);
  console.log('db passengers:', dbNames.slice(0, 250));
  console.log('db check:', dbNames.includes(PROFILE_NAME) && !dbNames.includes('PENUMPANG PALSU') ? 'PASS' : 'FAIL');
} finally {
  // Cleanup
  if (bookingId) sql(`DELETE FROM bookings WHERE id='${esc(bookingId)}'`);
  sql(`DELETE FROM public.sailings WHERE route_id='${esc(routeId)}'`);
  sql(`DELETE FROM public.ferry_routes WHERE id='${esc(routeId)}'`);
  if (userId) {
    sql(`DELETE FROM profiles WHERE user_id='${esc(userId)}'`);
    sql(`DELETE FROM user_points WHERE user_id='${esc(userId)}'`);
    await adminSupa(`/auth/v1/admin/users/${userId}`, { method: 'DELETE' });
  }
  console.log('cleanup done');
}
