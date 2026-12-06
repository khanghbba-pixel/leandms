// Kịch bản kiểm bản 1.1.17 (GY-1226-031) trên PGlite: ô bỏ trống không còn làm máy chủ báo "null value ... violates not-null constraint".
// 1. Bảng NN trong js/store.js phải phủ đủ mọi cột "not null có mặc định" của các bảng app ghi qua saveRow (SQL 01 đến 20).
// 2. Lưu khách với các ô trống (null): không qua fillNN thì lỗi như GY-031, qua fillNN thì lưu được, ô trống thành mặc định.
// Chạy: node kich-ban-1.1.17.mjs
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { BOOT } from './harness.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const dir = root + 'supabase';
const db = new PGlite();
await db.exec(BOOT);
for (const f of readdirSync(dir).filter(f => /^\d\d-.*\.sql$/.test(f) && (f < '21' || f >= '22')).sort()) await db.exec(readFileSync(dir + '/' + f, 'utf8'));

let pass = 0, fail = 0;
const ok = (cond, name, extra = '') => { if (cond) { pass++; console.log('  ĐẠT  ' + name); } else { fail++; console.log('  HỎNG ' + name + ' ' + extra); } };

// Lấy NN, fillNN, FIELDS từ js/store.js (mã của chính dự án, chạy trong vùng cách ly vm)
const src = readFileSync(root + 'js/store.js', 'utf8');
const nnSrc = src.slice(src.indexOf('  const NN = '), src.indexOf('    return r;\n  };', src.indexOf('  const fillNN')) + '    return r;\n  };'.length);
const ctx = {}; vm.createContext(ctx); vm.runInContext(nnSrc + '\nthis.NN = NN; this.NT = NT; this.fillNN = fillNN;', ctx);
const { NN, fillNN } = ctx;
ok(NN && typeof fillNN === 'function', 'đọc được bảng NN và fillNN từ store.js');

// 1. So với lược đồ SQL: bảng nào app ghi qua saveRow (có trong FIELDS) thì cột not null có mặc định phải có trong NN
const fieldsSrc = src.slice(src.indexOf('const FIELDS = {'));
const tables = [...new Set([...fieldsSrc.slice(0, fieldsSrc.indexOf('\n  };')).matchAll(/^\s+([a-z_]+): \[/gm)].map(m => m[1]))];
const cols = (await db.query(`select table_name t, column_name c from information_schema.columns
  where table_schema = 'public' and is_nullable = 'NO' and column_default is not null and column_default not like 'nextval%'
    and column_name not in ('id','created_at','updated_at','created_by','updated_by','is_trial')`)).rows;
const miss = cols.filter(r => tables.includes(r.t) && !(NN[r.t] && r.c in NN[r.t])).map(r => r.t + '.' + r.c);
ok(tables.length > 20, `tìm thấy ${tables.length} bảng trong FIELDS`);
ok(miss.length === 0, 'NN phủ đủ cột bắt buộc của mọi bảng app ghi', miss.join(', '));

// 2. Lưu khách mới với ô trống, đúng như form khách gửi khi chưa chọn Nguồn khách
await db.exec(`alter table public.customers disable row level security;`);
const blank = { name: 'Khách thử GY-031', source: null, cust_group: null, tax_code: null, ward: null, bill_email: null, chanh_name: null, website: null, note: null };
const ins = async r => { const k = Object.keys(r); return db.query(`insert into public.customers (${k.join(',')}) values (${k.map((_, i) => '$' + (i + 1)).join(',')}) returning *`, k.map(x => r[x])); };
let err = '';
try { await ins(blank); } catch (e) { err = e.message; }
ok(/null value in column "(source|note|cust_group|tax_code|ward|bill_email|chanh_name|website)"/.test(err), 'chưa qua fillNN: lỗi như GY-031', err);
const r = fillNN('customers', { ...blank });
ok(r.source === '' && r.cust_group === '' && r.note === '', 'fillNN thay ô trống bằng chuỗi rỗng');
let row = null; err = '';
try { row = (await ins(r)).rows[0]; } catch (e) { err = e.message; }
ok(row && row.source === '' && row.name === 'Khách thử GY-031', 'qua fillNN: lưu được khách', err);

// 3. Mặc định là hàm (ngày hôm nay) thì bỏ ô, máy chủ tự điền; ô số để trống thành 0
const m = fillNN('customer_markets', { seen_date: null, period: null, product_name: null });
ok(!('seen_date' in m) && m.period === 'thang' && m.product_name === '', 'ngày bỏ trống: để máy chủ tự điền; kỳ trống thành "tháng"');
const p = fillNN('products', { price: '', cost: null, active: null, name: 'x' });
ok(p.price === 0 && p.cost === 0 && p.active === true && p.name === 'x', 'giá để trống thành 0, ô khác giữ nguyên');
const g = fillNN('sales_programs', { cust_groups: null, provinces: null });
ok(Array.isArray(g.cust_groups) && g.cust_groups.length === 0, 'danh sách trống thành mảng rỗng');
const c2 = fillNN('customers', { birth_date: '', name: 'y' });
ok(c2.birth_date === null, 'ngày sinh để trống thành null (không gửi chuỗi rỗng vào cột ngày)');
let e2 = ''; try { await ins({ name: 'Khách thử 2', birth_date: '' }); } catch (e) { e2 = e.message; }
ok(/invalid input syntax/.test(e2), 'chưa qua fillNN: ngày rỗng bị máy chủ từ chối', e2);
e2 = ''; try { await ins(fillNN('customers', { name: 'Khách thử 2', birth_date: '' })); } catch (e) { e2 = e.message; }
ok(!e2, 'qua fillNN: lưu được', e2);
ok(fillNN('bang_khong_co', { a: null }).a === null, 'bảng không có trong NN: giữ nguyên');

console.log(`\nKết quả: ${pass} đạt, ${fail} hỏng`);
process.exit(fail ? 1 : 0);
