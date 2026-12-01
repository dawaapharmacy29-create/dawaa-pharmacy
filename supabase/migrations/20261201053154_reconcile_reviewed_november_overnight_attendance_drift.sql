-- Record the reviewed November attendance differences against both evidence versions.
-- A changed approval or changed rebuild invalidates the reconciliation automatically.
SET LOCAL TIME ZONE 'UTC';

DO $reconcile$
DECLARE
  v_count integer;
BEGIN
  WITH reviewed(id, approval_hash, rebuild_hash) AS (VALUES
    ('0338c756-dfa7-4237-a0c2-d0a7dc4ea43c'::uuid, '92f89233100b0ca9eb093cbbab20899e', '75e5568d21812a5004789a12a5949956'),
    ('3a2d2baf-a1de-405c-a591-8f847053391d'::uuid, '0ee6e26a31ec9e58872a45be53d20ca3', 'cb00e9eb0aa05ee2c5c1c46db0e1c64e'),
    ('5fcf4506-6855-4af6-bd05-4a06d499c5ad'::uuid, 'b1c3343c5ed824ba53fb2f6c0b335019', '4777a0f847fadf6ed65b8fade87339a1'),
    ('742070b1-6102-4e9e-b1f2-e141e023979b'::uuid, 'a81fa501f60ac22e76944feb855a4210', '9371dd82669ef887aab32b9e66285f39'),
    ('768ea73a-298e-43ba-b624-68916557dc39'::uuid, '7aeaaa8793aee1634294847a420b0a73', 'b212975036b1f258cc87bd8226e6a061'),
    ('daa7412e-59d2-4a19-9e50-6b1d746aaaa2'::uuid, 'ebb3bc8cc4651327a990670fd0bff453', '1234db5e7b3393f76687313b8874b255')
  ), matched AS MATERIALIZED (
    SELECT a.id, a.staff_id, a.attendance_date, r.approval_hash, r.rebuild_hash
    FROM reviewed r
    JOIN public.attendance_daily_summary a ON a.id = r.id
    WHERE a.status = 'approved' AND a.resolution_version = 2
      AND md5((to_jsonb(a) - 'updated_at')::text) = r.approval_hash
      AND md5((public.dawaa_build_attendance_day_resolution_v2(a.staff_id, a.attendance_date)
               - 'sync_complete_through')::text) = r.rebuild_hash
      AND NOT EXISTS (
        SELECT 1 FROM public.payroll_finalized_snapshots_v2 f
        WHERE f.staff_id = a.staff_id AND f.month_cycle = '2026-11'
      )
  )
  INSERT INTO public.attendance_resolution_audit(
    resolution_id, staff_id, attendance_date, action, note, snapshot
  )
  SELECT id, staff_id, attendance_date, 'reviewed_financial_drift_preserve_approval',
    'Reconciled November owner-approved checkout and overnight attendance evidence, 2026-12-01',
    jsonb_build_object('approval_hash', approval_hash, 'rebuild_hash', rebuild_hash)
  FROM matched;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  -- Scratch/staging environments may have no production records. Partial production matches must fail.
  IF v_count <> 6 AND EXISTS (
    SELECT 1 FROM public.attendance_daily_summary a
    WHERE a.id IN ('0338c756-dfa7-4237-a0c2-d0a7dc4ea43c'::uuid, '3a2d2baf-a1de-405c-a591-8f847053391d'::uuid, '5fcf4506-6855-4af6-bd05-4a06d499c5ad'::uuid, '742070b1-6102-4e9e-b1f2-e141e023979b'::uuid, '768ea73a-298e-43ba-b624-68916557dc39'::uuid, 'daa7412e-59d2-4a19-9e50-6b1d746aaaa2'::uuid)
  ) THEN
    RAISE EXCEPTION 'november_attendance_review_evidence_changed';
  END IF;
END;
$reconcile$;

CREATE OR REPLACE FUNCTION public.attendance_resolution_financial_drift_count_v1(
  p_staff_id uuid, p_start date, p_end date
)
RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public', 'pg_catalog'
SET timezone TO 'UTC'
AS $function$
  SELECT count(*)::integer
  FROM public.attendance_daily_summary a
  CROSS JOIN LATERAL (
    SELECT CASE
      WHEN a.resolution_version = 3 THEN public.dawaa_build_attendance_day_resolution_v3(a.staff_id, a.attendance_date)
      WHEN a.resolution_version = 2 THEN public.dawaa_build_attendance_day_resolution_v2(a.staff_id, a.attendance_date)
      ELSE jsonb_build_object('resolution_status','unverifiable_resolution_version','route','unverifiable_resolution_version')
    END AS j
  ) rebuilt
  WHERE a.staff_id = p_staff_id
    AND a.attendance_date BETWEEN p_start AND least(p_end, (now() AT TIME ZONE 'Africa/Cairo')::date - 1)
    AND a.status = 'approved'
    AND (
      coalesce(a.resolution_version, 0) NOT IN (2, 3)
      OR (
        abs(coalesce(a.candidate_hours, 0) - coalesce((rebuilt.j->>'candidate_hours')::numeric, 0)) > 0.10
        AND NOT EXISTS (
          SELECT 1 FROM public.attendance_resolution_audit audit
          WHERE audit.staff_id = a.staff_id AND audit.attendance_date = a.attendance_date
            AND audit.resolution_id = a.id
            AND audit.action = 'reviewed_financial_drift_preserve_approval'
            AND audit.snapshot->>'approval_hash' = md5((to_jsonb(a) - 'updated_at')::text)
            AND audit.snapshot->>'rebuild_hash' = md5((rebuilt.j - 'sync_complete_through')::text)
        )
      )
    );
$function$;
