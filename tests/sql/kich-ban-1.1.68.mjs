// Chiết khấu đại lý qua save_doc, kể cả đơn cũ và phòng dùng thử.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { BOOT } from './harness.mjs';

const db = new PGlite();
const folder = fileURLToPath(new URL('../../supabase/', import.meta.url));
const run = file => db.exec(readFileSync(folder + file, 'utf8'));
const manager = '00000000-0000-0000-0000-000000000001';
let passed = 0;
const ok = message => { passed++; console.log('  ĐẠT  ' + message); };
async function as(fn, trial = false) {
  return db.transaction(async tx => {
    await tx.exec('set local role authenticated');
    await tx.query(`select set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claim.role', 'authenticated', true),
      set_config('request.headers', $2, true)`, [manager, trial ? '{"x-leandms-trial":"1"}' : '{}']);
    return fn(tx);
  });
}

await db.exec(BOOT + 'grant select on storage.objects to authenticated;');
for (const file of readdirSync(folder).filter(f => /^\d\d-.*\.sql$/.test(f) && f < '33').sort()) await run(file);
await db.query("insert into auth.users(id, email) values ($1, 'manager@demo.vn')", [manager]);
await db.query("update public.profiles set active = true, role = 'quan_ly' where id = $1", [manager]);
const customer = (await db.query("insert into public.customers(name, cust_group) values ('Đại lý mẫu',' dla ') returning id")).rows[0].id;
const product = (await db.query("insert into public.products(sku, name, price) values ('DEMO-1','Hàng mẫu',100000) returning id")).rows[0].id;
const head = { partner_id: customer, partner_name: 'Đại lý mẫu' };
const line = { product_id: product, product_name: 'Hàng mẫu', qty: 2, price: 90000 };
const save = (doc, item, trial) => as(async tx => (await tx.query("select public.save_doc('order', $1::jsonb, $2::jsonb) as result", [doc, [item]])).rows[0].result, trial);
const kind = '35-chiet-khau-dai-ly.sql';
const rule = (ck2, off = 0, mode = 'đv', group = 'DLA') =>
  `${group} · CK1 10% · CK2 ${ck2}% · Giảm ${off}₫/${mode} · Niêm yết 100000₫`;

try {
  const old = { ...line, discount: 8, price_rule: 'Giảm tiền theo thoả thuận cũ' };
  const legacy = await save(head, old);
  await run(kind); await run(kind);
  const valid = { ...line, discount: 3.96, price_rule: rule(2, 4000, 'dòng') };
  const made = await save(head, valid);
  assert.equal(Number(made.total), 172872);
  ok('Tiền cả dòng trừ trên niêm yết trước CK1, rồi CK2');

  await assert.rejects(save(head, { ...line, discount: 6, price_rule: rule(6) }), /tối đa 5%/);
  await assert.rejects(save(head, { ...line, discount: 6, price_rule: rule(3, 3000) }), /tối đa 5%/);
  ok('Chặn CK2 và giảm tiền cộng dồn vượt nhóm');

  await assert.rejects(save(head, { ...line, discount: 3.95, price_rule: valid.price_rule }), /thành tiền/);
  await assert.rejects(save(head, { ...line, discount: 0, price_rule: rule('NaN') }), /không hợp lệ/);
  await assert.rejects(save(head, { ...line, discount: 0, price_rule: rule(-1) }), /không hợp lệ/);
  await assert.rejects(save(head, { ...valid, qty: 'NaN' }), /không hợp lệ/);
  await assert.rejects(save(head, { ...line, price: 100000, discount: 5, price_rule: rule(5) }), /CK1/);
  ok('Chặn dữ liệu sai: CK2, đơn giá sau CK1, tỷ lệ quy đổi');

  const edited = await save({ ...head, id: legacy.id, note: 'Sửa ghi chú' }, old);
  assert.equal(edited.total, legacy.total);
  const free = await save(head, { ...line, price: 0, discount: 0, price_rule: 'Hàng tặng · Mẫu' });
  assert.equal(Number(free.total), 0);
  ok('Đơn cũ và hàng tặng giữ số tiền');

  const pretend = await save({ partner_name: 'Khách dùng thử' }, { ...valid, product_id: null }, true);
  assert.equal(Number(pretend.total), 172872);
  assert.equal(pretend.is_trial, true);
  ok('Lưu đơn vào phòng dùng thử vẫn kiểm đúng tiền');
} finally {
  await db.close();
}
console.log(`\n${passed} đạt, 0 hỏng`);
