#!/usr/bin/env node
// Offline comparison only; no database connection, data repair or approval.
import { readFileSync, statSync } from 'node:fs';
import { reconcileEvidence } from '../lib/financial-reconciliation/evidence.mjs';
function read(path) {
  if(statSync(path).size>4*1024*1024) throw new Error('Input too large');
  return JSON.parse(readFileSync(path,'utf8'));
}
try {
  const args=process.argv.slice(2);
  if (!(args.length===2 || (args.length===3 && args[0]==='--details'))) throw new Error('Invalid arguments');
  const details=args[0]==='--details'; const files=details?args.slice(1):args;
  console.log(JSON.stringify(reconcileEvidence(read(files[0]),read(files[1]),{includeFindings:details}),null,2));
  process.exitCode=1; // Comparison alone cannot approve a financial release.
} catch {
  console.error('Evidence comparison failed: input must be valid, unambiguous and within size limits.');
  process.exitCode=2;
}
