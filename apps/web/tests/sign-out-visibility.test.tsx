// @vitest-environment jsdom
/**
 * Sign-out visibility regression tests (Dec 12, 2026 live defect):
 * signed-in users on /onboarding had NO visible sign-out control —
 * "Signed in as …" was inert text and sign-out only worked by typing
 * /api/auth/signout. The landing nav also showed "Sign in" to
 * already-signed-in users with no sign-out anywhere.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { NavAuthLinks } from "@/components/nav-auth-links";
import { OnboardingForm } from "@/app/onboarding/onboarding-form";

const sessionState = vi.hoisted(() => ({ status: "unauthenticated" }));

vi.mock("next-auth/react", () => ({
  useSession: () => ({ data: null, status: sessionState.status }),
  signOut: vi.fn(async () => {}),
}));

vi.mock("@clerk/nextjs", () => ({
  useAuth: () => ({ isSignedIn: false }),
  SignOutButton: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
}));

describe("NavAuthLinks (legacy mode)", () => {
  afterEach(() => cleanup());

  it("shows Sign in when signed out", () => {
    sessionState.status = "unauthenticated";
    render(<NavAuthLinks mode="legacy" />);
    expect(screen.getByRole("link", { name: "Sign in" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Sign out" })).toBeNull();
  });

  it("shows Open app and a visible Sign out when signed in", () => {
    sessionState.status = "authenticated";
    render(<NavAuthLinks mode="legacy" />);
    expect(screen.getByRole("link", { name: "Open app" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Sign out" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Sign in" })).toBeNull();
  });
});

describe("OnboardingForm sign-out", () => {
  afterEach(() => cleanup());

  it("renders the sign-out control beside 'Signed in as'", () => {
    render(
      <OnboardingForm
        email="owner@example.com"
        signOutControl={<button type="button">Sign out</button>}
      />,
    );
    expect(screen.getByText(/Signed in as owner@example\.com/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Sign out" })).toBeTruthy();
  });
});
