-- Staff sessions reach PostgREST as anon. The function verifies the signed staff session
-- and the Dr. Wael viewer allowlist before processing any input or writing attendance.
revoke execute on function public.dr_wael_record_manual_punch_v1(uuid,date,text,time,boolean,text,text) from public;
grant execute on function public.dr_wael_record_manual_punch_v1(uuid,date,text,time,boolean,text,text) to anon, authenticated;
