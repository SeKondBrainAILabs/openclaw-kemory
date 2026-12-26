// Same pattern as kemory-cli internal/hook/redact.go; keep the two in step.
// This file added an optional quote and backslash after the keyword and an optional backslash
// before the value, so "api_key": "..." and escaped JSON are caught, and an optional "Bearer "
// before the value, so {"token": "Bearer ..."} is still redacted whole; kemory-cli
// internal/hook/redact.go must take the same change.
// The assignment is ':', '=' or '=>' (PHP arrays, Ruby hashes, Perl's fat comma). A JavaScript
// arrow function whose parameter is a keyword (`token => token.trim()`) is redacted too: a missed
// password is worse.
// JSON nested in JSON strings (more backslashes, line breaks written as \n) is matched by
// NESTED_ASSIGNMENT below, not by a wider separator here: in 'secret:\n  db_password: ...' a wider
// one takes 'db_password:' as the value of 'secret' and leaves the password in clear.
const CREDENTIAL_PATTERN =
  /(bearer\s+[\w\-.]{8,}|(?:api[_-]?key|api[_-]?token|access[_-]?token|auth[_-]?token|token|secret|password|passwd|pwd)\\?["']?\s*[:=]>?\s*\\?["']?(?:bearer\s+)?[^\s"',;}]{6,}|sk-[A-Za-z0-9]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,}|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}|-----BEGIN[^-]+PRIVATE KEY-----)/;

// The caps on backslashes and whitespace bound the scan.
const NESTED_ASSIGNMENT =
  /(?:api[_-]?key|api[_-]?token|access[_-]?token|auth[_-]?token|token|secret|password|passwd|pwd)\\{0,32}["']?(?:\s|\\{1,32}[nrt]){0,256}[:=]>?(?:\s|\\{1,32}[nrt]){0,256}\\{0,32}["']?(?:bearer\s+)?[^\s"',;}]{6,}/;

/** Replaces credentials in free text with [REDACTED]. */
export function redact(text: string): string {
  // Both patterns search the original text: replacing one first could consume a keyword that the
  // other needs.
  const spans = [CREDENTIAL_PATTERN, NESTED_ASSIGNMENT]
    .flatMap((pattern) => [...text.matchAll(new RegExp(pattern.source, "gi"))])
    .map((match) => ({ start: match.index, end: match.index + match[0].length }))
    .sort((a, b) => a.start - b.start);

  let out = "";
  let end = 0;
  for (const span of spans) {
    // An overlapping span only extends the [REDACTED] already written.
    if (span.start >= end) {
      out += `${text.slice(end, span.start)}[REDACTED]`;
    }
    end = Math.max(end, span.end);
  }
  return out + text.slice(end);
}
