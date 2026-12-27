// Mục tiêu & công việc cá nhân (SQL 40): đánh mã, quyền xem, quyền sửa, ràng buộc.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { as, BOOT } from './harness.mjs';

const db = new PGlite();
const folder = new URL('../../supabase/', import.meta.url);
const run = file => db.exec(readFileSync(new URL(file, folder), 'utf8'));
const [ql, a, b, khoa] = [1, 2, 3, 4].map(n => '00000000-0000-0000-0000-00000000000' + n);
let passed = 0;
const ok = m => { passed++; console.log('  ĐẠT  ' + m); };
const q = (user, sql, args = []) => as(db, user, async tx => (await tx.query(sql, args)).rows);
const them = (user, nd, x = '') => q(user, `insert into public.muc_tieu_viec(noi_dung${x ? ', user_id, ma' : ''}) values ($1${x}) returning *`, [nd]).then(r => r[0]);

try {
  await db.exec(BOOT + `
    create role authenticator nologin;
    create function auth.jwt() returns jsonb language sql stable as $$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb $$;
    create table auth.sessions (id uuid primary key, user_id uuid not null references auth.users(id) on delete cascade);
    grant select on storage.objects to authenticated;
  `);
  for (const f of readdirSync(folder).filter(f => /^\d\d-.*\.sql$/.test(f) && f < '37').sort()) await run(f);
  for (const [i, id] of [ql, a, b, khoa].entries()) await db.query('insert into auth.users(id, email) values ($1, $2)', [id, i + '@demo.vn']);
  await db.query("update public.profiles set active = id <> $2, role = case id when $1 then 'quan_ly' else 'nhan_vien' end", [ql, khoa]);
  await run('40-muc-tieu-cong-viec.sql'); await run('40-muc-tieu-cong-viec.sql');
  ok('Chạy hai lần được, không cần file 37, 38, 39');
  const v1 = await them(a, 'Việc 1'), v2 = await them(a, 'Việc 2'), v3 = await them(b, 'Việc của B'), v4 = await them(ql, 'Việc của quản lý');
  assert.deepEqual([v1.ma, v2.ma, v3.ma, v4.ma], ['CV-001', 'CV-002', 'CV-001', 'CV-001']); assert.equal(v1.user_id, a);
  ok('Mã đánh riêng từng người');
  const gia = await them(a, 'Mạo danh', `, '${b}', 'CV-900'`); assert.deepEqual([gia.user_id, gia.ma], [a, 'CV-003']);
  ok('Không ghi hộ tên người khác, không tự đặt mã');
  const dem = async u => (await q(u, 'select count(*)::int n from public.muc_tieu_viec'))[0].n;
  assert.deepEqual([await dem(a), await dem(b), await dem(ql), await dem(khoa)], [3, 1, 5, 0]);
  ok('Nhân viên chỉ thấy việc của mình, Quản lý thấy cả đội, tài khoản khoá không thấy gì');
  assert.equal((await q(b, "update public.muc_tieu_viec set noi_dung = 'x' where id = $1 returning id", [v1.id])).length, 0);
  assert.equal((await q(ql, "update public.muc_tieu_viec set noi_dung = 'x' where id = $1 returning id", [v1.id])).length, 0);
  assert.equal((await q(ql, 'delete from public.muc_tieu_viec where id = $1 returning id', [v1.id])).length, 0);
  await assert.rejects(them(khoa, 'Khoá'), /row-level security/);
  ok('Người khác, kể cả Quản lý, không sửa hay xoá được');
  const buoc = JSON.stringify([{ viec: 'Bước 1', dieu_kien: 'Có danh sách', tt: 'xong', dat: 'dat' }]);
  const s = (await q(a, "update public.muc_tieu_viec set buoc = $2::jsonb, trang_thai = 'xong', user_id = $3, ma = 'CV-999' where id = $1 returning *", [v1.id, buoc, a]))[0];
  assert.deepEqual([s.ma, s.user_id, s.buoc[0].dat], ['CV-001', a, 'dat']);
  ok('Sửa việc của mình, lưu bước; mã và người ghi giữ nguyên');
  for (const [sql, e] of [["trang_thai = 'abc'", /check/], ["buoc = '{}'::jsonb", /định dạng/], ["noi_dung = '  '", /check/], ["uu_tien = 'x'", /check/]]) await assert.rejects(q(a, `update public.muc_tieu_viec set ${sql} where id = ${v1.id}`), e);
  for (const x of [[null], [1], ['a'], [[]], [{ viec: { a: 1 } }], [{ viec: 'a', han: '<img src=x>' }], [{ viec: 'a', tt: 'constructor' }], [{ viec: 'a', dat: 'x' }], [{ viec: 'a', la: 'x' }]]) await assert.rejects(q(a, 'update public.muc_tieu_viec set buoc = $2::jsonb where id = $1', [v1.id, JSON.stringify(x)]), /định dạng/, JSON.stringify(x));
  await assert.rejects(q(a, 'insert into public.muc_tieu_viec(noi_dung, buoc) values ($1, $2::jsonb)', ['x', '[null]']), /định dạng/);
  ok('Dữ liệu sai, bước ghi bậy bị chặn');
  await assert.rejects(db.transaction(async tx => { await tx.exec('set local role anon'); await tx.query('select * from public.muc_tieu_viec'); }), /permission denied/);
  await q(a, 'delete from public.muc_tieu_viec where id = $1', [gia.id]); assert.equal(await dem(a), 2);
  ok('Khách chưa đăng nhập bị chặn, xoá được việc của mình');
  console.log(`${passed} đạt, 0 hỏng`);
} catch (e) { console.error('HỎNG sau ' + passed + ' ca:', e.message, e.stack?.split('\n')[1]); process.exitCode = 1; }
