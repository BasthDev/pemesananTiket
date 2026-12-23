// Verifikasi endpoint content (banners/ports/vessels) + admin CRUD + sweep.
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

const ADMIN_EMAIL = 'basithachmed@gmail.com';
let adminToken = '';
{
  const gl = await adminSupa('/auth/v1/admin/generate_link', { body: { type: 'magiclink', email: ADMIN_EMAIL } });
  const hashed = gl.json?.hashed_token || gl.json?.properties?.hashed_token;
  const vr = await supaReq('/auth/v1/verify', { body: { type: 'magiclink', token_hash: hashed } });
  adminToken = vr.json?.access_token || '';
  record('setup admin token', !!adminToken);
}
if (!adminToken) process.exit(1);
const A = (m, p, o = {}) => apiReq(m, p, { ...o, token: adminToken });
const ids = { banner: `vb-${TS}`, port: `vp-${TS}`, vessel: `vv-${TS}` };

try {
  // ===== PUBLIC LISTS (data seed asli) =====
  {
    const r = await A('GET', '/banners');
    const b = r.json?.banners;
    record('GET /banners → 200 + banner seed',
      r.status === 200 && Array.isArray(b) && b.length >= 2 && b.every((x) => x.id && x.title && x.link_type),
      `status=${r.status} n=${b?.length}`);
  }
  {
    const r = await A('GET', '/ports');
    const p = r.json?.ports;
    record('GET /ports → 200 + 13 pelabuhan seed',
      r.status === 200 && Array.isArray(p) && p.length === 13 && p.every((x) => x.id && x.name && x.city),
      `status=${r.status} n=${p?.length}`);
  }
  {
    const r = await A('GET', '/vessels');
    const v = r.json?.vessels;
    record('GET /vessels → 200 + 16 kapal seed + facilities array',
      r.status === 200 && Array.isArray(v) && v.length === 16 &&
        v.every((x) => x.id && x.name && x.vessel_type && Array.isArray(x.facilities)),
      `status=${r.status} n=${v?.length}`);
  }

  // ===== ADMIN BANNERS CRUD =====
  {
    const r = await A('POST', '/admin/banners', { body: {
      id: ids.banner, title: 'Test Banner', subtitle: 'Sub',
      link_type: 'route', link_target: 'bandaaceh-sabang',
      sort_order: 99, active: true, starts_at: '', ends_at: '',
    }});
    record('POST /admin/banners → 200', r.status === 200 && r.json?.id === ids.banner, `status=${r.status}`);
  }
  {
    const r = await A('GET', '/admin/banners');
    const found = r.json?.banners?.find((x) => x.id === ids.banner);
    record('GET /admin/banners memuat data baru', !!found && found.link_target === 'bandaaceh-sabang',
      found ? `link_target=${found.link_target}` : 'tidak ditemukan');
  }
  {
    const r = await A('POST', '/admin/banners', { body: {
      id: ids.banner, title: 'Test Banner v2', subtitle: '',
      link_type: 'none', link_target: '', sort_order: 98, active: false,
    }});
    const ok = r.status === 200 && r.json?.title === 'Test Banner v2' && r.json?.active === false;
    record('POST /admin/banners update (upsert) → field berubah', ok, `status=${r.status}`);
  }
  {
    // banner nonaktif tidak boleh muncul di public list
    const r = await A('GET', '/banners');
    const found = r.json?.banners?.find((x) => x.id === ids.banner);
    record('banner nonaktif tidak bocor ke publik', !found, found ? 'MASIH MUNCUL' : 'ok');
  }

  // ===== ADMIN PORTS CRUD =====
  {
    const r = await A('POST', '/admin/ports', { body: {
      id: ids.port, name: 'Pelabuhan Test', city: 'TestCity',
      province: 'TestProv', description: 'desc', sort_order: 99, active: true,
    }});
    record('POST /admin/ports → 200', r.status === 200 && r.json?.id === ids.port, `status=${r.status}`);
  }
  {
    const r = await A('GET', '/admin/ports');
    const found = r.json?.ports?.find((x) => x.id === ids.port);
    record('GET /admin/ports memuat data baru', !!found && found.city === 'TestCity',
      found ? `city=${found.city}` : 'tidak ditemukan');
  }

  // ===== ADMIN VESSELS CRUD =====
  {
    const r = await A('POST', '/admin/vessels', { body: {
      id: ids.vessel, name: 'KM Test Vessel', operator: 'TestOp',
      vessel_type: 'ro_ro', capacity_total: 150, year_built: 2020,
      facilities: ['AC', 'Toilet'], active: true,
    }});
    record('POST /admin/vessels → 200', r.status === 200 && r.json?.id === ids.vessel, `status=${r.status}`);
  }
  {
    const r = await A('GET', '/admin/vessels');
    const found = r.json?.vessels?.find((x) => x.id === ids.vessel);
    record('GET /admin/vessels memuat data baru + facilities',
      !!found && found.facilities?.includes('AC'), found ? `fac=${JSON.stringify(found.facilities)}` : 'tidak ditemukan');
  }
  {
    const r = await A('POST', '/admin/vessels', { body: {
      id: ids.vessel, name: 'KM Test Vessel', vessel_type: 'invalid_type',
      capacity_total: 1, active: true,
    }});
    record('vessel_type invalid → 400', r.status === 400, `status=${r.status}`);
  }

  // ===== SAILINGS vessel_id =====
  {
    const r = await A('GET', '/admin/sailings');
    const linked = (r.json?.sailings ?? []).filter((s) => s.vessel_id);
    record('sailings expose vessel_id (backfill carrier match)',
      r.status === 200 && linked.length > 0, `linked=${linked.length}/${r.json?.sailings?.length}`);
  }

  // ===== SWEEP =====
  {
    const r = await A('POST', '/admin/sweep');
    record('POST /admin/sweep → 200 + counters',
      r.status === 200 && typeof r.json?.expired_bookings === 'number' && typeof r.json?.expired_redemptions === 'number',
      JSON.stringify(r.json));
  }

  // ===== CLEANUP =====
  await A('DELETE', `/admin/banners/${ids.banner}`);
  await A('DELETE', `/admin/ports/${ids.port}`);
  await A('DELETE', `/admin/vessels/${ids.vessel}`);
  {
    const r = await A('GET', '/banners');
    record('cleanup: test banner terhapus', !r.json?.banners?.find((x) => x.id === ids.banner));
  }
} catch (e) {
  record('exception', false, String(e));
}

const failed = results.filter((r) => !r.pass);
console.log(`\n=== ${results.length - failed.length}/${results.length} PASS ===`);
process.exit(failed.length ? 1 : 0);
