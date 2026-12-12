"use client";

import { SignOutButton } from "@clerk/nextjs";

/** Clerk-mode sign-out control; styling supplied by the caller variant. */
export function ClerkSignOutButton({
  className = "text-[11px] text-[#78716C] hover:text-[#A8A29E] cursor-pointer",
}: {
  className?: string;
}) {
  return (
    <SignOutButton redirectUrl="/">
      <button type="button" className={className}>
        Sign out
      </button>
    </SignOutButton>
  );
}
