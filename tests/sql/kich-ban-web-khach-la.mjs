// Khách chưa đăng nhập phải qua được cửa kiểm phiên (pgrst.db_pre_request) thì web mới đặt đơn được; người đăng nhập phiên đã bị đăng xuất vẫn bị chặn.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { BOOT } from './harness.mjs';

const db = new PGlite();
const folder = new URL('../../supabase/', import.meta.url);
const run = file => db.exec(readFileSync(new URL(file, folder), 'utf8'));
let passed = 0;
const ok = m => { passed++; console.log('  ĐẠT  ' + m); };
// Gọi cửa kiểm phiên rồi mới gọi hàm, đúng thứ tự PostgREST làm trên máy chủ thật
const nhu = (vai, claims, sql = 'select 1') => db.transaction(async tx => {
  await tx.query("select set_config('request.jwt.claims', $1, true), set_config('request.jwt.claim.role', $2, true), set_config('request.jwt.claim.sub', $3, true)", [JSON.stringify(claims), vai, claims.sub || '']);
  await tx.exec('set local role ' + vai);
  await tx.query('select public.require_live_session()');
  return (await tx.query(sql)).rows;
});

try {
  await db.exec(BOOT + `
    create role authenticator nologin;
    create function auth.jwt() returns jsonb language sql stable as $$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb $$;
    create table auth.sessions (id uuid primary key, user_id uuid not null references auth.users(id) on delete cascade);
    grant select on storage.objects to authenticated;
  `);
  for (const f of readdirSync(folder).filter(f => /^\d\d-.*\.sql$/.test(f) && f < '37').sort()) await run(f);
  await assert.rejects(nhu('anon', { role: 'anon' }), /permission denied for schema leandms_session/);
  ok('Tái hiện: trước SQL 38, khách chưa đăng nhập bị chặn ngay cửa');
  // Đúng thứ tự trên máy chủ thật: 39, 40, 41 đã chạy rồi mới tới 38
  for (const f of ['39-don-vi-hai-cong-ty.sql', '40-muc-tieu-cong-viec.sql', '41-chi-quan-ly-xac-nhan-don.sql']) await run(f);
  const quyen = async vai => (await db.query("select p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosecdef and p.prorettype not in ('trigger'::regtype, 'event_trigger'::regtype) and has_function_privilege($1, p.oid, 'execute') order by 1", [vai])).rows.map(r => r.proname);
  const truocDN = await quyen('authenticated');
  await run('38-web-nhan-don.sql'); await run('38-web-nhan-don.sql');
  assert.deepEqual(await quyen('anon'), ['web_dat_don', 'web_gui_yeu_cau', 'web_khach_doi', 'web_khach_ghi', 'web_tra_don', 'web_trang']);
  ok('Khách chưa đăng nhập chỉ gọi được đúng 6 hàm của web trong số hàm quyền cao');
  const sauDN = await quyen('authenticated');
  assert.deepEqual(truocDN.filter(f => !sauDN.includes(f)), []);
  ok('Người đã đăng nhập không mất hàm nào');
  const r = await nhu('anon', { role: 'anon' }, "select public.web_trang('tk') as d");
  assert.ok(r[0].d);
  ok('Sau SQL 38, khách chưa đăng nhập đọc được cấu hình trang');
  await assert.rejects(nhu('authenticated', { role: 'authenticated', sub: '00000000-0000-0000-0000-000000000009', session_id: '00000000-0000-0000-0000-00000000000a' }), /Phiên đăng nhập đã kết thúc/);
  ok('Người có phiên đã bị đăng xuất vẫn bị chặn');
  await assert.rejects(nhu('anon', { role: 'anon' }, 'select * from public.customers'), /permission denied/);
  ok('Khách chưa đăng nhập vẫn không đọc được bảng khách');
  console.log(`${passed} đạt, 0 hỏng`);
} catch (e) { console.error('HỎNG sau ' + passed + ' ca:', e.message, e.stack?.split('\n')[1]); process.exitCode = 1; }
