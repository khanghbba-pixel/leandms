// Kiểm SQL bản 1.1.158 (supabase/57-chiet-khau-dai-ly-2027.sql) trên PGlite, qua save_doc như app. Chạy: node kich-ban-1.1.158.mjs
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { BOOT } from './harness.mjs';
const dir = fileURLToPath(new URL('../../supabase', import.meta.url));
const db = new PGlite(); await db.exec(BOOT + 'grant select on storage.objects to authenticated;');
const run = f => db.exec(readFileSync(dir + '/' + f, 'utf8'));
for (const f of readdirSync(dir).filter(f => /^\d\d-.*\.sql$/.test(f) && f < '57' && !/^3[237]/.test(f)).sort()) await run(f);
let pass = 0, fail = 0; const ok = (c, n, x = '') => { if (c) { pass++; console.log('  ĐẠT  ' + n); } else { fail++; console.log('  HỎNG ' + n + ' ' + JSON.stringify(x)); } };
const QL = '00000000-0000-4000-8000-000000000001';
await db.query("insert into auth.users (id, email) values ($1, 'u1@thu.vn') on conflict do nothing", [QL]); await db.query("insert into profiles (id, full_name, role, active) values ($1,'Quản lý','quan_ly',true) on conflict (id) do update set role='quan_ly', active=true", [QL]);
const KH = (await db.query("insert into customers (name, cust_group) values ('Đại lý mẫu','DCB') returning id")).rows[0].id, SP = (await db.query("insert into products (sku, name, price) values ('M-1','Hàng mẫu',100000) returning id")).rows[0].id;
const luu = async (nhom, ck1, ck2, them = {}) => { try { return await db.transaction(async tx => { await tx.exec('set local role authenticated'); await tx.query("select set_config('request.jwt.claim.sub',$1,true), set_config('request.jwt.claims',$2,true)", [QL, JSON.stringify({ sub: QL, role: 'authenticated' })]);
  return (await tx.query("select public.save_doc('order',$1::jsonb,$2::jsonb) r", [{ partner_id: KH, partner_name: 'Đại lý mẫu', ...them }, [{ product_id: SP, product_name: 'Hàng mẫu', qty: 1, price: 100000 * (1 - ck1 / 100), discount: ck2, price_rule: `${nhom} · CK1 ${ck1}% · CK2 ${ck2}% · Giảm 0₫/đv · Niêm yết 100000₫` }]])).rows[0].r; }); } catch (e) { return e.message; } };
ok(/CK1 không hợp lệ/.test(await luu('DCB', 15, 5)), 'trước file 57 máy chủ chưa nhận mã DCB'); const cu = await luu('DLB', 15, 3); ok(cu.id, 'đơn cũ theo mã DLB', cu);
await run('57-chiet-khau-dai-ly-2027.sql'); await run('57-chiet-khau-dai-ly-2027.sql');
for (const [n, a, b] of [['DCA', 10, 5], ['DCB', 15, 5], ['DCC', 20, 5], ['DCD', 25, 3]]) { const r = await luu(n, a, b); ok(r.id && Number(r.total) === Math.round(100000 * (1 - a / 100) * (1 - b / 100)), `${n}: ${a} + ${b}% đúng tiền`, r); ok(/tối đa/.test(await luu(n, a, b + 1)), `${n}: vượt ${b}% thì chặn`); }
ok(/CK1 không hợp lệ/.test(await luu('DCA', 25, 3)) && /CK1 không hợp lệ/.test(await luu('DCE', 25, 3)), 'sai mức CK1, hoặc DCE (duyệt riêng) tự áp thì chặn');
const sua = await luu('DLB', 15, 3, { id: cu.id }); ok(sua.id === cu.id && sua.total === cu.total, 'mở đơn cũ lưu lại giữ nguyên mức và tiền cũ', sua); ok(/tối đa/.test(await luu('DLB', 15, 5)), 'mã cũ vẫn giữ trần cũ');
console.log(`\n${pass} đạt, ${fail} hỏng`); process.exit(fail ? 1 : 0);
