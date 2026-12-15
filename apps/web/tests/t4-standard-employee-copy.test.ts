import { describe,it,expect } from "vitest";
import React from "react";
import { renderToBuffer } from "@react-pdf/renderer";
import { computeT4Slip,computeT4Summary } from "../src/lib/filings/t4-boxes";
import { buildT4Xml } from "../src/lib/filings/t4-xml";
import { t4FilingDeadline,formatT4Deadline } from "../src/lib/filings/t4-deadline";
import { T4EmployeePdf } from "../src/lib/pdf/t4-slip";
describe("standard T4 employee copy + same-data summary/XML",()=>{
 it("2025 deadline moves Sat Feb 28 2026 to Mon Mar 2 2026",()=>{expect(t4FilingDeadline(2025).toISOString().slice(0,10)).toBe("2026-03-02");expect(formatT4Deadline(2025)).toContain("Mar 2, 2026");});
 it("fictional slip defaults Box45=1, Box29 blank, summary/XML agree, PDF renders",async()=>{
  const slip=computeT4Slip({surname:"Fictional",givenName:"Ava",sin:"123456789",provinceOfEmployment:"AB",employmentIncome:40000,cpp:2171.75,ei:0,eiExempt:true,incomeTaxDeducted:4206.30,eiInsurableEarnings:0,cppPensionableEarnings:40000,employerCpp:2171.75});
  expect(slip.dentalBenefitsCode).toBe(1);expect(slip.employmentCode).toBeUndefined();
  const summary=computeT4Summary([slip]);expect(summary.totalEmploymentIncome).toBe(40000);
  const xml=buildT4Xml({transmitter:{accountNumber15:"123456789RP0001",language:"E",name1:"Fictional Co",countryCode:"CAN",contact:{name:"Payroll",areaCode:"403",phone:"555-1234",email:"payroll@example.com"}},employer:{bn15:"123456789RP0001",name1:"Fictional Co",contact:{name:"Payroll",areaCode:"403",phone:"555-1234"}},taxYear:2025,slips:[slip],summary});
  expect(xml).toContain("<empr_dntl_ben_rpt_cd>1</empr_dntl_ben_rpt_cd>");expect(xml).not.toContain("<empt_cd>");
  const pdf=await renderToBuffer(React.createElement(T4EmployeePdf,{data:{year:2025,employerName:"Fictional Co",employeeName:"Ava Fictional",employeeAddress:["Calgary AB"],sin:"123 456 789",province:"AB",box14:40000,box16:2171.75,box16A:0,box18:0,box22:4206.3,box24:0,box26:40000,box28:"EI",box45:1,box55:0,box56:0}}) as never);
  expect(pdf.subarray(0,4).toString()).toBe("%PDF");expect(pdf.length).toBeGreaterThan(1000);
 });
});
