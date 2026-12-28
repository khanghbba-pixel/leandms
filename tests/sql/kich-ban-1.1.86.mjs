// SQL 45, 46: đổi tên kho; ô "Việc sẽ làm" của Kế hoạch hành động chỉ Quản lý ghi, đọc, và chỉ nhận đúng kiểu.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { as, BOOT } from './harness.mjs';

const db = new PGlite();
const folder = new URL('../../supabase/', import.meta.url);
const run = file => db.exec(readFileSync(new URL(file, folder), 'utf8'));
const ql = '00000000-0000-0000-0000-000000000001', nv = '00000000-0000-0000-0000-000000000002';
let passed = 0, failed = 0;
const test = async (m, f) => { try { await f(); passed++; console.log('  ĐẠT  ' + m); } catch (e) { failed++; console.log('  HỎNG ' + m + ': ' + e.message); } };
const q = (u, sql, a = []) => as(db, u, async tx => (await tx.query(sql, a)).rows);

await db.exec(BOOT + `
  create role authenticator nologin;
  create function auth.jwt() returns jsonb language sql stable as $$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb $$;
  create table auth.sessions (id uuid primary key, user_id uuid not null references auth.users(id) on delete cascade);
  grant select on storage.objects to authenticated;
`);
for (const f of readdirSync(folder).filter(f => /^\d\d-.*\.sql$/.test(f) && f < '45').sort()) await run(f);
for (const [id, e] of [[ql, 'q@demo.vn'], [nv, 'n@demo.vn']]) await db.query('insert into auth.users(id, email) values ($1, $2)', [id, e]);
await db.query("update public.profiles set active = true, role = case id when $1 then 'quan_ly' else 'nhan_vien' end", [ql]);
await db.exec("insert into public.locations (code, name) values ('NTK', 'Kho NTK') on conflict do nothing");
await test('SQL 45, 46 chạy hai lần', async () => { for (const f of ['45-doi-ten-kho.sql', '45-doi-ten-kho.sql', '46-ke-hoach-viec.sql', '46-ke-hoach-viec.sql']) await run(f); });
await test('Kho đã đổi tên', async () => { assert.equal((await db.query("select count(*)::int n from public.locations where name = 'Kho NTK'")).rows[0].n, 0); });
const them = (u, viec, ngay) => q(u, "insert into public.ke_hoach_don_bay (ky, tu_ngay, don_vi, muc_tieu, viec) values ('thang', $2, '', '{\"tn\":10}', $1::jsonb) returning viec", [viec, ngay]);
await test('Quản lý ghi và đọc được việc sẽ làm', async () => { await them(ql, { kh: 'Gọi lại khách cũ' }, '2026-12-01'); assert.equal((await q(ql, 'select viec from public.ke_hoach_don_bay'))[0].viec.kh, 'Gọi lại khách cũ'); });
await test('Không nhận mảng, không nhận chữ quá dài', async () => { await assert.rejects(them(ql, JSON.stringify(['x']), '2027-01-01')); await assert.rejects(them(ql, { kh: 'a'.repeat(4100) }, '2027-02-01')); });
await test('Nhân viên không ghi, không đọc', async () => { await assert.rejects(them(nv, { kh: 'x' }, '2027-03-01')); assert.equal((await q(nv, 'select * from public.ke_hoach_don_bay')).length, 0); });
console.log(`${passed} đạt, ${failed} hỏng`);
process.exit(failed ? 1 : 0);
