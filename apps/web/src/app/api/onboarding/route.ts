import { NextResponse } from "next/server";
import { getAuthUserId } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import {
  COMP_CODES_ENV,
  PARTNER_TRIAL_CODES_ENV,
  onboardingGrant,
} from "@/lib/plan-access";

export async function POST(request: Request) {
  const userId = await getAuthUserId();
  if (!userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: {
    name: string;
    slug: string;
    businessNumber?: string;
    compCode?: string;
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const { name, slug, businessNumber, compCode } = body;

  if (!name || !slug) {
    return NextResponse.json({ error: "Company name and slug are required" }, { status: 400 });
  }

  // Check slug uniqueness
  const existing = await prisma.company.findUnique({ where: { slug } });
  if (existing) {
    return NextResponse.json({ error: "This URL slug is already taken. Try another." }, { status: 409 });
  }

  // Partner code, two kinds (lib/plan-access.ts): a comp code grants
  // the free Accountant plan (partner firm); a partner trial code
  // extends a partner-introduced client's trial to 30 days with the
  // same 2-pay-run cap. Both are codes Muhammad issued and configured
  // in the environment. No string in the company name or slug grants
  // anything. A supplied-but-unrecognized code is refused outright so
  // a mistyped code finds out now instead of silently landing on the
  // standard trial.
  const grant = onboardingGrant(
    compCode,
    process.env[COMP_CODES_ENV],
    process.env[PARTNER_TRIAL_CODES_ENV],
  );
  if (compCode && !grant.comp && !grant.partnerTrial) {
    return NextResponse.json(
      { error: "That partner code was not recognized. Check it and try again, or continue without a code." },
      { status: 403 },
    );
  }

  // Trial clock from now: 14 days standard, 30 partner-introduced,
  // comp grant = no expiry.
  const trialEndsAt =
    grant.trialDays == null
      ? null
      : new Date(Date.now() + grant.trialDays * 24 * 60 * 60 * 1000);

  const company = await prisma.company.create({
    data: {
      name,
      slug,
      active: true,
      plan: grant.plan,
      maxFreePayRuns: grant.maxFreePayRuns,
      businessNumber: businessNumber ?? null,
      trialEndsAt,
      memberships: {
        create: {
          userId: userId,
          role: "OWNER",
        },
      },
    },
  });

  if (grant.comp) {
    console.log(`🎁 Comp Accountant plan granted at onboarding to company ${company.id}`);
  }
  if (grant.partnerTrial) {
    console.log(`🤝 Partner-introduced 30-day trial granted at onboarding to company ${company.id}`);
  }

  // Note: Pay groups are created separately by the user inside the app.
  // No default pay group is auto-created — province and frequency are set per pay group.

  // Set the active company cookie so the user lands on the new company's dashboard
  const response = NextResponse.json({ success: true, companyId: company.id, slug: company.slug });
  response.cookies.set("maplerun-active-company", company.id, {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    secure: true,
    maxAge: 60 * 60 * 24 * 365, // 1 year
  });

  return response;
}
