// Kiểm SQL bản 1.1.122 (supabase/49-khach-khong-xoa.sql) trên PGlite. Chạy: node kich-ban-1.1.122.mjs
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { BOOT } from './harness.mjs';

const dir = fileURLToPath(new URL('../../supabase', import.meta.url));
const db = new PGlite();
await db.exec(BOOT);
const run = f => db.exec(readFileSync(dir + '/' + f, 'utf8'));
for (const f of readdirSync(dir).filter(f => /^\d\d-.*\.sql$/.test(f) && f < '49' && !/^3[237]/.test(f)).sort()) await run(f);
let pass = 0, fail = 0;
const ok = (c, n, x = '') => { if (c) { pass++; console.log('  ĐẠT  ' + n); } else { fail++; console.log('  HỎNG ' + n + ' ' + JSON.stringify(x)); } };
const q = async (s, a) => (await db.query(s, a)).rows;
// Bảng nhỏ cùng luật, thử bằng vai thường để thấy luật có tác dụng thật (vai mặc định của PGlite bỏ qua luật)
const luat = async () => (await q("select policyname, permissive, cmd, roles::text r, qual from pg_policies where tablename = 'customers' and cmd in ('DELETE','ALL')"));
const truoc = await luat();
await run('49-khach-khong-xoa.sql'); await run('49-khach-khong-xoa.sql');
const p = (await luat()).filter(x => x.policyname === 'customers_khong_xoa');
ok(p.length === 1, 'chạy hai lần vẫn chỉ một luật', p);
ok(p[0]?.permissive === 'RESTRICTIVE' && p[0].cmd === 'DELETE' && /is_trial/.test(p[0].qual) && /authenticated/.test(p[0].r), 'luật chặn xoá, trừ dòng dùng thử', p);
ok((await luat()).length === truoc.length + 1, 'không đụng luật cũ', truoc.length);
await db.exec(`create table public.thu_k (id int, is_trial boolean); insert into public.thu_k values (1, false), (2, true);
  alter table public.thu_k enable row level security; create policy a on public.thu_k for all to authenticated using (true);
  create policy b on public.thu_k as restrictive for delete to authenticated using (is_trial); grant select, delete on public.thu_k to authenticated; set role authenticated; delete from public.thu_k; reset role;`);
const con = await q('select id from public.thu_k');
ok(con.length === 1 && con[0].id === 1, 'người dùng thường xoá: dòng thật còn, dòng dùng thử mất', con);
console.log(`\n${pass} đạt, ${fail} hỏng`); process.exit(fail ? 1 : 0);
