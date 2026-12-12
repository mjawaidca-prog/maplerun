"use client";

import Link from "next/link";
import { signOut, useSession } from "next-auth/react";
import { useAuth } from "@clerk/nextjs";
import { ClerkSignOutButton } from "@/components/clerk-sign-out-button";
import type { AuthMode } from "@/lib/auth-mode";

const LINK_CLASS =
  "text-sm text-[#57534E] hover:text-[#1C1917] font-medium no-underline";
const SIGN_OUT_CLASS =
  "text-sm font-medium text-[#B3261E] hover:text-[#8F1D17] underline underline-offset-2 cursor-pointer";

/**
 * Landing-nav auth actions. Client-side so the marketing page stays
 * static: signed-out visitors see "Sign in"; signed-in users see
 * "Open app" + a visible "Sign out" instead of a misleading Sign in.
 * Mode is chosen server-side (root layout / page read APP_AUTH_PROVIDER)
 * exactly like components/providers.tsx.
 */
export function NavAuthLinks({ mode = "legacy" }: { mode?: AuthMode }) {
  if (mode === "clerk") return <ClerkNavAuthLinks />;
  return <LegacyNavAuthLinks />;
}

function SignedOutLinks() {
  return (
    <Link href="/sign-in" className={LINK_CLASS}>
      Sign in
    </Link>
  );
}

function LegacyNavAuthLinks() {
  const { status } = useSession();
  if (status !== "authenticated") return <SignedOutLinks />;
  return (
    <>
      <Link href="/app" className={LINK_CLASS}>
        Open app
      </Link>
      <button
        type="button"
        className={SIGN_OUT_CLASS}
        onClick={() => signOut({ callbackUrl: "/" })}
      >
        Sign out
      </button>
    </>
  );
}

function ClerkNavAuthLinks() {
  const { isSignedIn } = useAuth();
  if (!isSignedIn) return <SignedOutLinks />;
  return (
    <>
      <Link href="/app" className={LINK_CLASS}>
        Open app
      </Link>
      <ClerkSignOutButton className={SIGN_OUT_CLASS} />
    </>
  );
}
