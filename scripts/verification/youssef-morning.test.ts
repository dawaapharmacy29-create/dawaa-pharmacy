import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
vi.mock('@/supabaseClient', () => ({ supabase: {} }));
import { asksForMorning } from '../../src/lib/youssefItems';
import { stockProposals, stockSummary, validLine, label, outcome, tooOld, findingKey } from '../../src/lib/youssefMorning';
import type { MorningRow, MorningData } from '../../src/lib/youssefWorkspaceStore';

const S = 'فرع شكري', H = 'فرع الشامي';
const row = (over: Partial<MorningRow>): MorningRow => ({
  branch:S,code:'11',name:'صنف أ',days:9,qty:30,branch_qty:0,last_sale:'2026-03-20',
  other_qty:53,other_sold:33,cap:20,...over,
});
const data = (rows:MorningRow[]):MorningData => ({
  stock_day:'2026-03-30',upload_id:'1',made_at:null,sales_to:{},rows,hidden:[],history:[],
});
describe('morning details',()=>{
  it('counts stockouts per branch, products once, and caps long groups',()=>{
    const rows=[row({}),row({branch:H,cap:0})];
    expect(stockSummary(rows)).toEqual({total:2,distinct:1,move:1,buy:1});
    const [p,q]=stockProposals(data(rows));
    expect(label(p,1)).toBe('تحويل صنف واحد من الشامي لشكري');
    expect(label(q,1)).toBe('مراجعة شراء صنف واحد للشامي');
    expect(q.lines[0].qty).toBeNull();
    const many=stockProposals(data(Array.from({length:24},(_,i)=>row({code:String(i)}))));
    expect(many[0].total).toBe(24);
    expect(many[0].lines).toHaveLength(20);
  });
  it('never rounds up the server surplus, even for an edited quantity',()=>{
    const [p]=stockProposals(data([row({})]));
    expect(p.lines[0].qty).toBe(20);
    for(const qty of [0,-1,1.25,21,Infinity,NaN,null])expect(validLine({...p.lines[0],qty})).toBe(false);
    expect(validLine({...p.lines[0],qty:12})).toBe(true);
    expect(tooOld('2026-03-28','2026-03-30')).toBe(false);
    expect(tooOld('2026-03-27','2026-03-30')).toBe(true);
    expect(tooOld('2026-04-01','2026-03-30')).toBe(true);
  });
  it('compares actual stock against the saved amount without claiming a transfer occurred',()=>{
    const result=(current_qty:number|null,qty:number|null=20)=>outcome({
      code:'SI',name:'test',qty,current_qty,days:9,baseline:0,last_sale:'2026-03-20',sales:30,other_qty:53,other_sold:33
    });
    expect(result(null)).toContain('أحدث');
    expect(result(0)).toContain('لسه ناقص');
    expect(result(5)).toContain('جزئي');
    expect(result(20)).toContain('الكمية متاحة');
    expect(result(2,null)).toContain('ظهر رصيد');
    expect(findingKey({section:'sales',branch:S,title:'انخفاض ٢٥٪'})).not.toBe(findingKey({section:'sales',branch:H,title:'انخفاض ٢٥٪'}));
  });
  it('has no path from the morning screen into the task or Telegram flows',()=>{
    const src=readFileSync('src/components/youssef/MorningApprovals.tsx','utf8');
    expect(src).not.toMatch(/sendItem|saveItem|telegramTeam|listTaskTargets|اعتمد وابعت|ItemForm|WorkItems/);
  });
  it.each(['اعتماد الصبح', 'هاتلي اعتماد الصبح', 'اعتمد ايه النهارده', 'ايه اللي مستني اعتمادي'])(
    'opens the list: %s',
    (t) => expect(asksForMorning(t)).toBe(true)
  );
  it.each(['ميزانية معتمدة', 'اعتماد الخصم على نورا', 'مبيعات الصبح'])('leaves alone: %s', (t) =>
    expect(asksForMorning(t)).toBe(false)
  );
});
