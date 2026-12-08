-- «د وليد9400» في جروب الشامي هو د محمد وليد (تأكيد صاحب الصيدلية 2026-12-08).
insert into public.staff_identity_aliases (staff_id, alias_name, normalized_alias, source, created_by)
values ('88ed0ec8-4054-4f4e-b83c-b89228d30860'::uuid, 'د وليد9400', public.dawaa_normalize_staff_alias_v1('د وليد9400'), 'cs_group_sender', 'migration')
on conflict (staff_id, alias_name) where staff_id is not null and alias_name is not null do nothing;

update public.cs_group_followups f
set staff_id = '88ed0ec8-4054-4f4e-b83c-b89228d30860'::uuid
where public.dawaa_normalize_staff_alias_v1(f.sender) = public.dawaa_normalize_staff_alias_v1('د وليد9400')
  and f.staff_id is distinct from '88ed0ec8-4054-4f4e-b83c-b89228d30860'::uuid;
