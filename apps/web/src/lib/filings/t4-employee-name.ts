/**
 * Employee name parts for the T4 slip's name box.
 *
 * The CRA standard blank orders the box as:
 *   Last name (in capital letters) | First name | Initial
 * so the slip must print surname-first, never "First Last" on one line.
 *
 * Employees store firstName / lastName as separate fields, so multi-word
 * surnames ("Van Der Berg", "St. Pierre") stay intact in the last-name
 * segment — we never split a combined string. There is no initial field
 * on Employee today; `initial` is accepted for callers that have one
 * (second given-name initial) and is otherwise left blank rather than
 * guessed from the first name.
 */
export type T4EmployeeNameParts = {
  /** Surname, uppercased for the "capital letters" segment. */
  lastName: string;
  /** Given name(s) as stored, trimmed. */
  firstName: string;
  /** Single uppercase initial, or "" when not on file. */
  initial: string;
};

const clean = (v?: string | null) => (v ?? "").replace(/\s+/g, " ").trim();

export function t4EmployeeNameParts(input: {
  firstName?: string | null;
  lastName?: string | null;
  initial?: string | null;
}): T4EmployeeNameParts {
  const initial = clean(input.initial).replace(/[^A-Za-zÀ-ÖØ-öø-ÿ]/g, "");
  return {
    lastName: clean(input.lastName).toUpperCase(),
    firstName: clean(input.firstName),
    initial: initial ? initial.charAt(0).toUpperCase() : "",
  };
}

/** One-line surname-first display, e.g. "FICTIONAL, Ava" / "VAN DER BERG, Mary Jane M". */
export function t4EmployeeNameDisplay(input: {
  firstName?: string | null;
  lastName?: string | null;
  initial?: string | null;
}): string {
  const p = t4EmployeeNameParts(input);
  const given = [p.firstName, p.initial].filter(Boolean).join(" ");
  if (p.lastName && given) return `${p.lastName}, ${given}`;
  return p.lastName || given;
}
