/**
 * Individual T4 slip — official CRA T4 layout (Statement of Remuneration
 * Paid): numbered boxes in CRA order, employer/employee name + address,
 * Other Information area, clean print stylesheet. Data logic unchanged
 * (getT4Report); boxes with no tracked data print blank like the paper form.
 */

import { getT4Report } from "@/lib/actions/t4";
import { requireCompany } from "@/lib/session";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { notFound } from "next/navigation";
import { formatT4Deadline } from "@/lib/filings/t4-deadline";

type Props = { params: Promise<{ employeeId: string }>; searchParams: Promise<{ year?: string }> };

const money = (n: number) => n.toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function Box({ num, label, value, className = "" }: { num: string; label: string; value?: string; className?: string }) {
  return (
    <div className={`border border-black px-2 py-1.5 min-h-[52px] ${className}`}>
      <p className="text-[10px] leading-tight text-black">
        <span className="font-bold">{num}</span> {label}
      </p>
      <p className="text-right font-mono tabular-nums text-[15px] mt-1">{value ?? ""}</p>
    </div>
  );
}

export default async function T4SlipPage({ params, searchParams }: Props) {
  const { employeeId } = await params;
  const year = Number((await searchParams).year) || new Date().getFullYear();
  await requireCompany();
  const report = await getT4Report(year);
  const slip = report.slips.find((s) => s.employeeId === employeeId);
  if (!slip) notFound();

  return (
    <div className="space-y-6 max-w-[816px] print:max-w-full print:space-y-0 print:m-0">
      <div className="flex items-center justify-between print:hidden">
        <Link href={`/reports/t4?year=${year}`} className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" /> Back to T4 list
        </Link>
        <a href={`/reports/t4/${employeeId}/pdf?year=${year}`} className="rounded-lg bg-[#B3261E] text-white text-sm font-semibold px-4 py-2 no-underline">Download employee PDF</a>
      </div>

      <div className="bg-white text-black border border-black p-6 print:border-0 print:p-0">
        {/* Header — CRA form title block */}
        <div className="flex justify-between items-start border-b-2 border-black pb-3">
          <div>
            <p className="text-[22px] font-bold leading-none">T4</p>
            <p className="text-[15px] font-bold mt-1">Statement of Remuneration Paid</p>
            <p className="text-[11px]">État de la rémunération payée</p>
          </div>
          <div className="border border-black px-3 py-1.5 text-center">
            <p className="text-[10px] uppercase">Year / Année</p>
            <p className="text-[22px] font-bold font-mono tabular-nums leading-none">{year}</p>
          </div>
        </div>

        {/* Row: 10 / 12 / 14 */}
        <div className="grid grid-cols-12">
          <Box num="10" label="Province of employment" value={slip.province} className="col-span-3 border-t-0" />
          <Box num="12" label="Social insurance number" value="••• ••• •••" className="col-span-4 border-t-0 border-l-0" />
          <Box num="14" label="Employment income" value={money(slip.box14)} className="col-span-5 border-t-0 border-l-0" />
        </div>
        {/* Row: 16 / 16A / 17 / 17A */}
        <div className="grid grid-cols-12">
          <Box num="16" label="Employee's CPP contributions" value={money(slip.box16)} className="col-span-3 border-t-0" />
          <Box num="16A" label="Employee's second CPP contributions (CPP2)" value={money(slip.box16A)} className="col-span-3 border-t-0 border-l-0" />
          <Box num="17" label="Employee's QPP contributions" className="col-span-3 border-t-0 border-l-0" />
          <Box num="17A" label="Employee's second QPP contributions (QPP2)" className="col-span-3 border-t-0 border-l-0" />
        </div>
        {/* Row: 18 / 20 / 22 */}
        <div className="grid grid-cols-12">
          <Box num="18" label="Employee's EI premiums" value={money(slip.box18)} className="col-span-4 border-t-0" />
          <Box num="20" label="RPP contributions" className="col-span-4 border-t-0 border-l-0" />
          <Box num="22" label="Income tax deducted" value={money(slip.box22)} className="col-span-4 border-t-0 border-l-0" />
        </div>
        {/* Row: 24 / 26 / 28 */}
        <div className="grid grid-cols-12">
          <Box num="24" label="EI insurable earnings" value={money(slip.box24)} className="col-span-4 border-t-0" />
          <Box num="26" label="CPP/QPP pensionable earnings" value={money(slip.box26)} className="col-span-4 border-t-0 border-l-0" />
          <Box num="28" label="Exempt (CPP/QPP, EI, PPIP)" value={slip.box28 || ""} className="col-span-4 border-t-0 border-l-0" />
        </div>
        <div className="grid grid-cols-12"><Box num="45" label="Employer-offered dental benefits" value={String(slip.box45)} className="col-span-4 border-t-0" /><Box num="29" label="Employment code" value={slip.box29 ? String(slip.box29) : ""} className="col-span-4 border-t-0 border-l-0" /><Box num="54" label="Employer's account number (blank on employee copy)" value="" className="col-span-4 border-t-0 border-l-0" /></div>
        {/* Row: 44 / 46 / 50 / 52 */}
        <div className="grid grid-cols-12">
          <Box num="44" label="Union dues" className="col-span-3 border-t-0" />
          <Box num="46" label="Charitable donations" className="col-span-3 border-t-0 border-l-0" />
          <Box num="50" label="RPP or DPSP registration number" className="col-span-3 border-t-0 border-l-0" />
          <Box num="52" label="Pension adjustment" className="col-span-3 border-t-0 border-l-0" />
        </div>
        {/* Row: 54 / 55 / 56 */}
        <div className="grid grid-cols-12">
          <Box num="54" label="Employer's account number (blank on employee copy)" value="" className="col-span-6 border-t-0" />
          <Box num="55" label="Employee's PPIP premiums" value={slip.box55 ? money(slip.box55) : ""} className="col-span-3 border-t-0 border-l-0" />
          <Box num="56" label="PPIP insurable earnings" value={slip.box56 ? money(slip.box56) : ""} className="col-span-3 border-t-0 border-l-0" />
        </div>

        {/* Employer / employee */}
        <div className="grid grid-cols-2">
          <div className="border border-black border-t-0 px-2 py-1.5 min-h-[84px]">
            <p className="text-[10px]">Employer&apos;s name and address — Nom et adresse de l&apos;employeur</p>
            <p className="font-bold mt-1">{report.companyName}</p>
          </div>
          <div className="border border-black border-t-0 border-l-0 px-2 py-1.5 min-h-[84px]">
            <p className="text-[10px]">Employee&apos;s name and address — Nom et adresse de l&apos;employé</p>
            <p className="font-bold mt-1">{slip.employeeName}</p>
            {slip.employeeAddress.map((line) => (
              <p key={line} className="text-[13px]">{line}</p>
            ))}
          </div>
        </div>

        {/* Other information */}
        <div className="border border-black border-t-0 px-2 py-1.5 min-h-[72px]">
          <p className="text-[10px] font-bold">Other information — Autres renseignements</p>
          <div className="grid grid-cols-4 gap-x-6 mt-2 text-[12px] font-mono tabular-nums">
            <span></span><span></span><span></span><span></span>
          </div>
        </div>

        <p className="text-[10px] mt-3 flex justify-between">
          <span>Distribute to employees &amp; file with CRA by {formatT4Deadline(year)}.</span>
          <span>Generated by Nexvar Pay — verify against your CRA filing.</span>
        </p>
      </div>
    </div>
  );
}
