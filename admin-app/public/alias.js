// Pure helper — no Firebase imports. This is a deliberate copy of
// candidate-app/public/alias.js, not a cross-directory import: AD-7 requires
// candidate-app and admin-app to be separate deployable units (each Firebase
// Hosting target only ships the files under its own `public/` directory), so
// admin-app cannot reach into candidate-app/public at runtime after deploy.
// The logic itself is reused as-is (spec-1-1-1-3's Boundaries: "Reuse
// alias.js's buildAliasEmail/normalizePhone as-is") — only the file's
// location is duplicated, not its behavior. Keep both copies identical if
// either ever changes.
//
// Single source of truth (per copy) for the phone-to-email-alias bridge
// (AD-11): the Auth account's email is a synthesized alias derived from the
// phone number; the real phone number is never used as the Auth identifier
// itself and is stored only as a `candidates/{uid}` profile field.

export const ALIAS_DOMAIN = 'candidates.mauriexam.internal';

/**
 * Normalizes a phone number to digits only (strips spaces, dashes,
 * parentheses, and a leading "+"), so "+222 12 34 56 78" and
 * "22212345678" resolve to the same Auth account and are treated as the
 * same registered phone number.
 */
export function normalizePhone(phone) {
  return String(phone ?? '').replace(/[^0-9]/g, '');
}

/**
 * Builds the synthesized Auth alias email for a phone number (AD-11).
 * Throws an Error with message "invalid-phone" if the phone number doesn't
 * normalize to a plausible digit string (fewer than 8 digits).
 */
export function buildAliasEmail(phone) {
  const digits = normalizePhone(phone);
  if (digits.length < 8) {
    throw new Error('invalid-phone');
  }
  return `${digits}@${ALIAS_DOMAIN}`;
}
