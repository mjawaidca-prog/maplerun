"use client";

/**
 * Settings → Team: current members, pending invitations, invite form.
 * All mutations are server actions (lib/actions/team.ts) that re-check
 * role + plan server-side; this component only renders state.
 */

import { useActionState, useState, useTransition } from "react";
import {
  inviteTeamMember,
  removeTeamMember,
  resendTeamInvite,
  revokeTeamInvite,
  type InviteFormState,
} from "@/lib/actions/team";

export interface TeamMemberView {
  membershipId: string;
  name: string | null;
  email: string;
  role: string;
  isSelf: boolean;
  canRemove: boolean;
}

export interface TeamInviteView {
  id: string;
  email: string;
  role: string;
  state: "pending" | "expired";
  expiresAt: string;
}

interface Props {
  companyName: string;
  members: TeamMemberView[];
  invites: TeamInviteView[];
  canManage: boolean;
  planAllowsInvites: boolean;
}

const card =
  "bg-white border border-[#E7E5E4] rounded-[14px] overflow-hidden shadow-[0_1px_3px_rgba(0,0,0,0.04)]";
const btn =
  "rounded-[9px] border border-[#D6D3D1] bg-white px-3 py-1.5 text-[13px] font-semibold disabled:opacity-50";

function roleLabel(role: string): string {
  if (role === "OWNER") return "Owner";
  if (role === "ADMIN") return "Admin";
  return "Viewer";
}

export function TeamManager({
  companyName,
  members,
  invites,
  canManage,
  planAllowsInvites,
}: Props) {
  const [state, formAction, inviting] = useActionState<InviteFormState, FormData>(
    inviteTeamMember,
    {},
  );
  const [resendState, setResendState] = useState<InviteFormState>({});
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  // In-page removal confirmation. NOT window.confirm(): in browsing
  // contexts where the native modal cannot be displayed (embedded or
  // sandboxed frames without allow-modals, dialog-suppressing
  // automation, "prevent additional dialogs"), confirm() returns false
  // instantly and the Remove button renders but never fires — no
  // dialog, no error, no state change. Same conversion as
  // DeleteEmployeeButton / ReversePayRunButton.
  const [confirmingRemovalId, setConfirmingRemovalId] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function run(fn: () => Promise<InviteFormState | void>) {
    setActionError(null);
    setActionNotice(null);
    startTransition(async () => {
      try {
        const result = await fn();
        if (result?.error) setActionError(result.error);
        else if (result?.message) setActionNotice(result.message);
      } catch (error) {
        setActionError(error instanceof Error ? error.message : "Something went wrong.");
      }
    });
  }

  const notice = resendState.message ?? state.message;
  const inviteUrl = resendState.inviteUrl ?? state.inviteUrl;
  const error = actionError ?? resendState.error ?? state.error;

  return (
    <div className="space-y-5 max-w-3xl">
      {/* Invite form */}
      <div className={card}>
        <div className="px-[22px] py-[18px] border-b border-[#F0EFED]">
          <span className="text-base font-bold">Invite a team member</span>
          <p className="text-[13px] text-muted-foreground mt-1 leading-relaxed">
            Invite your accountant or another admin to {companyName}. They sign in with the
            invited email address and get full payroll access to this company. Invitations
            expire after 7 days. Billing and plan changes stay with the owner.
          </p>
        </div>
        <div className="p-[22px]">
          {!planAllowsInvites ? (
            <p className="text-sm leading-relaxed">
              Team invites are available on the <strong>Growth</strong> and{" "}
              <strong>Accountant</strong> plans. Upgrade in Settings → Billing to invite your
              accountant or another admin.
            </p>
          ) : !canManage ? (
            <p className="text-sm leading-relaxed">
              Only the company owner or an admin can invite team members.
            </p>
          ) : (
            <form action={formAction} className="flex gap-3 items-end flex-wrap">
              <div className="flex-1 min-w-[240px]">
                <label
                  htmlFor="team-invite-email"
                  className="text-xs font-semibold text-[#78716C] block mb-1.5"
                >
                  Email address
                </label>
                <input
                  id="team-invite-email"
                  name="email"
                  type="email"
                  required
                  placeholder="accountant@example.com"
                  className="w-full border border-[#D6D3D1] rounded-lg px-3 py-2.5 text-sm bg-white font-sans"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-[#78716C] block mb-1.5">Role</label>
                <input
                  value="Admin"
                  disabled
                  className="border border-[#D6D3D1] rounded-lg px-3 py-2.5 text-sm bg-[#FAFAF9] font-sans w-[110px]"
                />
              </div>
              <button
                type="submit"
                disabled={inviting}
                className="rounded-[9px] bg-[#0F172A] text-white px-4 py-2.5 text-sm font-semibold disabled:opacity-50"
              >
                {inviting ? "Sending…" : "Send invitation"}
              </button>
            </form>
          )}

          {error && (
            <p className="text-sm text-[#B3261E] mt-3" role="alert">
              {error}
            </p>
          )}
          {notice && <p className="text-sm text-[#15803D] mt-3">{notice}</p>}
          {inviteUrl && (
            <div className="mt-3">
              <label className="text-xs font-semibold text-[#78716C] block mb-1.5">
                Invite link (copy and send it yourself if needed)
              </label>
              <input
                readOnly
                value={inviteUrl}
                onFocus={(e) => e.target.select()}
                className="w-full border border-[#D6D3D1] rounded-lg px-3 py-2.5 text-[13px] bg-[#FAFAF9] font-mono"
              />
            </div>
          )}
        </div>
      </div>

      {/* Members */}
      <div className={card}>
        <div className="px-[22px] py-[18px] border-b border-[#F0EFED]">
          <span className="text-base font-bold">Members</span>
          {actionError && (
            <p className="text-sm text-[#B3261E] mt-2" role="alert">
              {actionError}
            </p>
          )}
          {actionNotice && <p className="text-sm text-[#15803D] mt-2">{actionNotice}</p>}
        </div>
        <div>
          {members.map((m) => (
            <div
              key={m.membershipId}
              className="flex items-center justify-between gap-3 px-[22px] py-3.5 border-b border-[#F0EFED] last:border-b-0"
            >
              <div>
                <div className="text-sm font-semibold">
                  {m.name ?? m.email}
                  {m.isSelf && <span className="text-[#A8A29E] font-normal"> (you)</span>}
                </div>
                <div className="text-[13px] text-[#78716C]">{m.email}</div>
              </div>
              <div className="flex items-center gap-3">
                <span className="text-xs font-bold bg-[#F5F5F4] border border-[#E7E5E4] rounded-full px-[10px] py-1">
                  {roleLabel(m.role)}
                </span>
                {m.canRemove &&
                  (confirmingRemovalId === m.membershipId ? (
                    <div
                      role="alertdialog"
                      aria-label={`Remove ${m.email} from ${companyName}?`}
                      className="w-[320px] rounded-[10px] border border-[#FECACA] bg-[#FEF2F2] p-3 text-left shadow-[0_4px_16px_rgba(0,0,0,0.08)]"
                    >
                      <p className="text-xs leading-relaxed text-[#8F1D17]">
                        Remove {m.email} from {companyName}? They will lose access
                        immediately.
                      </p>
                      <div className="mt-2.5 flex gap-2">
                        <button
                          type="button"
                          disabled={pending}
                          className="inline-flex items-center text-[11px] font-semibold text-white bg-[#B3261E] hover:bg-[#8F1D17] rounded-[7px] px-2.5 py-1.5 transition-colors disabled:opacity-50"
                          onClick={() => {
                            setConfirmingRemovalId(null);
                            run(() => removeTeamMember(m.membershipId));
                          }}
                        >
                          {pending ? "Removing…" : "Remove member"}
                        </button>
                        <button
                          type="button"
                          disabled={pending}
                          className="inline-flex items-center text-[11px] font-semibold text-[#57534E] hover:text-[#1C1917] border border-[#E7E5E4] bg-white hover:bg-[#FAFAF9] rounded-[7px] px-2.5 py-1.5 transition-colors disabled:opacity-50"
                          onClick={() => setConfirmingRemovalId(null)}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={pending}
                      className={btn}
                      onClick={() => setConfirmingRemovalId(m.membershipId)}
                    >
                      Remove
                    </button>
                  ))}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Pending invitations */}
      {invites.length > 0 && (
        <div className={card}>
          <div className="px-[22px] py-[18px] border-b border-[#F0EFED]">
            <span className="text-base font-bold">Pending invitations</span>
          </div>
          <div>
            {invites.map((inv) => (
              <div
                key={inv.id}
                className="flex items-center justify-between gap-3 px-[22px] py-3.5 border-b border-[#F0EFED] last:border-b-0"
              >
                <div>
                  <div className="text-sm font-semibold">{inv.email}</div>
                  <div className="text-[13px] text-[#78716C]">
                    {roleLabel(inv.role)} ·{" "}
                    {inv.state === "expired"
                      ? "Expired — resend to issue a new link"
                      : `Expires ${inv.expiresAt}`}
                  </div>
                </div>
                {canManage && (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={pending}
                      className={btn}
                      onClick={() =>
                        run(async () => setResendState(await resendTeamInvite(inv.id)))
                      }
                    >
                      Resend
                    </button>
                    <button
                      type="button"
                      disabled={pending}
                      className={btn}
                      onClick={() => run(() => revokeTeamInvite(inv.id))}
                    >
                      Revoke
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
