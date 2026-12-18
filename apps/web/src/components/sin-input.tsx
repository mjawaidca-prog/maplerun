"use client";
import { useState } from "react";
import { Input } from "@/components/ui/input";
import { isValidSin, normalizeSin } from "@/lib/sin";

/** SIN field with inline check-digit validation so an invalid SIN
 *  shows a clear message instead of a production server-error page
 *  (server-action errors are redacted in production). */
export function SinInput(props: {
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
}) {
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <Input
        id="sin"
        name="sin"
        placeholder={props.placeholder}
        required={props.required}
        disabled={props.disabled}
        maxLength={11}
        inputMode="numeric"
        autoComplete="off"
        aria-invalid={!!error}
        onChange={(e) => {
          const v = e.currentTarget.value.trim();
          const msg =
            !v
              ? null
              : normalizeSin(v).length !== 9
                ? "SIN must be exactly 9 digits."
                : !isValidSin(v)
                  ? "That SIN fails the check-digit validation — please re-check each digit against the SIN document and try again. Nothing was saved."
                  : null;
          setError(msg);
          e.currentTarget.setCustomValidity(msg ?? "");
        }}
      />
      {error && <p className="text-xs text-destructive">{error}</p>}
    </>
  );
}
