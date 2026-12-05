import {describe,it,expect} from 'vitest';
import {previewCountRows} from '../dailyCountUpload';
const row=(code:string,qty:unknown,expiry:string,unit='علبة')=>({'كود الصنف':code,'الكمية الفعلية':qty,'تاريخ الصلاحية':expiry,'الوحدة':unit});
describe('daily count import preview',()=>{
  it('retains distinct expiries and explicit zero',()=>{const p=previewCountRows([row('001',3,'10/2028'),row('001',2,'12/2029'),row('002',0,'')],['001','002']);expect(p.errors).toEqual([]);expect(p.missing).toEqual([]);expect(p.rows.map(x=>x.qty)).toEqual([3,2,0]);});
  it('blocks missing and wrong codes, not a zero count',()=>{const p=previewCountRows([row('009',4,'12/2029')],['001']);expect(p.errors.length).toBe(1);expect(p.missing).toEqual(['001']);});
  it('blocks duplicate expiry and mixed units',()=>{const p=previewCountRows([row('001',2,'12/2029'),row('001',2,'12/2029'),row('001',1,'10/2028','شريط')],['001']);expect(p.errors.length).toBe(2);});
  it('rejects blank quantity, missing date, generic balance column',()=>{expect(previewCountRows([row('001','','12/2029')],['001']).errors.length).toBe(1);expect(previewCountRows([row('001',1,'')],['001']).errors.length).toBe(1);expect(previewCountRows([{'كود الصنف':'001','الرصيد':1,'تاريخ الصلاحية':'12/2029','الوحدة':'علبة'}],['001']).errors.length).toBeGreaterThan(0);});
});
