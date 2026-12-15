/**
 * Company settings — Profile / Pay Groups / Payroll / Billing tabs.
 */
import { requireCompany } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { PLAN_META, type Plan } from "@/lib/plan";
import { getPlan } from "@/lib/stripe";
import { hasActiveSubscription } from "@/lib/trial";
import { reconcileCompanyBilling } from "@/lib/billing-reconcile";
import { BillingUpgradeCards, ManageBillingButton } from "@/components/upgrade-plan-button";
import { PlanSwitcher } from "@/components/plan-switcher";
import { PayGroupsManager } from "@/components/pay-groups-manager";
import { LedgerProIntegrations } from "@/components/ledgerpro-integrations";
import { TeamManager } from "@/components/team-manager";
import { canManageTeam, canRemoveMember, invitationState, planAllowsTeamInvites } from "@/lib/team-invite";
import { updateCompany, updatePayrollSettings } from "@/lib/actions/company";
import { normalizeMapping, type MappingMode } from "@/lib/ledgerpro-journal";
import Link from "next/link";

type SearchParams = Promise<{ tab?: string; plan?: string }>;

export default async function CompanySettingsPage({ searchParams }: { searchParams: SearchParams }) {
  const currentUser = await requireCompany();
  const { companyId } = currentUser;
  let company = await prisma.company.findUnique({ where: { id: companyId } });
  if (!company) return null;

  // Self-correction: a paying company whose webhook never landed
  // still looks "on trial" here. Ask Stripe directly and record the
  // live subscription (lib/billing-reconcile) before rendering.
  if (await reconcileCompanyBilling(company)) {
    company = (await prisma.company.findUnique({ where: { id: companyId } })) ?? company;
  }

  const { tab: rawTab, plan: preselectedPlan } = await searchParams;
  const activeTab = rawTab ?? "profile";
  const plan: Plan = (company.plan as Plan) ?? "growth";
  const meta = PLAN_META[plan];
  // Per-employee price from the billing config (src/lib/stripe.ts) — fixed
  // per plan, never a range.
  const planDef = getPlan(plan);
  const perEmployeeLabel = planDef
    ? `$${(planDef.employeePriceCents / 100).toFixed(2)}`
    : "—";
  // "Needs a (new) subscription" per src/lib/trial.ts: the company is on
  // its free trial (trialEndsAt set), OR it subscribed once but the
  // recorded subscription is no longer in good standing (canceled /
  // unpaid — resubscribe must be possible from here). Companies with an
  // active paid subscription and promo accounts (neither field set) get
  // the plain "Current plan" label.
  const onTrial =
    !hasActiveSubscription(company) &&
    (company.trialEndsAt != null || company.subscriptionStatus != null);
  // A recorded subscription id in paid standing can change plans in
  // place (prorated) via /api/billing/upgrade; everyone else subscribes
  // through checkout. Passed to the billing cards to pick the flow.
  const canUpgradeInPlace =
    company.stripeSubscriptionId != null && hasActiveSubscription(company);

  const tabs = [
    { key: "profile", label: "Profile" },
    { key: "paygroups", label: "Pay Groups" },
    { key: "payroll", label: "Payroll" },
    { key: "team", label: "Team" },
    { key: "integrations", label: "Integrations" },
    { key: "billing", label: "Billing" },
  ];

  // Fetch pay groups for the paygroups tab
  const payGroups = await prisma.payGroup.findMany({
    where: { companyId },
    orderBy: { createdAt: "asc" },
  });

  // LedgerPro connection for the integrations tab — the encrypted key is
  // never sent to the client; only a hasKey flag.
  const ledgerConnection = await prisma.ledgerProConnection.findUnique({ where: { companyId } });
  const ledgerConnectionView = ledgerConnection
    ? {
        baseUrl: ledgerConnection.baseUrl,
        mappingMode: (ledgerConnection.mappingMode === "MODE2" ? "MODE2" : "MODE1") as MappingMode,
        mapping: normalizeMapping(ledgerConnection.mapping),
        syncEnabled: ledgerConnection.syncEnabled,
        hasKey: ledgerConnection.apiKeyEncrypted.length > 0,
      }
    : null;

  // Team tab data: members + pending/expired invitations.
  const [memberships, invitations] = await Promise.all([
    prisma.membership.findMany({
      where: { companyId },
      include: { user: { select: { id: true, name: true, email: true } } },
      orderBy: { createdAt: "asc" },
    }),
    prisma.companyInvitation.findMany({
      where: { companyId, status: { in: ["PENDING", "EXPIRED"] } },
      orderBy: { createdAt: "desc" },
    }),
  ]);
  const teamMembers = memberships.map((m) => ({
    membershipId: m.id,
    name: m.user.name,
    email: m.user.email,
    role: m.role as string,
    isSelf: m.user.id === currentUser.id,
    canRemove:
      m.user.id !== currentUser.id && canRemoveMember(currentUser.role, m.role),
  }));
  const teamInvites = invitations
    .map((inv) => ({
      id: inv.id,
      email: inv.email,
      role: inv.role as string,
      state: invitationState(inv),
      expiresAt: inv.expiresAt.toISOString().slice(0, 10),
    }))
    .filter(
      (inv): inv is typeof inv & { state: "pending" | "expired" } =>
        inv.state === "pending" || inv.state === "expired",
    );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[28px] font-extrabold tracking-[-0.02em]">Company</h1>
        <p className="text-sm text-muted-foreground mt-1">{company.name}</p>
      </div>

      {/* Tab bar */}
      <div className="flex gap-6 border-b border-[#E7E5E4] mb-6">
        {tabs.map((t) => (
          <Link
            key={t.key}
            href={`/company?tab=${t.key}`}
            className={`text-sm font-semibold pb-3 border-b-2 -mb-[1px] no-underline ${
              activeTab === t.key
                ? "text-[#B3261E] border-[#B3261E]"
                : "text-[#A8A29E] border-transparent hover:text-[#1C1917]"
            }`}
          >
            {t.label}
          </Link>
        ))}
      </div>

      {/* ── Profile tab ── */}
      {activeTab === "profile" && (
        <div className="grid grid-cols-[1.1fr_1fr] gap-5 items-start">
          <div className="bg-white border border-[#E7E5E4] rounded-[14px] overflow-hidden shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
            <div className="px-[22px] py-[18px] border-b border-[#F0EFED]">
              <span className="text-base font-bold">Company profile</span>
            </div>
            <form action={updateCompany} className="p-[22px] space-y-4">
              <div>
                <label htmlFor="company-name" className="text-xs font-semibold text-[#78716C] block mb-1.5">Legal name</label>
                <input id="company-name" name="name" required defaultValue={company.name} className="w-full border border-[#D6D3D1] rounded-lg px-3 py-2.5 text-sm bg-white font-sans" />
              </div>
              <div>
                <label htmlFor="company-bn" className="text-xs font-semibold text-[#78716C] block mb-1.5">CRA payroll account (BN + RP)</label>
                <input id="company-bn" name="businessNumber" defaultValue={company.businessNumber ?? ""} placeholder="123456789RP0001" autoComplete="off" className="w-full border border-[#D6D3D1] rounded-lg px-3 py-2.5 text-sm bg-white font-sans" />
                <p className="text-xs text-[#A8A29E] mt-1.5">Full RP account required for T4 slips and CRA XML filing.</p>
              </div>
              <div><label htmlFor="company-dental" className="text-xs font-semibold text-[#78716C] block mb-1.5">T4 Box 45 dental benefits default</label><select id="company-dental" name="t4DentalBenefitsCode" defaultValue={company.t4DentalBenefitsCode ?? 1} className="w-full border border-[#D6D3D1] rounded-lg px-3 py-2.5 text-sm bg-white"><option value="1">1 — No access to dental care insurance/plan</option><option value="2">2 — Payee only</option><option value="3">3 — Payee, spouse and dependants</option><option value="4">4 — Payee and spouse</option><option value="5">5 — Payee and dependants</option></select><p className="text-xs text-[#A8A29E] mt-1.5">Employees can override this on their profile.</p></div>
              {[
                ["Workspace slug", company.slug],
                ["Status", company.active ? "Active" : "Inactive"],
                ["Created", company.createdAt.toISOString().slice(0, 10)],
              ].map(([k, v]) => (
                <div key={k}><label className="text-xs font-semibold text-[#78716C] block mb-1.5">{k}</label>
                  <input className="w-full border border-[#D6D3D1] rounded-lg px-3 py-2.5 text-sm bg-white font-sans" value={v as string} disabled />
                </div>
              ))}
              <button type="submit" className="rounded-[9px] border border-[#D6D3D1] bg-white px-4 py-2 text-[13px] font-semibold">Save</button>
            </form>
          </div>

          <div className="bg-white border border-[#E7E5E4] rounded-[14px] overflow-hidden shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
            <div className="px-[22px] py-[18px] border-b border-[#F0EFED]"><span className="text-base font-bold">Plan</span></div>
            <div className="p-[22px]">
              <PlanSwitcher currentPlan={plan} companyId={company.id} />
            </div>
          </div>
        </div>
      )}

      {/* ── Pay Groups tab ── */}
      {activeTab === "paygroups" && (
        <PayGroupsManager companyId={companyId} payGroups={payGroups} />
      )}

      {/* ── Payroll tab ── */}
      {activeTab === "payroll" && (
        <div className="space-y-5">
        {/* Pay-stub email opt-in (Wave 3 B5) */}
        <form action={updatePayrollSettings} className="bg-white border border-[#E7E5E4] rounded-[14px] overflow-hidden shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
          <div className="px-[22px] py-[18px] border-b border-[#F0EFED]">
            <span className="text-base font-bold">Pay stub delivery</span>
          </div>
          <div className="p-[22px] space-y-3">
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                name="stubEmailOnFinalize"
                defaultChecked={company.stubEmailOnFinalize ?? false}
                className="mt-0.5 rounded"
              />
              <span>
                <span className="text-sm font-semibold block">Email pay stubs when a pay run is finalized</span>
                <span className="text-[13px] text-muted-foreground leading-relaxed block mt-0.5">
                  Each employee with an email address on file gets a notice pointing to the employee
                  portal sign-in. Off by default — email failures never block finalizing a run.
                </span>
              </span>
            </label>
            <button type="submit" className="rounded-[9px] border border-[#D6D3D1] bg-white px-4 py-2 text-[13px] font-semibold">
              Save
            </button>
          </div>
        </form>
        <div className="bg-white border border-[#E7E5E4] rounded-[14px] overflow-hidden shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
          <div className="px-[22px] py-[18px] border-b border-[#F0EFED] flex justify-between items-center">
            <span className="text-base font-bold">Tax rates & limits</span>
            <span className="inline-flex items-center gap-1.5 text-xs font-bold bg-[#F0FDF4] border border-[#BBF7D0] text-[#15803D] rounded-full px-[11px] py-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-[#4ADE80]" />Active rates · 2026
            </span>
          </div>
          <div className="p-[22px]">
            <div className="border border-[#E7E5E4] rounded-[10px] overflow-hidden">
              {[
                ["CPP rate / max pensionable", "5.95% · $74,600"],
                ["CPP2 rate / ceiling", "4.00% · $85,000"],
                ["EI rate (employee)", "1.63% · $68,900"],
                ["EI employer multiple", "1.4×"],
                ["Federal basic personal amount", "$16,452"],
                ["ON basic personal amount", "$12,989"],
                ["QC QPP rate", "6.30%"],
                ["QC QPIP employee rate", "0.43%"],
              ].map(([k, v], i) => (
                <div key={k} className={`flex justify-between px-3.5 py-[11px] text-[13px] border-b border-[#F0EFED] last:border-b-0 ${i % 2 ? "bg-[#FAFAF9]" : ""}`}>
                  <span className="text-[#57534E]">{k}</span>
                  <span className="font-mono tabular-nums font-medium">{v}</span>
                </div>
              ))}
            </div>
            <p className="text-xs text-[#A8A29E] mt-3 leading-relaxed">
              Source: CRA T4127 (123rd ed., Jul 2026) + Revenu Québec TP-1015.3. Rates apply per pay date — past runs keep their original year&apos;s rates.
            </p>
          </div>
        </div>
        </div>
      )}

      {/* ── Team tab ── */}
      {activeTab === "team" && (
        <TeamManager
          companyName={company.name}
          members={teamMembers}
          invites={teamInvites}
          canManage={canManageTeam(currentUser.role)}
          planAllowsInvites={planAllowsTeamInvites(plan)}
        />
      )}

      {/* ── Integrations tab ── */}
      {activeTab === "integrations" && (
        <LedgerProIntegrations companyId={companyId} connection={ledgerConnectionView} />
      )}

      {/* ── Billing tab ── */}
      {activeTab === "billing" && (
        <div className="space-y-4 max-w-lg">
          <div className="bg-white border border-[#E7E5E4] rounded-[14px] p-[22px] shadow-[0_1px_3px_rgba(0,0,0,0.04)] space-y-4">
            <div>
              <span className="text-base font-bold block mb-1">Current plan</span>
              <div className="flex items-center gap-3 mt-3">
                <span className="w-3 h-3 rounded-full" style={{ background: meta.dot }} />
                <span className="text-lg font-bold">
                  {company.combo
                    ? `Books + Payroll Combo${company.comboPartner ? " (Partner)" : ""}`
                    : plan.charAt(0).toUpperCase() + plan.slice(1)}
                </span>
                <span className="text-sm text-[#78716C]">
                  {company.combo
                    ? `${company.comboPartner ? "$35" : "$45"}/mo, includes 2 employees, +$2/employee/month after that, before tax`
                    : `${meta.price}/mo base + ${perEmployeeLabel}/employee, before tax`}
                </span>
              </div>
            </div>
            <div className="border-t border-[#F0EFED] pt-4 space-y-3">
              <p className="text-[13px] text-muted-foreground leading-relaxed">
                Billing is handled through Stripe. Prices are in CAD, before tax. Choose monthly or annual billing, then select a plan to complete checkout.
              </p>
              {company.stripeCustomerId && <ManageBillingButton />}
            </div>
          </div>

          <BillingUpgradeCards
            currentPlan={plan}
            onTrial={onTrial}
            hasActiveSubscription={canUpgradeInPlace}
            combo={company.combo}
            comboPartner={company.comboPartner}
            preselectedPlan={preselectedPlan}
          />

          <div className="bg-white border border-[#E7E5E4] rounded-[14px] p-[22px] shadow-[0_1px_3px_rgba(0,0,0,0.04)] space-y-3">
            <span className="text-base font-bold block">Your data</span>
            <p className="text-[13px] text-muted-foreground leading-relaxed">
              Download your employee list and pay history as CSV files at any
              time — including after cancelling. SINs and bank details are
              never included in exports.
            </p>
            <div className="flex gap-2">
              <a
                href="/api/company/export?type=employees"
                className="inline-flex rounded-[9px] border border-[#D6D3D1] bg-white text-[#1C1917] hover:border-[#B3261E] text-xs font-semibold px-4 py-2 transition-colors"
              >
                Employees (CSV)
              </a>
              <a
                href="/api/company/export?type=pay-history"
                className="inline-flex rounded-[9px] border border-[#D6D3D1] bg-white text-[#1C1917] hover:border-[#B3261E] text-xs font-semibold px-4 py-2 transition-colors"
              >
                Pay history (CSV)
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
