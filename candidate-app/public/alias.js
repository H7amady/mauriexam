// Pure helper — no Firebase imports — so it is importable both by
// status.js (browser, via a relative import) and by the Node test suite
// (test/activation.test.mjs) without pulling in the CDN-only Firebase SDK
// modules that status.js and firebase-config.js depend on. (A duplicate of
// this file also lives at admin-app/public/alias.js — see that copy's header
// comment for why: AD-7 keeps candidate-app and admin-app separate
// deployable units, so admin-app's createCandidateAccount can't reach into
// candidate-app/public at runtime.)
//
// Single source of truth for the phone-to-email-alias bridge (AD-11): the
// Auth account's email is a synthesized alias derived from the phone
// number; the real phone number is never used as the Auth identifier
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
