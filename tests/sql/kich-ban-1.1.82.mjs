// SQL 42: nguồn đơn, lý do kho mới, mục tiêu 8 chỉ số, giao doanh số theo công ty.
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
for (const f of readdirSync(folder).filter(f => /^\d\d-.*\.sql$/.test(f) && f < '42').sort()) await run(f);
for (const [id, e] of [[ql, 'q@demo.vn'], [nv, 'n@demo.vn'], [nv2, 'm@demo.vn']]) await db.query('insert into auth.users(id, email) values ($1, $2)', [id, e]);
await db.query("update public.profiles set active = true, role = case id when $1 then 'quan_ly' else 'nhan_vien' end", [ql]);
const truoc = (await db.query("select proowner::regrole::text o, prosrc, coalesce(proacl::text,'') acl from pg_proc where proname = 'save_picking'")).rows[0];

await test('SQL 42 chạy hai lần', async () => { await run('42-gop-y-28-12.sql'); await run('42-gop-y-28-12.sql'); });
await test('save_picking giữ nguyên chủ và quyền', async () => {
  const sau = (await db.query("select proowner::regrole::text o, coalesce(proacl::text,'') acl from pg_proc where proname = 'save_picking'")).rows[0];
  assert.equal(sau.o, truoc.o); assert.equal(sau.acl, truoc.acl);
  assert.equal((await db.query("select has_schema_privilege('leandms_app','public','create') c")).rows[0].c, false);
});
const phieu = (u, type, reason) => q(u, 'select public.save_picking($1::jsonb, $2::jsonb) r', [{ type, reason }, [{ product_name: 'Hàng thử', qty: 1 }]]);
await test('Lý do mới lưu được, lý do lạ và sai chiều bị chặn', async () => {
  for (const r of ['nhap_khac', 'nhap_tra_bh', 'nhap_sua', 'nhap_muon', 'nhap_phe_lieu', 'nhap_thua']) await phieu(ql, 'nhap', r);
  for (const r of ['hang_hong', 'bao_hanh', 'sua_co_phi', 'sua_khong_phi', 'phe_lieu_bo', 'cho_muon', 'hang_mau', 'mat_mat']) await phieu(nv, 'xuat', r);
  await assert.rejects(phieu(ql, 'nhap', 'mat_mat')); await assert.rejects(phieu(ql, 'xuat', 'nhap_thua')); await assert.rejects(phieu(ql, 'xuat', 'linh_tinh'));
});
const don = async u => (await q(u, "select public.save_doc('order', $1::jsonb, $2::jsonb) r", [{ partner_name: 'Khách thử' }, [{ product_name: 'Hàng thử', qty: 1, price: 1000 }]]))[0].r.id;
await test('Nguồn đơn: chủ đơn và Quản lý đặt được, người khác không', async () => {
  const id = await don(nv);
  await q(nv, "select public.dat_nguon_don($1, 'tiktok')", [id]);
  assert.equal((await db.query('select kenh from orders where id=$1', [id])).rows[0].kenh, 'tiktok');
  await assert.rejects(q(nv2, "select public.dat_nguon_don($1, 'shopee')", [id]));
  await q(ql, "select public.dat_nguon_don($1, 'shopee')", [id]);
  await assert.rejects(q(ql, "select public.dat_nguon_don($1, 'la')", [id]));
});
await test('Khách chưa đăng nhập không gọi được hàm mới, không đọc bảng mục tiêu', async () => {
  const r = (await db.query("select has_function_privilege('anon','public.dat_nguon_don(bigint,text)','execute') f, has_table_privilege('anon','public.ke_hoach_don_bay','select') t")).rows[0];
  assert.deepEqual(r, { f: false, t: false });
});
const luu = (u, v) => q(u, "insert into ke_hoach_don_bay (ky, tu_ngay, don_vi, muc_tieu) values ('thang', '2026-12-01', 'TK', $1::jsonb) on conflict (ky, tu_ngay, don_vi, is_trial) do update set muc_tieu = excluded.muc_tieu returning id", [v]);
await test('Mục tiêu 8 chỉ số: Quản lý ghi và sửa, nhân viên không đọc được', async () => {
  await luu(ql, { tn: 10 }); await luu(ql, { tn: 20 });
  await assert.rejects(luu(nv, { tn: 1 }));
  assert.equal((await q(nv, 'select muc_tieu from ke_hoach_don_bay')).length, 0);
  assert.equal((await q(ql, 'select muc_tieu from ke_hoach_don_bay'))[0].muc_tieu.tn, 20);
});
await test('Mục tiêu ghi lúc dùng thử không chiếm chỗ mục tiêu thật', async () => {
  const lq = (u, thu) => as(db, u, async tx => {
    await tx.query("select set_config('request.headers', $1, true)", [JSON.stringify(thu ? { 'x-leandms-trial': '1' } : {})]);
    await tx.query("insert into ke_hoach_don_bay (ky, tu_ngay, don_vi, muc_tieu) values ('quy', '2026-10-01', '', $1::jsonb) on conflict (ky, tu_ngay, don_vi, is_trial) do update set muc_tieu = excluded.muc_tieu", [{ tn: thu ? 1 : 2 }]);
  });
  await lq(ql, true); await lq(ql, false); await lq(ql, false);
  const r = (await db.query("select is_trial t, muc_tieu->>'tn' v from ke_hoach_don_bay where ky = 'quy' order by is_trial")).rows;
  assert.deepEqual(r, [{ t: false, v: '2' }, { t: true, v: '1' }]);
});
await test('Giao doanh số nhận đơn vị TK, TPT; giá trị lạ bị chặn', async () => {
  const them = dv => q(ql, "insert into sales_goals (period_type, date_from, date_to, revenue_target, don_vi) values ('nam','2026-01-01','2026-12-31', 1, $1) returning id", [dv]);
  await them('TK'); await them('TPT'); await them('');
  await assert.rejects(them('XX'));
});
console.log(passed + ' đạt, ' + failed + ' hỏng'); await db.close();
