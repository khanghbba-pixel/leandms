// Kiểm SQL bản 1.1.100 (supabase/48-ke-hoach-lich-su.sql) trên PGlite. Chạy: node kich-ban-1.1.100.mjs
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { BOOT } from './harness.mjs';

const dir = fileURLToPath(new URL('../../supabase', import.meta.url));
const db = new PGlite();
await db.exec(BOOT);
const run = f => db.exec(readFileSync(dir + '/' + f, 'utf8'));
for (const f of readdirSync(dir).filter(f => /^\d\d-.*\.sql$/.test(f) && f < '48' && !/^3[237]/.test(f)).sort()) await run(f);
let pass = 0, fail = 0;
const ok = (c, n, x = '') => { if (c) { pass++; console.log('  ĐẠT  ' + n); } else { fail++; console.log('  HỎNG ' + n + ' ' + JSON.stringify(x)); } };
const q = async (s, a) => (await db.query(s, a)).rows;
const them = mt => db.query(`insert into public.ke_hoach_don_bay (ky, tu_ngay, muc_tieu) values ('thang','2026-12-01',$1)
  on conflict (ky,tu_ngay,don_vi,is_trial) do update set muc_tieu = excluded.muc_tieu, updated_at = now()`, [mt]);
await them('{"tn":35,"tl":80}');
await run('48-ke-hoach-lich-su.sql'); await run('48-ke-hoach-lich-su.sql');
ok(true, 'chạy file 48 hai lần không lỗi, dữ liệu cũ khớp luật mới');
let [r] = await q('select * from public.ke_hoach_don_bay');
ok(r.lich_su.length === 0, 'dòng cũ chưa có lịch sử', r.lich_su);
await them('{"tn":40,"tl":80}');
[r] = await q('select * from public.ke_hoach_don_bay');
ok(r.lich_su.length === 1 && r.lich_su[0].muc_tieu.tn === 35 && r.muc_tieu.tn === 40, 'sửa một lần: giữ lại bản trước', r.lich_su);
await them('{"tn":40,"tl":80}');
[r] = await q('select * from public.ke_hoach_don_bay');
ok(r.lich_su.length === 1, 'lưu lại y nguyên thì không thêm dòng lịch sử', r.lich_su.length);
await them('{"tn":40,"tl":80,"nv":{"u1":{"tn":10,"tl":50}}}');
[r] = await q('select * from public.ke_hoach_don_bay');
ok(r.muc_tieu.nv.u1.tn === 10, 'lưu được mục tiêu riêng từng nhân viên', r.muc_tieu);
for (const [mt, ten] of [['{"nv":{"u1":{"tn":"x"}}}', 'chữ trong mục tiêu nhân viên'], ['{"la":1}', 'khoá lạ'], ['{"nv":5}', 'nv không phải nhóm']]) {
  let loi = false; try { await them(mt); } catch (_) { loi = true; }
  ok(loi, 'chặn ' + ten);
}
for (let i = 0; i < 25; i++) await them(`{"tn":${i + 100}}`);
[r] = await q('select * from public.ke_hoach_don_bay');
ok(r.lich_su.length === 20 && r.lich_su[19].muc_tieu.tn === 123, 'chỉ giữ 20 lần gần nhất, theo đúng thứ tự', [r.lich_su.length, r.lich_su.at(-1).muc_tieu]);
// máy người dùng không tự khai được người sửa, giờ sửa, lịch sử
const gia = '00000000-0000-0000-0000-000000000099';
[r] = await q('select updated_by, updated_at, lich_su from public.ke_hoach_don_bay');
const truoc = r;
await db.query(`update public.ke_hoach_don_bay set updated_at = '2000-01-01', lich_su = '[]', updated_by = $1`, [gia]).catch(() => {});
[r] = await q('select updated_by, updated_at, lich_su from public.ke_hoach_don_bay');
ok(String(r.updated_at) === String(truoc.updated_at) && r.lich_su.length === 20 && r.updated_by === truoc.updated_by, 'không đổi số thì không sửa được người, giờ, lịch sử', [r.updated_by, r.updated_at]);
await db.query(`update public.ke_hoach_don_bay set muc_tieu = '{"tn":1}', updated_at = '2000-01-01'`);
[r] = await q('select updated_at from public.ke_hoach_don_bay');
ok(new Date(r.updated_at).getFullYear() > 2000, 'đổi số thì giờ sửa do máy chủ đặt', r.updated_at);
for (const [set, ten] of [["ky = 'quy'", 'kỳ'], ["tu_ngay = '2026-11-01'", 'ngày bắt đầu'], ["don_vi = 'TK'", 'công ty']]) {
  let loi = false; try { await db.query('update public.ke_hoach_don_bay set ' + set); } catch (_) { loi = true; }
  ok(loi, 'chặn đổi ' + ten + ' của kế hoạch đã lập');
}
const [pol] = await q("select permissive, cmd, qual from pg_policies where policyname = 'ke_hoach_don_bay_khong_xoa'");
ok(pol && pol.permissive === 'RESTRICTIVE' && pol.cmd === 'DELETE' && /is_trial/.test(pol.qual), 'chỉ xoá được dòng dùng thử', pol);
console.log(`\n${pass} đạt, ${fail} hỏng`); process.exit(fail ? 1 : 0);
