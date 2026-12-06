import { describe,it,expect } from 'vitest';
import {buildBConnectList} from './bconnectList';
describe('B-Connect tested code list',()=>{
 it('matches proven Windows text format without BOM or numeric count',()=>expect(buildBConnectList(['67096','57144','S3'])).toBe('67096,TESTINVALIDQTY,TESTINVALIDDATE,TESTINVALIDFIELD\r\n57144,TESTINVALIDQTY,TESTINVALIDDATE,TESTINVALIDFIELD\r\nS3,TESTINVALIDQTY,TESTINVALIDDATE,TESTINVALIDFIELD\r\n'));
 it('rejects duplicated and delimiter-bearing codes',()=>{expect(()=>buildBConnectList(['S3','S3'])).toThrow();expect(()=>buildBConnectList(['1,2'])).toThrow();expect(()=>buildBConnectList(['1\n2'])).toThrow();});
});
