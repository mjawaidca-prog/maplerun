"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Logo } from "@/components/logo";
import {
  clearPlanIntentCookieValue,
  postOnboardingPath,
  readPlanIntent,
} from "@/lib/plan-intent";

export function OnboardingForm({
  email,
  signOutControl,
}: {
  email: string;
  /** Server-rendered sign-out button (see onboarding/page.tsx). */
  signOutControl?: React.ReactNode;
}) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [businessNumber, setBusinessNumber] = useState("");
  const [compCode, setCompCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault(); if (submitting) return;
    setError(null); setSubmitting(true);
    try {
      const res = await fetch("/api/onboarding", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, slug, businessNumber: businessNumber || undefined, compCode: compCode.trim() || undefined }),
      });
      if (!res.ok) { const d = await res.json().catch(() => ({})); throw new Error(d.error ?? "Failed to create company"); }
      // Combo signup intent: land on Billing with combo preselected
      // (trial unchanged until checkout); otherwise the app home.
      const intent = readPlanIntent(document.cookie);
      if (intent) document.cookie = clearPlanIntentCookieValue();
      router.push(postOnboardingPath(intent));
    } catch (err) { setError(err instanceof Error ? err.message : "Something went wrong"); }
    finally { setSubmitting(false); }
  }

  return (
    <div className="min-h-screen flex items-center justify-center px-8 py-12 bg-gradient-to-b from-white to-[#FEF6F5]">
      <div className="w-full max-w-[460px] space-y-6">
        <div className="text-center space-y-2">
          <div className="flex items-center justify-center">
            <Logo size={32} />
          </div>
          <p className="text-sm text-[#78716C]">Set up your business</p>
          <div className="flex items-center justify-center gap-1.5">
            <span className="w-[22px] h-[7px] rounded-full bg-[#B3261E]" />
            <span className="w-[7px] h-[7px] rounded-full bg-[#E7E5E4]" />
            <span className="w-[7px] h-[7px] rounded-full bg-[#E7E5E4]" />
          </div>
        </div>

        <div className="bg-white border border-[#E7E5E4] rounded-2xl p-7 shadow-[0_4px_24px_rgba(0,0,0,0.06)]">
          <h2 className="text-[19px] font-extrabold tracking-[-0.01em]">Business details</h2>
          <p className="text-[13px] text-[#78716C] mt-1 mb-5">
            Create your company workspace. You&apos;ll set up pay groups, employees, and payroll inside.
          </p>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="text-[13px] font-semibold text-[#44403C] block mb-1.5">
                Company name <span className="text-[#B3261E]">*</span>
              </label>
              <input
                className="w-full border border-[#D6D3D1] rounded-lg px-3.5 py-[11px] text-sm bg-white font-sans disabled:opacity-50"
                value={name} onChange={(e) => setName(e.target.value)}
                required maxLength={100} disabled={submitting}
                placeholder="Northwind Carpentry Ltd."
              />
            </div>

            <div>
              <label className="text-[13px] font-semibold text-[#44403C] block mb-1.5">
                Business Number (BN) <span className="text-[#A8A29E] font-normal">— optional</span>
              </label>
              <input
                className="w-full border border-[#D6D3D1] rounded-lg px-3.5 py-[11px] text-sm bg-white font-mono disabled:opacity-50"
                value={businessNumber}
                onChange={(e) => setBusinessNumber(e.target.value)}
                maxLength={15} disabled={submitting}
                placeholder="123456789RC0001"
              />
              <p className="text-xs text-[#A8A29E] mt-1.5">Your CRA Business Number. Can be added later.</p>
            </div>

            <div>
              <label className="text-[13px] font-semibold text-[#44403C] block mb-1.5">
                Workspace URL <span className="text-[#B3261E]">*</span>
              </label>
              <div className="flex items-center border border-[#D6D3D1] rounded-lg overflow-hidden">
                <span className="px-3 py-[11px] bg-[#FAFAF9] text-[#A8A29E] text-sm border-r border-[#E7E5E4]">nexvarlab.com/</span>
                <input
                  className="flex-1 border-none px-3 py-[11px] text-sm font-mono outline-none disabled:opacity-50"
                  value={slug} onChange={(e) => setSlug(e.target.value)}
                  required maxLength={50} pattern="[a-zA-Z0-9-]+" disabled={submitting}
                  placeholder="northwind"
                />
              </div>
              <p className="text-xs text-[#A8A29E] mt-1.5">Letters, numbers and hyphens only.</p>
            </div>

            <div>
              <label className="text-[13px] font-semibold text-[#44403C] block mb-1.5">
                Partner code <span className="text-[#A8A29E] font-normal">— only if Nexvar gave you one</span>
              </label>
              <input
                className="w-full border border-[#D6D3D1] rounded-lg px-3.5 py-[11px] text-sm bg-white font-mono disabled:opacity-50"
                value={compCode} onChange={(e) => setCompCode(e.target.value)}
                maxLength={128} disabled={submitting} autoComplete="off"
                placeholder="Optional"
              />
            </div>

            {error && <div className="rounded-lg bg-destructive/10 border border-destructive/20 px-3 py-2 text-xs text-destructive">{error}</div>}

            <button
              type="submit"
              className="w-full py-3 rounded-[10px] bg-[#B3261E] hover:bg-[#8F1D17] text-white text-[15px] font-semibold mt-1.5 disabled:opacity-50"
              disabled={submitting}
            >
              {submitting ? "Creating…" : "Create business →"}
            </button>
          </form>
        </div>

        <div className="flex items-center justify-center gap-2 text-xs text-[#A8A29E]">
          <span>Signed in as {email}</span>
          {signOutControl ? (
            <>
              <span aria-hidden="true">·</span>
              {signOutControl}
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
