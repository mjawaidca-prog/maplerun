"use client";

import { useEffect } from "react";
import { planIntentCookieValue } from "@/lib/plan-intent";

/**
 * Captures ?plan=combo on the signup page into the intent cookie
 * (lib/plan-intent.ts) so it survives the Clerk/legacy auth redirect
 * to onboarding. Renders nothing.
 */
export function PlanIntentCapture() {
  useEffect(() => {
    document.cookie = planIntentCookieValue();
  }, []);
  return null;
}
