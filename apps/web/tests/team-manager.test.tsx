// @vitest-environment jsdom
/**
 * TeamManager remove-member wiring regression test.
 *
 * The shipped component gated removal on native window.confirm().
 * In contexts where that modal cannot display, confirm() returns
 * false instantly and Remove renders but never fires — Muhammad
 * confirmed manually Dec 11, 2026: no dialog, no error, member
 * remained. jsdom does not implement window.confirm, so the old
 * component fails this suite for the same reason. Mirrors
 * tests/delete-employee-button.test.tsx.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { TeamManager } from "@/components/team-manager";

const mocks = vi.hoisted(() => ({
  inviteTeamMember: vi.fn(async () => ({})),
  removeTeamMember: vi.fn(async () => ({
    message: "test@example.com was removed from Acme Inc.",
  })),
  resendTeamInvite: vi.fn(async () => ({})),
  revokeTeamInvite: vi.fn(async () => ({})),
}));

vi.mock("@/lib/actions/team", () => mocks);

const members = [
  {
    membershipId: "mem_owner",
    name: "Owner One",
    email: "owner@example.com",
    role: "OWNER",
    isSelf: true,
    canRemove: false,
  },
  {
    membershipId: "mem_admin",
    name: null,
    email: "test@example.com",
    role: "ADMIN",
    isSelf: false,
    canRemove: true,
  },
];

function renderTeam() {
  return render(
    <TeamManager
      companyName="Acme Inc."
      members={members}
      invites={[]}
      canManage
      planAllowsInvites
    />,
  );
}

describe("TeamManager remove member", () => {
  afterEach(() => cleanup());
  beforeEach(() => {
    mocks.removeTeamMember.mockClear();
  });

  it("first click opens in-page confirmation without calling the action; Cancel backs out", () => {
    renderTeam();
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect(screen.getByText(/Remove test@example\.com from Acme Inc\.\?/)).toBeTruthy();
    expect(mocks.removeTeamMember).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByText(/Remove test@example\.com from Acme Inc\.\?/)).toBeNull();
    expect(mocks.removeTeamMember).not.toHaveBeenCalled();
  });

  it("confirm calls removeTeamMember with the membership id and shows the result", async () => {
    renderTeam();
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove member" }));
    await vi.waitFor(() => expect(mocks.removeTeamMember).toHaveBeenCalledTimes(1));
    expect(mocks.removeTeamMember).toHaveBeenCalledWith("mem_admin");
    await vi.waitFor(() =>
      expect(screen.getByText(/was removed from Acme Inc\./)).toBeTruthy(),
    );
  });

  it("surfaces a server error beside Members instead of failing silently", async () => {
    mocks.removeTeamMember.mockResolvedValueOnce({
      error: "Only the company owner can remove an admin.",
    } as never);
    renderTeam();
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove member" }));
    await vi.waitFor(() =>
      expect(screen.getAllByText(/Only the company owner can remove an admin\./).length).toBeGreaterThan(0),
    );
  });
});
