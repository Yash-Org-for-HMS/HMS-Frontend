// Client-side form validation mirroring the backend rules, so a bad request
// never leaves the browser and errors show inline rather than as a post-submit
// toast.
//
//   const errs = validate(formData, { phone: [required("Phone"), isPhone] });
//   if (hasErrors(errs)) { setErrors(errs); return; }
//
// A rule returns "" when the value is acceptable, or a message when not. Rules
// run in order and the first failure wins, so put `required(...)` first.

export type Rule = (value: unknown) => string;
export type Rules<T> = Partial<Record<keyof T, Rule[]>>;
export type Errors<T> = Partial<Record<keyof T, string>>;

// Mirrors the backend EMAIL_REGEX and the existing Login.tsx check.
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// Digits, spaces, +, -, parentheses; 6–20 chars of content. Matches backend.
// Mirrors the backend (src/utils/validation.ts) so the form and the API agree.
// The old rule counted CHARACTERS, not digits, so "      ", "((((((" and
// "------" were all accepted as phone numbers. Formatting characters are still
// allowed; there just has to be a real number underneath.
const PHONE_SHAPE = /^[+]?[\d\s()-]+$/;
const PHONE_MIN_DIGITS = 10;   // Indian mobile
const PHONE_MAX_DIGITS = 15;   // E.164 maximum
export const PHONE_MAX_LENGTH = 20;  // input maxLength, incl. formatting chars

const isBlank = (v: unknown) =>
  v === undefined || v === null || (typeof v === "string" && v.trim() === "");

/** Field must be present and non-blank. */
export const required =
  (label = "This field"): Rule =>
  (v) =>
    isBlank(v) ? `${label} is required` : "";

/** Valid email format. Empty passes - combine with `required` when mandatory. */
export const isEmail: Rule = (v) =>
  isBlank(v) || EMAIL_REGEX.test(String(v).trim()) ? "" : "Enter a valid email address";

/** Valid phone format. Empty passes - combine with `required` when mandatory. */
export const isPhone: Rule = (v) => {
  if (isBlank(v)) return "";
  const s = String(v).trim();
  if (!PHONE_SHAPE.test(s)) return "Enter a valid phone number";
  const digits = (s.match(/\d/g) || []).length;
  if (digits < PHONE_MIN_DIGITS) return `Phone number needs at least ${PHONE_MIN_DIGITS} digits`;
  if (digits > PHONE_MAX_DIGITS) return `Phone number can have at most ${PHONE_MAX_DIGITS} digits`;
  return "";
};

/**
 * Why a password being SET is too weak, or "" if it will do - the same rule the
 * server applies (credentialRules.passwordProblem): 8 to 72 characters, with a
 * capital and a small letter, a number and a symbol.
 */
export const passwordIssue = (p: string): string =>
  p.length < 8 ? "At least 8 characters"
  : new TextEncoder().encode(p).length > 72 ? "At most 72 characters"
  : !/[A-Z]/.test(p) || !/[a-z]/.test(p) || !/\d/.test(p) || !/[^A-Za-z0-9]/.test(p) ? "Use a capital letter, a small letter, a number and a symbol"
  : "";

/** Form rule: an optional password, checked only when one is typed. */
export const strongPassword =
  (label = "Password"): Rule =>
  (v) => {
    if (isBlank(v)) return "";
    const issue = passwordIssue(String(v));
    return issue ? `${label}: ${issue.toLowerCase()}` : "";
  };

export const minLen =
  (n: number, label = "This field"): Rule =>
  (v) =>
    isBlank(v) || String(v).trim().length >= n ? "" : `${label} must be at least ${n} characters`;

/** A finite number ≥ 0 (empty passes). Used for prices, quantities, amounts. */
export const isNonNegativeNumber: Rule = (v) => {
  if (isBlank(v)) return "";
  const n = Number(v);
  if (!Number.isFinite(n)) return "Enter a valid number";
  return n >= 0 ? "" : "Value cannot be negative";
};

/** Strictly greater than zero. For prices where 0 means "never configured"
 *  rather than "free" - a 0 there bills nothing but still has to be settled. */
export const isPositiveNumber: Rule = (v) => {
  if (isBlank(v)) return "";
  const n = Number(v);
  if (!Number.isFinite(n)) return "Enter a valid number";
  return n > 0 ? "" : "Must be greater than 0";
};

export const min =
  (limit: number): Rule =>
  (v) => {
    if (isBlank(v)) return "";
    const n = Number(v);
    if (!Number.isFinite(n)) return "Enter a valid number";
    return n >= limit ? "" : `Value must be at least ${limit}`;
  };

export const max =
  (limit: number): Rule =>
  (v) => {
    if (isBlank(v)) return "";
    const n = Number(v);
    if (!Number.isFinite(n)) return "Enter a valid number";
    return n <= limit ? "" : `Value must be at most ${limit}`;
  };

/** Cross-field equality (e.g. confirm-password). */
export const match =
  (other: unknown, label = "Values"): Rule =>
  (v) =>
    v === other ? "" : `${label} do not match`;

/** Run a rule set against a values object; returns a { field: message } map of failures only. */
export function validate<T extends Record<string, unknown>>(values: T, rules: Rules<T>): Errors<T> {
  const errors: Errors<T> = {};
  (Object.keys(rules) as (keyof T)[]).forEach((field) => {
    const fieldRules = rules[field];
    if (!fieldRules) return;
    for (const rule of fieldRules) {
      const message = rule(values[field]);
      if (message) {
        errors[field] = message;
        break; // first failing rule wins
      }
    }
  });
  return errors;
}

export function hasErrors<T>(errors: Errors<T>): boolean {
  return Object.keys(errors).length > 0;
}
