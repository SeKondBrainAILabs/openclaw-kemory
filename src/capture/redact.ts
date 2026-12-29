// CREDENTIAL_PATTERN is shared with kemory-cli internal/hook/redact.go; keep the two in step.
// AUTH_HEADER and the Authorization: Token rule come from kemory-plugin plugin/scripts/redact.py.
// This file added an optional quote and backslash after the keyword and an optional backslash
// before the value, so "api_key": "..." and escaped JSON are caught, and an optional "Bearer "
// before the value, so {"token": "Bearer ..."} is still redacted whole; kemory-cli
// internal/hook/redact.go must take the same change.
// The assignment is ':', '=' or '=>' (PHP arrays, Ruby hashes, Perl's fat comma). A JavaScript
// arrow function whose parameter is a keyword (`token => token.trim()`) is redacted too: a missed
// password is worse.
// Go's ':=' has its own pattern, DECLARED, below: ':=' in the separators here would take
// 'token := &oauth2.Token{AccessToken:' as the assignment and leave the value inside in clear.
// JSON nested in JSON strings (more backslashes, line breaks written as \n) is matched by
// NESTED_ASSIGNMENT below, not by a wider separator here: in 'secret:\n  db_password: ...' a wider
// one takes 'db_password:' as the value of 'secret' and leaves the password in clear.
// USER_FLAG below follows kemory-plugin plugin/scripts/redact.py.
// KEY_NAME, STRIPE_KEY, URL_PASSWORD and the Authorization: Basic rule follow kemory-cli
// internal/hook/redact.go (secretKeyword, stripeKey, urlPassword, authBasic). The Basic rule goes
// further here: its value has no upper cap, where kemory-cli stops at 512 characters and leaves the
// tail, and the next header is also looked for inside a value that was redacted. kemory-cli does not
// have the AWS_SECRET rule.
// GOOGLE_API_KEY, GITLAB_PAT, the suffixed-name patterns and QUOTED_VALUE follow kemory-cli
// internal/hook/redact.go (googleAPIKey, gitlabPAT, suffixed, deepSuffixed and the quoted-value
// branch of secret). Two differences: the closing quote stays in the text, where kemory-cli redacts
// it, and a name inside a quoted value or a suffixed name's value is matched too.
// keyBlockSpans and puttySpans follow kemory-cli internal/hook/redact.go (redactKeyBlocks,
// redactPuTTY), and return spans on the original text where kemory-cli replaces the text first.
// Known limits, as there:
// - With no END line, a last line under 16 characters and lines with a prefix such as '> ' stay.
// - In a PuTTY key, a blank line that holds a prefix ('>' in a quoted reply), or a ninth blank
//   line in a row, uses up the Private-Lines count, so the last key lines can stay. A header that
//   states more lines than it has, such as one in prose just before a key, can use up the key's own
//   header: 'Private-Lines: 1' right before 'Private-Lines: 2' leaves both key lines.
// - ssh.com keys ('---- BEGIN SSH2 ENCRYPTED PRIVATE KEY ----') are not matched.

// An assignment and its value, after a name: as written, and in nested JSON. A HEAD stops before
// the value's opening quote; a SEPARATOR takes that quote too.
const PLAIN_HEAD = String.raw`\\?["']?\s*[:=]>?\s*\\?`;
// The caps on backslashes and whitespace bound the scan.
const NESTED_HEAD = String.raw`\\{0,32}["']?(?:\s|\\{1,32}[nrt]){0,256}[:=]>?(?:\s|\\{1,32}[nrt]){0,256}\\{0,32}`;
const PLAIN_SEPARATOR = `${PLAIN_HEAD}["']?`;
const NESTED_SEPARATOR = `${NESTED_HEAD}["']?`;
const VALUE = String.raw`(?:bearer\s+)?[^\s"',;}]{6,}`;
const KEYWORDS =
  "api[_-]?key|api[_-]?token|access[_-]?token|auth[_-]?token|token|secret|password|passwd|pwd";

const CREDENTIAL_PATTERN = new RegExp(
  String.raw`(bearer\s+[\w\-.]{8,}|(?:${KEYWORDS})${PLAIN_SEPARATOR}${VALUE}|sk-[A-Za-z0-9]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,}|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}|-----BEGIN[^-]+PRIVATE KEY-----)`,
);

const NESTED_ASSIGNMENT = new RegExp(`(?:${KEYWORDS})${NESTED_SEPARATOR}${VALUE}`);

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

// The end of an escape: \n, \r, \t or \uXXXX from JSON, or a percent-escape. Its last character
// can be a letter, so (?<![a-z]) alone would refuse a header name that follows it.
const AFTER_ESCAPE = String.raw`(?<=\\[nrt])|(?<=\\u[0-9a-f]{4})|(?<=%[0-9a-f]{2})`;
// SK_DASHED and GITHUB_PAT are kemory-cli internal/hook/redact.go's skDashed and githubPAT.
// sk- keys with '-' or '_' after the prefix (OpenAI project and service-account, Anthropic). As a
// branch it would take the start of a JWT joined to an sk- name and leave the rest in clear.
const SK_DASHED = new RegExp(String.raw`(?:\b|${AFTER_ESCAPE})sk-[a-z0-9_-]{16,}`, "gi");
// GitHub fine-grained tokens. As a branch it would take a 'Bearer' glued to the token and leave the
// value after it in clear. Case-sensitive, so GITHUB_PAT_ names stay.
const GITHUB_PAT = /github_pat_[A-Za-z0-9]{16,}_[A-Za-z0-9]{32,}/g;
// An Authorization header up to its scheme word, also as HTTP_AUTHORIZATION or
// Proxy-Authorization. The name may be quoted, with backslashes in nested JSON, and the separator
// is ':', '=', '=>', ':=', ',' after a quoted name, or blanks before a quote. A match never crosses
// a line.
const AUTH_HEADER = String.raw`(?:(?<![a-z])|${AFTER_ESCAPE})authorization(?:\\{0,32}["']?\]?[ \t]{0,16}(?::=|[:=]>?)|\\{0,32}["'][ \t]{0,16},|[ \t]{1,16}(?=\\{0,32}["']))[ \t]{0,16}\\{0,32}["']?`;
// What follows the scheme word. Group 1 is the value, the only part redacted. It may not start
// with $, < or {, which mark a placeholder. The final {5,} is uncapped so that no tail of a long
// value is left in clear.
const AUTH_VALUE = String.raw`[ \t]{1,16}([^\s"'\\,;$<{][^\s"'\\,;]{5,})`;
// "token" also starts ordinary sentences, so a value counts only with a digit, '=', a ':' with
// more after it, or a lower-case letter followed later by an upper-case one. No i flag: under it
// the last rule would match any two letters. It is anchored to stay linear on a long word.
const TOKEN_SHAPE = /[0-9=]|:.|^[^a-z]*[a-z][^A-Z]*[A-Z]/s;
// The same for "basic", which also takes the characters of base64 and of a plain user:password.
const BASIC_SHAPE = /[0-9+/=:@!#%&*]|^[^a-z]*[a-z][^A-Z]*[A-Z]/s;
const AUTH_SCHEMES: [scheme: string, shape: RegExp][] = [
  ["token", TOKEN_SHAPE],
  ["basic", BASIC_SHAPE],
];

// Names that end in "key": SECRET...KEY (AWS_SECRET_ACCESS_KEY), PRIVATE_KEY, ACCESS_KEY and
// ACCOUNT_KEY. Own patterns, not more keywords in the two above: a longer match there wins the
// leftmost match, and in 'access_key: password="..."' the password would be left in clear.
const KEY_NAME = `(?:secret[a-z0-9_-]{0,24}?key|(?:private|access|account)[_-]?key)`;
const KEY_ASSIGNMENT = new RegExp(`${KEY_NAME}${PLAIN_SEPARATOR}${VALUE}`, "gi");
const NESTED_KEY_ASSIGNMENT = new RegExp(`${KEY_NAME}${NESTED_SEPARATOR}${VALUE}`, "gi");
// A quoted value, blanks included, up to but not including its closing quote. In nested JSON the
// backslashes that escape that quote count toward the 256.
const QUOTED_VALUE = String.raw`(?:"[^"\n]{6,256}(?=")|'[^'\n]{6,256}(?='))`;
const QUOTED_NAME = `(?:${KEYWORDS}|${KEY_NAME})`;
// The value, group 1, is only looked ahead at: in 'read -p "Password: " pw; export SECRET="..."' the
// prompt's closing quote reads as an opening one, and a match that consumed that "value" would take
// the next name with it and leave its secret in clear.
const QUOTED_ASSIGNMENTS = [PLAIN_HEAD, NESTED_HEAD].map(
  (head) => new RegExp(`${QUOTED_NAME}${head}(?=(${QUOTED_VALUE}))`, "gi"),
);
// Upper-case names with a suffix, such as DB_PASSWORD_PROD or SECRET_KEY_BASE. Case-sensitive, so
// that names like password_field stay. A TOKEN name with a number of up to 64 digits is a count
// (TOKEN_COUNT=123456), not a credential.
const SUFFIX = "(?:[0-9]{1,4}(?:_[A-Z0-9]{1,16}){0,6}|(?:_[A-Z0-9]{1,16}){1,6})";
const TOKEN_NAME = `(?:API_?TOKEN|ACCESS_?TOKEN|AUTH_?TOKEN|TOKEN)${SUFFIX}`;
const SECRET_NAME = `(?:API_?KEY|PRIVATE_?KEY|ACCESS_?KEY|ACCOUNT_?KEY|SECRET|PASSWORD|PASSWD|PWD)${SUFFIX}`;
const NOT_COUNT = String.raw`(?![0-9]{1,64}(?![^\s"',;}]))`;
// The value is only looked ahead at, so the scan resumes where it starts: a name with an empty value
// takes the next line's name as its value, and a match that consumed it would leave that name's
// secret in clear. Group 1 is a whole quoted value. Group 2 is only the start of an unquoted one,
// and VALUE_REST reads the rest once for all the names inside it, which keeps the scan linear.
const SUFFIXED_VALUE_START = String.raw`(?:(${QUOTED_VALUE})|(["']?[^\s"',;}]{6}))`;
const VALUE_REST = /[^\s"',;}]*/y;
const SUFFIXED_ASSIGNMENTS = [PLAIN_HEAD, NESTED_HEAD].flatMap((head) =>
  [
    [TOKEN_NAME, NOT_COUNT],
    [SECRET_NAME, ""],
  ].map(([name, guard]) => new RegExp(`${name}${head}(?=${guard}${SUFFIXED_VALUE_START})`, "g")),
);

/** Each suffixed name with its value, also a name that is inside another name's value. */
function suffixedSpans(text: string): [number, number][] {
  const spans: [number, number][] = [];
  for (const pattern of SUFFIXED_ASSIGNMENTS) {
    let readTo = 0;
    for (const match of text.matchAll(pattern)) {
      const [head, quoted, start = ""] = match;
      let end = match.index + head.length + (quoted ?? start).length;
      // An unquoted value that starts before readTo ends there at the latest, already covered.
      if (quoted === undefined && end > readTo) {
        VALUE_REST.lastIndex = end;
        VALUE_REST.test(text);
        end = readTo = VALUE_REST.lastIndex;
      }
      spans.push([match.index, end]);
    }
  }
  return spans;
}
const GOOGLE_API_KEY = /AIza[0-9A-Za-z_-]{35}/g;
const GITLAB_PAT = /glpat-[A-Za-z0-9_.-]{20,}/g;
// A Go declaration, name := value, also inside a conversion such as []byte("..."). Literals in other
// calls, such as aws.String("..."), are not covered. The caps bound the scan.
const GAP = String.raw`(?:\s|\\{1,32}[nrt])`;
const GO_CONVERSION = String.raw`(?:(?:(?:\[[0-9]{0,8}\](?:byte|rune)|string)\(${GAP}{0,16}){1,2}\\{0,32})?`;
const DECLARED_HEAD = String.raw`\\{0,32}["']?${GAP}{0,256}:=${GAP}{0,256}\\{0,32}${GO_CONVERSION}`;
const DECLARED = new RegExp(
  `${QUOTED_NAME}${DECLARED_HEAD}(?:${QUOTED_VALUE}|["']?${VALUE})`,
  "gi",
);
// An AWS secret access key where the patterns above see no assignment: after its name written with
// blanks or with no ':' or '=' ('aws configure', console text, XML), or after its access key ID
// (CSV, table). Only group 1, the key, is redacted; it ends the match. Its exact length of 40 keeps
// prose out.
const AWS_SECRET =
  /(?:secret[ \t_-]?access[ \t_-]?key(?:[ \t]{1,16}is)?(?:[ \t]{0,16}\[[^\]\r\n]{0,64}\])?|(?:AKIA|ASIA)[A-Z0-9]{16})(?:\\[nrt]|[^A-Za-z0-9/+]){1,40}([A-Za-z0-9/+]{40})(?![A-Za-z0-9/+=])/gi;
// A Stripe secret or restricted key, live or test. No lower-case letter may sit right before it,
// so risk_test_... names stay. No i flag: under it RK_LIVE_... constants would be redacted.
const STRIPE_KEY = new RegExp(
  `(?:(?<![a-z])|${AFTER_ESCAPE})[sr]k_(?:live|test)_[A-Za-z0-9]{20,}`,
  "g",
);
// The password in scheme://user:password@host. Only group 1 is redacted; the '@' after it ends the
// match. Every part is capped: with an uncapped scheme the scan is quadratic.
const URL_PASSWORD = /\b[a-z][a-z0-9+.-]{0,31}:\/\/[^\s:/]{0,256}:([^\s/?#]{1,256})@/gi;

// A private key is secret in its body, not its header. The BEGIN and END lines of PEM, OpenSSH
// and PGP keys:
const KEY_BEGIN = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----/gi;
// Where an END line could start; KEY_END then checks it. The split keeps the search in the window.
const KEY_END_START = /-----END /gi;
const KEY_END = /-----END [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----/iy;
// What follows a BEGIN line with no END line: base64 runs and PEM/PGP header lines, separated by
// whitespace or a literal backslash-r/n/t. The header names are listed on purpose: a general
// 'Name:' would take ordinary lines.
const KEY_TAIL =
  /(?:(?:\s|\\{1,32}[rnt])+(?:[A-Za-z0-9+/=]{16,}|(?:Proc-Type|DEK-Info|Version|Comment|Hash|Charset):[^\n]*))*/iy;
// Caps the search for an END line per BEGIN line (a 4096-bit RSA key is about 3.3 KB), so a text
// full of unterminated headers stays cheap.
const KEY_SCAN_CHARS = 16384;

// A PuTTY .ppk file has no BEGIN line. It states how many lines its private part has, so those are
// taken whatever their prefix, with the Private-MAC (Private-Hash in v1) line if it follows. A line
// break is real or escaped, and up to 8 blank lines after it are part of it.
const PUTTY_SPACE = String.raw`(?:[ \t]|\\+t)`;
const PUTTY_EOL = String.raw`(?:\r?\n|(?:\\{1,32}r)?\\{1,32}n|\\{1,32}r|\r)`;
const PUTTY_BREAKS = `${PUTTY_EOL}(?:${PUTTY_SPACE}{0,64}${PUTTY_EOL}){0,8}`;
const PUTTY_HEADER = new RegExp(String.raw`Private-Lines:${PUTTY_SPACE}*(\d{1,3})\b`, "gi");
const PUTTY_BREAK = new RegExp(PUTTY_BREAKS, "g");
const PUTTY_MAC = new RegExp(
  String.raw`${PUTTY_BREAKS}[^\r\n]{0,64}?Private-(?:MAC|Hash):${PUTTY_SPACE}*[0-9a-f]{0,128}`,
  "iy",
);

/** Where the key block whose BEGIN line ends at `beginEnd` ends. */
function keyBlockEnd(text: string, beginEnd: number): number {
  // An END line may start at the limit and end past it.
  const window = text.slice(beginEnd, beginEnd + KEY_SCAN_CHARS + "-----END ".length);
  for (const match of window.matchAll(KEY_END_START)) {
    if (match.index > KEY_SCAN_CHARS) break;
    KEY_END.lastIndex = beginEnd + match.index;
    if (KEY_END.test(text)) return KEY_END.lastIndex;
  }
  // No END line: the BEGIN line and what follows it. KEY_TAIL also matches nothing, so it never
  // fails.
  KEY_TAIL.lastIndex = beginEnd;
  KEY_TAIL.test(text);
  return KEY_TAIL.lastIndex;
}

/** The private-key blocks, BEGIN line to END line. A BEGIN line inside one is not looked at. */
function keyBlockSpans(text: string): [number, number][] {
  const spans: [number, number][] = [];
  KEY_BEGIN.lastIndex = 0;
  let match = KEY_BEGIN.exec(text);
  while (match) {
    const end = keyBlockEnd(text, KEY_BEGIN.lastIndex);
    spans.push([match.index, end]);
    KEY_BEGIN.lastIndex = end;
    match = KEY_BEGIN.exec(text);
  }
  return spans;
}

/** Each PuTTY key's Private-Lines header, private lines and MAC line. */
function puttySpans(text: string): [number, number][] {
  const spans: [number, number][] = [];
  PUTTY_HEADER.lastIndex = 0;
  let header = PUTTY_HEADER.exec(text);
  while (header) {
    const lines = Number(header[1]);
    let end = PUTTY_HEADER.lastIndex;
    if (lines > 0) {
      // The body ends where the break after its last line starts, or with the text when there are
      // fewer lines.
      PUTTY_BREAK.lastIndex = end;
      let next = PUTTY_BREAK.exec(text);
      for (let seen = 0; next && seen < lines; seen += 1) next = PUTTY_BREAK.exec(text);
      end = next ? next.index : text.length;
    }
    PUTTY_MAC.lastIndex = end;
    if (PUTTY_MAC.test(text)) end = PUTTY_MAC.lastIndex;
    spans.push([header.index, end]);
    // The search resumes after what was taken, so it stays linear in a text full of headers.
    PUTTY_HEADER.lastIndex = end;
    header = PUTTY_HEADER.exec(text);
  }
  return spans;
}

/** Replaces credentials in free text with [REDACTED]. */
export function redact(text: string): string {
  // No pattern is a branch of another, and none is a second pass: a branch wins the leftmost match
  // and can leave a later secret in clear, and replacing one's matches first could consume a
  // keyword that another needs. All run on the original text and their spans are merged.
  const spans: [number, number][] = [
    ...keyBlockSpans(text),
    ...puttySpans(text),
    ...suffixedSpans(text),
  ];
  // The patterns whose whole match is redacted.
  for (const pattern of [
    EVERY_CREDENTIAL,
    EVERY_NESTED,
    SK_DASHED,
    GITHUB_PAT,
    STRIPE_KEY,
    KEY_ASSIGNMENT,
    NESTED_KEY_ASSIGNMENT,
    GOOGLE_API_KEY,
    GITLAB_PAT,
    DECLARED,
  ]) {
    for (const match of text.matchAll(pattern)) {
      spans.push([match.index, match.index + match[0].length]);
    }
  }
  for (const pattern of QUOTED_ASSIGNMENTS) {
    for (const match of text.matchAll(pattern)) {
      const value = match[1] as string; // Safe: group 1 is part of every QUOTED_ASSIGNMENTS match.
      spans.push([match.index, match.index + match[0].length + value.length]);
    }
  }
  for (const match of text.matchAll(USER_FLAG)) {
    // Exactly one group matches, and it always ends the match; join reads the others as "".
    const password = match.slice(1).join("");
    const end = match.index + match[0].length;
    spans.push([end - password.length, end]);
  }
  for (const match of text.matchAll(AWS_SECRET)) {
    const key = match[1] as string; // Safe: group 1 is part of every AWS_SECRET match.
    const end = match.index + match[0].length;
    spans.push([end - key.length, end]);
  }
  for (const match of text.matchAll(URL_PASSWORD)) {
    const password = match[1] as string; // Safe: group 1 is part of every URL_PASSWORD match.
    const end = match.index + match[0].length - "@".length;
    spans.push([end - password.length, end]);
  }
  for (const [scheme, shape] of AUTH_SCHEMES) {
    // exec, not matchAll, so lastIndex can move back. A new RegExp per call: a shared one would
    // carry lastIndex between calls.
    const header = new RegExp(`${AUTH_HEADER}${scheme}${AUTH_VALUE}`, "gi");
    let match = header.exec(text);
    while (match) {
      const value = match[1] as string; // Safe: group 1 is part of every AUTH_VALUE match.
      const start = header.lastIndex - value.length;
      if (shape.test(value)) spans.push([start, header.lastIndex]);
      // A header may start inside the value, refused or not: in 'Basic authorization: Basic ...'
      // the first value is the next header's name. A value holds no blank, so the scan stays linear.
      header.lastIndex = start;
      match = header.exec(text);
    }
  }
  spans.sort((a, b) => a[0] - b[0]);

  let out = "";
  let pos = 0;
  for (const [start, end] of spans) {
    // A span that starts inside the previous one extends it; touching spans stay separate.
    if (start >= pos) out += `${text.slice(pos, start)}[REDACTED]`;
    pos = Math.max(pos, end);
  }
  return out + text.slice(pos);
}
