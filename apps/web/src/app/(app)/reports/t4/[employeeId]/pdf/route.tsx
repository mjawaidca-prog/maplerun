import { NextResponse } from "next/server";
import { renderToBuffer } from "@react-pdf/renderer";
import { getT4Report } from "@/lib/actions/t4";
import { requireCompany, requireRole } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { decrypt } from "@/lib/encryption";
import { T4EmployeePdf } from "@/lib/pdf/t4-slip";
export async function GET(req:Request,{params}:{params:Promise<{employeeId:string}>}){
 const user=await requireCompany(); requireRole(user,"OWNER","ADMIN");
 const {employeeId}=await params; const year=Number(new URL(req.url).searchParams.get("year"))||new Date().getFullYear();
 const report=await getT4Report(year); const slip=report.slips.find(s=>s.employeeId===employeeId);
 const emp=await prisma.employee.findFirst({where:{id:employeeId,companyId:user.companyId},select:{sinEncrypted:true,lastName:true}});
 if(!slip||!emp)return new NextResponse("Not found",{status:404});
 const sin=decrypt(emp.sinEncrypted).replace(/(\d{3})(\d{3})(\d{3})/,"$1 $2 $3");
 const buffer=await renderToBuffer(<T4EmployeePdf data={{year,employerName:report.companyName,employeeFirstName:slip.employeeFirstName,employeeLastName:slip.employeeLastName,employeeAddress:slip.employeeAddress,sin,province:slip.province,box14:slip.box14,box16:slip.box16,box16A:slip.box16A,box18:slip.box18,box22:slip.box22,box24:slip.box24,box26:slip.box26,box28:slip.box28,box29:slip.box29,box45:slip.box45,box55:slip.box55,box56:slip.box56}}/>);
 return new NextResponse(new Uint8Array(buffer),{headers:{"Content-Type":"application/pdf","Content-Disposition":`attachment; filename="t4-${year}-${emp.lastName.toLowerCase()}-employee-copy.pdf"`,"Cache-Control":"no-store, private","X-Content-Type-Options":"nosniff"}});
}
