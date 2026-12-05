import {describe,it,expect} from 'vitest';
import {NATIVE_COUNT_HEADERS,parseNativeCountMatrix,summarizeNativeCount} from '../nativeBConnectCount';
const row=(code:number,b:number,a:number,eb:number,ea:number,cost=140,sale=175)=>[code,'Sample','Company',1323,'مغلق',b,a,a-b,'علبة',eb,ea,sale,cost,46328.424305555556,'محمد عبد الرحمن'];
describe('actual B-Connect count export',()=>{
 it('reads title/header, Excel serials and zero net expiry-only change',()=>{
 const p=parseNativeCountMatrix([[' الجـرد الدورى المخازن'],NATIVE_COUNT_HEADERS,row(70179,1,2,47239,47239),row(70179,1,0,48061,48061)]);
 expect(p.errors).toEqual([]);expect(p.rows[0]).toMatchObject({document:'1323',recorded_local:'2026-11-02T10:11:00',expiry_before:'2029-05-01'});
 expect(summarizeNativeCount(p.rows)[0]).toMatchObject({before:2,after:2,shortage:0,status:'expiry_only',costValue:0});
 });
 it('never offsets distinct codes or documents',()=>{
 const p=parseNativeCountMatrix([NATIVE_COUNT_HEADERS,row(79276,2,1,47058,46844,202.771,250),row(79101,2,3,47088,47088,152,250)]);
 expect(summarizeNativeCount(p.rows).map(x=>x.shortage)).toEqual([1,0]);
 expect(summarizeNativeCount(p.rows)[0].costValue).toBe(202.771);
 });
 it('rejects open or incomplete rows and inconsistent difference',()=>{
 const bad=row(1,2,1,47058,46844);bad[4]='مفتوح';
 const p=parseNativeCountMatrix([NATIVE_COUNT_HEADERS,bad]);expect(p.rows).toHaveLength(0);expect(p.errors.length).toBeGreaterThan(0);
 });
});
