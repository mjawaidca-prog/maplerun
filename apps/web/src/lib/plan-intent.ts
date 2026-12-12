/**
 * Signup plan intent (combo): pricing CTA → /signup?plan=combo.
 *
 * Threading path (simplest robust through Clerk + legacy auth): the
 * signup page captures ?plan=combo into a first-party cookie
 * (PlanIntentCapture), which survives the Clerk redirect to
 * /onboarding; after company creation the onboarding form reads and
 * clears the cookie and lands the user on Billing with the combo
 * card preselected (/company?tab=billing&plan=combo) instead of
 * /app. Trial is unchanged — 14-day Growth trial until checkout.
 * The cookie is a UI hint only; it grants nothing and pricing is
 * always re-validated server-side at checkout.
 */

export const PLAN_INTENT_COOKIE = "nexvar_plan_intent";
export const PLAN_INTENT_MAX_AGE_SECONDS = 60 * 60 * 24 * 7; // 7 days

/** Only "combo" is a recognised intent today; anything else is noise. */
export function parsePlanIntent(
  value: string | null | undefined,
): "combo" | null {
  return value === "combo" ? "combo" : null;
}

/** Cookie header value the capture component writes (client-side). */
export function planIntentCookieValue(): string {
  return `${PLAN_INTENT_COOKIE}=combo; path=/; max-age=${PLAN_INTENT_MAX_AGE_SECONDS}; samesite=lax`;
}

export function clearPlanIntentCookieValue(): string {
  return `${PLAN_INTENT_COOKIE}=; path=/; max-age=0; samesite=lax`;
}

/** Read the intent from a document.cookie string (client-side). */
export function readPlanIntent(cookieString: string): "combo" | null {
  for (const part of cookieString.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === PLAN_INTENT_COOKIE) {
      return parsePlanIntent(decodeURIComponent(rest.join("=")));
    }
  }
  return null;
}

/** Where onboarding lands the user after company creation. */
export function postOnboardingPath(intent: "combo" | null): string {
  return intent === "combo" ? "/company?tab=billing&plan=combo" : "/app";
}
