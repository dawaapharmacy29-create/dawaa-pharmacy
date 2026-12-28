import { describe,it,vi,expect } from 'vitest';
import { operations,idleReport } from '../../src/lib/youssefOperations';
import {cairoToday} from '../../src/lib/youssefConversation';
import {planAssistant,type Choice} from '../../src/lib/youssefIntent';
const mocks=vi.hoisted(()=>({look:vi.fn(),search:vi.fn(),requests:vi.fn(),late:vi.fn(),held:vi.fn(),statement:vi.fn(),sales:vi.fn()}));
vi.mock('@/lib/inventory/stock',()=>({loadActionList:mocks.look,searchInventoryItems:mocks.search,loadPurchaseCategories:async()=>({})}));
vi.mock('@/features/customer-requests/data/customerRequestsRepository',()=>({getCustomerRequestsCommandSummary:mocks.requests}));
vi.mock('@/lib/customerServiceTasks/heldInvoices',()=>({loadHeldInvoices:mocks.held,heldDeduction:()=>50}));
vi.mock('@/lib/payroll/payrollStatementService',()=>({getEmployeePayrollStatementV1:mocks.statement}));
vi.mock('@/lib/staff/staffIdentityResolver',()=>({normalizeStaffName:(s:string)=>s,resolveStaffDirectoryName:(_:string,list:unknown[])=>({status:'resolved',staff:list[0]})}));
vi.mock('@/lib/salesAnalyticsSummaryService',()=>({loadSalesAnalyticsSummary:mocks.sales}));
vi.mock('@/lib/inventory/liberation',()=>({}));
vi.mock('@/lib/campaignStories',()=>({}));
vi.mock('@/lib/attendance/attendanceOperationsService',()=>({getAttendanceDailyCommand:mocks.late}));
vi.mock('@/lib/supabase',()=>({supabase:{}}));
import {answerYoussefReadRequest} from '../../src/lib/youssefReadTools';
const scope={id:'review-fixture',role:'general_manager',check:()=>true,staff:[],signal:new AbortController().signal};
const prompt='يا يوسف اختارلي 10 أصناف كوزمو راكدة من شهرين ورصيدها علبتين أو أكتر في الشامي واعمل عليهم عرض خصم 30٪ وجهزلي التصميمات والكابشن';
const q:Choice={branch:'فرع الشامي',term:'',limit:10,minimum:2,hidePrice:false,cosmetics:true,post:false,days:60};
const today=cairoToday();
describe('standalone management readers with synthetic sources',()=>{
 it('parses the whole candidate request without losing scope or discount',()=>{
   const steps=planAssistant(prompt);
   expect(steps).toHaveLength(1);expect(steps[0]).toMatchObject({kind:'design',choice:{branch:q.branch,days:60,cosmetics:true,limit:10,minimum:2,discount:30}});
 });
 it('denies missing permission, wrong role or cancelled request before reading',async()=>{
   for(const s of [{...scope,check:()=>false},{...scope,role:'assistant'},{...scope,signal:AbortSignal.abort()}]){
     await expect(operations('requests',q,'',s)).rejects.toThrow();
   }
   expect(mocks.requests).not.toHaveBeenCalled();
 });
 it('never reports zero when the command summary is incomplete',async()=>{
   mocks.requests.mockResolvedValueOnce({});
   await expect(operations('requests',q,'',scope)).rejects.toThrow();
 });
 it('keeps only eligible branch, stock and date with a cautious category label',async()=>{
   const row={branch:q.branch,name:'Cosmetic shampoo',code:'86123',idle_days:60,qty:2};
   mocks.look.mockResolvedValueOnce({day:today,sales_since:'2020-01-01',rows:[row,{...row,qty:1},{...row,idle_days:59},{...row,branch:'فرع شكري'},{...row,nearest_expiry:'2020-02-01'},{...row,name:'tablets'}]});
   mocks.search.mockResolvedValueOnce({day:today,rows:[{...row,shami:2,price:99,stock_shami:{low:50,high:70,expiry:null}}]});
   const a=await idleReport(q,true);expect(a.products[0].price).toBeNull();expect(mocks.search).toHaveBeenCalledTimes(1);expect(a.products).toHaveLength(1);expect(a.products[0].code).toBe(row.code);
 });
 it('declines promotions on missing history',async()=>{
   mocks.look.mockResolvedValueOnce({day:today,sales_since:today,rows:[]});
   expect((await idleReport(q,true)).products).toBeUndefined();
 });
 it('filters held invoices; does not expose the customer or mark anything',async()=>{
   const row={state:'open',branch:q.branch,number:'X1',note:' ',hours:24,customer:'private',net:12,at:today};
   mocks.held.mockResolvedValueOnce({can_decide:false,rows:[row,{...row,note:'انتظار'},{...row,hours:23.9},{...row,state:'saved'}]});
   const a=await operations('held',q,'',scope);expect(a.table.rows).toHaveLength(1);expect(JSON.stringify(a)).not.toContain('private');
 });
 it('does not read payroll without the unique employee',async()=>{
   expect((await operations('overtime',q,'أوفر تايم',scope)).text).toContain('الاسم الكامل');
   expect(mocks.statement).not.toHaveBeenCalled();
 });
 it('uses the command status, not minutes inside grace or incomplete punches',async()=>{
   const row={work_date:today,branch:q.branch,attendance_status:'late',late_minutes:22,staff_name:'fixture'};
   mocks.late.mockResolvedValueOnce([row,{...row,attendance_status:'very_late',late_minutes:49},
     {...row,work_date:'2020-01-01'},{...row,attendance_status:'on_time',late_minutes:11},
     {...row,attendance_status:'missing_checkout'},{...row,attendance_status:'sync_pending_checkout'},
     {...row,branch:'فرع شكري'}]);
   const a=await answerYoussefReadRequest({branch:q.branch,topic:'attendance',period:{startDate:today,endDate:today},comparison:null},'','مين اتأخر');
   expect(a.table.rows.map(r=>r[2])).toEqual([22,49]);
 });
 it('never presents an unclassified day as zero late records',async()=>{
   mocks.late.mockResolvedValueOnce([{work_date:today,branch:q.branch,late_minutes:3}]);
   await expect(answerYoussefReadRequest({branch:q.branch,topic:'attendance',period:{startDate:today,endDate:today},comparison:null},'','مين اتأخر')).rejects.toThrow();
 });
 it('fails closed on a sales outage',async()=>{
   mocks.sales.mockResolvedValueOnce({errorsBySection:{sales:true}});
   await expect(answerYoussefReadRequest({branch:q.branch,topic:'sales',period:{startDate:today,endDate:today},comparison:null})).rejects.toThrow();
 });
});
