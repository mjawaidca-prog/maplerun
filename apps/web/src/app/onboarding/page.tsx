import { requireSession } from "@/lib/session";
import { SignOutControl } from "@/components/sign-out-control";
import { OnboardingForm } from "./onboarding-form";

/**
 * Company setup. The auth gate is server-side (requireSession) so it works
 * in both legacy (Auth.js) and Clerk modes; the form itself is a client
 * component. POST /api/onboarding performs its own server-side auth check.
 * The sign-out control is rendered here (server component) and passed into
 * the client form so a signed-in user stuck on onboarding can sign out —
 * there is no app shell on this screen.
 */
export default async function OnboardingPage() {
  const session = await requireSession();
  return (
    <OnboardingForm
      email={session.email}
      signOutControl={<SignOutControl variant="light" />}
    />
  );
}
