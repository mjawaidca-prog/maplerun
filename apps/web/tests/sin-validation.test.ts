/**
 * SIN Luhn validation + T4 XML trimming / filing-window (Dec 18, 2026
 * Spartans test gaps). Valid example 046454286 is a published test SIN.
 */
import { describe, it, expect } from "vitest";
import { isValidSin, assertValidSin, normalizeSin } from "../src/lib/sin";
import { computeT4Slip, computeT4Summary } from "../src/lib/filings/t4-boxes";
import {
  buildT4Xml,
  t4XmlFilingWindowWarning,
  CRA_T4_XML_SCHEMA,
} from "../src/lib/filings/t4-xml";

describe("SIN validation", () => {
  it("accepts a Luhn-valid SIN, with spaces or hyphens", () => {
    expect(isValidSin("046454286")).toBe(true);
    expect(isValidSin("046 454 286")).toBe(true);
    expect(assertValidSin("046-454-286")).toBe("046454286");
    expect(normalizeSin("046 454 286")).toBe("046454286");
  });
  it("rejects check-digit failures, wrong length, and all-zero", () => {
    expect(isValidSin("123456789")).toBe(false);
    expect(isValidSin("046454287")).toBe(false);
    expect(isValidSin("12345")).toBe(false);
    expect(isValidSin("000000000")).toBe(false);
    expect(isValidSin(null)).toBe(false);
    expect(() => assertValidSin("123456789")).toThrow(/check-digit/);
    expect(() => assertValidSin("123")).toThrow(/9 digits/);
  });
  it("error never contains the SIN digits", () => {
    try {
      assertValidSin("123456789");
      expect.unreachable();
    } catch (e) {
      expect((e as Error).message).not.toContain("123456789");
    }
  });
});

describe("T4 XML whitespace trimming", () => {
  it("trims surname/given/address/city/postal in emitted XML", () => {
    const slip = computeT4Slip({
      surname: " Khurram",
      givenName: "Sobia ",
      sin: "046454286",
      addressLine1: "  89 Saddlefield Crescent NE ",
      city: " Calgary ",
      provinceOfResidence: " AB ",
      postalCode: " T3J 4Z7 ",
      provinceOfEmployment: "AB",
      employmentIncome: 30000,
      cpp: 1576.75,
      ei: 0,
      federalTax: 1200,
      provincialTax: 857.39,
      eiInsurableEarnings: 0,
      cppPensionableEarnings: 30000,
      employerCpp: 1576.75,
      employerEi: 0,
    });
    const xml = buildT4Xml({
      transmitter: {
        accountNumber15: "123456789RP0001",
        submissionRefId: "AbCdEfGh",
        language: "E",
        name1: " Spartans Design Inc ",
        countryCode: "CAN",
        contact: { name: " Jane Doe ", areaCode: "403", phone: "555-1234", email: " jane@example.com " },
      },
      employer: {
        bn15: "123456789RP0001",
        name1: " Spartans Design Inc ",
        contact: { name: "Jane Doe", areaCode: "403", phone: "5551234" },
      },
      taxYear: 2025,
      slips: [slip],
      summary: computeT4Summary([slip]),
    });
    expect(xml).toContain("<snm>Khurram</snm>");
    expect(xml).toContain("<gvn_nm>Sobia</gvn_nm>");
    expect(xml).toContain("<addr_l1_txt>89 Saddlefield Crescent NE</addr_l1_txt>");
    expect(xml).toContain("<cty_nm>Calgary</cty_nm>");
    expect(xml).toContain("<pstl_cd>T3J 4Z7</pstl_cd>");
    expect(xml).not.toContain("> ");
    expect(xml).not.toContain(" </");
  });
});

describe("CRA schema filing window", () => {
  it("serializer targets xmlschm1-27-1", () => {
    expect(CRA_T4_XML_SCHEMA).toBe("xmlschm1-27-1");
  });
  it("warns before Jan 11 2027, silent after", () => {
    expect(t4XmlFilingWindowWarning(new Date("2026-12-18T12:00:00Z"))).toMatch(/Jan 11, 2027/);
    expect(t4XmlFilingWindowWarning(new Date("2026-12-28T12:00:00Z"))).toMatch(/closed until Jan 11/);
    expect(t4XmlFilingWindowWarning(new Date("2027-01-11T12:00:00Z"))).toBeNull();
    expect(t4XmlFilingWindowWarning(new Date("2027-02-01T12:00:00Z"))).toBeNull();
  });
});
