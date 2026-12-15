import { describe, expect, it } from "vitest";
import { normalizeBusinessNumber } from "@/lib/company-bn";

describe("normalizeBusinessNumber", () => {
  it("accepts a 9-digit BN", () => {
    expect(normalizeBusinessNumber("744177486")).toBe("744177486");
  });

  it("accepts and normalizes a full RP payroll account", () => {
    expect(normalizeBusinessNumber("744177486 rp-0001")).toBe("744177486RP0001");
  });

  it("treats blank as clear", () => {
    expect(normalizeBusinessNumber("  ")).toBeNull();
    expect(normalizeBusinessNumber(null)).toBeNull();
  });

  it("rejects malformed numbers", () => {
    expect(normalizeBusinessNumber("74417748")).toBeUndefined();
    expect(normalizeBusinessNumber("744177486RP001")).toBeUndefined();
    expect(normalizeBusinessNumber("not-a-bn")).toBeUndefined();
  });
});
