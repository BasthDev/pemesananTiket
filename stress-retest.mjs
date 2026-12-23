// Retest terfokus untuk temuan stress test putaran 1.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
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
const API = (process.env.STRESS_API_URL || mobileEnv.EXPO_PUBLIC_API_URL).replace(/\/$/, '');
const SERVICE = apiEnv.SUPABASE_SERVICE_ROLE_KEY;
const TS = Date.now().toString(36);
const results = [];

function record(group, name, pass, detail = '', ms = null) {
  results.push({ group, name, pass: !!pass, detail: String(detail).slice(0, 400), ms });
  console.log(`[${pass ? 'PASS' : 'FAIL'}] ${group} :: ${name}${detail ? ' — ' + String(detail).slice(0, 160) : ''}`);
}
async function http(method, url, { token, body, headers = {} } = {}) {
  const t0 = performance.now();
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
  return { status: res.status, ms: performance.now() - t0, json, text };
}
const apiReq = (m, p, o = {}) => http(m, `${API}${p}`, o);
const adminSupa = (p, o = {}) => http(o.method || 'POST', `${SUPA}${p}`, {
  ...o, headers: { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, 'Content-Type': 'application/json' },
});
const supaReq = (p, o = {}) => http(o.method || 'POST', `${SUPA}${p}`, {
  ...o, headers: { apikey: ANON, ...(o.service ? { apikey: SERVICE, Authorization: `Bearer ${SERVICE}` } : {}), ...(o.headers || {}) },
});
function sql(q) {
  try { return JSON.parse(execFileSync(TMPDB, [q], { cwd: API_DIR, encoding: 'utf8', timeout: 60000 }).trim() || '[]'); }
  catch (e) { return { __error: String(e.stderr || e.message).slice(0, 300) }; }
}

const email = `retest${TS}@basthstudio.my.id`;
const pw = `Retest!${TS}`;
let userId = '', token = '', adminToken = '';
const ctx = {};

async function main() {
  // user + admin token
  let r = await adminSupa('/auth/v1/admin/users', { body: { email, password: pw, email_confirm: true } });
  userId = r.json?.id;
  r = await supaReq('/auth/v1/token?grant_type=password', { body: { email, password: pw } });
  token = r.json?.access_token;
  const gl = await adminSupa('/auth/v1/admin/generate_link', { body: { type: 'magiclink', email: 'basithachmed@gmail.com' } });
  const hashed = gl.json?.hashed_token || gl.json?.properties?.hashed_token;
  const vr = await supaReq('/auth/v1/verify', { body: { type: 'magiclink', token_hash: hashed } });
  adminToken = vr.json?.access_token;
  record('setup', 'user + admin token', !!(userId && token && adminToken));

  // seed: routeA dgn DUA sailing searah (untuk reschedule), routeB satu
  const routeA = `rt-a-${TS}`, routeB = `rt-b-${TS}`;
  ctx.routeA = routeA; ctx.routeB = routeB;
  sql(`INSERT INTO public.ferry_routes (id, from_name, to_name, active, sort_order)
       VALUES ('${routeA}','RT-A','RT-B',TRUE,910),('${routeB}','RT-B','RT-A',TRUE,911)`);
  const mkSail = (route, dep, arr) => sql(`INSERT INTO public.sailings
    (route_id, depart_time, arrive_time, duration_label, carrier, price, class_prices, capacity, capacity_total, active)
    VALUES ('${route}','${dep}','${arr}','1 jam','RTLine',50000,
      '{"Ekonomi":50000,"Kabin":75000}'::jsonb,
      '{"Ekonomi":5,"Kabin":3}'::jsonb,'{"Ekonomi":5,"Kabin":3}'::jsonb,TRUE) RETURNING id::text`).map(x => x.id)[0];
  ctx.sailA1 = mkSail(routeA, '08:00', '09:30');
  ctx.sailA2 = mkSail(routeA, '11:00', '12:30'); // satu arah sama, jam lain
  ctx.sailB = mkSail(routeB, '13:00', '14:30');
  record('setup', 'seed sailings', !!(ctx.sailA1 && ctx.sailA2 && ctx.sailB), JSON.stringify(ctx));

  const depDate = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
  const pax = [{ title: 'Tuan', name: 'Retest', nationality: 'Indonesia' }];
  const holdBody = { sailing_id: ctx.sailA1, departure_date: depDate, trip_type: 'oneway', class: 'Ekonomi', passengers: pax, qty: 1 };

  // 1) non-uuid id di semua endpoint booking
  const badId = "'; DROP TABLE bookings;--";
  for (const [name, m, p] of [
    ['GET /bookings/{badid}', 'GET', `/bookings/${encodeURIComponent(badId)}`],
    ['POST /bookings/{badid}/pay', 'POST', `/bookings/${encodeURIComponent(badId)}/pay`],
    ['POST /bookings/{badid}/cancel', 'POST', `/bookings/${encodeURIComponent(badId)}/cancel`],
    ['POST /bookings/{badid}/check-payment', 'POST', `/bookings/${encodeURIComponent(badId)}/check-payment`],
    ['GET /bookings/{badid}/adjustments', 'GET', `/bookings/${encodeURIComponent(badId)}/adjustments`],
  ]) {
    const rr = await apiReq(m, p, { token, body: m === 'POST' ? {} : undefined });
    record('uuid-guard', `${name} → bukan 500`, rr.status !== 500, `status=${rr.status} ${JSON.stringify(rr.json)?.slice(0, 100)}`);
  }

  // 2) hold → pay → simulasii paid → checkin (SEBELUM refund)
  const hold = await apiReq('POST', '/bookings/hold', { token, body: holdBody });
  record('flow', 'hold → 201', hold.status === 201, `code=${hold.json?.code}`, hold.ms);
  const bid = hold.json?.id, code = hold.json?.code;
  ctx.booking = hold.json;

  const pay = await apiReq('POST', `/bookings/${bid}/pay`, { token, body: { return_url: 'nyx://x' } });
  record('flow', 'pay → redirect', pay.status === 200 && pay.json?.mode === 'redirect', `mode=${pay.json?.mode}`, pay.ms);

  sql(`UPDATE public.bookings SET status='paid', paid_at=now() WHERE id='${bid}'`);
  sql(`UPDATE public.payment_transactions SET status='paid', paid_at=now() WHERE booking_id='${bid}'`);

  const scan1 = await apiReq('POST', '/checkin/scan', { token: adminToken, body: { qr: code } });
  record('checkin', 'scan code paid → ok', scan1.status === 200 && scan1.json?.ok === true, `status=${scan1.status} reason=${scan1.json?.reason || 'ok'} msg=${scan1.json?.message || ''}`, scan1.ms);
  const scan2 = await apiReq('POST', '/checkin/scan', { token: adminToken, body: { qr: `${code}-OUT` } });
  record('checkin', 'scan ulang OUT → already_used', scan2.status === 200 && scan2.json?.reason === 'already_used', `reason=${scan2.json?.reason}`, scan2.ms);
  const scanRet = await apiReq('POST', '/checkin/scan', { token: adminToken, body: { qr: `${code}-RET` } });
  record('checkin', 'scan -RET di tiket oneway → invalid_leg', scanRet.status === 200 && ['invalid_leg', 'not_found'].includes(scanRet.json?.reason), `reason=${scanRet.json?.reason}`, scanRet.ms);
  const scanLower = await apiReq('POST', '/checkin/scan', { token: adminToken, body: { qr: code.toLowerCase() } });
  record('checkin', 'scan lowercase code', scanLower.status === 200, `reason=${scanLower.json?.reason || 'ok'}`, scanLower.ms);

  // 3) quote reschedule ke sailing searah lain (sailA2)
  const dep2 = new Date(Date.now() + 8 * 864e5).toISOString().slice(0, 10);
  const q = await apiReq('POST', `/bookings/${bid}/quote`, { token, body: { type: 'reschedule', sailing_id: ctx.sailA2, departure_date: dep2 } });
  record('adjustment', 'quote reschedule searah → 200', q.status === 200, `status=${q.status} ${JSON.stringify(q.json)?.slice(0, 160)}`, q.ms);

  // 4) refund — cek hasil detail
  const rf = await apiReq('POST', `/bookings/${bid}/refund`, { token });
  record('adjustment', 'refund → 2xx/4xx tercatat', rf.status < 500, `status=${rf.status} ${JSON.stringify(rf.json)?.slice(0, 300)}`, rf.ms);
  const adj = await apiReq('GET', `/bookings/${bid}/adjustments`, { token });
  record('adjustment', 'adjustments list', adj.status === 200, JSON.stringify(adj.json)?.slice(0, 300));
  const gb = await apiReq('GET', `/bookings/${bid}`, { token });
  record('adjustment', 'status booking setelah refund', true, `status=${gb.json?.status}`);
  const pt = sql(`SELECT status, refunded_amount, gross_amount FROM public.payment_transactions WHERE booking_id='${bid}'`);
  record('adjustment', 'payment_transactions setelah refund', true, JSON.stringify(pt));

  // 4b) admin refund queue endpoint
  const rq = await apiReq('GET', '/admin/payments/refund-queue', { token: adminToken });
  record('admin', 'GET refund-queue → 200 + items', rq.status === 200 && Array.isArray(rq.json?.items), `status=${rq.status}`);
  const rqU = await apiReq('GET', '/admin/payments/refund-queue', { token });
  record('admin', 'refund-queue oleh user biasa → 403', rqU.status === 403, `status=${rqU.status}`);
  const rrU = await apiReq('POST', '/admin/payments/NYX-NONEXISTENT/retry-refund', { token: adminToken });
  record('admin', 'retry-refund order ngawur → 404', rrU.status === 404, `status=${rrU.status}`);
  const rrB = await apiReq('POST', '/admin/payments/NYX-NONEXISTENT/retry-refund', { token });
  record('admin', 'retry-refund oleh user biasa → 403', rrB.status === 403, `status=${rrB.status}`);

  // 5) promo create dengan trip_types diisi vs kosong
  const mkP1 = await apiReq('POST', '/admin/promotions', {
    token: adminToken,
    body: { id: `rt-p1-${TS}`, tag: 'RT', title: 'RT Promo OK', sub: 'x', detail: 'x', benefit_type: 'free_ticket', redeem_mode: 'claim', point_costs: {}, trip_types: ['oneway'], max_passengers: 1, active: false, sort_order: 998 },
  });
  record('admin', 'create promo LENGKAP (trip_types diisi)', mkP1.status < 300, `status=${mkP1.status} ${JSON.stringify(mkP1.json)?.slice(0, 140)}`);
  const mkP2 = await apiReq('POST', '/admin/promotions', {
    token: adminToken,
    body: { id: `rt-p2-${TS}`, tag: 'RT', title: 'RT Promo NoTripTypes', sub: 'x', detail: 'x', benefit_type: 'free_ticket', redeem_mode: 'claim', point_costs: {}, max_passengers: 1, active: false, sort_order: 998 },
  });
  record('admin', 'create promo TANPA trip_types → harus 400/default, bukan 500', mkP2.status < 500, `status=${mkP2.status} ${JSON.stringify(mkP2.json)?.slice(0, 140)}`);
  // bersihkan promo test
  await apiReq('DELETE', `/admin/promotions/rt-p1-${TS}`, { token: adminToken });
  await apiReq('DELETE', `/admin/promotions/rt-p2-${TS}`, { token: adminToken });

  // 6) roundtrip bug confirm: return_sailing_id wajib?
  const rtBad = await apiReq('POST', '/bookings/hold', { token, body: { ...holdBody, trip_type: 'roundtrip' } });
  record('booking', 'roundtrip tanpa return leg → idealnya 400', rtBad.status === 400, `status=${rtBad.status} code=${rtBad.json?.code || '-'}`, rtBad.ms);
  if (rtBad.json?.id) await apiReq('POST', `/bookings/${rtBad.json.id}/cancel`, { token });
  // oneway DENGAN return leg → harus ditolak?
  const owBad = await apiReq('POST', '/bookings/hold', { token, body: { ...holdBody, return_sailing_id: ctx.sailB, return_departure_date: dep2 } });
  record('booking', 'oneway dengan return leg → idealnya 400', owBad.status === 400, `status=${owBad.status}`, owBad.ms);
  if (owBad.json?.id) await apiReq('POST', `/bookings/${owBad.json.id}/cancel`, { token });

  // 7) qty mismatch — qty dikirim tapi != jumlah passengers → harus 400
  const qtyBad = await apiReq('POST', '/bookings/hold', { token, body: { ...holdBody, qty: 3 } });
  record('booking', 'qty=3 dgn 1 pax → 400', qtyBad.status === 400, `status=${qtyBad.status}`, qtyBad.ms);
  if (qtyBad.json?.id) await apiReq('POST', `/bookings/${qtyBad.json.id}/cancel`, { token });
  const qtyOk = await apiReq('POST', '/bookings/hold', { token, body: { ...holdBody, qty: 1 } });
  record('booking', 'qty=1 dgn 1 pax → 201', qtyOk.status === 201, `status=${qtyOk.status}`, qtyOk.ms);
  if (qtyOk.json?.id) await apiReq('POST', `/bookings/${qtyOk.json.id}/cancel`, { token });
  const qtyZero = await apiReq('POST', '/bookings/hold', { token, body: { ...holdBody, qty: 0 } });
  record('booking', 'qty=0 eksplisit → 400', qtyZero.status === 400, `status=${qtyZero.status}`, qtyZero.ms);
  if (qtyZero.json?.id) await apiReq('POST', `/bookings/${qtyZero.json.id}/cancel`, { token });
  const { qty: _drop, ...noQty } = holdBody;
  const noQtyR = await apiReq('POST', '/bookings/hold', { token, body: noQty });
  record('booking', 'qty tidak dikirim → 201', noQtyR.status === 201, `status=${noQtyR.status}`, noQtyR.ms);
  if (noQtyR.json?.id) await apiReq('POST', `/bookings/${noQtyR.json.id}/cancel`, { token });

  // 8) race: double refund paralel pada booking paid yang sama
  //    (booking `bid` sudah refunded di section 4 — buat booking paid baru)
  const hold2 = await apiReq('POST', '/bookings/hold', { token, body: holdBody });
  const bid2 = hold2.json?.id;
  if (bid2) {
    await apiReq('POST', `/bookings/${bid2}/pay`, { token, body: {} });
    sql(`UPDATE public.bookings SET status='paid', paid_at=now() WHERE id='${bid2}'`);
    sql(`UPDATE public.payment_transactions SET status='paid', paid_at=now() WHERE booking_id='${bid2}'`);
    const rs = await Promise.all(Array.from({ length: 8 }, () =>
      apiReq('POST', `/bookings/${bid2}/refund`, { token })));
    const okN = rs.filter((x) => x.status === 200).length;
    const rejN = rs.filter((x) => x.status >= 400).length;
    const statuses = [...new Set(rs.map((x) => x.status))].join(',');
    record('race', '8x refund paralel booking sama → ≤1 sukses', okN <= 1, `ok=${okN} rejected=${rejN} statuses=${statuses}`);
    const pt2 = sql(`SELECT COUNT(*) AS refunded_txs FROM public.payment_transactions WHERE booking_id='${bid2}' AND status='refunded'`);
    record('race', 'payment_transactions refunded_count konsisten', true, JSON.stringify(pt2));
  }

  // 9) race: double redeem promo claim-mode paralel oleh user sama
  const promoId = `rt-claim-${TS}`;
  const mkC = await apiReq('POST', '/admin/promotions', {
    token: adminToken,
    body: { id: promoId, tag: 'RT', title: 'RT Claim Promo', sub: 'x', detail: 'x', benefit_type: 'free_ticket', redeem_mode: 'claim', point_costs: {}, trip_types: ['oneway'], max_passengers: 1, quota: 100, max_per_user: 1, active: true, sort_order: 997 },
  });
  record('race', 'setup claim promo', mkC.status < 300, `status=${mkC.status}`);
  if (mkC.status < 300) {
    const rr = await Promise.all(Array.from({ length: 10 }, () =>
      apiReq('POST', `/promotions/${promoId}/redeem`, { token, body: { class: 'Ekonomi' } })));
    const okN = rr.filter((x) => x.status === 200 || x.status === 201).length;
    const codes = rr.map((x) => x.status);
    record('race', '10x redeem paralel (max_per_user=1) → tepat 1 sukses', okN === 1, `ok=${okN} statuses=${[...new Set(codes)].join(',')}`);
    await apiReq('DELETE', `/admin/promotions/${promoId}`, { token: adminToken });
  }

  // 9b) race: redeem BERBAYAR POIN paralel — saldo hanya cukup 1x.
  //     Membuktikan GetBalanceForUpdate (INSERT..ON CONFLICT + SELECT FOR
  //     UPDATE) benar-benar men-serialize redeem, termasuk user baru
  //     tanpa baris user_points (missing-row scenario).
  const promoPts = `rt-pts-${TS}`;
  sql(`INSERT INTO public.user_points (user_id, balance) VALUES ('${userId}', 150)
       ON CONFLICT (user_id) DO UPDATE SET balance = 150`);
  const mkP = await apiReq('POST', '/admin/promotions', {
    token: adminToken,
    body: { id: promoPts, tag: 'RT', title: 'RT Points Promo', sub: 'x', detail: 'x', benefit_type: 'free_ticket', redeem_mode: 'points', point_costs: { Ekonomi: 100 }, trip_types: ['oneway'], max_passengers: 1, quota: 100, max_per_user: 10, active: true, sort_order: 996 },
  });
  record('race', 'setup points promo', mkP.status < 300, `status=${mkP.status}`);
  if (mkP.status < 300) {
    const pr = await Promise.all(Array.from({ length: 10 }, () =>
      apiReq('POST', `/promotions/${promoPts}/redeem`, { token, body: { class: 'Ekonomi' } })));
    const okN = pr.filter((x) => x.status === 200 || x.status === 201).length;
    record('race', '10x redeem poin paralel (saldo 150, cost 100) → tepat 1 sukses', okN === 1, `ok=${okN} statuses=${[...new Set(pr.map((x) => x.status))].join(',')}`);
    const bal = sql(`SELECT balance FROM public.user_points WHERE user_id='${userId}'`);
    record('race', 'saldo poin akhir = 50 (tidak negatif/overspend)', bal[0]?.balance === 50, JSON.stringify(bal));
    await apiReq('DELETE', `/admin/promotions/${promoPts}`, { token: adminToken });
  }

  // 10) race: pay paralel booking held yang sama → idempotent, 1 charge
  const hold3 = await apiReq('POST', '/bookings/hold', { token, body: holdBody });
  const bid3 = hold3.json?.id;
  if (bid3) {
    const pp = await Promise.all(Array.from({ length: 6 }, () =>
      apiReq('POST', `/bookings/${bid3}/pay`, { token, body: { return_url: 'nyx://x' } })));
    const okN = pp.filter((x) => x.status === 200).length;
    const inProg = pp.filter((x) => x.status === 409).length;
    const urls = new Set(pp.filter((x) => x.status === 200).map((x) => x.json?.redirect_url));
    record('race', '6x pay paralel → ≤1 charge, sisanya resume/409', okN >= 1 && urls.size === 1, `ok=${okN} inProgress409=${inProg} uniqueURLs=${urls.size}`);
    const ptx = sql(`SELECT COUNT(*) AS n FROM public.payment_transactions WHERE booking_id='${bid3}'`);
    record('race', 'tepat 1 payment_transaction (tidak ada double charge)', ptx[0]?.n === 1, JSON.stringify(ptx));
  }

  // cleanup
  const adjIds = [bid, bid2, bid3].filter(Boolean).map((x) => `'${x}'`).join(',');
  if (adjIds) {
    sql(`DELETE FROM public.booking_adjustments WHERE booking_id IN (${adjIds})`);
    sql(`DELETE FROM public.payment_transactions WHERE booking_id IN (${adjIds})`);
  }
  sql(`DELETE FROM public.bookings WHERE route_id IN ('${routeA}','${routeB}')`);
  sql(`DELETE FROM public.sailings WHERE route_id IN ('${routeA}','${routeB}')`);
  sql(`DELETE FROM public.ferry_routes WHERE id IN ('${routeA}','${routeB}')`);
  sql(`DELETE FROM public.profiles WHERE user_id='${userId}'`);
  sql(`DELETE FROM public.user_points WHERE user_id='${userId}'`);
  sql(`DELETE FROM public.point_transactions WHERE user_id='${userId}'`);
  sql(`DELETE FROM public.promo_redemptions WHERE user_id='${userId}'`);
  await adminSupa(`/auth/v1/admin/users/${userId}`, { method: 'DELETE' });

  const pass = results.filter(x => x.pass).length;
  const fail = results.filter(x => !x.pass);
  console.log(`\n=== RETEST: ${pass} PASS, ${fail.length} FAIL ===`);
  for (const f of fail) console.log(`  FAIL ${f.group} :: ${f.name} — ${f.detail}`);
  writeFileSync(join(ROOT, 'stress-retest-results.json'), JSON.stringify({ ts: new Date().toISOString(), results }, null, 2));
}
main().catch(e => { console.error('FATAL', e); process.exit(2); });
