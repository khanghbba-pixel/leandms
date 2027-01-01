// Kiểm SQL bản 1.1.151 (supabase/55-thoi-vu-tung-sales.sql) trên PGlite. Chạy: node kich-ban-1.1.151.mjs
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { BOOT } from './harness.mjs';
const dir = fileURLToPath(new URL('../../supabase', import.meta.url));
const db = new PGlite(); await db.exec(BOOT);
const run = f => db.exec(readFileSync(dir + '/' + f, 'utf8'));
for (const f of readdirSync(dir).filter(f => /^\d\d-.*\.sql$/.test(f) && f < '55' && !/^3[237]/.test(f)).sort()) await run(f);
let pass = 0, fail = 0;
const ok = (c, n, x = '') => { if (c) { pass++; console.log('  ĐẠT  ' + n); } else { fail++; console.log('  HỎNG ' + n + ' ' + JSON.stringify(x)); } };
const q = async (s, a) => (await db.query(s, a)).rows, so = async (s, a) => { try { return (await db.query(s, a)).affectedRows; } catch (e) { return e.message; } };
const [CHU, QL, NV, NV2, KHOA] = [1, 2, 3, 4, 5].map(i => `00000000-0000-4000-8000-00000000000${i}`);
for (const [id, r, a] of [[CHU, 'quan_ly', true], [QL, 'quan_ly', true], [NV, 'nhan_vien', true], [NV2, 'nhan_vien', true], [KHOA, 'nhan_vien', false]]) {
  await q('insert into auth.users (id, email) values ($1, $2) on conflict do nothing', [id, 'u' + id.slice(-1) + '@thu.vn']);
  await q('insert into profiles (id, full_name, role, active) values ($1,$2,$3,$4) on conflict (id) do update set role = excluded.role, active = excluded.active', [id, 'Người ' + id.slice(-1), r, a]);
}
const la = async (id, rls = true) => { await db.exec('reset role'); await q("select set_config('request.jwt.claims', $1, false), set_config('request.jwt.claim.sub', $2, false)", [id ? JSON.stringify({ sub: id, role: 'authenticated' }) : '', id || '']); if (rls) await db.exec('set role authenticated'); };
// Ghi đúng kiểu app: upsert
const ghi = (key, v) => so('insert into app_settings (key, value) values ($1, $2::jsonb) on conflict (key) do update set value = excluded.value', [key, JSON.stringify(v)]);
const M = Array(12).fill(100), chan = x => /policy/.test(String(x)), doc = async k => (await q('select value from app_settings where key=$1', [k]))[0]?.value;
await la(null, false); await ghi('giao_cty', [CHU]);
await la(NV); ok(chan(await ghi('thoi_vu:' + NV, M)), 'trước khi chạy file 55 nhân viên chưa tự điền được');
await la(null, false); const truoc = await q("select key, value from app_settings order by key"); await run('55-thoi-vu-tung-sales.sql'); await run('55-thoi-vu-tung-sales.sql');
ok(JSON.stringify((await q("select key, value from app_settings where key <> 'thoi_vu_tu_dien' order by key"))) === JSON.stringify(truoc), 'cài đặt cũ giữ nguyên, chạy lại được');
await la(NV); ok(await ghi('thoi_vu:' + NV, M) === 1 && await ghi('thoi_vu:' + NV, [130, ...M.slice(1)]) === 1, 'nhân viên điền và sửa thời vụ của mình'); ok((await doc('thoi_vu:' + NV))[0] === 130, 'đọc lại đúng số vừa sửa');
ok(chan(await ghi('thoi_vu:' + NV2, M)), 'nhân viên không điền thay người khác'); ok(chan(await ghi('thoi_vu', M)), 'nhân viên không đổi mức chung'); ok(chan(await ghi('staff_max_discount', 90)) && chan(await ghi('xem_ke_hoach_chung', false)), 'nhân viên vẫn không đổi được cài đặt khác');
ok(chan(await ghi('thoi_vu:' + NV, 'xyz')) && chan(await ghi('thoi_vu:' + NV, [1, 2])) && chan(await ghi('thoi_vu:' + NV, ['a', ...M.slice(1)])) && chan(await ghi('thoi_vu:' + NV, [900, ...M.slice(1)])), 'chỉ nhận đủ 12 số từ 0 đến 500');
ok(chan(await so("update app_settings set key='staff_max_discount2' where key=$1", ['thoi_vu:' + NV])), 'không đổi dòng của mình thành cài đặt khác'); ok(await ghi('thoi_vu:' + NV, []) === 1 && await ghi('thoi_vu:' + NV, M) === 1, 'bỏ rồi điền lại được');
await la(NV2); ok((await doc('thoi_vu:' + NV))?.length === 12, 'người khác xem được'); ok(await so("update app_settings set value='[]' where key=$1", ['thoi_vu:' + NV]) === 0 && await so('delete from app_settings where key=$1', ['thoi_vu:' + NV]) === 0, 'người khác không sửa, không xoá được');
await la(QL); ok(chan(await ghi('thoi_vu:' + NV, M)) && await so('delete from app_settings where key=$1', ['thoi_vu:' + NV]) === 0, 'Quản lý cũng không sửa, không xoá phần của sales khác'); ok(await ghi('thoi_vu:' + QL, M) === 1, 'Quản lý kiêm sales điền phần mình'); ok(await ghi('staff_max_discount', 12) === 1, 'Quản lý vẫn đổi cài đặt khác như cũ'); ok(chan(await ghi('thoi_vu', M)), 'Quản lý ngoài danh sách giao chỉ tiêu không đặt mức chung');
await la(CHU); ok(await ghi('thoi_vu', M) === 1 && await ghi('thoi_vu', [130, ...M.slice(1)]) === 1, 'người giao chỉ tiêu đặt và sửa mức chung'); await la(QL); ok(await so("update app_settings set value='[]' where key='thoi_vu'") === 0 && await so("delete from app_settings where key='thoi_vu'") === 0, 'Quản lý khác không sửa, không xoá mức chung'); await la(CHU); ok(chan(await ghi('thoi_vu:' + NV, M)), 'người giao chỉ tiêu chỉ xem phần của sales'); ok((await q("select 1 from app_settings where key like 'thoi_vu:%'")).length === 2, 'và xem được của mọi người');
await la(KHOA); ok(chan(await ghi('thoi_vu:' + KHOA, M)), 'tài khoản đã khoá không ghi được');
console.log(`\n${pass} đạt, ${fail} hỏng`); process.exit(fail ? 1 : 0);
