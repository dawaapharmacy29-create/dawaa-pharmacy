import { describe, expect, it } from 'vitest';
import { reconcileCount, proposedLossCents, type CountEvidence } from '../reconcileBConnectCount';

const example: CountEvidence = {
  branch:'shokry',productCode:'FLAGYL-EXAMPLE',unit:'علبة',complete:true,sameTimeBasis:true,unitsVerified:true,
  expected:[{expiryMonth:'2028-10',qty:3},{expiryMonth:'2029-12',qty:1},{expiryMonth:'2027-05',qty:1}],
  actual:[{expiryMonth:'2029-12',qty:5}],
};
describe('B-Connect SKU reconciliation',()=>{
  it('never charges expiry redistribution',()=>{
    expect(reconcileCount(example)).toMatchObject({status:'expiry_only',expectedQty:5,actualQty:5,shortageQty:0,surplusQty:0});
    expect(proposedLossCents(0,null)).toBe(0);
  });
  it('counts only the actual missing unit',()=>{
    expect(reconcileCount({...example,actual:[{expiryMonth:'2029-12',qty:4}]})).toMatchObject({status:'shortage_candidate',shortageQty:1});
    expect(proposedLossCents(1,50)).toBe(5000);
  });
  it('does not treat extra units as a shortage',()=>{
    expect(reconcileCount({...example,actual:[{expiryMonth:'2029-12',qty:6}]})).toMatchObject({status:'surplus',shortageQty:0,surplusQty:1});
  });
  it('requires explicit zero and complete evidence',()=>{
    expect(reconcileCount({...example,actual:[]})).toMatchObject({status:'needs_evidence',shortageQty:null});
    expect(reconcileCount({...example,actual:[{expiryMonth:null,qty:0}]})).toMatchObject({shortageQty:5});
    expect(reconcileCount({...example,complete:false})).toMatchObject({status:'needs_evidence',shortageQty:null});
  });
  it('blocks stale or incompatible stock evidence',()=>{
    expect(reconcileCount({...example,sameTimeBasis:false})).toMatchObject({shortageQty:null});
    expect(reconcileCount({...example,unitsVerified:false})).toMatchObject({shortageQty:null});
  });
  it('aggregates repeated expiry rows and fractional quantities',()=>{
    expect(reconcileCount({...example,expected:[{expiryMonth:'2029-12',qty:0.1},{expiryMonth:'2029-12',qty:0.2}],actual:[{expiryMonth:'2029-12',qty:0.3}]})).toMatchObject({status:'matched',shortageQty:0});
  });
  it('does not invent a money value or turn unknown expiry into financial loss',()=>{
    expect(proposedLossCents(1,null)).toBeNull();
    expect(reconcileCount({...example,actual:[{expiryMonth:null,qty:5}]})).toMatchObject({status:'expiry_unverified',shortageQty:0});
  });
});
