-- Link WhatsApp group sender spellings to their staff accounts, then backfill
-- cs_group_followups.staff_id so the lead's doctor-invoice picker works.
with v(alias_name, staff_id) as (
  values
    ('579د علا سامي', '86ca8d4e-3186-4c8c-9ec3-6b6ea8d70395'::uuid),
    ('Dr Ahmed Hafiz', '8601fb7f-c14c-43b8-b735-8761d8c12ace'::uuid),
    ('Dr Ahmed Hafez', '8601fb7f-c14c-43b8-b735-8761d8c12ace'::uuid),
    ('Dr Shebl', '0848f99f-5778-46b2-8053-40b73dc16488'::uuid),
    ('د/محمد وليد 19744', '88ed0ec8-4054-4f4e-b83c-b89228d30860'::uuid),
    ('د/مغازي', '2a8d23f2-d61d-4bf3-945b-d0c8712dd106'::uuid),
    ('Dr Eslam Farook', '3b2f682d-be41-4374-a0b8-25411ee6e8d3'::uuid),
    ('د اسلام فاروق فاروق', '3b2f682d-be41-4374-a0b8-25411ee6e8d3'::uuid),
    ('د أميرة البدراوي', '84669fc6-1e8a-4ece-940d-adbf405c731e'::uuid),
    ('د. اميره البدراوي 1', '84669fc6-1e8a-4ece-940d-adbf405c731e'::uuid),
    ('د عمر الصمدي', '30ed35e5-7481-4dc5-8d0b-6f209721df3c'::uuid)
)
insert into public.staff_identity_aliases (staff_id, alias_name, normalized_alias, source, created_by)
select v.staff_id, v.alias_name, public.dawaa_normalize_staff_alias_v1(v.alias_name), 'cs_group_sender', 'migration'
from v
where exists (select 1 from public.staff s where s.id = v.staff_id)
on conflict (staff_id, alias_name) where staff_id is not null and alias_name is not null do nothing;

update public.cs_group_followups f
set staff_id = m.staff_id
from (
  select x.normalized_alias, min(x.staff_id::text)::uuid staff_id
  from public.staff_identity_aliases x
  where x.active
  group by x.normalized_alias
  having count(distinct x.staff_id) = 1
) m
where m.normalized_alias = public.dawaa_normalize_staff_alias_v1(f.sender)
  and f.staff_id is distinct from m.staff_id;
