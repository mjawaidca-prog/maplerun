/**
 * CRA business number handling for company settings.
 * Accepts a 9-digit BN or a full BN15 program account
 * (e.g. 123456789RP0001 for payroll), ignoring spaces/hyphens/case.
 * Returns the normalized value, null for blank (clear), or
 * undefined when the input is not a valid BN/BN15.
 */
export function normalizeBusinessNumber(
  raw: string | null | undefined,
): string | null | undefined {
  const cleaned = (raw ?? "").replace(/[\s-]/g, "").toUpperCase();
  if (!cleaned) return null;
  if (/^\d{9}$/.test(cleaned) || /^\d{9}[A-Z]{2}\d{4}$/.test(cleaned)) {
    return cleaned;
  }
  return undefined;
}
