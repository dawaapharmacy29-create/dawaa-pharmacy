import assert from 'node:assert/strict';import {PGlite} from '@electric-sql/pglite';import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';import {setup,upload,BR} from './campaign-site-link-setup.mjs';
const db=new PGlite({extensions:{pgcrypto}});await setup(db,['supabase/migrations/20261222032732_campaign_site_link_v1.sql','supabase/migrations/20261222124238_campaign_doctor_names_v2.sql']);
const A='00000000-0000-4000-8000-00000000000a',B='00000000-0000-4000-8000-00000000000b',C='00000000-0000-4000-8000-00000000000c';
await db.query(`insert into staff values ($1,'د أ','pharmacist','فرع الشامي',true,true,'active'),($2,'د ب','صيدلاني','فرع شكري',true,true,'active'),($3,'مندوب','delivery','فرع الشامي',true,true,'active')`,[A,B,C]);
await db.exec(`insert into campaign_plan_items select (now() at time zone 'Africa/Cairo')::date,b,s,(100+s)::text,'صنف '||s from (values('فرع الشامي'),('فرع شكري')) x(b),generate_series(0,2) s`);
const st=(q,branch='shami')=>upload(db,Object.entries(q).flatMap(([c,n])=>[[BR[branch],'main',c,n]]).concat([[BR.shami,'main','x',5],[BR.shami,'doctor','x',5],[BR.shukri,'main','x',5],[BR.shukri,'doctor','x',5]]));
const one=async(q,p=[])=>Object.values((await db.query(q,p)).rows[0])[0];
const gm=v=>db.query(`select set_config('trial.gm',$1,false)`,[v]);
const K={};const keys=async()=>{for(const b of ['shami','shukri'])K[b]=await one('select link_key from campaign_branch_links where branch=$1',[BR[b]])};
const state=(b='shami',k=K[b])=>one('select campaign_site_state_v2($1,$2)',[b,k??null]);
const act=(a,o={})=>one('select campaign_site_action_v2($1,$2,$3,$4,$5,$6)',[o.b||'shami',o.k===undefined?K[o.b||'shami']:o.k,o.s||A,a,o.slot??null,o.p??null]);
await gm('');await assert.rejects(one('select campaign_new_link_v1($1)',[BR.shami]),/not_authorized/);await assert.rejects(one('select campaign_admin_state_v1()'),/not_authorized/);
await keys();assert.match(K.shami,/^[0-9a-f]{24}$/);assert.notEqual(K.shami,K.shukri);
assert.deepEqual((await state()).doctors,[{id:A,name:'د أ'}]);assert.equal((await state()).linked,true);
for(const k of [null,'','x',K.shukri]){const s=await state('shami',k);assert.equal(s.linked,false);assert.deepEqual(s.doctors,[]);assert.equal((await act('publish',{slot:0,k})).error,'link')}
// public role: only the two site functions, never the tables or helpers
await gm('');await db.exec('set role anon');assert.equal((await state()).ok,true);
for(const q of ['select * from campaign_branch_links',"select campaign_link_ok_v1('فرع الشامي','x')",'select * from campaign_plan_items','select * from campaign_sold_out',"select * from campaign_stock_v1('فرع الشامي')"])await assert.rejects(db.query(q),/permission denied/);
await db.exec('reset role');
assert.equal((await state('zzz')).error,'branch');
await st({100:2,101:1,102:3});let s=await state();assert.deepEqual(s.stock_out,[]);assert.deepEqual(Object.keys(s).sort(),['day','doctors','linked','marked_out','ok','published','stock_day','stock_out']);
assert.deepEqual((await state('shukri')).stock_out,['100','101','102']);
// partial file (doctor store missing) hides nothing
await upload(db,[[BR.shami,'main','x',5]]);assert.deepEqual((await state()).stock_out,[]);assert.deepEqual((await state('shukri')).stock_out,[]);
await st({100:2,101:1,102:3});
// who: only a doctor of that branch
for(const s of [B,C,'00000000-0000-4000-8000-0000000000ff'])assert.equal((await act('publish',{slot:0,s})).error,'doctor');assert.equal((await state()).published.length,0);
// publish
assert.equal((await act('publish',{slot:9})).error,'plan');assert.equal((await act('publish',{slot:0})).published.length,1);assert.equal((await act('publish',{slot:0})).published.length,1);
assert.equal((await state('shami','x')).published[0].by,null);assert.equal((await state()).published[0].by,'د أ');
assert.equal((await act('unpublish',{slot:1})).error,'owner');assert.equal((await act('unpublish',{slot:0})).published.length,0);
assert.equal((await act('zzz')).error,'action');assert.equal((await act('sold_out',{p:'999'})).error,'plan');
// sold out: kept by a same-or-lower file, ended by a delivery (also after dropping to zero), and by the doctor
assert.equal((await act('sold_out',{p:'101'})).marked_out[0].code,'101');assert.equal((await state('shukri')).marked_out.length,0);
await st({100:2,101:1,102:3});assert.equal((await state()).marked_out.length,1);
await st({100:2,101:0,102:3});s=await state();assert.equal(s.marked_out.length,1);assert.deepEqual(s.stock_out,['101']);
await st({100:2,101:1,102:3});s=await state();assert.equal(s.marked_out.length,0);assert.deepEqual(s.stock_out,[]);
await act('sold_out',{p:'100'});assert.equal((await act('back',{p:'100'})).marked_out.length,0);await act('sold_out',{p:'100'});assert.equal((await state()).marked_out.length,1);
// an older file that arrives late changes nothing
await upload(db,[[BR.shami,'main','100',50],[BR.shami,'doctor','x',1]],'2026-01-01');assert.equal((await state()).marked_out.length,1);
// review
await gm('1');const rev=async()=>(await one('select get_gm_daily_review_v1()')).items[0];
let r=await rev();assert.equal(r.done,false);assert.equal(r.detail[0].slots_total,3);
for(const slot of [0,1,2])await act('publish',{slot});r=await rev();assert.equal(r.done,false);assert.equal(r.detail.find(x=>x.branch==='elshamy').state,'done');
for(const slot of [0,1,2])await act('publish',{slot,b:'shukri',s:B});r=await rev();assert.equal(r.done,true);
const ad=await one('select campaign_admin_state_v1()');assert.equal(ad.history[0].done,6);assert.equal(ad.history[0].total,6);assert.equal(ad.branches.find(b=>b.name===BR.shami).out[0].by,'د أ');assert.equal(ad.branches.find(b=>b.name===BR.shami).doctors.length,1);
// a new link stops the old one, for that branch only
const old=K.shami;await assert.rejects(one('select campaign_new_link_v1($1)',['x']),/invalid_branch/);await one('select campaign_new_link_v1($1)',[BR.shami]);assert.equal((await state('shami',old)).linked,false);assert.equal((await state('shukri')).linked,true);await keys();assert.equal((await state()).linked,true);assert.equal((await one('select campaign_admin_state_v1()')).branches.find(b=>b.name===BR.shami).link_key,K.shami);
await db.exec('delete from campaign_plan_items');r=await rev();assert.equal(r.done,false);
console.log('campaign link: all checks passed');
