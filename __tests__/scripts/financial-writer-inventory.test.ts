import { describe, expect, it } from "vitest";
import { inspectSource } from "../../scripts/financial-writer-inventory.mjs";

describe("offline financial writer source inventory", () => {
  it("locates selected writes, audit helpers, raw SQL and computed models without emitting source", () => {
    const text = `
      await tx.payment.create({data:{reference:'sensitive-fixture'}});
      await tx['AuditLog']['createMany']({data:[]});
      await recordAudit({ userId:'fictional' });
      await tx.$executeRaw\`UPDATE example SET x = 1\`;
      await tx.$queryRawUnsafe('SELECT 1');
      await tx[model].update({});
      await tx.payment.findMany();
      // tx.folio.delete() is only a comment
    `;
    const findings = inspectSource("app/fixture.ts", text);
    expect(findings.map((x: {kind:string}) => x.kind)).toEqual([
      "selected-model-write", "selected-model-write", "audit-helper-call", "raw-sql-review", "raw-sql-review", "dynamic-model-write-review",
    ]);
    expect(findings[0]).toMatchObject({path:"app/fixture.ts",line:2,model:"payment",operation:"create"});
    expect(JSON.stringify(findings)).not.toContain("sensitive-fixture");
  });
  it("fails rather than silently skipping unparseable source", () => {
    expect(() => inspectSource("broken.ts", "const value = {")).toThrow("Source could not be parsed completely");
  });
  it("does not claim to resolve aliases or nested mutations", () => {
    const findings = inspectSource("lib/fixture.ts", "const payments = tx.payment; payments.create({ data: { folio: { update: {} } } });");
    expect(findings).toEqual([]);
  });
});
