"use server";

/**
 * Team management actions (Settings → Team): invite another user to the
 * company, resend/revoke invitations, remove members, and accept an
 * invitation.
 *
 * Authorization (payroll data — fail closed):
 *  - Invite/resend/revoke: caller must be an OWNER or ADMIN member of
 *    the ACTIVE company (requireCompany resolves membership; the role
 *    is then checked explicitly), and the company plan must allow team
 *    invites (Growth and above — lib/plan.ts "teamInvites").
 *  - Remove member: canRemoveMember() — owners are never removable,
 *    admins can only remove viewers.
 *  - Accept: the caller must be signed in with the invited email.
 *    The token alone grants nothing.
 * Every query is scoped to the caller's companyId; invitation/member
 * ids from the client are always re-checked against that company.
 */

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getAuthUser, requireCompany } from "@/lib/session";
import {
  canManageTeam,
  canRemoveMember,
  generateInviteToken,
  hashInviteToken,
  invitationState,
  inviteExpiry,
  isValidEmail,
  normalizeEmail,
  planAllowsTeamInvites,
} from "@/lib/team-invite";
import { inviteAcceptUrl, sendTeamInviteEmail } from "@/lib/team-invite-email";

export type InviteFormState = {
  error?: string;
  message?: string;
  /** Copyable fallback link (also emailed). Shown once after sending. */
  inviteUrl?: string;
  emailSent?: boolean;
};

/** Resolve caller + active company + caller's role; throw if the
 *  caller may not manage the team or the plan does not allow invites. */
async function requireTeamManager() {
  const user = await requireCompany();
  const [membership, company] = await Promise.all([
    prisma.membership.findFirst({
      where: { userId: user.id, companyId: user.companyId },
      select: { role: true },
    }),
    prisma.company.findUnique({
      where: { id: user.companyId },
      select: { id: true, name: true, plan: true },
    }),
  ]);
  if (!membership || !company) throw new Error("Company not found.");
  if (!canManageTeam(membership.role)) {
    throw new Error("Only the company owner or an admin can manage team members.");
  }
  return { user, company, role: membership.role };
}

function assertPlanAllowsInvites(plan: string) {
  if (!planAllowsTeamInvites(plan)) {
    throw new Error(
      "Team invites are available on the Growth and Accountant plans. Upgrade in Settings → Billing to invite your accountant or another admin.",
    );
  }
}

/**
 * Invite a person by email to join the active company as an ADMIN.
 * Re-inviting an email with a pending invitation refreshes its token
 * and expiry and resends. Returns form state for useActionState —
 * including a copyable invite link as a fallback if email fails.
 */
export async function inviteTeamMember(
  _prevState: InviteFormState,
  formData: FormData,
): Promise<InviteFormState> {
  try {
    const { user, company } = await requireTeamManager();
    assertPlanAllowsInvites(company.plan);

    const email = normalizeEmail(String(formData.get("email") ?? ""));
    if (!isValidEmail(email)) {
      return { error: "Enter a valid email address." };
    }

    const existingMember = await prisma.membership.findFirst({
      where: {
        companyId: company.id,
        user: { email: { equals: email, mode: "insensitive" } },
      },
      select: { id: true },
    });
    if (existingMember) {
      return { error: `${email} is already a member of ${company.name}.` };
    }

    const { token, tokenHash } = generateInviteToken();
    const expiresAt = inviteExpiry();

    const pending = await prisma.companyInvitation.findFirst({
      where: { companyId: company.id, email, status: "PENDING" },
      select: { id: true },
    });
    if (pending) {
      await prisma.companyInvitation.update({
        where: { id: pending.id },
        data: { tokenHash, expiresAt, invitedById: user.id, role: "ADMIN" },
      });
    } else {
      await prisma.companyInvitation.create({
        data: {
          companyId: company.id,
          email,
          role: "ADMIN",
          tokenHash,
          invitedById: user.id,
          expiresAt,
        },
      });
    }

    const sent = await sendTeamInviteEmail({
      to: email,
      companyName: company.name,
      inviterName: user.name ?? null,
      token,
    });

    revalidatePath("/company");
    return {
      message: sent.success
        ? `Invitation sent to ${email}. It expires in 7 days.`
        : `Invitation created for ${email}, but the email could not be sent. Copy the link below and send it to them directly.`,
      inviteUrl: inviteAcceptUrl(token),
      emailSent: sent.success,
    };
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : "Could not send the invitation.",
    };
  }
}

/** Resend a pending invitation (fresh token + 7-day expiry). */
export async function resendTeamInvite(invitationId: string): Promise<InviteFormState> {
  try {
    const { user, company } = await requireTeamManager();
    assertPlanAllowsInvites(company.plan);

    const invite = await prisma.companyInvitation.findFirst({
      where: { id: invitationId, companyId: company.id },
    });
    if (!invite) return { error: "Invitation not found." };
    if (invitationState(invite) === "accepted") {
      return { error: "That invitation has already been accepted." };
    }
    if (invitationState(invite) === "revoked") {
      return { error: "That invitation was revoked. Send a new invitation instead." };
    }

    const { token, tokenHash } = generateInviteToken();
    await prisma.companyInvitation.update({
      where: { id: invite.id },
      data: { tokenHash, expiresAt: inviteExpiry(), status: "PENDING", invitedById: user.id },
    });

    const sent = await sendTeamInviteEmail({
      to: invite.email,
      companyName: company.name,
      inviterName: user.name ?? null,
      token,
    });

    revalidatePath("/company");
    return {
      message: sent.success
        ? `Invitation resent to ${invite.email}.`
        : `New link created for ${invite.email}, but the email could not be sent. Copy the link below.`,
      inviteUrl: inviteAcceptUrl(token),
      emailSent: sent.success,
    };
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : "Could not resend the invitation.",
    };
  }
}

/**
 * Revoke a pending invitation. The link stops working immediately.
 * Returns form state instead of throwing: Next.js masks thrown
 * server-action error messages in production, which would leave the
 * user staring at a button that appears to do nothing.
 */
export async function revokeTeamInvite(invitationId: string): Promise<InviteFormState> {
  try {
    const { company } = await requireTeamManager();
    const res = await prisma.companyInvitation.updateMany({
      where: { id: invitationId, companyId: company.id, status: "PENDING" },
      data: { status: "REVOKED" },
    });
    if (res.count === 0) return { error: "Pending invitation not found." };
    revalidatePath("/company");
    return { message: "Invitation revoked." };
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : "Could not revoke the invitation.",
    };
  }
}

/**
 * Remove a member from the active company. Owners are never removable.
 * Returns form state instead of throwing (see revokeTeamInvite).
 */
export async function removeTeamMember(membershipId: string): Promise<InviteFormState> {
  try {
    const { user, company, role } = await requireTeamManager();

    const target = await prisma.membership.findFirst({
      where: { id: membershipId, companyId: company.id },
      select: { id: true, userId: true, role: true, user: { select: { email: true } } },
    });
    if (!target) return { error: "Member not found." };
    if (target.userId === user.id) {
      return { error: "You cannot remove yourself. Ask the company owner to remove you." };
    }
    if (!canRemoveMember(role, target.role)) {
      return {
        error:
          target.role === "OWNER"
            ? "The company owner cannot be removed."
            : "Only the company owner can remove an admin.",
      };
    }

    await prisma.membership.delete({ where: { id: target.id } });
    revalidatePath("/company");
    return { message: `${target.user.email} was removed from ${company.name}.` };
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : "Could not remove the member.",
    };
  }
}

/**
 * Accept an invitation. The caller must be signed in with the invited
 * email — the token alone grants nothing. On success the membership is
 * created, the company becomes the active company, and we land on the
 * dashboard (the company also appears in the company switcher).
 */
export async function acceptTeamInvite(token: string) {
  const user = await getAuthUser();
  if (!user) {
    redirect(`/sign-in?callbackUrl=${encodeURIComponent(`/invite/${token}`)}`);
  }

  const invite = await prisma.companyInvitation.findUnique({
    where: { tokenHash: hashInviteToken(token) },
    include: { company: { select: { id: true, name: true } } },
  });
  if (!invite) throw new Error("This invitation link is not valid.");
  const state = invitationState(invite);
  if (state !== "pending") {
    throw new Error(
      state === "accepted"
        ? "This invitation has already been accepted."
        : state === "revoked"
          ? "This invitation was revoked. Ask the company to send a new one."
          : "This invitation has expired. Ask the company to resend it.",
    );
  }
  if (normalizeEmail(user.email) !== invite.email) {
    throw new Error(
      `This invitation was sent to ${invite.email}. Sign out and sign in with that email address to accept it.`,
    );
  }

  await prisma.$transaction(async (tx) => {
    const existing = await tx.membership.findFirst({
      where: { userId: user.id, companyId: invite.companyId },
      select: { id: true },
    });
    if (!existing) {
      await tx.membership.create({
        data: { userId: user.id, companyId: invite.companyId, role: invite.role },
      });
    }
    await tx.companyInvitation.update({
      where: { id: invite.id },
      data: { status: "ACCEPTED", acceptedAt: new Date() },
    });
  });

  const cookieStore = await cookies();
  cookieStore.set("maplerun-active-company", invite.companyId, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
  });
  revalidatePath("/app");
  redirect("/app");
}
