/**
 * Team invitation email (Settings → Team).
 *
 * Same Resend configuration as lib/email.ts. Unlike the employee-portal
 * invite, this email DOES carry a token link — but the token alone
 * grants nothing: the accept page additionally requires signing in
 * with the invited email address, so a forwarded link is useless to
 * anyone else. Links expire after 7 days (see lib/team-invite.ts).
 */

import { Resend } from "resend";
import { PAY_URL } from "@/lib/seo";

let resend: Resend | null = null;

function getResend(): Resend {
  if (!resend) {
    const apiKey = process.env.AUTH_RESEND_KEY;
    if (!apiKey) {
      throw new Error("AUTH_RESEND_KEY is not set. Email delivery is disabled.");
    }
    resend = new Resend(apiKey);
  }
  return resend;
}

export function inviteAcceptUrl(token: string): string {
  const base = process.env.NEXT_PUBLIC_APP_URL ?? PAY_URL;
  return `${base}/invite/${token}`;
}

export async function sendTeamInviteEmail(params: {
  to: string;
  companyName: string;
  inviterName: string | null;
  token: string;
}): Promise<{ success: boolean; error?: string }> {
  const { to, companyName, inviterName, token } = params;
  const acceptUrl = inviteAcceptUrl(token);
  const invitedBy = inviterName ? `${inviterName} has` : "You have been";

  try {
    const client = getResend();
    await client.emails.send({
      from: process.env.AUTH_RESEND_FROM ?? "noreply@nexvarlab.com",
      to,
      subject: `You're invited to ${companyName} on Nexvar Pay`,
      html: `
        <div style="font-family: Inter, sans-serif; max-width: 480px; margin: 0 auto;">
          <h1 style="color: #0F172A;">Nexvar Pay</h1>
          <p style="color: #78716C; font-size: 12px;">A NexvarLab product</p>
          <p>${invitedBy} invited you to join <strong>${companyName}</strong> as an admin on Nexvar Pay, the Canadian payroll platform.</p>
          <p>
            <a href="${acceptUrl}" style="display: inline-block; background: #0F172A; color: white; padding: 10px 20px; text-decoration: none; border-radius: 6px;">
              Accept invitation
            </a>
          </p>
          <p style="color: #666; font-size: 12px; margin-top: 24px;">
            Sign in (or create your account) with this email address (${to}) to accept — the invitation only works for this address.
            This link expires in 7 days. If you weren't expecting this invitation, you can ignore this email.
          </p>
        </div>
      `,
    });
    return { success: true };
  } catch (error) {
    console.error("Failed to send team invite email:", error);
    return { success: false, error: String(error) };
  }
}
