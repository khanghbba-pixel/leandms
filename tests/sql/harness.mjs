// Giả lập Supabase tối thiểu trên PGlite để chạy file SQL của LeanDMS.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';

export const BOOT = `
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema auth; create schema storage; create schema extensions;
grant usage on schema auth, storage, public to anon, authenticated, service_role;
create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb default '{}'::jsonb, created_at timestamptz default now());
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create function auth.role() returns text language sql stable as $$ select current_setting('request.jwt.claim.role', true) $$;
grant execute on function auth.uid(), auth.role() to anon, authenticated, service_role;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid);
alter table storage.objects enable row level security;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
`;

export async function makeDb(sqlPath) {
  const db = new PGlite();
  await db.exec(BOOT);
  const sql = readFileSync(sqlPath, 'utf8');
  await db.exec(sql);
  return db;
}

// Chạy 1 khối với vai trò người dùng (giống PostgREST: set role + claim).
export async function as(db, uid, fn) {
  return db.transaction(async (tx) => {
    await tx.exec(`set local role authenticated; select set_config('request.jwt.claim.sub', '${uid}', true); select set_config('request.jwt.claim.role', 'authenticated', true);`);
    return fn(tx);
  });
}

if (process.argv[2] && process.argv[1].endsWith('harness.mjs')) {
  try { await makeDb(process.argv[2]); console.log('SQL chạy hết, không lỗi'); }
  catch (e) { console.log('LỖI:', e.message, '\n', e.where || '', '\n position', e.position); process.exit(1); }
}
