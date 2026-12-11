import { readFileSync } from "node:fs";

const [file, platform] = process.argv.slice(2);
if (!file || !["linux", "windows"].includes(platform)) throw new Error("Usage: ci-vitest-summary.mjs <json-report> <linux|windows>");
const report = JSON.parse(readFileSync(file, "utf8"));
if (!Array.isArray(report.testResults) || !Number.isInteger(report.numTotalTests)) throw new Error("Invalid Vitest report");
const tests = report.testResults.flatMap((suite) => suite.assertionResults.map((test) => ({ ...test, file: suite.name.replaceAll("\\", "/") })));
const skipped = tests.filter((test) => ["pending", "skipped", "todo"].includes(test.status));
const run = tests.filter((test) => !["pending", "skipped", "todo"].includes(test.status));
const failed = tests.filter((test) => test.status === "failed");
if (failed.length) {
  // GitHub caps annotations per step. A compact index exposes every failing
  // assertion even if individual error annotations exceed that limit.
  const index = failed.map((test) => `${test.file.split("/__tests__/").pop()}: ${test.fullName}`).join("\n");
  console.log(`::error::Failing tests:%0A${index.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A")}`);
}

console.log(`Tests run: ${run.length}; passed: ${report.numPassedTests}; failed: ${report.numFailedTests}; skipped/todo: ${skipped.length}; total: ${report.numTotalTests}`);
console.log(`::notice::${platform} tests: ${report.numPassedTests} passed, ${report.numFailedTests} failed, ${skipped.length} skipped/todo, ${report.numTotalTests} total`);
if (tests.length !== report.numTotalTests || skipped.length !== report.numPendingTests + report.numTodoTests) throw new Error("Incomplete or inconsistent Vitest report");
if (skipped.length) {
  console.log("Skipped tests (full names):");
  for (const test of skipped) console.log(`  ${test.file}: ${test.fullName} [${test.status}]`);
} else console.log("Skipped tests: none");
const required = [
  ["__tests__/subscriptions/manual-invoice-settlement-native.test.ts", 4],
  ["__tests__/security/auth-rate-limit.integration.test.ts", 14],
  ["__tests__/scripts/cleanup-disposable.integration.test.ts", 5],
  ["__tests__/scripts/migration-evidence-tools.test.ts", null],
  ["__tests__/scripts/archive-toc.test.ts", null],
];
console.log("Real-Postgres suites:");
for (const [name, expected] of required) {
  const cases = tests.filter((test) => test.file.endsWith(name));
  const passed = cases.filter((test) => test.status === "passed").length;
  if (!cases.length) throw new Error(`Required suite missing from report: ${name}`);
  console.log(`  ${name}: ${passed} passed, ${cases.length - passed} not passed`);
  if (platform === "linux" && expected !== null && (cases.length !== expected || passed !== expected)) throw new Error(`Real-Postgres suite did not run in full: ${name}`);
}
if (platform === "linux") {
  for (const title of [
    "restores an archive whose schema comment refers to an excluded schema",
    "restores when a retained function references an excluded schema",
    "names the SQL statement that broke the restore",
    "analyses a real archive and prints the report",
    "has no admin API route in the production app manifest",
  ]) {
    const matches = tests.filter((test) => test.title === title && test.status === "passed");
    if (matches.length !== 1) throw new Error(`Required real-server or manifest assertion did not pass: ${title}`);
    console.log(`  PASSED: ${title}`);
  }
}
if (platform === "windows") console.log("Windows: guarded rate-limit and cleanup suites require Linux /proc postmaster identity checks and a marked local cluster; skipped cases are listed above.");
if (platform === "linux") {
  // These opt-in suites hard-code separately provisioned, identity-checked local
  // PostgreSQL fixtures; CI's disposable clusters are not those fixtures. This
  // exact inventory is deliberately visible and fails on any new skip or todo.
  const optionalFixtures = new Map([
    ["__tests__/auth/password-native-prisma.test.ts", 3],
    ["__tests__/dashboard/financial-reads-native-prisma.test.ts", 7],
    ["__tests__/expenses/expense-review-journey-native.test.tsx", 4],
    ["__tests__/expenses/expense-review-native-prisma.test.ts", 17],
    ["__tests__/inventory/history-native-prisma.test.ts", 13],
    ["__tests__/inventory/stock-alerts-native-prisma.test.ts", 6],
    ["__tests__/inventory/stock-native-prisma.test.ts", 82],
    ["__tests__/pricing/pricing-numeric-native-prisma.test.ts", 22],
    ["__tests__/reports/report-snapshot-native-prisma.test.ts", 10],
    ["__tests__/reservations/checkout-recovery-journey-native.test.tsx", 5],
    ["__tests__/reservations/checkout-revision-native-prisma.test.ts", 40],
    ["__tests__/reservations/guest-archive-native-prisma.test.ts", 66],
    ["__tests__/rooms/maintenance-create-native-prisma.test.ts", 22],
    ["__tests__/rooms/room-lifecycle-native-postgres.test.ts", 2],
    ["__tests__/scripts/financial-settlement-capability-native.test.ts", 1],
    ["__tests__/scripts/financial-writer-authorization-native.test.ts", 1],
    ["__tests__/settings/settings-billing-native-prisma.test.ts", 4],
    ["__tests__/staff/invitation-races-native-prisma.test.ts", 51],
    ["__tests__/staff/staff-snapshot-native-prisma.test.ts", 8],
    ["__tests__/folios/checkout-migrated-concurrency-native.test.ts", 6],
    ["__tests__/folios/closed-adjustment-integrated-native.test.tsx", 7],
    ["__tests__/folios/closed-adjustment-journey-native.test.tsx", 6],
    ["__tests__/folios/closed-settlement-native-prisma.test.ts", 40],
    ["__tests__/folios/settlement-capability-route-native.test.ts", 6],
    ["__tests__/folios/settlement-migrated-route-native.test.ts", 9],
  ]);
  for (const test of skipped) {
    if (test.status === "todo" || ![...optionalFixtures.keys()].some((name) => test.file.endsWith(name)))
      throw new Error(`Unexpected skipped or todo test: ${test.file}: ${test.fullName}`);
  }
  for (const [name, count] of optionalFixtures) {
    const cases = tests.filter((test) => test.file.endsWith(name));
    if (cases.length !== count || cases.some((test) => !["pending", "skipped"].includes(test.status)))
      throw new Error(`Optional fixture inventory changed: ${name}; review and update CI policy`);
  }
  console.log("Optional fixture suites are NOT covered by this CI run; see skipped test list above.");
}
if (!report.success || report.numFailedTests) throw new Error("Vitest reported failures");
