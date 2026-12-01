import { describe, expect, it } from "vitest";
import { assertBrowserTestTargets } from "@/scripts/browser-test-target.mjs";

describe("browser mutation harness target", () => {
  const local = "postgresql://postgres@127.0.0.1:55444/hotel_verify_fresh";
  it("accepts an explicitly named loopback test target", () => {
    expect(() => assertBrowserTestTargets("http://127.0.0.1:3100", local)).not.toThrow();
  });
  it.each([
    ["https://example.test", local],
    ["http://127.0.0.1:3100", "postgresql://user@db.example.test/hotel_verify_fresh"],
    ["http://127.0.0.1:3100", "postgresql://postgres@localhost/postgres"],
    ["http://127.0.0.1:3100", "postgresql://postgres@localhost/hotel_verify_fresh?host=remote.example"],
    ["http://127.0.0.1:3100", undefined],
  ])("refuses unsafe targets", (app, db) => {
    expect(() => assertBrowserTestTargets(app, db)).toThrow();
  });
});
