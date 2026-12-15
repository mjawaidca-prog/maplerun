/**
 * Prior-year / opening YTD balances entry (Dec 15, 2026).
 * Amounts paid before Nexvar Pay for a tax year; merged into T4 slips
 * and T4 Summary line 80. Edits keep an audit history server-side.
 */
import Link from "next/link";
import { requireCompany } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { saveOpeningBalance } from "@/lib/actions/opening-balances";

const FIELDS: [string, string][] = [
  ["grossPay", "Gross pay (Box 14)"],
  ["cpp", "CPP employee (Box 16)"],
  ["cpp2", "CPP2 employee (Box 16A)"],
  ["ei", "EI employee (Box 18)"],
  ["incomeTax", "Income tax withheld (Box 22)"],
  ["pensionableEarnings", "Pensionable earnings (Box 26)"],
  ["insurableEarnings", "Insurable earnings (Box 24)"],
  ["employerCpp", "Employer CPP"],
  ["employerCpp2", "Employer CPP2"],
  ["employerEi", "Employer EI"],
];

export default async function OpeningBalancesPage({
  searchParams,
}: {
  searchParams: Promise<{ year?: string; saved?: string }>;
}) {
  const { companyId } = await requireCompany();
  const params = await searchParams;
  const requested = Number(params.year);
  const year = Number.isInteger(requested) && requested >= 2000
    ? requested : new Date().getFullYear() - 1;

  const employees = await prisma.employee.findMany({
    where: { companyId },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    include: { openingBalances: { where: { year } } },
  });

  return (
    <div className="space-y-6 max-w-3xl">
      <div className="text-[13px] text-[#A8A29E]">
        <Link href={`/reports/t4?year=${year}`} className="text-[#A8A29E] no-underline">T4 slips</Link>
        {" › "}Opening balances
      </div>
      <div>
        <h1 className="text-[28px] font-extrabold tracking-[-0.02em]">
          Prior-year opening balances · {year}
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          Enter amounts paid in {year} before Nexvar Pay (previous system or
          retroactive payroll). They merge into {year} T4 slips and the T4
          Summary. Employees must exist first — add them under Employees.
        </p>
        <div className="flex gap-2 mt-3">
          {[year - 1, year, year + 1].map((y) => (
            <Link key={y} href={`/reports/t4/opening-balances?year=${y}`}
              className={`text-[13px] font-semibold px-3.5 py-1.5 rounded-full no-underline border ${y === year ? "bg-[#1C1917] text-white border-[#1C1917]" : "bg-white text-[#78716C] border-[#E7E5E4]"}`}>
              {y}
            </Link>
          ))}
        </div>
        {params.saved && (
          <p className="mt-3 text-sm font-semibold text-green-700">Opening balance saved.</p>
        )}
      </div>

      {employees.length === 0 ? (
        <div className="bg-white border border-[#E7E5E4] rounded-[14px] p-10 text-center">
          <p className="font-bold">No employees yet</p>
          <p className="text-[13px] text-muted-foreground mt-1">
            <Link href="/employees/new" className="text-[#B3261E] font-semibold">Add an employee</Link>
            {" "}first, then enter their {year} opening balance here.
          </p>
        </div>
      ) : employees.map((emp) => {
        const ob = emp.openingBalances[0];
        return (
          <form key={emp.id} action={saveOpeningBalance}
            className="bg-white border border-[#E7E5E4] rounded-[14px] p-5 space-y-4">
            <input type="hidden" name="employeeId" value={emp.id} />
            <input type="hidden" name="year" value={year} />
            <p className="text-[15px] font-bold">{emp.firstName} {emp.lastName}
              {ob && <span className="ml-2 text-xs font-semibold text-green-700">saved — edit and re-save to update</span>}
            </p>
            <div className="grid grid-cols-2 gap-3">
              {FIELDS.map(([name, label]) => (
                <label key={name} className="text-xs font-semibold">
                  {label}
                  <input name={name} type="number" min="0" step="0.01"
                    defaultValue={ob ? String(ob[name as keyof typeof ob] ?? "") : ""}
                    className="block w-full border border-[#D6D3D1] rounded-lg px-3 py-2 text-sm mt-1" />
                </label>
              ))}
            </div>
            <div className="flex gap-6">
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="eiExempt" value="true" defaultChecked={ob?.eiExempt ?? false} />
                EI exempt (Box 28, Box 24 = $0)
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="cppExempt" value="true" defaultChecked={ob?.cppExempt ?? false} />
                CPP exempt (Box 28, Box 26 = $0)
              </label>
            </div>
            <label className="block text-xs font-semibold">
              Note (source of figures)
              <input name="note" defaultValue={ob?.note ?? ""}
                className="block w-full border border-[#D6D3D1] rounded-lg px-3 py-2 text-sm mt-1" />
            </label>
            <button className="rounded-lg bg-[#B3261E] text-white text-sm font-semibold px-4 py-2">
              Save {year} opening balance
            </button>
          </form>
        );
      })}
    </div>
  );
}
