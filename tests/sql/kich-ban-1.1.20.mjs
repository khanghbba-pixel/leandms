// Kịch bản kiểm SQL bản 1.1.20 (supabase/21-gop-y-ghim.sql) trên PGlite: module Góp ý.
// Ghim góp ý, quyền xem (Quản lý tất cả, nhân viên của mình), duyệt, từ chối, đã làm, nhật ký, tin trợ lý đã đọc, trả lời, kho tệp "gop-y".
// Chạy: node kich-ban-1.1.20.mjs
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { BOOT } from './harness.mjs';

const dir = process.argv[2] || fileURLToPath(new URL('../../supabase', import.meta.url));
const db = new PGlite();
await db.exec(BOOT);
// Supabase thật cấp sẵn quyền bảng storage.objects cho authenticated (RLS mới là chốt chặn); bản giả lập trong harness thì chưa
await db.exec(`grant select, insert, update, delete on storage.objects to authenticated;`);
const run = f => db.exec(readFileSync(dir + '/' + f, 'utf8'));
for (const f of readdirSync(dir).filter(f => /^\d\d-.*\.sql$/.test(f) && f < '21').sort()) await run(f);

let pass = 0, fail = 0;
const ok = (cond, name, extra = '') => { if (cond) { pass++; console.log('  ĐẠT  ' + name); } else { fail++; console.log('  HỎNG ' + name + ' ' + (typeof extra === 'string' ? extra : JSON.stringify(extra))); } };
const M = '00000000-0000-0000-0000-00000000000a', S1 = '00000000-0000-0000-0000-00000000000b', S2 = '00000000-0000-0000-0000-00000000000c';
for (const [id, e] of [[M, 'ql@x.vn'], [S1, 'nv1@x.vn'], [S2, 'nv2@x.vn']]) await db.query(`insert into auth.users (id, email) values ($1, $2)`, [id, e]);
await db.exec(`update public.profiles set active = true; update public.profiles set role = 'quan_ly' where id = '${M}';
  update public.profiles set full_name = 'Quản Lý' where id = '${M}'; update public.profiles set full_name = 'Nhân Viên Một' where id = '${S1}';`);
// bản ghi cũ theo trạng thái trước bản này: phải được đổi sang trạng thái mới
await db.exec(`alter table public.feedback disable row level security; insert into public.feedback (node, body, status, created_by) values ('cu', 'cũ', 'da_xu_ly', '${M}'); alter table public.feedback enable row level security;`);

await run('21-gop-y-ghim.sql');
await run('21-gop-y-ghim.sql');
ok(true, 'chạy file 21 hai lần không lỗi');
ok((await db.query(`select status from public.feedback where node = 'cu'`)).rows[0].status === 'da_lam', 'góp ý cũ "đã xử lý" đổi sang "Đã làm"');

const as = (uid, sql, params = []) => db.transaction(async tx => {
  await tx.exec(`set local role authenticated; select set_config('request.jwt.claim.sub', '${uid}', true); select set_config('request.headers', '{}', true);`);
  return (await tx.query(sql, params)).rows;
});
const err = async (uid, sql, p = []) => { try { await as(uid, sql, p); return null; } catch (e) { return e.message; } };
const rows = (uid, sql, p) => as(uid, sql, p);
const J = x => JSON.stringify(x);

console.log('1. Gửi góp ý: ghi đúng người, vị trí ghim, tệp');
const anchor = { sel: 'main > section:nth-of-type(2) > button', fx: 0.4, fy: 0.5, txt: 'Lưu', module: 'Bán hàng', screen: 'Khách hàng' };
const [f1] = await rows(S1, `insert into public.feedback (node, title, body, anchor, files, module, app_version, device, created_by, status, kind)
  values ('khach-hang/5', 'Lưu', 'Nút Lưu tràn ra ngoài', $1::jsonb, $2::jsonb, 'Bán hàng', '1.1.16', 'iPhone 390x844', '${S2}', 'da_lam', 'logic') returning *`,
  [J(anchor), J([{ path: `${S1}/a.jpg`, name: 'a.jpg', type: 'image/jpeg', size: 1000 }, { path: `${S1}/b.xlsx`, name: 'b.xlsx', type: 'application/vnd.ms-excel', size: 2000 }])]);
ok(f1.created_by === S1 && f1.author_name === 'Nhân Viên Một', 'người gửi luôn là người đăng nhập, giữ tên người góp ý', f1.created_by);
ok(f1.status === 'moi' && f1.kind === '', 'góp ý mới luôn là Chưa duyệt, không tự phân loại được');
ok(f1.log.length === 1 && f1.log[0].ev === 'tao', 'nhật ký ghi lúc tạo');
ok(f1.anchor.sel === anchor.sel && f1.files.length === 2, 'lưu vị trí ghim và 2 tệp (ảnh, Excel)');

console.log('2. Quyền xem');
const [f2] = await rows(S2, `insert into public.feedback (node, body) values ('kho', 'Góp ý của NV2') returning id`);
ok((await rows(S1, `select id from public.feedback`)).every(r => r.id === f1.id), 'nhân viên chỉ thấy góp ý của mình');
ok((await rows(M, `select count(*)::int n from public.feedback where node <> 'cu'`))[0].n === 2, 'Quản lý thấy tất cả');

console.log('3. Duyệt, từ chối, đã làm, nhật ký');
ok(!!await err(S1, `update public.feedback set status = 'da_lam' where id = ${f1.id}`), 'nhân viên không tự đổi trạng thái');
ok((await rows(S1, `update public.feedback set body = 'Nút Lưu và Đóng tràn' where id = ${f1.id} returning id`)).length === 1, 'người gửi sửa nội dung khi còn Chưa duyệt');
ok((await rows(S2, `update public.feedback set body = 'x' where id = ${f1.id} returning id`)).length === 0, 'người khác không sửa được');
const [d1] = await rows(M, `update public.feedback set status = 'duyet' where id = ${f1.id} returning status_by, seen_at, log`);
ok(d1.status_by === M && d1.seen_at === null && d1.log.at(-1).to === 'duyet' && d1.log.at(-1).name === 'Quản Lý', 'Quản lý duyệt: nhật ký ghi ai, lúc nào, từ đâu sang đâu', d1.log);
ok((await rows(S1, `update public.feedback set body = 'y' where id = ${f1.id} returning id`)).length === 0, 'đã duyệt thì người gửi không sửa nữa');
const det = { screen: 'Khung Ghi nhận thị trường', before: 'Nút Lưu tràn khỏi màn hình', want: 'Thấy đủ nút Đóng, Lưu', change: 'Ô ngày co theo khung' };
const [d2] = await rows(M, `update public.feedback set status = 'da_lam', kind = 'giao_dien', done_detail = $1::jsonb, done_version = '1.1.14' where id = ${f1.id} returning kind, done_detail, log`, [J(det)]);
ok(d2.kind === 'giao_dien' && d2.done_detail.change === det.change && d2.log.length === 3, 'Quản lý ghi Đã làm theo khung (hiện trạng, muốn gì, đã sửa)');
ok((await rows(M, `update public.feedback set status = 'tu_choi', done_detail = '{"reason":"Trùng góp ý #1"}' where id = ${f2.id} returning status`))[0].status === 'tu_choi', 'Quản lý không duyệt kèm lý do');
ok(!!await err(M, `update public.feedback set status = 'linh_tinh' where id = ${f2.id}`), 'không có trạng thái lạ');
ok((await rows(S1, `update public.feedback set log = '[]'::jsonb, author_name = 'Giả' where id = ${f1.id} returning id`)).length === 0, 'không ai sửa được nhật ký, tên người góp ý');

console.log('4. Tin trợ lý đã đọc');
ok((await rows(S2, `select public.feedback_seen(array[${f1.id}]) n`))[0].n === 0, 'người khác không đánh dấu đã đọc thay');
ok((await rows(S1, `select public.feedback_seen(array[${f1.id}]) n`))[0].n === 1, 'người góp ý đánh dấu đã đọc');
ok((await rows(M, `select seen_at from public.feedback where id = ${f1.id}`))[0].seen_at !== null, 'Quản lý thấy người góp ý đã đọc lúc nào');

console.log('5. Xoá tệp ngay khi xử lý xong');
const [d3] = await rows(M, `update public.feedback set files = '[]'::jsonb where id = ${f1.id} returning files_purged_at, log`);
ok(d3.files_purged_at && d3.log.at(-1).ev === 'xoa_tep' && d3.log.at(-1).n === 2, 'Quản lý xoá tệp: ghi lúc xoá và vào nhật ký');

console.log('6. Trao đổi');
const [r1] = await rows(S1, `insert into public.feedback_replies (feedback_id, body) values (${f1.id}, 'Cảm ơn') returning id, created_by`);
ok(r1.created_by === S1, 'người góp ý trả lời trong góp ý của mình');
ok(!!await err(S1, `insert into public.feedback_replies (feedback_id, body) values (${f2.id}, 'xen vào')`), 'không trả lời vào góp ý của người khác');
ok(!!await err(S1, `insert into public.feedback_replies (feedback_id, body, created_by) values (${f1.id}, 'giả', '${M}')`), 'không trả lời giả tên');
await rows(M, `insert into public.feedback_replies (feedback_id, body) values (${f2.id}, 'Đã trùng')`);
ok((await rows(S1, `select count(*)::int n from public.feedback_replies`))[0].n === 1, 'nhân viên chỉ thấy trao đổi trong góp ý của mình');
ok((await rows(S1, `delete from public.feedback where id = ${f2.id} returning id`)).length === 0, 'không xoá góp ý của người khác');
await rows(M, `delete from public.feedback where id = ${f2.id}`);
ok((await rows(M, `select count(*)::int n from public.feedback_replies where feedback_id = ${f2.id}`))[0].n === 0, 'xoá góp ý thì xoá luôn trao đổi');

console.log('7. Kho tệp gop-y');
const [b] = (await db.query(`select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'gop-y'`)).rows;
ok(b && b.public === false && Number(b.file_size_limit) === 10485760 && b.allowed_mime_types === null, 'kho riêng tư, mọi loại tệp, tối đa 10 MB');
ok(!await err(S1, `insert into storage.objects (bucket_id, name) values ('gop-y', '${S1}/1.pdf')`), 'tải tệp vào thư mục của mình');
ok(!!await err(S1, `insert into storage.objects (bucket_id, name) values ('gop-y', '${S2}/1.jpg')`), 'không tải vào thư mục người khác');
await as(S2, `insert into storage.objects (bucket_id, name) values ('gop-y', '${S2}/2.jpg')`);
ok((await rows(S1, `select count(*)::int n from storage.objects where bucket_id = 'gop-y'`))[0].n === 1, 'nhân viên chỉ thấy tệp của mình');
ok((await rows(M, `select count(*)::int n from storage.objects where bucket_id = 'gop-y'`))[0].n === 2, 'Quản lý thấy mọi tệp');
ok((await rows(S2, `delete from storage.objects where name = '${S1}/1.pdf' returning id`)).length === 0, 'nhân viên không xoá tệp người khác');
ok((await rows(M, `delete from storage.objects where bucket_id = 'gop-y' returning id`)).length === 2, 'Quản lý xoá được tệp');

// Chặn dữ liệu tệp lạ (bộ rà bảo mật 06/12/2026: XSS qua url/size trong files)
const bad = async (uid, files, name) => ok(/không hợp lệ/.test(await err(uid, `insert into public.feedback (node, body, files) values ('x', 'y', $1::jsonb)`, [J(files)]) || ''), name);
await bad(S1, [{ path: S1 + '/a.png', size: 1, url: 'javascript:alert(1)' }], 'từ chối tệp có url tự đặt');
await bad(S1, [{ path: S1 + '/a.png', size: '<img src=x onerror=alert(1)>' }], 'từ chối size không phải số');
await bad(S1, [{ path: S2 + '/a.png', size: 1 }], 'từ chối tệp nằm trong thư mục người khác');
await bad(S1, [{ path: S1 + '/<b>.png', size: 1 }], 'từ chối tên tệp có ký tự lạ');
ok(!(await err(S1, `insert into public.feedback (node, body, files) values ('x', 'y', $1::jsonb)`, [J([{ path: S1 + '/1-ab-a.png', name: 'a.png', size: 9, type: 'image/png' }])])), 'tệp đúng dạng app tạo vẫn lưu được');
ok(/không hợp lệ/.test(await err(M, `update public.feedback set files = files || $1::jsonb where id = ${f1.id}`, [J([{ path: M + '/x.png', size: 1, url: 'https://evil' }])]) || ''), 'Quản lý cũng không chèn được url lạ khi sửa');

console.log('8. Mã góp ý, khoá sau khi xử lý, nạp góp ý cũ (bản 1.1.20)');
const mmyy = (await db.query(`select to_char(now() at time zone 'Asia/Ho_Chi_Minh', 'MMYY') m`)).rows[0].m;
const [c1] = await rows(S1, `insert into public.feedback (node, body, code) values ('kho', 'Góp ý có mã', 'GY-0000-001') returning id, code`);
ok(c1.code === `GY-${mmyy}-` + String(Number(c1.code.slice(-3))).padStart(3, '0') && Number(c1.code.slice(8)) >= 501, 'máy chủ tự cấp mã GY-MMYY-STT từ 501, người gửi không tự đặt mã', c1.code);
const [c2] = await rows(S2, `insert into public.feedback (node, body) values ('kho', 'Góp ý kế tiếp') returning id, code`);
ok(Number(c2.code.slice(8)) === Number(c1.code.slice(8)) + 1, 'mã kế tiếp tăng 1', c2.code);
ok((await rows(S1, `update public.feedback set code = 'GY-9999-999' where id = ${c1.id} returning code`))[0].code === c1.code, 'không ai đổi được mã');
ok((await rows(S1, `update public.feedback set body = 'Sửa khi còn là Yêu cầu' where id = ${c1.id} returning body`))[0].body === 'Sửa khi còn là Yêu cầu', 'còn là Yêu cầu thì người gửi sửa được');
await rows(M, `update public.feedback set status = 'da_lam', done_detail = '{"change":"đã sửa"}' where id = ${c1.id}`);
ok((await rows(M, `update public.feedback set body = 'Quản lý sửa lén', anchor = '{"sel":"x"}' where id = ${c1.id} returning body, anchor`))[0].body === 'Sửa khi còn là Yêu cầu', 'đã thực hiện thì khoá nội dung, kể cả Quản lý');
ok((await rows(S1, `update public.feedback set body = 'z' where id = ${c1.id} returning id`)).length === 0, 'đã thực hiện thì người gửi không sửa nữa');
ok((await rows(M, `update public.feedback set status = 'moi' where id = ${c1.id} returning status`))[0].status === 'moi', 'Quản lý đưa về Yêu cầu được');
// nạp góp ý cũ: chạy như SQL Editor (không có người đăng nhập)
await db.exec(`insert into public.feedback (code, node, body, status, created_by, author_name, module, kind, done_detail, done_version, created_at, status_at, status_by, anchor, device)
  values ('GY-${mmyy}-001', 'trang-chu', 'Góp ý cũ từ Telegram', 'da_lam', '${S1}', 'Người Góp Ý Cũ', 'Trang chủ', 'giao_dien', '{"change":"Đổi tên"}', '9.6.1', '2026-12-06T06:25:25Z', '2026-12-06T07:15:25Z', '${M}', '{"src":"telegram"}', 'Telegram')`);
const [o1] = (await db.query(`select * from public.feedback where code = 'GY-${mmyy}-001'`)).rows;
ok(o1.status === 'da_lam' && o1.author_name === 'Người Góp Ý Cũ' && o1.done_version === '9.6.1' && o1.kind === 'giao_dien' && o1.log.length === 1, 'nạp góp ý cũ giữ mã, tên người gửi, trạng thái, kết quả', o1);
ok(new Date(o1.created_at).toISOString() === '2026-12-06T06:25:25.000Z', 'nạp góp ý cũ giữ ngày gửi gốc');
ok(!!await (async () => { try { await db.exec(`insert into public.feedback (code, node, body, created_by) values ('GY-${mmyy}-001', 'x', 'trùng mã', '${S1}')`); return null; } catch (e) { return e.message; } })(), 'không nạp trùng mã');
const [c3] = await rows(S2, `insert into public.feedback (node, body) values ('kho', 'Sau khi nạp cũ') returning code`);
ok(Number(c3.code.slice(8)) === Number(c2.code.slice(8)) + 1, 'mã trong app không bị mã Telegram (dưới 501) kéo lùi', c3.code);
ok((await rows(S1, `select count(*)::int n from public.feedback where code = 'GY-${mmyy}-001'`))[0].n === 1, 'người được gán thấy góp ý cũ của mình');

console.log(`\nKết quả: ${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
