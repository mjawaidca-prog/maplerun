import { NextResponse } from "next/server";
import { renderToBuffer } from "@react-pdf/renderer";
import { getT4Report } from "@/lib/actions/t4";
import { requireCompany, requireRole } from "@/lib/session";
import { T4SummaryPdf, buildT4SummaryPdfData } from "@/lib/pdf/t4-summary";

/**
 * Standard-format T4 Summary PDF download. Mirrors the employee T4 PDF
 * route: OWNER/ADMIN only, server-generated (no browser header/URL),
 * no-store. Data is the same getT4Report object behind the on-screen
 * T4 Summary totals card and the T4 XML — see buildT4SummaryPdfData.
 * No SIN is printed (boxes 74/75 blank).
 */
export async function GET(req: Request) {
  const user = await requireCompany();
  requireRole(user, "OWNER", "ADMIN");
  const requested = Number(new URL(req.url).searchParams.get("year"));
  const year = Number.isInteger(requested) && requested >= 2000 ? requested : new Date().getFullYear();
  const report = await getT4Report(year);
  if (report.slips.length === 0) return new NextResponse("No T4 data", { status: 404 });
  const buffer = await renderToBuffer(
    <T4SummaryPdf data={buildT4SummaryPdfData(report, user.name ?? "")} />,
  );
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="T4-Summary-${year}.pdf"`,
      "Cache-Control": "no-store, private",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
