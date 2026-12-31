// Run from repo root with node scripts/verification/test-doctor-short-lateness-pglite.mjs
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { functionSql, readMigration, staff } from '../attendance-sql-fixture.mjs';

const db = new PGlite();
const migration = readMigration('20261231110000_doctor_short_lateness_payroll_v1.sql');
const engine = functionSql('20261204170000_payroll_overtime_rate_v1.sql','attendance_payroll_engine_core_v2');
const roles = functionSql('20260924073500_overtime_decision_evidence_v3.sql','hr_staff_role_group_v3');
const schema = `
  create role anon;
  create role authenticated;
  create role service_role;
  create table staff(id uuid primary key, role text, type text);
  create table staff_accounts(id uuid,staff_id text,username text, active boolean);
  create table employee_compensation_profiles(
    staff_id text,hourly_rate numeric,contracted_daily_hours numeric,exempt_from_lateness_deduction boolean,
    salary_calculation_mode text,overtime_hour_rate numeric,active boolean,effective_from date,updated_at timestamp,
    created_at timestamp,monthly_base_salary numeric,point_value numeric,monthly_incentive_base numeric);
  create table attendance_daily_summary(
    id uuid primary key default gen_random_uuid(),staff_id uuid,attendance_date date,status text,
    resolution_status text,late_minutes int,scheduled_start_at timestamptz,scheduled_end_at timestamptz,
    first_in timestamptz,last_out timestamptz,candidate_hours numeric,resolution_snapshot jsonb,approval_note text,
    time_off_request_id uuid);
  create table attendance_manual_actions_audit(target_id uuid,action_type text,new_value jsonb,created_at timestamp);
  create table staff_overtime_approvals(staff_id uuid,attendance_date date,status text,overtime_hours numeric,overtime_amount numeric);
  create table dr_wael_payroll_preview_cache_v1(staff_id uuid,month_cycle text);
  create table payroll_finalized_snapshots_v2(staff_id uuid,month_cycle text,payload jsonb);
  create table paid_permissions(person uuid,day date,minutes numeric);
  create function dawaa_paid_permission_minutes_v1(uuid,date,date)
    returns table(permission_date date,paid_minutes numeric) language sql as $$
      select day,minutes from paid_permissions where person=$1 and day between $2 and $3 $$;
  create function dawaa_can_manage_payroll_staff_id_v1(uuid) returns boolean language sql as $$ select true $$;
  create function get_payroll_attendance_eligibility_v1(uuid,text) returns jsonb language sql as $$ select '{}'::jsonb $$;
  create function dawaa_pay_cycle_bounds_v1(date) returns table(cycle_start date,cycle_end date,month_cycle text)
    language sql as $$ select ($1 - interval '1 month')::date+1,$1,to_char($1,'YYYY-MM') $$;
`;
try {
  await db.exec(schema + roles);
  // Freeze the test clock so the boundary checks work before and after the cycle.
  await db.exec(engine.replaceAll('now()', "timestamptz '2027-03-01 12:00:00+02'"));
  await db.exec(`
    insert into dr_wael_payroll_preview_cache_v1 values ('${staff}','2026-12'), ('${staff}','2027-01');
    insert into staff values ('${staff}','pharmacist','Pharmacist');
    insert into employee_compensation_profiles(staff_id,hourly_rate,exempt_from_lateness_deduction,salary_calculation_mode)
    values ('${staff}',1560,false,'attendance_hours_v1');
    insert into attendance_daily_summary(staff_id,attendance_date,status,resolution_status,late_minutes,
      scheduled_start_at,scheduled_end_at,first_in,last_out,candidate_hours,resolution_snapshot)
    select '${staff}',d::date,'approved','on_time',15,d,d+interval '8h',d+interval '15 min',d+interval '8h',7.75,'{}'
    from (values(timestamptz '2026-12-25 21:00+02'),(timestamptz '2026-12-26 21:00+02')) t(d);
  `);
  const pay = async (month='2027-01') => (await db.query(
    "select attendance_payroll_engine_core_v2($1,$2) as j",[staff,month])).rows[0].j;
  const minutes = async () => (await db.query(
    "select public.dawaa_doctor_short_late_minutes_v1(a,s.role) as m from attendance_daily_summary a join staff s on s.id=a.staff_id where a.attendance_date='2026-12-26'")).rows[0].m;
  const change = fields => db.exec("update attendance_daily_summary set "+fields+" where attendance_date='2026-12-26'");
  const december = await pay('2026-12');
  assert.equal((await pay()).base_payable_hours,8);
  // Simulate a site that provisions the separate fingerprint reader. Only the
  // relevant columns and CASE anchors are needed to test both guarded edits.
  await db.exec(`
    create function public.dawaa_fingerprint_app_payroll_v1(text,date) returns numeric language sql as $$
      with q as (
        select a.attendance_date dt, a.status, a.resolution_status rs, 8::numeric sh, 0 pm,
          false v_delivery, a.staff_id
        from attendance_daily_summary a join staff r on r.id=a.staff_id
        where a.attendance_date=$2 and a.status='approved'
      )
      select case when rs in ('on_time','approved_late','approved_schedule_change') then sh else 0 end
      from q cross join (select $1 as mode) r
    $$;
    insert into payroll_finalized_snapshots_v2 values ('${staff}','2027-01','{}');
  `);
  await db.exec(migration);
  assert.equal((await db.query("select count(*)::int n from dr_wael_payroll_preview_cache_v1")).rows[0].n,2);
  await db.exec("delete from payroll_finalized_snapshots_v2");
  await db.exec(migration);
  const fp = await db.query("select dawaa_fingerprint_app_payroll_v1('attendance_hours_v1','2026-12-26') h");
  assert.equal(Number(fp.rows[0].h),7.75);
  assert.deepEqual(await pay('2026-12'),december);
  assert.deepEqual((await db.query('select month_cycle from dr_wael_payroll_preview_cache_v1')).rows,
    [{month_cycle:'2026-12'}]);
  assert.equal((await pay()).base_payable_hours,7.75);
  for (const m of [0,1,14,15,16,20,21,60,61]) {
    await change(`late_minutes=${m},first_in=scheduled_start_at+interval '${m} min',resolution_status='${m>15?'late':'on_time'}'`);
    assert.equal(await minutes(),m<=15?m:0);
    assert.equal((await pay()).base_payable_hours,Number((8-m/60).toFixed(2)));
  }
  await change("late_minutes=15,first_in=scheduled_start_at+interval '15 min 59 sec',resolution_status='on_time'");
  for (const [role,expected] of [['delivery',0],['مساعد صيدلي',0],['assistant',0],['توصيل',0],['صيدلاني',15]]) {
    await db.query('update staff set role=$1',[role]);
    assert.equal(await minutes(),expected);
  }
  for (const [fields,hours] of [
    ["status='pending_review'",0],["approval_note='بدون خصم'",8],["approval_note='بإذن'",8],
    ["resolution_snapshot='{\"permission_attached\":true}'",8],["time_off_request_id=gen_random_uuid()",8],
    ["resolution_snapshot='{\"flexible_attendance\":true}'",8],["resolution_status='approved_late'",8],
    ["first_in=null",8],["last_out=null",8],["candidate_hours=0",0],["resolution_status='off_day'",0]
  ]) {
    await db.exec('begin');
    await change(fields);
    assert.equal((await pay()).base_payable_hours,hours,fields);
    await db.exec('rollback');
  }
  for (const [command,hours] of [
    ["update employee_compensation_profiles set exempt_from_lateness_deduction=true",8],
    ["update employee_compensation_profiles set salary_calculation_mode='legacy_fixed'",8],
    [`insert into paid_permissions values ('${staff}','2026-12-26',60)`,8],
    ["insert into attendance_manual_actions_audit select id,'deduction_adjustment','{\"deduction_minutes\":30}',now() from attendance_daily_summary",7.5]
  ]) {
    await db.exec('begin');
    await db.exec(command);
    assert.equal((await pay()).base_payable_hours,hours,command);
    await db.exec('rollback');
  }
  await db.exec(`insert into staff_overtime_approvals values ('${staff}','2026-12-26','approved',1,90)`);
  assert.equal((await pay()).approved_overtime_amount,90);
  assert.equal((await pay()).base_payable_hours,7.75);
  await change("attendance_date='2027-01-26'");
  assert.equal((await pay('2027-02')).base_payable_hours,7.75);
  const access = await db.query(`select has_function_privilege('authenticated',
    'public.dawaa_doctor_short_late_minutes_v1(public.attendance_daily_summary,text)','execute') ok`);
  assert.equal(access.rows[0].ok,false);
  await db.exec("create or replace function dawaa_can_manage_payroll_staff_id_v1(uuid) returns boolean language sql as $$ select false $$");
  await assert.rejects(pay(), /not_authorized_for_payroll_staff/);
  await db.exec("create or replace function public.dawaa_fingerprint_app_payroll_v1(text,date) returns numeric language sql as $$ select 42::numeric $$;");
  await assert.rejects(db.exec(migration),/unexpected definition/);
  console.log('PASS: shift-date cutoff, completed minutes, reader idempotence, exemptions, overrides, other roles, OT, authorization.');
} finally {
  await db.close();
}
