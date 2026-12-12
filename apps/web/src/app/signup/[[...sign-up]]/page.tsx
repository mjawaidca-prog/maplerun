import { isClerkAuth } from "@/lib/auth-mode";
import { ClerkSignUpForm } from "@/components/clerk-auth-forms";
import { LegacySignUpForm } from "../legacy-form";
import { PlanIntentCapture } from "@/components/plan-intent-capture";
import { parsePlanIntent } from "@/lib/plan-intent";

/**
 * /signup — Clerk components in clerk mode; the original Auth.js form
 * (moved verbatim to ../legacy-form.tsx) in legacy mode.
 * ?plan=combo (combo pricing CTA) is captured into the intent cookie
 * so onboarding can land the user on Billing with combo preselected.
 */
export default async function SignUpCatchAllPage({
  searchParams,
}: {
  searchParams: Promise<{ plan?: string }>;
}) {
  const { plan } = await searchParams;
  const intent = parsePlanIntent(plan);
  return (
    <>
      {intent === "combo" && <PlanIntentCapture />}
      {isClerkAuth() ? <ClerkSignUpForm /> : <LegacySignUpForm />}
    </>
  );
}
