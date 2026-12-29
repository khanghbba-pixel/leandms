// Mã góp ý qua số 999 không được cắt chữ số (SQL 47). Trước bản vá: góp ý thứ 1001 lỗi trùng mã.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { BOOT, as } from './harness.mjs';

const db = new PGlite();
const folder = new URL('../../supabase/', import.meta.url);
const run = file => db.exec(readFileSync(new URL(file, folder), 'utf8'));
let passed = 0;
const ok = m => { passed++; console.log('  ĐẠT  ' + m); };
const U = '00000000-0000-0000-0000-000000000001';

await db.exec(BOOT + `
  create role authenticator nologin;
  create function auth.jwt() returns jsonb language sql stable as $$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb $$;
  create table auth.sessions (id uuid primary key, user_id uuid not null references auth.users(id) on delete cascade);
  grant select on storage.objects to authenticated;
`);
for (const f of readdirSync(folder).filter(f => /^\d\d-.*\.sql$/.test(f) && !/^(37|46|47)-/.test(f)).sort()) await run(f);
await db.exec(`insert into auth.users(id, email) values ('${U}', 'ql@example.test');
  insert into public.profiles(id, full_name, role, active) values ('${U}', 'Quản lý thử', 'quan_ly', true) on conflict (id) do update set role = 'quan_ly', active = true;`);
const mmyy = (await db.query("select to_char(now() at time zone 'Asia/Ho_Chi_Minh','MMYY') m")).rows[0].m;
const cu = (code, at) => db.query("insert into public.feedback(node, body, code, created_by, created_at) values ('trang-chu', 'cũ', $1, $2, $3)", [code, U, at]);
const gui = () => as(db, U, async tx => (await tx.query("insert into public.feedback(node, body) values ('trang-chu', 'mới') returning code")).rows[0].code);

await cu(`GY-${mmyy}-998`, new Date().toISOString());
assert.equal(await gui(), `GY-${mmyy}-999`);
assert.equal(await gui(), `GY-${mmyy}-100`);
await assert.rejects(gui(), /feedback_code_uidx/);
ok('tái hiện được lỗi trước bản vá: phiếu 1000 bị cắt còn 100, phiếu sau bị từ chối');

if (mmyy !== '1226') { await cu('GY-1226-999', '2026-12-29T07:00:00Z'); await cu('GY-1226-100', '2026-12-29T07:20:00Z'); }
await run('47-ma-gop-y-qua-999.sql');
const co = async c => (await db.query('select count(*)::int n from public.feedback where code = $1', [c])).rows[0].n;
assert.equal(await co('GY-1226-1000'), 1); assert.equal(await co('GY-1226-100'), 0);
ok('phiếu bị cắt mã được đổi thành 1000');
if (mmyy === '1226') { assert.equal(await gui(), 'GY-1226-1001'); assert.equal(await gui(), 'GY-1226-1002'); }
else { assert.match(await gui(), new RegExp(`^GY-${mmyy}-`)); }
ok('gửi tiếp được, mã tăng đúng');
await run('47-ma-gop-y-qua-999.sql');
assert.equal(await co('GY-1226-1000'), 1);
ok('chạy lại file không đổi gì thêm');
assert.equal((await db.query("select tgenabled from pg_trigger where tgname = 'feedback_guard'")).rows[0].tgenabled, 'O');
ok('trigger bảo vệ góp ý đã bật lại');
await db.exec("delete from public.feedback where code like 'GY-%'");
assert.equal(await gui(), `GY-${mmyy}-501`);
ok('tháng chưa có góp ý vẫn bắt đầu từ 501');
console.log(`${passed} đạt, 0 hỏng`);
