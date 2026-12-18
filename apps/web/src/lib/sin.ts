/**
 * Canadian SIN validation — 9 digits + Luhn (mod-10) check digit.
 * Pure module; never logs or returns the SIN itself in errors.
 */

export function normalizeSin(raw: string): string {
  return raw.replace(/[\s-]/g, "");
}

export function isValidSin(raw: string | null | undefined): boolean {
  if (!raw) return false;
  const digits = normalizeSin(raw);
  if (!/^\d{9}$/.test(digits) || digits === "000000000") return false;
  let sum = 0;
  for (let i = 0; i < 9; i++) {
    let d = digits.charCodeAt(i) - 48;
    // Double every second digit (positions 2,4,6,8 — 1-based even).
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
}

/** Throws a clear, SIN-free error when the SIN fails validation. */
export function assertValidSin(raw: string): string {
  const digits = normalizeSin(raw);
  if (!/^\d{9}$/.test(digits)) {
    throw new Error("SIN must be exactly 9 digits.");
  }
  if (!isValidSin(digits)) {
    throw new Error(
      "That SIN fails the check-digit (Luhn) validation — please re-check the number on the employee's SIN card/document and try again.",
    );
  }
  return digits;
}
