import { describe, expect, it } from "vitest";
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

describe("team invite tokens", () => {
  it("generates a token whose hash matches and is not the token", () => {
    const { token, tokenHash } = generateInviteToken();
    expect(token.length).toBeGreaterThanOrEqual(40);
    expect(tokenHash).toBe(hashInviteToken(token));
    expect(tokenHash).not.toContain(token);
    expect(tokenHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("generates unique tokens", () => {
    expect(generateInviteToken().token).not.toBe(generateInviteToken().token);
  });

  it("expires 7 days out", () => {
    const from = new Date("2026-12-11T00:00:00Z");
    expect(inviteExpiry(from).toISOString()).toBe("2026-12-18T00:00:00.000Z");
  });
});

describe("invitationState", () => {
  const now = new Date("2026-12-11T12:00:00Z");
  it("pending before expiry", () => {
    expect(
      invitationState({ status: "PENDING", expiresAt: new Date("2026-12-18T00:00:00Z") }, now),
    ).toBe("pending");
  });
  it("pending past expiry reads expired", () => {
    expect(
      invitationState({ status: "PENDING", expiresAt: new Date("2026-12-10T00:00:00Z") }, now),
    ).toBe("expired");
  });
  it("accepted and revoked are terminal", () => {
    const future = new Date("2027-01-01T00:00:00Z");
    expect(invitationState({ status: "ACCEPTED", expiresAt: future }, now)).toBe("accepted");
    expect(invitationState({ status: "REVOKED", expiresAt: future }, now)).toBe("revoked");
  });
});

describe("team authorization rules", () => {
  it("only owner/admin manage the team", () => {
    expect(canManageTeam("OWNER")).toBe(true);
    expect(canManageTeam("ADMIN")).toBe(true);
    expect(canManageTeam("VIEWER")).toBe(false);
    expect(canManageTeam(null)).toBe(false);
  });

  it("owners are never removable", () => {
    expect(canRemoveMember("OWNER", "OWNER")).toBe(false);
    expect(canRemoveMember("ADMIN", "OWNER")).toBe(false);
  });

  it("owner removes admins and viewers; admin removes viewers only", () => {
    expect(canRemoveMember("OWNER", "ADMIN")).toBe(true);
    expect(canRemoveMember("OWNER", "VIEWER")).toBe(true);
    expect(canRemoveMember("ADMIN", "ADMIN")).toBe(false);
    expect(canRemoveMember("ADMIN", "VIEWER")).toBe(true);
    expect(canRemoveMember("VIEWER", "VIEWER")).toBe(false);
  });

  it("plan gating: growth and accountant, not solo", () => {
    expect(planAllowsTeamInvites("solo")).toBe(false);
    expect(planAllowsTeamInvites("growth")).toBe(true);
    expect(planAllowsTeamInvites("accountant")).toBe(true);
    expect(planAllowsTeamInvites(null)).toBe(false);
  });
});

describe("email helpers", () => {
  it("normalizes and validates", () => {
    expect(normalizeEmail("  Accountant@Example.COM ")).toBe("accountant@example.com");
    expect(isValidEmail("accountant@example.com")).toBe(true);
    expect(isValidEmail("not-an-email")).toBe(false);
    expect(isValidEmail("a@b")).toBe(false);
  });
});

import { appBaseUrl, PAY_URL } from "@/lib/seo";
import { inviteAcceptUrl } from "@/lib/team-invite-email";

describe("appBaseUrl (invite/portal/reset link base)", () => {
  it("falls back to PAY_URL when env is missing or blank", () => {
    expect(appBaseUrl(undefined)).toBe(PAY_URL);
    expect(appBaseUrl("")).toBe(PAY_URL);
    expect(appBaseUrl("   ")).toBe(PAY_URL);
  });

  it("rejects the known-wrong production value app.nexvarlab.com", () => {
    // Production NEXT_PUBLIC_APP_URL was "app.nexvarlab.com" (no scheme,
    // wrong host), producing dead invite links.
    expect(appBaseUrl("app.nexvarlab.com")).toBe(PAY_URL);
    expect(appBaseUrl("https://app.nexvarlab.com")).toBe(PAY_URL);
  });

  it("adds the scheme and strips trailing slashes/paths", () => {
    expect(appBaseUrl("nexvarpay.nexvarlab.com")).toBe(PAY_URL);
    expect(appBaseUrl("https://nexvarpay.nexvarlab.com/")).toBe(PAY_URL);
    expect(appBaseUrl("https://nexvarpay.nexvarlab.com/some/path")).toBe(PAY_URL);
  });

  it("keeps a valid custom base (e.g. localhost dev)", () => {
    expect(appBaseUrl("http://localhost:3000")).toBe("http://localhost:3000");
  });

  it("falls back on garbage", () => {
    expect(appBaseUrl("://not a url")).toBe(PAY_URL);
  });
});

describe("inviteAcceptUrl", () => {
  it("always produces an absolute https link on the Pay domain by default", () => {
    const prev = process.env.NEXT_PUBLIC_APP_URL;
    process.env.NEXT_PUBLIC_APP_URL = "app.nexvarlab.com";
    try {
      expect(inviteAcceptUrl("tok123")).toBe(`${PAY_URL}/invite/tok123`);
    } finally {
      if (prev === undefined) delete process.env.NEXT_PUBLIC_APP_URL;
      else process.env.NEXT_PUBLIC_APP_URL = prev;
    }
  });
});
