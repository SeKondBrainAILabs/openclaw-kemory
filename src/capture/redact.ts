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
// USER_FLAG below follows kemory-plugin plugin/scripts/redact.py.
const CREDENTIAL_PATTERN =
  /(bearer\s+[\w\-.]{8,}|(?:api[_-]?key|api[_-]?token|access[_-]?token|auth[_-]?token|token|secret|password|passwd|pwd)\\?["']?\s*[:=]>?\s*\\?["']?(?:bearer\s+)?[^\s"',;}]{6,}|sk-[A-Za-z0-9]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,}|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}|-----BEGIN[^-]+PRIVATE KEY-----)/;

// The caps on backslashes and whitespace bound the scan.
const NESTED_ASSIGNMENT =
  /(?:api[_-]?key|api[_-]?token|access[_-]?token|auth[_-]?token|token|secret|password|passwd|pwd)\\{0,32}["']?(?:\s|\\{1,32}[nrt]){0,256}[:=]>?(?:\s|\\{1,32}[nrt]){0,256}\\{0,32}["']?(?:bearer\s+)?[^\s"',;}]{6,}/;

// The password in a user:password argument of -u, -U, --user or --proxy-user (curl and the like), on
// any command: aliases, $CURL and prose leak it too. The flag ends a short cluster (-sSu), takes
// spaces, '=' or list commas before the value, or has it glued on (-uadmin:pw). Only the password is
// redacted: the one group that matched, chosen by how the value is quoted (JSON-escaped quote,
// double, single, or none before the user name). A quote glued to the flag must be followed by a
// user name character, or the closing quote of "-u" would read as an opening one and take the prose
// after it. Left alone: uid:gid numbers, and in place of the password a '//' (URL) or a reference.
// It is its own pattern, not a branch of CREDENTIAL_PATTERN: a branch there would win the leftmost
// match and leak a later secret. It is case-sensitive, and every quantifier is bounded.
//
// Any command's -u counts, so the text after the first ':' also goes from harmless values such as
// docker's -u node:node or rsync -avu host:/path. Best-effort, these still pass: a key as the user
// name with an empty password, an all-digit pair, a password shaped like a reference or starting
// with '//', unusual quoting or backslash escapes, other joins (a line break, a space after '='), a
// value glued to a cluster, more than 8 letters before the u, a user name over 256 characters, the
// part of a password past 4096. A quote glued to the flag may be followed by any non-ASCII non-space,
// as upstream's Unicode \w has no short JavaScript form without the u flag.

// What may not follow the end of an argument.
const ARG_END = String.raw`(?![^\s"'\x60\\])`;
// In place of the password: a URL's '//', or a reference ($(...), ${...}, a whole $UPPER_CASE,
// <name>, {name}).
const NOT_REF =
  String.raw`(?!//|\\?["']?(?:\$[({]` +
  String.raw`|(?:\$[A-Z_][A-Z0-9_]{0,63}|<[^<>\s]{1,64}>|\{[^{}\s]{1,64}\})${ARG_END}))`;
const USER_FLAG = new RegExp(
  [
    // The flag, not the tail of a longer word; it may follow a literal \n.
    String.raw`(?:(?<![\w-])|(?<=\\[nrt]))`,
    "(?:(?:-[A-Za-z0-9]{0,8}[uU]|--(?:proxy-)?user)",
    String.raw`(?:[ \t]{1,16}|=|\\?["'][ \t]{0,16},\s{0,16}(?=\\?["'])|(?=\\?["'](?!\s)[\w$.@%+\x80-\uffff-]))`,
    "|-[uU](?=[A-Za-z0-9$:]))",
    // Not a uid:gid pair.
    String.raw`(?!\\?["']?[0-9]{1,10}:[0-9]{1,10}${ARG_END})`,
    // user:password inside one pair of quotes: \"...\", "..." or '...'.
    String.raw`(?:\\"[^":\n]{0,256}:${NOT_REF}([^"\n]{1,4096})`,
    String.raw`|"[^":\n]{0,256}:${NOT_REF}((?:\\[^\n]|[^"\\\n]){1,4096})`,
    String.raw`|\\?'[^':\n]{0,256}:${NOT_REF}([^'\n]{1,4096})`,
    // No quote around the pair; the user name, the password or both may have their own.
    String.raw`|(?:\\"[^":\n]{0,256}\\"|"[^":\n]{0,256}"|'[^':\n]{0,256}')?`,
    String.raw`[^\s:"'\x60]{0,256}:${NOT_REF}`,
    String.raw`((?:\\"[^"\n]{1,4096}\\"|"(?:\\[^\n]|[^"\\\n]){1,4096}"|'[^'\n]{1,4096}'`,
    String.raw`|\\[^\n]|[^\s"'\x60\\]){1,4096}))`,
  ].join(""),
  "g",
);

// matchAll works on a copy of the regex, so sharing this one carries no lastIndex between calls.
const EVERY_CREDENTIAL = new RegExp(CREDENTIAL_PATTERN.source, "gi");
const EVERY_NESTED = new RegExp(NESTED_ASSIGNMENT.source, "gi");

/** Replaces credentials in free text with [REDACTED]. */
export function redact(text: string): string {
  const spans: [number, number][] = [];
  // All patterns search the original text: replacing one's matches first could consume a keyword
  // that another needs.
  for (const match of [...text.matchAll(EVERY_CREDENTIAL), ...text.matchAll(EVERY_NESTED)]) {
    spans.push([match.index, match.index + match[0].length]);
  }
  for (const match of text.matchAll(USER_FLAG)) {
    // Exactly one group matches, and it always ends the match; join reads the others as "".
    const password = match.slice(1).join("");
    const end = match.index + match[0].length;
    spans.push([end - password.length, end]);
  }
  spans.sort((a, b) => a[0] - b[0]);

  let out = "";
  let pos = 0;
  for (const [start, end] of spans) {
    // A span that starts inside the previous one extends it.
    if (start >= pos) out += `${text.slice(pos, start)}[REDACTED]`;
    pos = Math.max(pos, end);
  }
  return out + text.slice(pos);
}
