import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { reconcileEvidence } from "@/lib/financial-reconciliation/evidence.mjs";
const source=(patch:Record<string,unknown>={})=>({hotelId:'hotel',kind:'PAYMENT',recordId:'payment',currency:'KES',minorUnitScale:2,amountMinor:'100',...patch});
const proof=(patch:Record<string,unknown>={})=>({...source(),evidenceId:'proof',...patch});
describe('financial evidence comparison',()=>{
  it('matches exact values without implying provenance or release approval',()=>{
    const result=reconcileEvidence([source()],[proof()]);
    expect(result).toMatchObject({verdict:'BLOCKED',comparison:'MATCHED_INPUTS',counts:{matched:1,missing:0,mismatched:0,unexpected:0},groups:[{hotelId:'hotel',currency:'KES',minorUnitScale:2,kind:'PAYMENT',matchedCount:1,matchedAmountMinor:'100'}]});
  });
  it('isolates hotel, kind and currency and uses exact integer arithmetic',()=>{
    const rows=[source({recordId:'a',amountMinor:'999999999999999999999999999999'}),source({recordId:'b',amountMinor:'1'}),source({recordId:'c',currency:'USD',amountMinor:'-10'}),source({recordId:'d',hotelId:'other',amountMinor:'20'})];
    const e=rows.map((r,i)=>({...r,evidenceId:`proof-${i}`}));
    const r=reconcileEvidence(rows,e); expect(r.groups.find((x:any)=>x.hotelId==='hotel'&&x.currency==='KES').matchedAmountMinor).toBe('1000000000000000000000000000000');
    expect(r.groups).toHaveLength(3);
  });
  it('reports missing, extra and denomination/amount disagreements, without mixing their totals',()=>{
    const r=reconcileEvidence([source(),source({recordId:'missing'}),source({recordId:'wrong',amountMinor:'1'})],[proof({currency:'USD'}),proof({recordId:'wrong',amountMinor:'2',evidenceId:'p2'}),proof({recordId:'extra',evidenceId:'p3'})]);
    expect(r).toMatchObject({comparison:'DIFFERENCES',counts:{matched:0,missing:1,mismatched:2,unexpected:1},groups:[]});
  });
  it('optionally produces bounded, deterministic, amount-free investigation findings',()=>{
    const records=[source({recordId:'missing'}),source({recordId:'wrong'})];
    const evidence=[proof({recordId:'wrong',currency:'USD',amountMinor:'101'}),proof({recordId:'extra',evidenceId:'proof-extra'})];
    const a=reconcileEvidence(records,evidence,{includeFindings:true});
    const b=reconcileEvidence([...records].reverse(),[...evidence].reverse(),{includeFindings:true});
    expect(a.findings).toEqual(b.findings);
    expect(a.findings).toEqual([
      {hotelId:'hotel',kind:'PAYMENT',recordId:'extra',status:'UNEXPECTED_EVIDENCE',fields:[]},
      {hotelId:'hotel',kind:'PAYMENT',recordId:'missing',status:'MISSING_EVIDENCE',fields:[]},
      {hotelId:'hotel',kind:'PAYMENT',recordId:'wrong',status:'MISMATCH',fields:['currency','amountMinor']},
    ]);
    const many=Array.from({length:1001},(_,i)=>source({recordId:`record-${i}`}));
    const limited=reconcileEvidence(many,[],{includeFindings:true});
    expect(limited.counts.missing).toBe(1001); expect(limited.findings).toHaveLength(1000); expect(limited.findingsTruncated).toBe(true);
    expect(reconcileEvidence(records,evidence)).not.toHaveProperty('findings');
    expect(()=>reconcileEvidence([],[],{includeFindings:'yes'})).toThrow();
  });
  it('rejects duplicates, ambiguous mappings and invalid amounts or currencies',()=>{
    expect(()=>reconcileEvidence([source(),source()],[proof()])).toThrow();
    expect(()=>reconcileEvidence([source()],[proof(),proof({recordId:'different'})])).toThrow();
    for(const bad of ['-0','01','1.00','+1',1,null,'1e3']) expect(()=>reconcileEvidence([source({amountMinor:bad})],[])).toThrow();
    expect(()=>reconcileEvidence([source({currency:'kes'})],[])).toThrow();
    expect(()=>reconcileEvidence([source({minorUnitScale:2.5})],[])).toThrow();
    expect(reconcileEvidence([source()],[proof({minorUnitScale:0})]).counts.mismatched).toBe(1);
    expect(()=>reconcileEvidence([source({extra:'unexpected'})],[])).toThrow();
  });
  it('runs offline and blocks release even when supplied records match',()=>{
    const dir=mkdtempSync(join(tmpdir(),'financial-evidence-'));
    try {
      const a=join(dir,'records.json'),b=join(dir,'proofs.json');
      writeFileSync(a,JSON.stringify([source()])); writeFileSync(b,JSON.stringify([proof()]));
      const good=spawnSync(process.execPath,['scripts/reconcile-financial-evidence.mjs',a,b],{encoding:'utf8'});
      expect(good.status).toBe(1); expect(JSON.parse(good.stdout)).toMatchObject({verdict:'BLOCKED',comparison:'MATCHED_INPUTS'});
      writeFileSync(b,JSON.stringify([proof({amountMinor:'101'})]));
      const detailed=spawnSync(process.execPath,['scripts/reconcile-financial-evidence.mjs','--details',a,b],{encoding:'utf8'});
      expect(detailed.status).toBe(1); expect(JSON.parse(detailed.stdout).findings[0]).toMatchObject({status:'MISMATCH',fields:['amountMinor']});
      writeFileSync(b,'{private-invalid-content');
      const bad=spawnSync(process.execPath,['scripts/reconcile-financial-evidence.mjs',a,b],{encoding:'utf8'});
      expect(bad.status).toBe(2); expect(bad.stderr).not.toContain('private-invalid-content');
    } finally { rmSync(dir,{recursive:true,force:true}); }
  });
  it('does not mistake two empty files for proof of reconciliation',()=>{
    expect(reconcileEvidence([],[])).toMatchObject({verdict:'BLOCKED',counts:{source:0,evidence:0},comparison:'NO_RECORDS'});
  });
});
