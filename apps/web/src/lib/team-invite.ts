/**
 * Team invitation core logic — pure helpers, no I/O.
 *
 * Security model:
 *  - The invite link carries a 256-bit random token; only its SHA-256
 *    hash is stored (CompanyInvitation.tokenHash).
 *  - The token alone never grants access: acceptance additionally
 *    requires an authenticated session whose verified email matches
 *    the invited email (enforced in lib/actions/team.ts).
 *  - Invites expire after 7 days and can be revoked by an owner/admin.
 */

import { createHash, randomBytes } from "crypto";
import { can, type Plan } from "@/lib/plan";

export const INVITE_EXPIRY_DAYS = 7;

/** Roles that may be granted through an invitation. OWNER is never
 *  invitable (ownership transfer is a separate, deliberate act), and
 *  VIEWER is not offered until read-only enforcement exists — today a
 *  VIEWER membership would resolve to full company access. */
export const INVITABLE_ROLES = ["ADMIN"] as const;
export type InvitableRole = (typeof INVITABLE_ROLES)[number];

export type MemberRole = "OWNER" | "ADMIN" | "VIEWER";

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

/** Generate a fresh invite token and the hash to store for it. */
export function generateInviteToken(): { token: string; tokenHash: string } {
  const token = randomBytes(32).toString("base64url");
  return { token, tokenHash: hashInviteToken(token) };
}

export function hashInviteToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function inviteExpiry(from: Date = new Date()): Date {
  return new Date(from.getTime() + INVITE_EXPIRY_DAYS * 24 * 60 * 60 * 1000);
}

export type InvitationState = "pending" | "accepted" | "revoked" | "expired";

/** Effective state of an invitation row at a point in time. A PENDING
 *  row past its expiry reads as expired even before any job rewrites it. */
export function invitationState(
  invite: { status: string; expiresAt: Date },
  now: Date = new Date(),
): InvitationState {
  if (invite.status === "ACCEPTED") return "accepted";
  if (invite.status === "REVOKED") return "revoked";
  if (invite.status === "EXPIRED" || invite.expiresAt.getTime() <= now.getTime()) {
    return "expired";
  }
  return "pending";
}

/** Multi-admin access is a Growth-and-above feature (plan.ts REQUIRES). */
export function planAllowsTeamInvites(plan: Plan | string | null | undefined): boolean {
  return can(plan as Plan, "teamInvites");
}

/** Only owners and admins may invite, resend, or revoke. */
export function canManageTeam(role: MemberRole | string | null | undefined): boolean {
  return role === "OWNER" || role === "ADMIN";
}

/**
 * Who may remove whom:
 *  - Nobody removes an OWNER (ownership is never removed via Team).
 *  - An OWNER may remove admins and viewers.
 *  - An ADMIN may remove viewers only — never another admin, so one
 *    admin cannot lock out the rest of the team.
 */
export function canRemoveMember(
  actorRole: MemberRole | string | null | undefined,
  targetRole: MemberRole | string | null | undefined,
): boolean {
  if (targetRole === "OWNER") return false;
  if (actorRole === "OWNER") return true;
  if (actorRole === "ADMIN") return targetRole === "VIEWER";
  return false;
}
