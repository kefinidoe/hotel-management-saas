/**
 * Compare externally supplied, already-denominated observations without ever
 * assigning a current hotel currency to history. This is a matching aid, not
 * a ledger, identity verification or a statement that the evidence is genuine.
 * Amounts are canonical integer minor units and all calculations use BigInt.
 */
const TYPES = new Set(['FOLIO_ITEM','PAYMENT','EXPENSE']);
const text = s => typeof s === 'string' && s.length >= 1 && s.length <= 200 && s.trim() === s && !/[\x00-\x1f\x7f]/.test(s);
const minor = s => typeof s === 'string' && /^(?:0|-[1-9]\d{0,29}|[1-9]\d{0,29})$/.test(s);
const baseKeys = ['amountMinor','currency','hotelId','kind','minorUnitScale','recordId'];
function validate(row,evidence) {
  if (!row || typeof row !== 'object' || Array.isArray(row)) return false;
  const keys = Object.keys(row).sort();
  const required = [...baseKeys,...(evidence ? ['evidenceId'] : [])].sort();
  return keys.length === required.length && keys.every((x,i)=>x===required[i]) &&
    [row.hotelId,row.recordId].every(text) && TYPES.has(row.kind) && Number.isInteger(row.minorUnitScale) && row.minorUnitScale >= 0 && row.minorUnitScale <= 6 && typeof row.currency==='string' && /^[A-Z]{3}$/.test(row.currency) && minor(row.amountMinor) && (!evidence || text(row.evidenceId));
}
const key = row => JSON.stringify([row.hotelId,row.kind,row.recordId]);
const evidenceKey = row => JSON.stringify([row.hotelId,row.evidenceId]);
export function reconcileEvidence(records, evidence, options = {}) {
  if (options === null || typeof options !== 'object' || Array.isArray(options) || Object.keys(options).some(k=>k!=='includeFindings') || (options.includeFindings !== undefined && typeof options.includeFindings !== 'boolean')) throw new Error('Invalid comparison options.');
  if (!Array.isArray(records) || !Array.isArray(evidence) || records.length>100000 || evidence.length>100000 ||
      !records.every(r=>validate(r,false)) || !evidence.every(r=>validate(r,true))) throw new Error('Invalid evidence input.');
  const recordMap=new Map(), evidenceMap=new Map(), seenEvidence=new Set();
  for (const r of records) { const k=key(r); if(recordMap.has(k)) throw new Error('Duplicate source record.'); recordMap.set(k,r); }
  for (const e of evidence) { const k=key(e), ek=evidenceKey(e); if(evidenceMap.has(k) || seenEvidence.has(ek)) throw new Error('Duplicate evidence or record mapping.'); evidenceMap.set(k,e); seenEvidence.add(ek); }
  let matched=0, missing=0, mismatched=0, unexpected=0;
  const buckets=new Map(), findings=[];
  const addFinding=(row, status, fields=[])=>{ if(options.includeFindings) findings.push({hotelId:row.hotelId,kind:row.kind,recordId:row.recordId,status,fields}); };
  for (const [k,r] of recordMap) {
    const e=evidenceMap.get(k);
    if (!e) { missing++; addFinding(r,'MISSING_EVIDENCE'); continue; }
    if (e.currency!==r.currency || e.minorUnitScale!==r.minorUnitScale || e.amountMinor!==r.amountMinor) { mismatched++; addFinding(r,'MISMATCH', ['currency','minorUnitScale','amountMinor'].filter(field=>r[field]!==e[field])); continue; }
    matched++;
    const bucketKey=JSON.stringify([r.hotelId,r.currency,r.minorUnitScale,r.kind]);
    const b=buckets.get(bucketKey) ?? {hotelId:r.hotelId,currency:r.currency,minorUnitScale:r.minorUnitScale,kind:r.kind,matchedCount:0,matchedAmountMinor:0n};
    b.matchedCount++; b.matchedAmountMinor+=BigInt(r.amountMinor); buckets.set(bucketKey,b);
  }
  for (const [k,e] of evidenceMap) if(!recordMap.has(k)) { unexpected++; addFinding(e,'UNEXPECTED_EVIDENCE'); }
  const groups=[...buckets.entries()].sort(([a],[b])=>a<b?-1:a>b?1:0).map(([,b])=>({...b,matchedAmountMinor:b.matchedAmountMinor.toString()}));
  return {verdict:'BLOCKED', comparison:records.length===0 && evidence.length===0 ? 'NO_RECORDS' : missing || mismatched || unexpected ? 'DIFFERENCES' : 'MATCHED_INPUTS', counts:{source:records.length,evidence:evidence.length,matched,missing,mismatched,unexpected}, groups,
    ...(options.includeFindings ? {findings:findings.sort((a,b)=>{const ka=JSON.stringify([a.hotelId,a.kind,a.recordId,a.status]),kb=JSON.stringify([b.hotelId,b.kind,b.recordId,b.status]); return ka<kb?-1:ka>kb?1:0;}).slice(0,1000),findingsTruncated:findings.length>1000} : {}),
    limitation:'Matching supplied rows does not verify their source, completeness, currency provenance, settlement, accounting treatment or closing balances.'};
}
