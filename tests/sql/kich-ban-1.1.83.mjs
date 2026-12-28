// SQL 43: chỉ người bán đơn hoặc Quản lý gắn phiếu giao ký; mục tiêu chỉ Quản lý đọc.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { as, BOOT } from './harness.mjs';

const db = new PGlite();
const folder = new URL('../../supabase/', import.meta.url);
const run = file => db.exec(readFileSync(new URL(file, folder), 'utf8'));
const ql = '00000000-0000-0000-0000-000000000001', nv = '00000000-0000-0000-0000-000000000002', nv2 = '00000000-0000-0000-0000-000000000003';
let passed = 0, failed = 0;
const test = async (m, f) => { try { await f(); passed++; console.log('  ĐẠT  ' + m); } catch (e) { failed++; console.log('  HỎNG ' + m + ': ' + e.message); } };
const q = (u, sql, a = []) => as(db, u, async tx => (await tx.query(sql, a)).rows);

await db.exec(BOOT + `
  create role authenticator nologin;
  create function auth.jwt() returns jsonb language sql stable as $$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb $$;
  create table auth.sessions (id uuid primary key, user_id uuid not null references auth.users(id) on delete cascade);
  grant select on storage.objects to authenticated;
`);
for (const f of readdirSync(folder).filter(f => /^\d\d-.*\.sql$/.test(f) && f < '43').sort()) await run(f);
for (const [id, e] of [[ql, 'q@demo.vn'], [nv, 'n@demo.vn'], [nv2, 'm@demo.vn']]) await db.query('insert into auth.users(id, email) values ($1, $2)', [id, e]);
await db.query("update public.profiles set active = true, role = case id when $1 then 'quan_ly' else 'nhan_vien' end", [ql]);
await test('SQL 43 chạy hai lần', async () => { await run('43-siet-quyen-phieu-ky.sql'); await run('43-siet-quyen-phieu-ky.sql'); });
const don = async u => (await q(u, "select public.save_doc('order', $1::jsonb, $2::jsonb) r", [{ partner_name: 'Khách thử' }, [{ product_name: 'Hàng thử', qty: 1, price: 1000 }]]))[0].r.id;
const gan = (u, id, v, model = 'order') => q(u, "insert into messages (model, res_id, kind, body, values) values ($1, $2, 'note', 'Phiếu giao đã ký', $3::jsonb) returning id", [model, id, v]);
const tep = (u, them = {}) => ({ phieu_ky: true, files: [{ path: u + '/1-abc-phieu.jpg', name: 'phieu.jpg', size: 10, ...them }] });
const id = await don(nv);
await test('Người bán đơn và Quản lý gắn được', async () => { await gan(nv, id, tep(nv)); await gan(ql, id, tep(ql)); });
await test('Người khác không gắn được vào đơn không phải của mình', async () => { await assert.rejects(gan(nv2, id, tep(nv2)), /Chỉ Quản lý hoặc người bán/); });
await test('Không gắn link ngoài, tệp người khác, cỡ tệp là chữ, hay mô hình khác', async () => {
  await assert.rejects(gan(nv, id, tep(nv, { path: 'https://vidu.test/a.jpg' })));
  await assert.rejects(gan(nv, id, tep(nv2)));
  await assert.rejects(gan(nv, id, tep(nv, { size: '<b>x</b>' })));
  await assert.rejects(gan(nv, id, { phieu_ky: true, files: 'a' }));
  await assert.rejects(gan(nv, id, tep(nv), 'customer'));
});
await test('Trao đổi thường (ghi chú, tệp, nhật ký đổi trường) không bị ảnh hưởng', async () => {
  await gan(nv2, id, { files: [{ path: nv2 + '/x.pdf', name: 'x.pdf', size: 1 }] });
  await gan(nv2, id, [{ f: 'note', label: 'Ghi chú', old: '', new: 'a' }]);
  await q(nv2, "insert into messages (model, res_id, kind, body) values ('order', $1, 'comment', 'xin chào')", [id]);
});
await test('Mục tiêu: Quản lý đọc được, nhân viên không thấy', async () => {
  await q(ql, "insert into ke_hoach_don_bay (ky, tu_ngay, muc_tieu) values ('nam', '2026-01-01', '{\"tln\":10}')");
  assert.equal((await q(ql, 'select * from ke_hoach_don_bay')).length, 1);
  assert.equal((await q(nv, 'select * from ke_hoach_don_bay')).length, 0);
});
await test('SQL 44 chạy hai lần; mục tiêu chỉ nhận số', async () => {
  await run('44-muc-tieu-chi-nhan-so.sql'); await run('44-muc-tieu-chi-nhan-so.sql');
  const ghi = v => q(ql, "insert into ke_hoach_don_bay (ky, tu_ngay, muc_tieu) values ('tuan', '2026-12-28', $1::jsonb) on conflict (ky, tu_ngay, don_vi, is_trial) do update set muc_tieu = excluded.muc_tieu", [v]);
  await ghi({ tn: 1, tl: 2.5, gt: 3, ts: 1.5, tln: 8 });
  await assert.rejects(ghi({ tn: '"><img src=x>' })); await assert.rejects(ghi({ la: 1 })); await assert.rejects(ghi({ tl: null }));
});
console.log(passed + ' đạt, ' + failed + ' hỏng'); await db.close();
