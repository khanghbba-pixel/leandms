// Ghi chú mỗi dòng và luồng ghi số qua quyền người dùng như trên API.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { as, BOOT } from './harness.mjs';

const db = new PGlite();
const folder = new URL('../../supabase/', import.meta.url);
const run = file => db.exec(readFileSync(new URL(file, folder), 'utf8'));
const manager = '00000000-0000-0000-0000-000000000001';
const seller = '00000000-0000-0000-0000-000000000002';
const other = '00000000-0000-0000-0000-000000000003';
const migration = '36-ghi-chu-dong-ghi-so.sql';
const orderHead = { partner_name: 'Khách thử' };
const line = { product_name: 'Hàng thử', qty: 2, price: 100000 };
let passed = 0;
const ok = message => { passed++; console.log('  ĐẠT  ' + message); };

const save = (head, items, user = seller) => as(db, user, async tx =>
  (await tx.query("select public.save_doc('order', $1::jsonb, $2::jsonb) as result", [head, items])).rows[0].result);
const review = (id, action, user, note = '') => as(db, user, tx =>
  tx.query("select public.review_order_recording($1, $2, $3)", [id, action, note]));
const confirm = (id, user) => as(db, user, tx =>
  tx.query("select public.set_doc_status('order', $1, 'da_xac_nhan')", [id]));
const get = async id => (await db.query("select * from public.orders where id = $1", [id])).rows[0];
const notes = async id => (await db.query("select note from public.order_items where doc_id = $1 order by line_no", [id])).rows.map(i => i.note);

try {
  await db.exec(BOOT + `
    create role authenticator nologin;
    create function auth.jwt() returns jsonb language sql stable as $$
      select nullif(current_setting('request.jwt.claims', true), '')::jsonb
    $$;
    create table auth.sessions (id uuid primary key, user_id uuid not null references auth.users(id) on delete cascade);
    grant select on storage.objects to authenticated;
  `);
  for (const file of readdirSync(folder).filter(f => /^\d\d-.*\.sql$/.test(f) && f < migration).sort()) await run(file);
  for (const [id, email] of [[manager, 'manager@demo.vn'], [seller, 'seller@demo.vn'], [other, 'other@demo.vn']]) {
    await db.query("insert into auth.users(id, email) values ($1, $2)", [id, email]);
  }
  await db.query("update public.profiles set active = true, role = case id when $1 then 'quan_ly' else 'nhan_vien' end", [manager]);

  const legacy = await save(orderHead, [line]);
  await run(migration);
  await run(migration);
  assert.deepEqual(await notes(legacy.id), ['']);
  assert.equal(Number((await get(legacy.id)).total), Number(legacy.total));
  ok('Chạy lại SQL, đơn cũ vẫn giữ tổng tiền');

  const original = await save(orderHead, [{ ...line, note: ' Giao buổi sáng ' }, { ...line, product_name: 'Hàng thử 2', note: 'Không chồng thùng' }]);
  const readSnapshot = await as(db, seller, async tx => (await tx.query("select public.app_snapshot() as data")).rows[0].data);
  assert.deepEqual(readSnapshot.order_items.filter(i => i.doc_id === original.id).map(i => i.note), ['Giao buổi sáng', 'Không chồng thùng']);
  const editHead = { ...orderHead, id: original.id };
  await save(editHead, [line, { ...line, product_name: 'Hàng thử 2', note: '' }]);
  assert.deepEqual(await notes(original.id), ['Giao buổi sáng', '']);
  assert.equal(Number((await get(original.id)).total), Number(original.total));
  ok('Hai ghi chú lưu riêng, tải lại qua app_snapshot, app cũ giữ ghi chú, xoá được ghi chú');

  await assert.rejects(save(editHead, [line], other), /không có quyền/);
  await assert.rejects(as(db, seller, tx => tx.query("update public.order_items set note='Ghi ngoài luồng' where doc_id=$1", [original.id])), /permission denied/);
  await assert.rejects(review(original.id, 'request', other), /không có quyền/);
  ok('Tài khoản khác không sửa chứng từ hoặc gửi đề nghị hộ, ghi thẳng dòng hàng bị chặn');

  await review(original.id, 'request', seller);
  await assert.rejects(review(original.id, 'request', seller), /đã chờ/);
  await save(editHead, [line, { ...line, product_name: 'Hàng thử 2', note: '' }]);
  assert.equal((await get(original.id)).approval_state, 'can_duyet');
  await assert.rejects(confirm(original.id, seller), /chờ Quản lý/);
  await assert.rejects(confirm(original.id, manager), /chờ Quản lý xác nhận ghi số/);
  await assert.rejects(review(original.id, 'approve', seller), /Chỉ Quản lý/);
  ok('Sửa đơn giữ đề nghị, cả hai vai trò đều phải xử lý đúng luồng trước khi ghi số');

  await assert.rejects(review(original.id, 'revise', manager, ' '), /Ghi lý do/);
  await review(original.id, 'revise', manager, 'Đổi số lượng');
  assert.equal((await get(original.id)).approval_note, 'Yêu cầu sửa đơn: Đổi số lượng');
  const details = await db.query("select body from public.messages where model = 'order' and res_id = $1 order by id desc limit 1", [original.id]);
  assert.match(details.rows[0].body, /Đổi số lượng/);
  await assert.rejects(confirm(original.id, seller), /Gửi lại đề nghị/);
  await review(original.id, 'request', seller);
  await review(original.id, 'reject', manager, 'Sai địa chỉ');
  assert.equal((await get(original.id)).approval_note, 'Từ chối ghi số: Sai địa chỉ');
  await assert.rejects(confirm(original.id, manager), /Gửi lại đề nghị/);
  await review(original.id, 'request', seller);
  await review(original.id, 'approve', manager);
  assert.equal((await get(original.id)).status, 'da_xac_nhan');
  assert.equal((await get(original.id)).approval_state, 'duyet');
  assert.deepEqual(await notes(original.id), ['Giao buổi sáng', '']);
  ok('Yêu cầu sửa và từ chối lưu lý do, gửi lại rồi đồng ý xác nhận đơn và giữ ghi chú');

  const enterTrial = tx => tx.exec(`select set_config('request.headers', '{"x-leandms-trial":"1"}', true)`);
  await assert.rejects(as(db, seller, async tx => {
    await enterTrial(tx);
    await tx.query("select public.review_order_recording($1, 'request')", [legacy.id]);
  }), /dùng thử/);
  const { id: trialId } = await as(db, seller, async tx => {
    await enterTrial(tx);
    const result = await tx.query("select public.save_doc('order', $1::jsonb, $2::jsonb) as result", [orderHead, [{ ...line, note: 'Ghi chú dùng thử' }]]);
    await tx.query("select public.review_order_recording($1, 'request')", [result.rows[0].result.id]);
    return result.rows[0].result;
  });
  assert.deepEqual(await notes(trialId), ['Ghi chú dùng thử']);
  assert.equal((await get(trialId)).is_trial, true);
  ok('Phòng dùng thử lưu ghi chú và gửi đề nghị, bản thật được bảo vệ');
} finally {
  await db.close();
}

console.log(`\n${passed} đạt, 0 hỏng`);
