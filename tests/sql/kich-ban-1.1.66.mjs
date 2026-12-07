// Kiểm thử bảo mật phiên, phân quyền và tính tương thích của app_snapshot.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { BOOT } from './harness.mjs';

const db = new PGlite();
const folder = fileURLToPath(new URL('../../supabase', import.meta.url));
const run = file => db.exec(readFileSync(folder + '/' + file, 'utf8'));
const admin = '00000000-0000-0000-0000-000000000001';
const manager = '00000000-0000-0000-0000-000000000002';
const sales = '00000000-0000-0000-0000-000000000003';
const outside = '00000000-0000-0000-0000-000000000004';
const adminPhone = '10000000-0000-0000-0000-000000000001';
const adminPc = '10000000-0000-0000-0000-000000000002';
const managerPc = '10000000-0000-0000-0000-000000000003';
const salesPc = '10000000-0000-0000-0000-000000000004';
const outsidePc = '10000000-0000-0000-0000-000000000005';
const newSession = '10000000-0000-0000-0000-000000000006';

let passed = 0;
function ok(message) { passed++; console.log('  ĐẠT  ' + message); }
async function as(user, session, fn, headers = {}) {
  return db.transaction(async tx => {
    await tx.exec('set local role authenticated');
    await tx.query(`select set_config('request.jwt.claim.sub', $1::text, true),
      set_config('request.jwt.claim.role', 'authenticated', true),
      set_config('request.jwt.claims', $2, true),
      set_config('request.headers', $3, true)`, [user, JSON.stringify({ sub: user, role: 'authenticated', session_id: session }), JSON.stringify(headers)]);
    return fn(tx);
  });
}
const live = tx => tx.query('select public.require_live_session()');
const revoke = tx => tx.query('select public.sign_out_all_members()');

await db.exec(BOOT + `
  create role authenticator nologin;
  create function auth.jwt() returns jsonb language sql stable as $$
    select nullif(current_setting('request.jwt.claims', true), '')::jsonb
  $$;
  create table auth.sessions (id uuid primary key, user_id uuid not null references auth.users(id) on delete cascade);
  create table auth.refresh_tokens (session_id uuid not null references auth.sessions(id) on delete cascade);
  grant select on storage.objects to authenticated;
`);
for (const file of readdirSync(folder).filter(f => /^\d\d-.*\.sql$/.test(f) && f < '33').sort()) await run(file);
for (const [id, role] of [[manager, 'quan_ly'], [admin, 'admin'], [sales, 'nhan_vien'], [outside, null]]) {
  await db.query('insert into auth.users(id, email) values ($1, $2)', [id, id.slice(-1) + '@demo.vn']);
  if (role) await db.query('update public.profiles set role = $1, active = true where id = $2', [role, id]);
  else await db.query('delete from public.profiles where id = $1', [id]);
}
for (const [session, user] of [[adminPhone, admin], [adminPc, admin], [managerPc, manager], [salesPc, sales], [outsidePc, outside]]) {
  await db.query('insert into auth.sessions values ($1, $2)', [session, user]);
  await db.query('insert into auth.refresh_tokens values ($1)', [session]);
}

const sql33 = '33-dang-xuat-toan-bo.sql';
const sql34 = '34-toi-uu-app-snapshot.sql';
await run(sql33); await run(sql33);
const hooks = await db.query("select rolconfig from pg_roles where rolname = 'authenticator'");
assert(hooks.rows[0].rolconfig.includes('pgrst.db_pre_request=public.require_live_session'));
ok('SQL 33 chạy lại được, Data API có kiểm phiên');
await as(admin, adminPhone, live);
await as(sales, salesPc, live);
await assert.rejects(as(sales, adminPhone, live), { code: 'PT401' });
ok('Chỉ nhận phiên có ID khớp tài khoản');

await assert.rejects(as(manager, managerPc, revoke), { code: '42501' });
await assert.rejects(as(sales, salesPc, revoke), { code: '42501' });
await assert.rejects(as(admin, adminPhone, revoke, { 'x-leandms-trial': '1' }), { code: '42501' });
await db.query("insert into public.app_settings(key, value) values ('trial_force', $1::jsonb)", [JSON.stringify([admin])]);
await assert.rejects(as(admin, adminPhone, revoke), { code: '42501' });
await db.query("update public.app_settings set value = '[]'::jsonb where key = 'trial_force'");
assert.equal((await db.query('select count(*)::int n from auth.sessions')).rows[0].n, 5);
ok('Quản lý, nhân viên và admin đang dùng thử không thể thu hồi phiên');

await db.query("insert into storage.objects(bucket_id,name) values ('chatter','tep-demothu')");
const countFiles = async tx => (await tx.query('select count(*)::int n from storage.objects')).rows[0].n;
assert.equal(await as(sales, salesPc, countFiles), 1);

await db.exec("insert into public.customers(name) values ('Mẫu Đơn'), ('Mẫu Đơn'), ('Mẫu Kho');");
const snapshot = async tx => (await tx.query('select public.app_snapshot() as s')).rows[0].s;
const before = await Promise.all([as(admin, adminPhone, snapshot), as(sales, salesPc, snapshot)]);
assert.equal(Object.keys(before[0]).length, 47);
await run(sql34); await run(sql34);
const after = await Promise.all([as(admin, adminPhone, snapshot), as(sales, salesPc, snapshot)]);
assert.deepEqual(after, before);
ok('SQL 34 chạy lại được, toàn bộ 47 bảng và thứ tự từng dòng giữ nguyên cho hai vai trò');

await as(admin, adminPhone, revoke);
for (const [uid, sid] of [[admin, adminPhone], [admin, adminPc], [manager, managerPc], [sales, salesPc]]) {
  await assert.rejects(as(uid, sid, live), { code: 'PT401' });
}
assert.deepEqual((await db.query('select id from auth.sessions')).rows, [{ id: outsidePc }]);
assert.deepEqual((await db.query('select session_id from auth.refresh_tokens')).rows, [{ session_id: outsidePc }]);
assert.equal(await as(sales, salesPc, countFiles), 0);
ok('Thu hồi phiên, refresh token và quyền đọc tệp trên mọi thiết bị của thành viên');
await db.query('insert into auth.sessions values ($1, $2)', [newSession, sales]);
await as(sales, newSession, live);
assert.equal(await as(sales, newSession, countFiles), 1);
assert.deepEqual(await as(sales, newSession, snapshot), before[1]);
ok('Phiên mới sau đăng nhập hoạt động lại, tài khoản vẫn còn');
await db.close();
console.log(`\nKết quả: ${passed} đạt, 0 hỏng`);
