// Minimal stand-ins for the app's own tables, then the real migration. Trial and tests only.
import {readFileSync} from 'node:fs';
export async function setup(db,migration){
 await db.exec(`create role anon;create role authenticated;create schema extensions;create extension pgcrypto schema extensions;grant usage on schema public to anon;
 create table staff(id uuid primary key,name text,role text,branch text,is_active boolean,active boolean,status text);
 create table inventory_stock_uploads(id uuid primary key default gen_random_uuid(),snapshot_day date,kind text default 'batches',status text default 'loading',created_at timestamptz default clock_timestamp());
 create table inventory_stock_batches(upload_id uuid references inventory_stock_uploads on delete cascade,branch text,store_kind text,product_code text,qty numeric);
 create function dawaa_inventory_current_upload_v1(p_need_batches boolean default false) returns uuid language sql stable as $$select id from inventory_stock_uploads where status='ready' order by snapshot_day desc,created_at desc limit 1$$;
 create function gm_daily_review_actor_v1() returns uuid language plpgsql stable as $$begin if current_setting('trial.gm',true)='1' then return '00000000-0000-4000-8000-000000000001'::uuid;end if;raise exception 'not_authorized' using errcode='42501';end$$;
 create function get_gm_daily_review_v1() returns jsonb language plpgsql stable security definer as $$
declare
  v_today date := (now() at time zone 'Africa/Cairo')::date; v_items jsonb := '[]'; v_detail jsonb; v_ok boolean;
begin
  perform public.gm_daily_review_actor_v1();
  select jsonb_agg(jsonb_build_object('branch', b.k, 'state', m.state, 'note', m.note, 'marked_at', m.marked_at,
           'marked_by', sa.name) order by b.k),
         bool_and(coalesce(m.state = 'done', false))
    into v_detail, v_ok
  from (values ('shokry'), ('elshamy')) b(k)
  left join public.branch_manager_agenda_marks m
    on m.branch_key = b.k and m.agenda_day = v_today and m.item_key = 'stories_upload'
  left join public.staff_accounts sa on sa.id = m.staff_account_id;
  v_items := v_items || jsonb_build_object('key', 'stories', 'kind', 'auto', 'ok', coalesce(v_ok, false),
    'detail', v_detail, 'data_day', v_today);
  return jsonb_build_object('day',v_today,'yesterday',v_today-1,'marks','[]'::jsonb,'history','[]'::jsonb,'done',0,'total',1,
   'items',(select jsonb_agg(i||jsonb_build_object('state',null,'note',null,'done',(i->>'ok')::boolean)) from jsonb_array_elements(v_items) i));
end$$;`);
 for(const m of [migration].flat())await db.exec(readFileSync(m,'utf8'));
}
export const BR={shami:'فرع الشامي',shukri:'فرع شكري'};
export async function upload(db,rows,day){
 await db.transaction(async t=>{const {rows:[u]}=await t.query("insert into inventory_stock_uploads(snapshot_day) values (coalesce($1::date,(now() at time zone 'Africa/Cairo')::date)) returning id",[day||null]);
  await t.query("insert into inventory_stock_batches select $1,x->>0,x->>1,x->>2,(x->>3)::numeric from jsonb_array_elements($2::jsonb) x",[u.id,JSON.stringify(rows)]);
  await t.query("update inventory_stock_uploads set status='ready' where id=$1",[u.id])})
}
