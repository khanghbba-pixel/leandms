// Chỉ Quản lý xác nhận đơn (SQL 41).
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { as, BOOT } from './harness.mjs';

const db = new PGlite();
const folder = new URL('../../supabase/', import.meta.url);
const run = file => db.exec(readFileSync(new URL(file, folder), 'utf8'));
const ql = '00000000-0000-0000-0000-000000000001', nv = '00000000-0000-0000-0000-000000000002';
let passed = 0;
const ok = m => { passed++; console.log('  ĐẠT  ' + m); };
const save = (u, head, items) => as(db, u, async tx => (await tx.query("select public.save_doc('order', $1::jsonb, $2::jsonb) as r", [head, items])).rows[0].r);
const status = (u, id, s) => as(db, u, tx => tx.query("select public.set_doc_status('order', $1, $2)", [id, s]));
const get = async id => (await db.query('select status, approval_state from public.orders where id = $1', [id])).rows[0];

try {
  await db.exec(BOOT + `
    create role authenticator nologin;
    create function auth.jwt() returns jsonb language sql stable as $$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb $$;
    create table auth.sessions (id uuid primary key, user_id uuid not null references auth.users(id) on delete cascade);
    grant select on storage.objects to authenticated;
  `);
  for (const f of readdirSync(folder).filter(f => /^\d\d-.*\.sql$/.test(f) && f < '37').sort()) await run(f);
  for (const [id, e] of [[ql, 'q@demo.vn'], [nv, 'n@demo.vn']]) await db.query('insert into auth.users(id, email) values ($1, $2)', [id, e]);
  await db.query("update public.profiles set active = true, role = case id when $1 then 'quan_ly' else 'nhan_vien' end", [ql]);
  await run('41-chi-quan-ly-xac-nhan-don.sql'); await run('41-chi-quan-ly-xac-nhan-don.sql');
  ok('Chạy hai lần được');
  const line = [{ product_name: 'Hàng thử', qty: 1, price: 100000 }], head = { partner_name: 'Khách thử' };
  const d1 = await save(nv, head, line), d2 = await save(nv, head, line), d3 = await save(nv, head, line);
  await assert.rejects(status(nv, d1.id, 'da_xac_nhan'), /Chỉ Quản lý/);
  await assert.rejects(status(nv, d1.id, 'dang_giao'), /Chỉ Quản lý/);
  assert.equal((await get(d1.id)).status, 'moi');
  ok('Nhân viên không chốt hay xuất thẳng được từ báo giá');
  await status(ql, d1.id, 'da_xac_nhan'); assert.equal((await get(d1.id)).status, 'da_xac_nhan');
  ok('Quản lý xác nhận được');
  await status(nv, d2.id, 'huy'); assert.equal((await get(d2.id)).status, 'huy');
  ok('Nhân viên vẫn huỷ được báo giá của mình');
  await assert.rejects(status(nv, d2.id, 'da_xac_nhan'), /Chỉ Quản lý|không có quyền/);
  // Thử riêng trigger bằng quyền chủ bảng nhưng mang danh nhân viên: tạo thẳng đơn đã chốt, mở đơn huỷ thành đã chốt
  const nhuNV = sql => db.transaction(async tx => { await tx.query("select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claims', $2, true)", [nv, JSON.stringify({ sub: nv })]); await tx.exec("select set_config('app.bypass', 'on', true)"); await tx.exec(sql); });
  await assert.rejects(nhuNV("insert into public.orders(code, partner_name, status) values ('X1', 'Khách thử', 'da_xac_nhan')"), /Chỉ Quản lý/);
  await assert.rejects(nhuNV(`update public.orders set status = 'da_xac_nhan' where id = ${d2.id}`), /Chỉ Quản lý/);
  assert.equal((await get(d2.id)).status, 'huy');
  ok('Không lách được qua đơn đã huỷ hay tạo thẳng đơn đã chốt');
  const review = (u, id, act) => as(db, u, tx => tx.query('select public.review_order_recording($1, $2, $3)', [id, act, '']));
  await review(nv, d3.id, 'request');
  await assert.rejects(review(nv, d3.id, 'approve'), /Chỉ Quản lý/);
  await review(ql, d3.id, 'approve'); assert.equal((await get(d3.id)).status, 'da_xac_nhan');
  ok('Đề nghị ghi số rồi Quản lý duyệt vẫn chạy');
  console.log(`${passed} đạt, 0 hỏng`);
} catch (e) { console.error('HỎNG sau ' + passed + ' ca:', e.message, e.stack?.split('\n')[1]); process.exitCode = 1; }
