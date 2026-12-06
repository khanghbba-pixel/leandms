// Kịch bản kiểm SQL bản 9.6 (supabase/16-ma-khach-moi-cai-dat.sql) trên PGlite:
// mã tỉnh kiểu mới (Tiền Giang = TGN), đổi mã khách cũ do app tạo, giữ mã gõ tay, nhật ký hệ thống chặn Quản lý không có quyền Cài đặt.
// Chạy: npm run test:9.6
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { BOOT } from './harness.mjs';

const dir = process.argv[2] || fileURLToPath(new URL('../../supabase', import.meta.url));
const db = new PGlite();
await db.exec(BOOT);
const run = f => db.exec(readFileSync(dir + '/' + f, 'utf8'));
for (const f of ['01-tao-bang.sql', '02-ban-7.0.sql', '03-telegram.sql', '04-telegram-app.sql', '05-telegram-thongbao.sql', '06-giao-hoa-don-ctv.sql',
                 '07-telegram-thao-tac.sql', '08-phu-trach-vi-tri.sql', '09-ho-so-khach.sql', '10-don-theo-phu-trach.sql', '11-ke-hoach-ban-hang.sql']) await run(f);

let pass = 0, fail = 0;
const ok = (cond, name, extra = '') => { if (cond) { pass++; console.log('  ĐẠT  ' + name); } else { fail++; console.log('  HỎNG ' + name + ' ' + (typeof extra === 'string' ? extra : JSON.stringify(extra))); } };
const M = '00000000-0000-0000-0000-00000000000a', M2 = '00000000-0000-0000-0000-00000000000c';
for (const [id, e, n] of [[M, 'ql@x.vn', 'Khang'], [M2, 'ql2@x.vn', 'Thái']]) {
  await db.query(`insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, jsonb_build_object('full_name', $3::text))`, [id, e, n]);
}
await db.exec(`update public.profiles set active = true, role = 'quan_ly';`);
const as = (uid, sql, params = []) => db.transaction(async tx => {
  await tx.exec(`set local role authenticated; select set_config('request.jwt.claim.sub', '${uid}', true);`);
  return (await tx.query(sql, params)).rows;
});
const q1 = async (sql, p = []) => (await db.query(sql, p)).rows[0];

// Khách có trước: mã KH của 9.0
await db.exec(`insert into public.customers (name, province_old, created_at) values ('Cửa hàng An Phát - Tiền Giang', 'Tiền Giang', '2026-12-01T03:00:00Z'), ('An Lộc Phát - Cần Thơ', 'Cần Thơ', '2026-11-20T03:00:00Z')`);
await run('12-ma-khach-loai-hinh.sql');
await db.exec(`insert into public.customers (name, province_old, created_at) values ('Long Hưng', 'Long An', '2026-12-02T03:00:00Z')`);
await db.exec(`insert into public.customers (name, code) values ('Gõ tay', 'MA-RIENG-1')`);
await db.exec(`alter table public.customers disable trigger user; update public.customers set created_at = '2026-11-20T03:00:00Z' where name like 'An Lộc Phát%'; update public.customers set created_at = '2026-12-01T03:00:00Z' where name like 'Cửa hàng An Phát%'; alter table public.customers enable trigger user;`);
await run('13-quyen-xem-loi-nhuan.sql'); await run('14-quan-ly-khong-cai-dat.sql');
await run('16-ma-khach-moi-cai-dat.sql');
await run('16-ma-khach-moi-cai-dat.sql');

console.log('1. Phần tỉnh của mã khách');
{
  const P = async (o, n = '') => (await q1(`select public.customer_code_prov($1, $2) v`, [o, n])).v;
  ok(await P('Tiền Giang') === 'TGN', 'Tiền Giang = TGN', await P('Tiền Giang'));
  ok(await P('Cần Thơ') === 'CTO', 'Cần Thơ = CTO', await P('Cần Thơ'));
  ok(await P('Long An') === 'LAN', 'Long An = LAN', await P('Long An'));
  ok(await P('', 'TP.HCM') === 'HCM', 'TP.HCM giữ HCM', await P('', 'TP.HCM'));
  ok(await P('Vĩnh Long') === 'VLN', 'Vĩnh Long = VLN (vần NG lấy N)', await P('Vĩnh Long'));
}

console.log('2. Đổi mã khách cũ, giữ mã gõ tay');
{
  const rows = (await db.query(`select name, code from public.customers order by id`)).rows;
  const by = n => rows.find(r => r.name === n)?.code;
  ok(/^TGN_ANPHAT\d{2}1226$/.test(by('Cửa hàng An Phát - Tiền Giang')), 'An Phát: TGN_ANPHAT..1226', by('Cửa hàng An Phát - Tiền Giang'));
  ok(by('An Lộc Phát - Cần Thơ') === 'CTO_ANLOCPHAT011126', 'An Lộc Phát tạo tháng 11: CTO_ANLOCPHAT011126', by('An Lộc Phát - Cần Thơ'));
  ok(/^LAN_LONGHUNG\d{2}1226$/.test(by('Long Hưng')), 'Khách tạo bằng mã 9.1 cũng đổi', by('Long Hưng'));
  ok(by('Gõ tay') === 'MA-RIENG-1', 'Mã gõ tay giữ nguyên');
  const n12 = (await q1(`select n from public.customer_code_counters where ym = '2026-12'`)).n;
  ok(Number(n12) === 2, 'Bộ đếm tháng 12 tính lại = 2', n12);
}

console.log('3. Nhật ký hệ thống');
{
  await db.exec(`insert into public.audit_log (action, model, label) values ('thu', 'x', 'dòng thử')`).catch(() => {});
  const a = await as(M2, `select count(*)::int n from public.audit_log`);
  await db.exec(`update public.profiles set no_settings = true where id = '${M2}'`);
  const b = await as(M2, `select count(*)::int n from public.audit_log`);
  const c = await as(M, `select count(*)::int n from public.audit_log`);
  ok(a[0].n > 0 && b[0].n === 0, 'Quản lý bị tắt quyền Cài đặt không đọc được nhật ký', [a[0].n, b[0].n]);
  ok(c[0].n > 0, 'Quản lý có quyền Cài đặt vẫn đọc được', c[0].n);
}

console.log(`\nKết quả: ${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
