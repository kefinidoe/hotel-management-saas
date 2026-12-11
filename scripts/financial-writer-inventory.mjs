#!/usr/bin/env node
// Offline source-navigation aid, NOT a security scanner or completeness proof.
// It never connects to a database or reports source text/arguments.
import ts from "typescript";
import { readdir, readFile } from "node:fs/promises";
import { relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";

const models = new Set(["auditlog", "folio", "folioitem", "folioadjustment", "foliofinancialmode", "foliocorrectioncapacity", "payment", "reservation", "order", "orderitem", "expense", "subscription", "subscriptioninvoice", "inventoryitem", "stockmovement", "reservationpricesnapshot", "reservationpricechange"]);
const writes = new Set(["create", "createMany", "createManyAndReturn", "update", "updateMany", "updateManyAndReturn", "upsert", "delete", "deleteMany"]);
const raw = new Set(["$executeRaw", "$executeRawUnsafe", "$queryRaw", "$queryRawUnsafe"]);

function name(node) {
  if (ts.isPropertyAccessExpression(node)) return node.name.text;
  if (ts.isElementAccessExpression(node) && node.argumentExpression && ts.isStringLiteralLike(node.argumentExpression)) return node.argumentExpression.text;
  return null;
}
function receiver(node) {
  return ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node) ? node.expression : null;
}
export function inspectSource(filename, content) {
  const source = ts.createSourceFile(filename, content, ts.ScriptTarget.Latest, true, filename.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  if (source.parseDiagnostics.length) throw new Error("Source could not be parsed completely");
  const findings = [];
  function visit(node) {
    const callee = ts.isCallExpression(node) ? node.expression : ts.isTaggedTemplateExpression(node) ? node.tag : null;
    if (callee) {
      const method = name(callee);
      const parent = receiver(callee);
      const model = parent && name(parent);
      let kind = null;
      if (method && writes.has(method) && model && models.has(model.toLowerCase())) kind = "selected-model-write";
      else if (method && raw.has(method)) kind = "raw-sql-review";
      else if (ts.isIdentifier(callee) && callee.text === "recordAudit") kind = "audit-helper-call";
      // Dynamic property writes can bypass name-based model matching.
      else if (method && writes.has(method) && parent && ts.isElementAccessExpression(parent) && !name(parent)) kind = "dynamic-model-write-review";
      if (kind) {
        const { line, character } = source.getLineAndCharacterOfPosition(node.getStart(source));
        findings.push({ path: filename, line: line + 1, column: character + 1, kind, operation: kind === "audit-helper-call" ? "recordAudit" : method, ...(kind === "selected-model-write" ? { model } : {}) });
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return findings;
}
async function walk(root, dir, files) {
  for (const item of (await readdir(dir, { withFileTypes: true })).sort((a,b) => a.name.localeCompare(b.name))) {
    if (item.isSymbolicLink()) continue;
    const path = resolve(dir, item.name);
    if (item.isDirectory()) await walk(root, path, files);
    else if (item.isFile() && /\.(?:[cm]?[jt]s|[jt]sx)$/.test(item.name) && !item.name.endsWith(".d.ts")) files.push(path);
  }
}
export async function inventory(root = process.cwd()) {
  const files = [];
  // Explicit roots; tests, SQL migrations, external projects and dependency code are not included.
  for (const dir of ["app", "lib", "scripts", "prisma"]) await walk(root, resolve(root, dir), files);
  const findings = [];
  for (const file of files) findings.push(...inspectSource(relative(root, file).split(sep).join("/"), await readFile(file, "utf8")));
  return { verdict: "REVIEW_REQUIRED", scope: ["app", "lib", "scripts", "prisma"], filesScanned: files.length, findings, limitations: ["Syntactic matches only; aliases, wrappers, nested writes, dynamic SQL, external writers, SQL migrations, views and triggers can be missed.", "Raw SQL matches include reads and do not establish write access. Model matches can be false positives.", "No finding proves authentication, authorization, runtime execution, audit coverage or release readiness."] };
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  if (process.argv.length !== 2) { console.error("Usage: node scripts/financial-writer-inventory.mjs"); process.exitCode = 2; }
  else inventory().then(report => console.log(JSON.stringify(report, null, 2))).catch(() => { console.error("Source inventory failed; no coverage conclusion is available."); process.exitCode = 2; });
}
