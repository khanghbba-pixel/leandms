-- Bản 1.1.37, bổ sung nhóm khách DLD và DLE vào master_items (GY_1226_529), chạy sau 27-gop-y-chatter-tep.sql
insert into public.master_items (kind, name, seq, active)
select v.kind, v.name, v.seq, true
from (values ('nhom_khach', 'DLD', 35), ('nhom_khach', 'DLE', 38)) as v(kind, name, seq)
where not exists (select 1 from public.master_items m where m.kind = v.kind and m.name = v.name);
update public.master_items set active = true where kind = 'nhom_khach' and name in ('DLD', 'DLE');
