import { signOut } from "@/lib/auth";
import { getAuthMode } from "@/lib/auth-mode";
import { ClerkSignOutButton } from "@/components/clerk-sign-out-button";

const VARIANT_CLASSES = {
  /** Dark app sidebar (original). */
  sidebar: "text-[11px] text-[#78716C] hover:text-[#A8A29E] cursor-pointer",
  /** Light surfaces (onboarding, invite) — clearly visible. */
  light:
    "text-sm font-medium text-[#B3261E] hover:text-[#8F1D17] underline underline-offset-2 cursor-pointer",
} as const;

export type SignOutVariant = keyof typeof VARIANT_CLASSES;

/**
 * Sign-out control — renders the original Auth.js server-action form in
 * legacy mode, and Clerk's SignOutButton in clerk mode. Used in the app
 * sidebar and on light signed-in surfaces that have no app shell
 * (onboarding, team invite) so a signed-in user is never stuck without
 * a way to sign out.
 */
export function SignOutControl({ variant = "sidebar" }: { variant?: SignOutVariant }) {
  const className = VARIANT_CLASSES[variant];
  if (getAuthMode() === "clerk") {
    return <ClerkSignOutButton className={className} />;
  }
  return (
    <form
      action={async () => {
        "use server";
        await signOut({ redirectTo: "/" });
      }}
    >
      <button type="submit" className={className}>
        Sign out
      </button>
    </form>
  );
}
