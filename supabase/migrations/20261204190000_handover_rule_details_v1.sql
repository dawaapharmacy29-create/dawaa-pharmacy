-- Shift handover (owner, 2026-12-04): the cash is recorded with its details in the app after it is
-- done on B-Connect (not written in the WhatsApp group), and the handover happens at its fixed times
-- (9 AM, 6 PM, 2 AM). Changing the handover time on one's own counts as a handover error.
-- Late handover under pressure is not a rule.
update public.work_rules_catalog_v1
set details = 'التسليم في ميعاده (٩ ص · ٦ م · ٢ ص) ومحدش يغيّره من نفسه، النقدية تتسجل بتفاصيلها على التطبيق بعد ما تتنفذ على بي كونكت، أجهزة الضغط والسكر والاستنشاق، الريون منظم، الاسكانر والشاحن'
where code = 'doctor_handover_error';
