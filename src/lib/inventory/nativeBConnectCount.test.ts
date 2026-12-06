import {describe,it,expect} from 'vitest';
import {NATIVE_COUNT_HEADERS,parseNativeCountMatrix,summarizeNativeCount} from './nativeBConnectCount';
const base=['70179','Shaan Facial Cleanser','BPI','1323','مغلق',1,1,0,'علبة',46000,46000,250,200,46328.5,'TEST'];
describe('native count review',()=>{
 it('accepts blank expiry for items without expiry and preserves explicit zero',()=>{
  const r=[...base];r[6]=0;r[7]=-1;r[9]='';r[10]='';
  const result=parseNativeCountMatrix([['الجرد الدورى المخازن'],NATIVE_COUNT_HEADERS,r]);
  expect(result.errors).toEqual([]);expect(result.rows[0].after).toBe(0);expect(summarizeNativeCount(result.rows)[0].shortage).toBe(1);
 });
 it('does not confuse expiry transfers with quantity loss',()=>{
  const a=[...base],b=[...base];a[6]=2;a[7]=1;b[6]=0;b[7]=-1;b[9]=47000;b[10]=47000;
  const result=parseNativeCountMatrix([NATIVE_COUNT_HEADERS,a,b]);expect(result.errors).toEqual([]);
  expect(summarizeNativeCount(result.rows)[0]).toMatchObject({before:2,after:2,shortage:0,status:'expiry_only'});
 });
 it('rejects open documents and malformed quantities',()=>{
  const r=[...base];r[4]='مفتوح';expect(parseNativeCountMatrix([NATIVE_COUNT_HEADERS,r]).errors.length).toBeGreaterThan(0);
  const s=[...base];s[6]='';expect(parseNativeCountMatrix([NATIVE_COUNT_HEADERS,s]).errors.length).toBeGreaterThan(0);
 });
});
