import { getT4Report } from "@/lib/actions/t4";
import { requireCompany } from "@/lib/session";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { notFound } from "next/navigation";
type Props={params:Promise<{employeeId:string}>;searchParams:Promise<{year?:string}>};
const money=(n?:number)=>n===undefined?"":n.toLocaleString("en-CA",{minimumFractionDigits:2,maximumFractionDigits:2});
function Amt({n,label,value}:{n:string;label:string;value?:string}){
 const [d,c]=value&&value.includes(".")?value.split("."):[value||"",""];
 return <div className="flex-1 pl-1 min-w-0"><p className="text-[8px] leading-[1.1] text-center whitespace-pre-line h-[18px]">{label}</p><div className="flex"><span className="w-[22px] shrink-0 border border-black text-[9px] text-center pt-[2px] h-[20px]">{n}</span><span className="flex-1 flex border border-black h-[20px] font-mono text-[11px]"><span className="flex-1 text-right pr-1 pt-[2px]">{d}</span><span className="w-[27%] border-l border-black text-center pt-[2px]">{c}</span></span></div></div>;
}
function Small({n,label,value}:{n:string;label:string;value?:string}){
 return <div className="px-1"><p className="text-[8px] leading-[1.1] text-center whitespace-pre-line">{label}</p><div className="flex justify-center"><span className="w-[22px] border border-black text-[9px] text-center pt-[2px] h-[20px]">{n}</span><span className="w-[38px] border border-black h-[20px] text-center font-mono text-[11px] pt-[2px]">{value||""}</span></div></div>;
}
export default async function T4SlipPage({params,searchParams}:Props){
 const {employeeId}=await params; const year=Number((await searchParams).year)||new Date().getFullYear();
 await requireCompany(); const report=await getT4Report(year);
 const slip=report.slips.find(s=>s.employeeId===employeeId); if(!slip) notFound();
 const ex=(k:string)=>slip.box28.toUpperCase().includes(k)?"X":"";
 const right:[string,string,string?][]=[
  ["14","Employment income\nRevenus d'emploi",money(slip.box14)],["22","Income tax deducted\nImpôt sur le revenu retenu",money(slip.box22)],
  ["16","Employee's CPP contributions—see over\nCotisations de l'employé au RPC—voir au verso",money(slip.box16)],["17","Employee's QPP contributions—see over\nCotisations de l'employé au RRQ—voir au verso",undefined],
  ["16A","Employee's second CPP contributions—see over\nDeuxièmes cotisations de l'employé au RPC—voir au verso",money(slip.box16A)],["17A","Employee's second QPP contributions—see over\nDeuxièmes cotisations de l'employé au RRQ—voir au verso",undefined],
  ["24","EI insurable earnings\nGains assurables d'AE",money(slip.box24)],["26","CPP/QPP pensionable earnings\nGains ouvrant droit à pension—RPC/RRQ",money(slip.box26)],
  ["18","Employee's EI premiums\nCotisations de l'employé à l'AE",money(slip.box18)],["44","Union dues\nCotisations syndicales",undefined],
  ["20","RPP contributions\nCotisations à un RPA",undefined],["46","Charitable donations\nDons de bienfaisance",undefined],
  ["52","Pension adjustment\nFacteur d'équivalence",undefined],["50","RPP or DPSP registration number\nN° d'agrément d'un RPA ou d'un RPDB",undefined],
  ["55","Employee's PPIP premiums—see over\nCotisations de l'employé au RPAP—voir au verso",slip.box55?money(slip.box55):undefined],["56","PPIP insurable earnings\nGains assurables du RPAP",slip.box56?money(slip.box56):undefined]];
 const Slip=()=>(
  <div className="flex bg-white text-black">
   <div className="w-[22px] shrink-0 flex items-center justify-center"><p className="font-bold text-[13px] whitespace-nowrap" style={{writingMode:"vertical-rl",transform:"rotate(180deg)"}}>Protected B when completed / Protégé B une fois rempli</p></div>
   <div className="flex-1 min-w-0">
    <div className="flex">
     <div className="border border-black p-1.5 h-[86px]" style={{width:318}}><p className="text-[8px]">Employer&apos;s name – Nom de l&apos;employeur</p><p className="text-[13px] mt-3">{report.companyName}</p></div>
     <div className="pl-1.5" style={{width:104}}><p className="text-[8.5px] leading-tight">Canada Revenue Agency<br/>Agence du revenu du Canada</p><p className="text-[9px] mt-1 leading-tight">Year<br/>Année</p><p className="border border-black h-[22px] text-center font-mono text-[13px] pt-[2px]">{year}</p></div>
     <div className="flex-1"><p className="text-[22px] font-bold text-center leading-none">T4</p><p className="text-[13px] font-bold text-center">Statement of Remuneration Paid</p><p className="text-[11px] font-bold text-center border-b-2 border-black pb-1">État de la rémunération payée</p></div>
    </div>
    <div className="flex">
     <div style={{width:318}} className="shrink-0">
      <div className="flex"><span className="w-[22px] border border-black text-[9px] text-center pt-[2px] h-[20px]">54</span><div className="flex-1 border border-black h-[40px] p-1"><p className="text-[7.5px]">Employer&apos;s account number / Numéro de compte de l&apos;employeur</p></div></div>
      <div className="flex mt-2">
       <div style={{width:198}}><p className="text-[8px] text-center leading-[1.1]">Social insurance number<br/>Numéro d&apos;assurance sociale</p><div className="flex"><span className="w-[22px] border border-black text-[9px] text-center pt-[2px] h-[20px]">12</span><span className="flex-1 border border-black h-[20px] font-mono text-[11px] text-center pt-[2px]">••• ••• •••</span></div></div>
       <div className="flex-1 pl-2 relative"><p className="text-[8px] font-bold text-center">Exempt – Exemption</p><span className="absolute left-1 top-[26px] text-[8px]">28</span><div className="flex justify-between pl-5">{[["CPP/QPP","RPC/RRQ",ex("CPP")],["EI","AE",ex("EI")],["PPIP","RPAP",ex("PPIP")]].map(([a,b,v])=><div key={a} className="text-center"><p className="text-[7px]">{a}</p><p className="w-[20px] h-[20px] border border-black text-[11px]">{v}</p><p className="text-[7px]">{b}</p></div>)}</div></div>
      </div>
      <div className="border border-black h-[158px] mt-2 p-1.5"><p className="text-[9px] font-bold">Employee&apos;s name and address – Nom et adresse de l&apos;employé</p><p className="text-[7px] mt-1">Last name (in capital letters) – Nom de famille (en lettres moulées)&nbsp;&nbsp; First name – Prénom&nbsp;&nbsp; Initial – Initiale</p><div className="flex items-center"><span>►</span><p className="flex-1 border border-black h-[22px] text-[12px] px-1 pt-[2px]">{slip.employeeName.toUpperCase()}</p></div>{slip.employeeAddress.map(l=><p key={l} className="text-[11px] ml-5 mt-1">{l}</p>)}</div>
     </div>
     <div style={{width:104}} className="shrink-0 pt-1 space-y-3">
      <Small n="45" label={"Employer-offered dental benefits\nPrestations dentaires offertes par l'employeur"} value={String(slip.box45)}/>
      <Small n="10" label={"Province of employment\nProvince d'emploi"} value={slip.province}/>
      <Small n="29" label={"Employment code\nCode d'emploi"} value={slip.box29?String(slip.box29):""}/>
     </div>
     <div className="flex-1 min-w-0">{Array.from({length:8},(_,i)=><div key={i} className="flex"><Amt n={right[2*i][0]} label={right[2*i][1]} value={right[2*i][2]}/><Amt n={right[2*i+1][0]} label={right[2*i+1][1]} value={right[2*i+1][2]}/></div>)}</div>
    </div>
    <div className="border border-black mt-2 p-1.5 h-[70px] flex"><div className="w-[84px] shrink-0"><p className="text-[8.5px]">Other information (see over)</p><p className="text-[8.5px] mt-3">Autres renseignements (voir au verso)</p></div>
     <div className="flex-1">{[0,1].map(r=><div key={r} className="flex mb-1.5">{[0,1,2].map(c=><div key={c} className="flex flex-1 pl-1"><div><p className="text-[8px] text-center">Box – Case</p><p className="w-[36px] h-[20px] border border-black"/></div><div className="flex-1 pl-1"><p className="text-[8px] text-center">Amount – Montant</p><p className="flex border border-black h-[20px]"><span className="flex-1"/><span className="w-[27%] border-l border-black"/></p></div></div>)}</div>)}</div></div>
    <p className="text-[8px] mt-0.5">T4 ({String(year).slice(2)})</p>
   </div>
  </div>);
 return <div className="space-y-4 max-w-[816px] print:max-w-full">
  <div className="flex items-center justify-between print:hidden"><Link href={`/reports/t4?year=${year}`} className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4"/>Back to T4 list</Link><a href={`/reports/t4/${employeeId}/pdf?year=${year}`} className="rounded-lg bg-[#B3261E] text-white text-sm font-semibold px-4 py-2 no-underline">Download employee PDF</a></div>
  <div className="bg-white p-4 print:p-0">{Slip()}<div className="border-t border-dashed border-black my-4"/>{Slip()}</div>
 </div>;
}
