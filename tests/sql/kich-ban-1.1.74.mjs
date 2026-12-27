// Đơn vị TK / TPT trên khách, kho, đơn bán (SQL 39): đơn lấy hàng đúng kho của đơn vị.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { as, BOOT } from './harness.mjs';

const db = new PGlite();
const folder = new URL('../../supabase/', import.meta.url);
const run = file => db.exec(readFileSync(new URL(file, folder), 'utf8'));
const manager = '00000000-0000-0000-0000-000000000001', seller = '00000000-0000-0000-0000-000000000002';
const migration = '39-don-vi-hai-cong-ty.sql';
let passed = 0;
const ok = m => { passed++; console.log('  ĐẠT  ' + m); };
const q1 = async (sql, a = []) => (await db.query(sql, a)).rows[0];
const save = (head, items, user = manager) => as(db, user, async tx => (await tx.query("select public.save_doc('order', $1::jsonb, $2::jsonb) as r", [head, items])).rows[0].r);
const status = (id, s, user = manager) => as(db, user, tx => tx.query("select public.set_doc_status('order', $1, $2)", [id, s]));
const ord = id => q1('select * from public.orders where id = $1', [id]);

try {
  await db.exec(BOOT + `
    create role authenticator nologin;
    create function auth.jwt() returns jsonb language sql stable as $$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb $$;
    create table auth.sessions (id uuid primary key, user_id uuid not null references auth.users(id) on delete cascade);
    grant select on storage.objects to authenticated;
  `);
  for (const f of readdirSync(folder).filter(f => /^\d\d-.*\.sql$/.test(f) && f < '37').sort()) await run(f);
  for (const [id, email] of [[manager, 'm@demo.vn'], [seller, 's@demo.vn']]) await db.query('insert into auth.users(id, email) values ($1, $2)', [id, email]);
  await db.query("update public.profiles set active = true, role = case id when $1 then 'quan_ly' else 'nhan_vien' end", [manager]);
  const kho0 = (await q1('select public.def_loc() id')).id;
  const khach = async ten => (await q1("insert into public.customers(name, phone, salesperson_id) values ($1, '0900000000', $2) returning id", [ten, seller])).id;
  const [a, b, c] = [await khach('A'), await khach('B'), await khach('C')];
  const p = (await q1("insert into public.products(sku, name, unit, price, cost) values ('T1', 'Máy thử', 'Cái', 100000, 50000) returning id")).id;
  const line = [{ product_id: p, product_name: 'Máy thử', unit: 'Cái', qty: 2, price: 100000 }];
  const H = pid => ({ partner_id: pid, partner_name: 'Khách', phone: '0900000000', order_date: new Date().toISOString().slice(0, 10) });
  const cu = await save(H(a), line); const truoc = await ord(cu.id);
  await run(migration); await run(migration);
  const { don_vi, ...sau } = await ord(cu.id);
  assert.equal(don_vi, null); assert.deepEqual(sau, truoc);
  ok('Chạy hai lần được, đơn cũ giữ nguyên');

  await as(db, manager, tx => tx.query("update public.locations set don_vi = 'TK' where id = $1", [kho0]));
  const tpt = (await as(db, manager, tx => tx.query("insert into public.locations(code, name, don_vi) values ('TPT', 'Kho TPT', 'TPT') returning id"))).rows[0].id;
  await as(db, seller, tx => tx.query("update public.customers set don_vi = 'TK' where id = $1", [a]));
  await as(db, seller, tx => tx.query("update public.customers set don_vi = 'TPT' where id = $1", [b]));
  ok('Quản lý khai báo kho, nhân viên chọn đơn vị cho khách của mình');
  await assert.rejects(db.query("update public.customers set don_vi = 'ABC' where id = $1", [a]), /don_vi_chk/);
  ok('Đơn vị lạ bị chặn');
  await db.query("insert into public.stock_moves(product_id, product_name, qty, unit_cost, kind, location_id) values ($1, 'Máy thử', 10, 50000, 'khac', $2), ($1, 'Máy thử', 5, 50000, 'khac', $3)", [p, kho0, tpt]).catch(async e => { throw new Error('nạp tồn: ' + e.message); });
  const ton = async l => Number((await q1('select public.onhand($1, $2) n', [p, l])).n);

  const d1 = await save(H(a), line, seller), d2 = await save(H(b), line, seller), d3 = await save(H(c), line, seller);
  const [o1, o2, o3] = [await ord(d1.id), await ord(d2.id), await ord(d3.id)];
  assert.deepEqual([o1.don_vi, o1.location_id, o2.don_vi, o2.location_id, o3.don_vi, o3.location_id], ['TK', kho0, 'TPT', tpt, null, null]);
  ok('Đơn tự nhận đơn vị và kho theo khách; khách chưa có đơn vị thì như cũ');
  await save({ ...H(b), id: d1.id }, line); assert.deepEqual([(await ord(d1.id)).don_vi, (await ord(d1.id)).location_id], ['TPT', tpt]);
  await save({ ...H(a), id: d1.id }, line); assert.equal((await ord(d1.id)).location_id, kho0);
  ok('Đổi khách trên báo giá thì đơn vị và kho đổi theo');
  await save({ ...H(b), id: d1.id, location_id: kho0 }, line); assert.equal((await ord(d1.id)).location_id, kho0); await save({ ...H(a), id: d1.id }, line);
  ok('Người lập tự chọn kho khác thì giữ kho đã chọn');

  for (const id of [d1.id, d2.id]) { await status(id, 'da_xac_nhan'); await status(id, 'dang_giao'); }
  assert.deepEqual([await ton(kho0), await ton(tpt)], [8, 3]);
  ok('Xuất kho: đơn TK trừ kho TK, đơn TPT trừ kho TPT');
  await db.query("update public.customers set don_vi = 'TK' where id = $1", [b]);
  await db.query("update public.orders set note = 'x' where id = $1", [d2.id]);
  assert.equal((await ord(d2.id)).don_vi, 'TPT');
  ok('Đổi đơn vị của khách không làm đổi đơn đã chốt');
  await assert.rejects(as(db, seller, tx => tx.query("select public.kho_don_vi('TK')")), /permission denied/);
  const snap = (await as(db, seller, tx => tx.query('select public.app_snapshot() d'))).rows[0].d;
  assert.ok('don_vi' in snap.locations[0] && 'don_vi' in snap.customers[0]);
  ok('App đọc được đơn vị, hàm nội bộ không gọi được từ ngoài');
  console.log(`${passed} đạt, 0 hỏng`);
} catch (e) { console.error('HỎNG sau ' + passed + ' ca:', e.message, e.stack?.split('\n')[1]); process.exitCode = 1; }
