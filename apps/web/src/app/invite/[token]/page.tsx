/**
 * Team invitation accept page — /invite/<token>.
 *
 * Public route (see proxy.ts) so a signed-out invitee can land here,
 * but the token alone grants nothing: accepting requires an
 * authenticated session whose email matches the invited email
 * (enforced again in the acceptTeamInvite server action).
 */

import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { getAuthUser } from "@/lib/session";
import { hashInviteToken, invitationState, normalizeEmail } from "@/lib/team-invite";
import { acceptTeamInvite } from "@/lib/actions/team";
import { Logo } from "@/components/logo";
import { SignOutControl } from "@/components/sign-out-control";

type Params = Promise<{ token: string }>;

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex-1 flex flex-col items-center justify-center px-8 py-16 bg-gradient-to-b from-white to-[#FEF6F5]">
      <div className="w-full max-w-[440px] flex flex-col items-center gap-5">
        <Logo size={36} />
        <div className="w-full bg-white border border-[#E7E5E4] rounded-[14px] shadow-[0_1px_3px_rgba(0,0,0,0.04)] p-[26px] space-y-4">
          {children}
        </div>
        <p className="text-[11px] text-[#A8A29E]">
          Nexvar Pay by Nexvar Lab Inc. · Canadian payroll software
        </p>
      </div>
    </div>
  );
}

const primaryBtn =
  "block w-full text-center rounded-[9px] bg-[#0F172A] text-white px-4 py-2.5 text-sm font-semibold no-underline";
const secondaryBtn =
  "block w-full text-center rounded-[9px] border border-[#D6D3D1] bg-white px-4 py-2.5 text-sm font-semibold no-underline text-[#1C1917]";

export default async function InviteAcceptPage({ params }: { params: Params }) {
  const { token } = await params;
  const invite = await prisma.companyInvitation.findUnique({
    where: { tokenHash: hashInviteToken(token) },
    include: { company: { select: { name: true } } },
  });

  if (!invite) {
    return (
      <Shell>
        <h1 className="text-xl font-extrabold tracking-[-0.02em]">Invitation not found</h1>
        <p className="text-sm text-[#57534E] leading-relaxed">
          This invitation link is not valid. It may have been replaced by a newer link — ask
          the company to resend your invitation from Settings → Team.
        </p>
        <Link href="/sign-in" className={secondaryBtn}>
          Go to sign in
        </Link>
      </Shell>
    );
  }

  const state = invitationState(invite);
  if (state !== "pending") {
    const message =
      state === "accepted"
        ? "This invitation has already been accepted. Sign in to open the company."
        : state === "revoked"
          ? "This invitation was revoked by the company. Ask them to send a new one if you still need access."
          : "This invitation has expired. Ask the company to resend it from Settings → Team.";
    return (
      <Shell>
        <h1 className="text-xl font-extrabold tracking-[-0.02em]">
          {state === "accepted" ? "Already accepted" : "Invitation unavailable"}
        </h1>
        <p className="text-sm text-[#57534E] leading-relaxed">{message}</p>
        <Link href="/sign-in" className={secondaryBtn}>
          Go to sign in
        </Link>
      </Shell>
    );
  }

  const user = await getAuthUser();
  const returnTo = encodeURIComponent(`/invite/${token}`);

  if (!user) {
    return (
      <Shell>
        <h1 className="text-xl font-extrabold tracking-[-0.02em]">
          Join {invite.company.name}
        </h1>
        <p className="text-sm text-[#57534E] leading-relaxed">
          You&apos;ve been invited to join <strong>{invite.company.name}</strong> as an admin
          on Nexvar Pay. Sign in — or create your account — with{" "}
          <strong>{invite.email}</strong> to accept. The invitation only works for that email
          address.
        </p>
        <Link
          href={`/sign-in?callbackUrl=${returnTo}&redirect_url=${returnTo}`}
          className={primaryBtn}
        >
          Sign in to accept
        </Link>
        <Link
          href={`/signup?callbackUrl=${returnTo}&redirect_url=${returnTo}`}
          className={secondaryBtn}
        >
          Create an account
        </Link>
      </Shell>
    );
  }

  if (normalizeEmail(user.email) !== invite.email) {
    return (
      <Shell>
        <h1 className="text-xl font-extrabold tracking-[-0.02em]">Wrong email address</h1>
        <p className="text-sm text-[#57534E] leading-relaxed">
          This invitation to <strong>{invite.company.name}</strong> was sent to{" "}
          <strong>{invite.email}</strong>, but you are signed in as{" "}
          <strong>{user.email}</strong>. Sign out and sign back in with {invite.email} to
          accept it.
        </p>
        <div className="flex items-center gap-4">
          <SignOutControl variant="light" />
          <Link href="/app" className={secondaryBtn}>
            Back to my companies
          </Link>
        </div>
      </Shell>
    );
  }

  return (
    <Shell>
      <h1 className="text-xl font-extrabold tracking-[-0.02em]">
        Join {invite.company.name}
      </h1>
      <p className="text-sm text-[#57534E] leading-relaxed">
        You&apos;re signed in as <strong>{user.email}</strong>. Accepting gives you admin
        access to <strong>{invite.company.name}</strong> on Nexvar Pay — employees, pay runs,
        remittances, and reports for that company.
      </p>
      <form action={acceptTeamInvite.bind(null, token)}>
        <button type="submit" className={primaryBtn}>
          Accept invitation
        </button>
      </form>
      <Link href="/app" className={secondaryBtn}>
        Not now
      </Link>
    </Shell>
  );
}
