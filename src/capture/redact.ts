// CREDENTIAL_PATTERN is shared with kemory-cli internal/hook/redact.go; keep the two in step.
// AUTH_HEADER and AUTH_TOKEN come from kemory-plugin plugin/scripts/redact.py.
// This file added an optional quote and backslash after the keyword and an optional backslash
// before the value, so "api_key": "..." and escaped JSON are caught, and an optional "Bearer "
// before the value, so {"token": "Bearer ..."} is still redacted whole; kemory-cli
// internal/hook/redact.go must take the same change.
// The assignment is ':', '=' or '=>' (PHP arrays, Ruby hashes, Perl's fat comma). A JavaScript
// arrow function whose parameter is a keyword (`token => token.trim()`) is redacted too: a missed
// password is worse.
const CREDENTIAL_PATTERN =
  /(bearer\s+[\w\-.]{8,}|(?:api[_-]?key|api[_-]?token|access[_-]?token|auth[_-]?token|token|secret|password|passwd|pwd)\\?["']?\s*[:=]>?\s*\\?["']?(?:bearer\s+)?[^\s"',;}]{6,}|sk-[A-Za-z0-9]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,}|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}|-----BEGIN[^-]+PRIVATE KEY-----)/;

// The end of an escape: \n, \r, \t or \uXXXX from JSON, or a percent-escape. Its last character
// can be a letter, so (?<![a-z]) alone would refuse a header name that follows it.
const AFTER_ESCAPE = String.raw`(?<=\\[nrt])|(?<=\\u[0-9a-f]{4})|(?<=%[0-9a-f]{2})`;
// An Authorization header up to its scheme word, also as HTTP_AUTHORIZATION or
// Proxy-Authorization. The name may be quoted, with backslashes in nested JSON, and the separator
// is ':', '=', '=>', ',' after a quoted name, or blanks before a quote. A match never crosses a
// line.
const AUTH_HEADER = String.raw`(?:(?<![a-z])|${AFTER_ESCAPE})authorization(?:\\{0,32}["']?\]?[ \t]{0,16}[:=]>?|\\{0,32}["'][ \t]{0,16},|[ \t]{1,16}(?=\\{0,32}["']))[ \t]{0,16}\\{0,32}["']?`;
// Group 1 is the value, the only part redacted. It may not start with $, < or {, which mark a
// placeholder. The final {5,} is uncapped so that no tail of a long value is left in clear.
const AUTH_TOKEN = String.raw`${AUTH_HEADER}token[ \t]{1,16}([^\s"'\\,;$<{][^\s"'\\,;]{5,})`;
// "token" also starts ordinary sentences, so a value counts only with a digit, '=', a ':' with
// more after it, or a lower-case letter followed later by an upper-case one. No i flag: under it
// the last rule would match any two letters. It is anchored to stay linear on a long word.
const TOKEN_SHAPE = /[0-9=]|:.|^[^a-z]*[a-z][^A-Z]*[A-Z]/s;

/** Replaces credentials in free text with [REDACTED]. */
export function redact(text: string): string {
  // AUTH_TOKEN is not a branch of CREDENTIAL_PATTERN, and not a second pass: a branch wins the
  // leftmost match and can leave a later secret in clear. Both run on the original text and their
  // spans are merged. New RegExps per call: a shared /g regex would carry lastIndex between calls.
  const spans: [number, number][] = [];
  for (const match of text.matchAll(new RegExp(CREDENTIAL_PATTERN.source, "gi"))) {
    spans.push([match.index, match.index + match[0].length]);
  }
  const authToken = new RegExp(AUTH_TOKEN, "gi");
  let match = authToken.exec(text);
  while (match) {
    const value = match[1] as string; // Safe: group 1 is part of every AUTH_TOKEN match.
    const start = authToken.lastIndex - value.length;
    if (TOKEN_SHAPE.test(value)) {
      spans.push([start, authToken.lastIndex]);
    } else {
      // A header may start inside the refused value.
      authToken.lastIndex = start;
    }
    match = authToken.exec(text);
  }
  spans.sort(([a], [b]) => a - b);

  const merged: [number, number][] = [];
  for (const [start, end] of spans) {
    const last = merged.at(-1);
    if (last && start < last[1]) {
      last[1] = Math.max(last[1], end);
    } else {
      merged.push([start, end]);
    }
  }

  let out = "";
  let copied = 0;
  for (const [start, end] of merged) {
    out += `${text.slice(copied, start)}[REDACTED]`;
    copied = end;
  }
  return out + text.slice(copied);
}
