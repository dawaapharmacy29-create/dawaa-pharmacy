-- Reconcile the reviewed November shifts whose persisted clock-in/out support their approved hours.
-- Uses the exact-evidence reconciliation introduced by 20261201053154.
SET LOCAL TIME ZONE 'UTC';
DO $reconcile$
DECLARE
  v_present integer;
  v_matched integer;
BEGIN
  WITH reviewed(id, approval_hash, rebuild_hash) AS (VALUES
    ('19609638-c6b3-4ab0-9fa0-6bc660c2591e'::uuid, 'a201b7bcd9f795f0f77d6b2c3dfa5406', '8850ef3a3cd4ab864a398f21673120d2'),
    ('302d022c-7953-4a51-b455-4954db8b008e'::uuid, '2d4be24e8a04eb271cc8c3b86e7a332e', 'f6552644dc13b28b9d28af52e89751a8'),
    ('f95b8d6a-e301-4953-9bcd-d22b76d0f10a'::uuid, '8516de974cc2fd511ca1984a2e598196', 'ef1bb9e7f94012cef14da2aca8156abf'),
    ('0f387e0b-9cd6-42cd-91ca-1b30094f8455'::uuid, '5dedfb2a9298b7872b3b4ec3a70f7446', 'c025e61bb71d50ebc9665cde7f46ee9a'),
    ('58b0c70c-dd95-40e3-8a69-6200236ede98'::uuid, 'd8bf92d6328f9939ef995e558a872bdf', '20298bd508977d4402c5f8ab37778a07'),
    ('eb43dc90-71dd-42d4-98a2-eabe244a36a6'::uuid, 'f2bc7f3a12bd1667ae54626174e7218e', '2d48d3a589eb4ea133ebad52d505cf6b'),
    ('74ad75a9-2f75-484c-b69e-3a4c73ef882f'::uuid, '04cddb1e8ac36a4495b0050a445b8d28', 'af19f19371e494199ba42a7fcbec07b0'),
    ('88a53623-e455-4a05-8b8c-ef09a2c9ecca'::uuid, '591797efdc92b1868f389ee2b937ab6b', '4f5d5c90c56eac7fe43c43058071722a'),
    ('69881d5c-e6ca-4b20-9227-4331f55fd2b5'::uuid, '4df56912e0c4919fcaba3f35a844b3ff', 'bb527f25d9103fb7462ebfb5edacc63e'),
    ('19b6d298-ed20-4681-836e-753ea654f16b'::uuid, 'e5e9d3f44005c5d638b90c9de8d6a4c3', '1b8a695c6283b502032516e80e645c81'),
    ('bacb2c38-4cd4-4920-8a36-57c8e8410739'::uuid, 'c5559d95a99825da1fdf069193c9b605', '2cb535c7efde0bff423379194a70a101'),
    ('a8ccb322-7f97-49e8-be1a-2a50df9abde2'::uuid, '1846c54424df1fdf610670e84d0b7a16', 'cd97547b50dd1d53f9c90f6d0e892b94'),
    ('f73ef5bd-9ac2-462e-ba14-c97c189d61cc'::uuid, 'e55f613f666c9903b33d2e927d895b05', 'ff110f06d92d05d681e384b0d69485bf'),
    ('eea4e367-e034-411f-9d80-6fc8e97a97c6'::uuid, '8f016b4345a0dd5c72f83b428a524d16', 'b8c7eaf0bece3e9f2dfb45cdf9a56325'),
    ('be12acf5-1412-4083-b8f4-40c5b9aa9e57'::uuid, '5f22ada7c67cd87e81cd853bc1e123f2', '3d45ad1bfc48792d524269e4a4932f5c'),
    ('6b976db4-3b64-4f4a-ae95-d9c9a82339b2'::uuid, 'c85fe8c97c38879a076039bb68863c0c', '5cee1e44178f1f483c49a9ebf4293780'),
    ('977cdc92-fa7a-4861-8d2d-4fece7ea0469'::uuid, 'cdcad7c895571dd426b8a95079cefc50', '34176f6407a1a17ea5b559d13fd2f911'),
    ('89afaf0a-4325-44c3-a255-e5f6a497bba4'::uuid, 'e205e8666ca151f65333e6c945e20568', '5a9d1a108cc73baae5024c317f021570'),
    ('422ef00c-136b-4bb5-8629-f89ed2308b57'::uuid, 'b736a6faeb43232a23a80645a3474642', 'f324a101de21cef71635ae82c13fd2e9'),
    ('9e26c350-fdfd-4872-aacd-895f5f21ad56'::uuid, '13be1b64df1e629eea6ce4fd3f7a2e32', 'b8ea6c29da8b44659367ebea19aa8ba7'),
    ('e27a6365-0ae9-40dd-84cd-327b20bd8018'::uuid, 'b0c6cc16458e5cab0f905cf32fda76b1', '094696ff48af405060d6ec4ba3e1b3e7'),
    ('5e348f02-fdfe-4911-b3bc-4efb25bc4d19'::uuid, '62fbcb4f026eec14e4faeb0d7270c223', '67b9adc991a80d29d3a4c308ee1d2ede'),
    ('4495cdf7-f1fa-440d-b9f4-8cdadfa8dd4b'::uuid, '78300b771844d84ae3208161d8821d16', 'babacc20328ddc8fab35bb6a1fc6ba90'),
    ('37e9a4c8-c506-4d27-9f0f-11326289d6c9'::uuid, '13b09edee6120368a160585e9d5921cc', '64b50b3984901b945cf5202254f9e89f'),
    ('7daaf6d9-6eb0-4ca2-9e71-ae9c4efe4ac6'::uuid, 'df967aaa4ab2e33c93c1630f28d313d0', 'bfb20cc69811bcfdf42b51784eb31de3'),
    ('1ecc5be8-caca-4ec9-94c1-d599fe21247c'::uuid, '416048dbb8802599e0740aa86680f3fc', '4a185b36e0f0b4cbb6827b8f40d13033'),
    ('84ce1f9e-c8a5-4735-b5cb-32e0e46a6c6c'::uuid, '56dea72615ce60719041cdee186236a5', 'e8ad0dcae9cc36f6117d40025d64d7ae'),
    ('31762448-2c9c-44af-9ab8-d631a2077945'::uuid, '7d374dc6878db84eac79edeb70eda241', '3a3dcca9a1c2bc41bdc499afddc72273'),
    ('d8945fc8-5d72-4b45-85be-6659a746573f'::uuid, '0efa5eecfd6838da7741e958ade5bba0', 'cda3e771b9bf20cf8363a23a7a4c9ebc'),
    ('dddf8e08-ec9a-4316-a94f-87f8f0414cc7'::uuid, 'a1f51297913758fabde6109642d9f9cf', '682776f1231f9ed123ab6bfcf9e51d0e')
  ), matched AS MATERIALIZED (
    SELECT a.id, a.staff_id, a.attendance_date, r.approval_hash, r.rebuild_hash
    FROM reviewed r
    JOIN public.attendance_daily_summary a ON a.id = r.id
    WHERE a.status = 'approved'
      AND a.resolution_version IN (2, 3)
      AND a.approved_at IS NOT NULL
      AND a.last_out > a.first_in
      AND round((extract(epoch FROM a.last_out - a.first_in) / 3600)::numeric, 2) = a.candidate_hours
      AND a.payroll_eligible_hours = a.candidate_hours
      AND md5((to_jsonb(a) - 'updated_at')::text) = r.approval_hash
      AND md5(((CASE a.resolution_version
        WHEN 2 THEN public.dawaa_build_attendance_day_resolution_v2(a.staff_id, a.attendance_date)
        WHEN 3 THEN public.dawaa_build_attendance_day_resolution_v3(a.staff_id, a.attendance_date)
      END) - 'sync_complete_through')::text) = r.rebuild_hash
      AND NOT EXISTS (
        SELECT 1 FROM public.payroll_finalized_snapshots_v2 f
        WHERE f.staff_id = a.staff_id AND f.month_cycle = '2026-11'
      )
  ), logged AS (
    INSERT INTO public.attendance_resolution_audit(
      resolution_id, staff_id, attendance_date, action, note, snapshot
    )
    SELECT id, staff_id, attendance_date, 'reviewed_financial_drift_preserve_approval',
      'Reviewed previously approved November attendance against the saved clock-in and clock-out, 2026-12-01',
      jsonb_build_object('approval_hash', approval_hash, 'rebuild_hash', rebuild_hash)
    FROM matched
    RETURNING resolution_id
  )
  SELECT (SELECT count(*) FROM reviewed r JOIN public.attendance_daily_summary a ON a.id = r.id),
         (SELECT count(*) FROM logged)
  INTO v_present, v_matched;

  IF v_present <> 0 AND (v_present <> 30 OR v_matched <> v_present) THEN
    RAISE EXCEPTION 'november_attendance_batch_evidence_changed';
  END IF;
END;
$reconcile$;
