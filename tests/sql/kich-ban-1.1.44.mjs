// Kịch bản kiểm SQL bản 1.1.44 (supabase/30-bao-mat-toi-uu-odoo.sql) trên PGlite.
// Kiểm tra: chạy lại 2 lần không lỗi, thu hồi quyền gọi trực tiếp các hàm trigger security definer, các index mới tồn tại.
// Chạy: npm run test:1.1.44
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { BOOT } from './harness.mjs';

const dir = process.argv[2] || fileURLToPath(new URL('../../supabase', import.meta.url));
const db = new PGlite();
await db.exec(BOOT);
const run = f => db.exec(readFileSync(dir + '/' + f, 'utf8'));
for (const f of readdirSync(dir).filter(f => /^\d\d-.*\.sql$/.test(f) && f < '30').sort()) await run(f);

let pass = 0, fail = 0;
const ok = (cond, name, extra = '') => {
  if (cond) { pass++; console.log('  ĐẠT  ' + name); }
  else { fail++; console.log('  HỎNG ' + name + ' ' + (typeof extra === 'string' ? extra : JSON.stringify(extra))); }
};

await run('30-bao-mat-toi-uu-odoo.sql');
await run('30-bao-mat-toi-uu-odoo.sql');
ok(true, 'chạy file 30 hai lần không lỗi');

const trigFns = [
  'public.feedback_guard()',
  'public.notif_topic()',
  'public.notif_order()',
  'public.notif_payment()',
  'public.notif_feedback()',
  'public.notif_feedback_reply()',
  'public.feedback_reply_auto_status()',
];
for (const fn of trigFns) {
  const { rows } = await db.query(
    `select has_function_privilege('anon', $1, 'EXECUTE') as anon_ex,
            has_function_privilege('authenticated', $1, 'EXECUTE') as auth_ex`,
    [fn],
  );
  ok(!rows[0].anon_ex && !rows[0].auth_ex, `thu hồi EXECUTE trên ${fn}`, rows[0]);
}

const idxs = ['notifications_profile_created_idx', 'feedback_created_idx', 'orders_status_date_idx'];
for (const idx of idxs) {
  const { rows } = await db.query(`select 1 from pg_indexes where schemaname = 'public' and indexname = $1`, [idx]);
  ok(rows.length === 1, `tồn tại index ${idx}`);
}

console.log(`\nKết quả: ${pass} đạt, ${fail} hỏng`);
if (fail) process.exit(1);
