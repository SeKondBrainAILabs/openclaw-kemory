import { describe, expect, it } from "vitest";
import { redact } from "../../src/capture/redact.js";

const keywords = [
  "api_key",
  "api-key",
  "apikey",
  "api_token",
  "api-token",
  "apitoken",
  "access_token",
  "access-token",
  "accesstoken",
  "auth_token",
  "auth-token",
  "authtoken",
  "token",
  "secret",
  "password",
  "passwd",
  "pwd",
];

/** `text` as the value of a JSON string, `levels` times over. */
function nest(text: string, levels: number): string {
  let out = text;
  for (let level = 0; level < levels; level += 1) {
    out = JSON.stringify({ m: out });
  }
  return out;
}

describe("redact", () => {
  it("keeps prose and removes credentials", () => {
    const cases: [string, string][] = [
      ["we need a token for this", "we need a token for this"],
      ["set api_key=abcdef123456 here", "set [REDACTED] here"],
      ["Bearer abcdefghijkl", "[REDACTED]"],
      ["key sk-abcdefghijklmnopqrstu", "key [REDACTED]"],
      ["ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ", "[REDACTED]"],
      ["AKIAABCDEFGHIJKLMNOP", "[REDACTED]"],
      ["password: hunter2hunter2", "[REDACTED]"],
      ["eyJabcdefghijk.eyJabcdefghijk.sigabcdefghij", "[REDACTED]"],
    ];
    for (const [input, want] of cases) {
      expect(redact(input), input).toBe(want);
    }
  });

  it("replaces every match, ignoring case, and answers the same on repeated calls", () => {
    const input = "TOKEN=abcdef123456 and PASSWORD: hunter2hunter2";
    expect(redact(input)).toBe("[REDACTED] and [REDACTED]");
    expect(redact(input)).toBe("[REDACTED] and [REDACTED]");
  });

  it("replaces the private key header line the pattern matches", () => {
    expect(redact("a -----BEGIN RSA PRIVATE KEY----- b")).toBe("a [REDACTED] b");
  });

  it("redacts a credential under a JSON-, dict- or escaped-JSON-quoted key", () => {
    const cases: [string, string][] = [
      ['my config is {"api_key": "abcdef123456"}', 'my config is {"[REDACTED]"}'],
      ['{"api_key": "abcdef123456"}', '{"[REDACTED]"}'],
      ['{"api_key" : "abcdef123456"}', '{"[REDACTED]"}'],
      ['"password": "hunter2hunter2"', '"[REDACTED]"'],
      ["{'api_key': 'abcdef123456'}", "{'[REDACTED]'}"],
      ['{"apiKey":"abcdef123456","name":"x"}', '{"[REDACTED]","name":"x"}'],
      ['{"client_secret": "abcdef123456"}', '{"client_[REDACTED]"}'],
      // The text {\"api_key\": \"abcdef123456\"}: each quote is preceded by one backslash.
      ['{\\"api_key\\": \\"abcdef123456\\"}', '{\\"[REDACTED]"}'],
    ];
    for (const [input, want] of cases) {
      expect(redact(input), input).toBe(want);
    }
  });

  it("redacts a value assigned with =>", () => {
    // '=>' assigns in PHP arrays, Ruby hashes (symbol and string keys, and Hash#inspect output
    // with no spaces) and Perl's fat comma. The last line is JSON-escaped text.
    const cases: [string, string][] = [
      ["$db = ['password' => 'Tr0ub4dor-and-3'];", "Tr0ub4dor-and-3"],
      ['{ :api_key => "kmy_live_9f8e7d6c5b4a3210" }', "kmy_live_9f8e7d6c5b4a3210"],
      ['{"access_token"=>"q8Zr2LmN0pX4vB7cW1"}', "q8Zr2LmN0pX4vB7cW1"],
      ["password => hunter2supersecret", "hunter2supersecret"],
      ['{\\"secret\\" => \\"q8Zr2LmN0pX4vB7cW1\\"}', "q8Zr2LmN0pX4vB7cW1"],
    ];
    for (const [input, value] of cases) {
      const out = redact(input);
      expect(out, input).not.toContain(value);
      expect(out, input).toContain("[REDACTED]");
    }
  });

  it("redacts a Bearer token under a quoted key, as it does under an unquoted one", () => {
    const cases: [string, string][] = [
      ['{"token": "Bearer abcdefgh12345678"}', '{"[REDACTED]"}'],
      ['{"access_token": "Bearer abcdefgh12345678"}', '{"[REDACTED]"}'],
      ["{'auth_token': 'Bearer abcdefgh12345678'}", "{'[REDACTED]'}"],
      ['{\\"token\\": \\"Bearer abcdefgh12345678\\"}', '{\\"[REDACTED]"}'],
      ["token: Bearer abcdefgh12345678", "[REDACTED]"],
    ];
    for (const [input, want] of cases) {
      const out = redact(input);
      expect(out, input).toBe(want);
      expect(out, input).not.toContain("abcdefgh12345678");
    }
  });

  it("redacts every keyword under every key quoting and separator (table built from the keyword list)", () => {
    const quotes = ["", '"', "'", '\\"'];
    const separators = [":", "=", ": ", " = ", " : "];
    const value = "abcdef123456";
    let count = 0;
    for (const keyword of keywords) {
      for (const quote of quotes) {
        for (const separator of separators) {
          const input = `${quote}${keyword}${quote}${separator}${quote}${value}${quote}`;
          expect(redact(input), input).not.toContain(value);
          count += 1;
        }
      }
    }
    expect(count).toBe(340);
  });

  it("keeps a quoted key whose value is shorter than 6 characters, and quoted prose", () => {
    for (const input of [
      '{"token": "abc"}',
      'the "token": it is important here',
      "we need a token for this",
    ]) {
      expect(redact(input), input).toBe(input);
    }
  });
});

// The tables follow kemory-plugin test/test_hooks.py, so the two redactors stay comparable.
describe("redact user:password flag arguments", () => {
  it("redacts only the password in a user:password flag argument", () => {
    const around: [string, string][] = [
      ["-u admin:", ""],
      ["--user admin:", ""],
      ["--user=admin:", ""],
      ["-uadmin:", ""],
      ["-u$USER:", ""],
      [`-u\${USER}:`, ""],
      ["-u:", ""],
      ["-sSu admin:", ""],
      ["-U proxy:", ""],
      ["--proxy-user proxy:", ""],
      ['-u "admin:', '"'],
      ["--user='admin:", "'"],
      ['-u "$USER":', ""],
      ['-u "admin":', ""],
      ["-u 'admin':", ""],
      ["-u $USER:", ""],
      ["-u :", ""],
    ];
    const cases: [string, string][] = around.map(([before, after]) => [
      `curl ${before}S3cretPassw0rd${after} https://x.test`,
      `curl ${before}[REDACTED]${after} https://x.test`,
    ]);
    cases.push(
      [
        'curl -u "admin:my pass S3cretPassw0rd" https://x.test',
        'curl -u "admin:[REDACTED]" https://x.test',
      ],
      [
        'curl -u admin:"my S3cretPassw0rd" https://x.test',
        "curl -u admin:[REDACTED] https://x.test",
      ],
      [
        'curl -u "admin":"S3cretPassw0rd" https://x.test',
        'curl -u "admin":[REDACTED] https://x.test',
      ],
      [
        "curl -u 'admin':'S3cretPassw0rd' https://x.test",
        "curl -u 'admin':[REDACTED] https://x.test",
      ],
      ["$CURL -u admin:S3cretPassw0rd x.test", "$CURL -u admin:[REDACTED] x.test"],
      [
        '["curl", "-u", "admin:S3cretPassw0rd", "https://x.test"]',
        '["curl", "-u", "admin:[REDACTED]", "https://x.test"]',
      ],
      [
        "curl -u admin:a:b@c,d;S3cretPassw0rd https://x.test",
        "curl -u admin:[REDACTED] https://x.test",
      ],
      [
        "curl -u 'admin:$ecretS3cretPassw0rd' https://x.test",
        "curl -u 'admin:[REDACTED]' https://x.test",
      ],
      // A second secret on the line still goes.
      ["curl -u admin:S3cretPassw0rd password=hunter22x", "curl -u admin:[REDACTED] [REDACTED]"],
      // Both patterns match the same text: one placeholder.
      ["curl -u admin:password=hunter22x y", "curl -u admin:[REDACTED] y"],
    );
    for (const [input, want] of cases) {
      expect(redact(input), input).toBe(want);
    }
  });

  it("redacts user:password under glued quotes and JSON escapes", () => {
    // In the String.raw lines the backslashes are literal.
    for (const input of [
      'curl -u"admin:S3cretPassw0rd" x',
      String.raw`curl -u \"admin\":\"S3cretPassw0rd\" x`,
      "curl -u'$USER:S3cretPassw0rd' x",
      String.raw`-u \"admin:S3cretPassw0rd z\"`,
      String.raw`{"cmd": "curl -u \"$USER\":S3cretPassw0rd x"}`,
      String.raw`a\ncurl -u admin:S3cretPassw0rd x`,
      String.raw`{"cmd": "curl -u admin:\"my S3cretPassw0rd\" x"}`,
      String.raw`curl -u admin:"my\"x S3cretPassw0rd" x`,
      // Upstream's \w takes any letter; a JavaScript \w is ASCII only.
      'curl -u"Ünal:S3cretPassw0rd" x',
    ]) {
      const out = redact(input);
      expect(out, input).not.toContain("S3cretPassw0rd");
      expect(out.split("[REDACTED]"), input).toHaveLength(2);
    }
  });

  it("redacts every covered flag, user name and quoting combination, plain and JSON-encoded", () => {
    const flags = ["-u ", "-u", "-U ", "-sSu ", "--user ", "--user=", "--proxy-user "];
    const users = ["admin", "a.b+c@corp.test", "$USER", `\${USER}`, "CORP\\admin", ""];
    const lines: string[] = [];
    for (const flag of flags) {
      for (const user of users) {
        const values = [`${user}:S3cretPassw0rd`];
        for (const q of ["'", '"']) {
          values.push(
            `${q}${user}${q}:S3cretPassw0rd`,
            `${user}:${q}my S3cretPassw0rd${q}`,
            `${q}${user}${q}:${q}my S3cretPassw0rd${q}`,
            `${q}${user}:my S3cretPassw0rd${q}`,
          );
        }
        for (const value of values) {
          // Not covered: an empty quoted user name glued to the flag.
          if (flag === "-u" && user === "" && /^["']/.test(value)) continue;
          const command = `curl ${flag}${value} x`;
          lines.push(command, `{"cmd": ${JSON.stringify(command)}}`);
        }
      }
    }
    for (const q of ["'", '"']) {
      for (const flag of ["-u", "-U", "--user", "--proxy-user"]) {
        const argv = `[${q}curl${q}, ${q}${flag}${q}, ${q}admin:my S3cretPassw0rd${q}]`;
        lines.push(argv, JSON.stringify(argv));
      }
    }
    expect(lines).toHaveLength(760);
    for (const line of lines) {
      const out = redact(line);
      expect(out, line).not.toContain("S3cretPassw0rd");
      expect(out.split("[REDACTED]"), line).toHaveLength(2);
    }
  });

  it("keeps flag arguments that hold no password", () => {
    // A bare or empty user, a uid:gid pair, a URL, a variable or placeholder, and text that only
    // names the flag.
    for (const input of [
      "curl -u admin https://ci.example.test:8443/api",
      "curl -u admin: https://x.test",
      "curl -u: x",
      "sudo -u postgres psql",
      "git push -u origin HEAD:main",
      "systemctl --user status: ok",
      "curl -u '' https://x.test:8443/a",
      'curl -u "admin":"" https://x.test',
      "docker run -u 1000:1000 img",
      "docker run -u1000:1000 img",
      'docker run --user "1000:1000" img',
      'docker run --user "$(id -u):$(id -g)" img',
      'docker run -u "$(id -u)":"$(id -g)" img',
      "docker run -u $(id -u):$(id -g) img",
      "docker run -u$(id -u):$(id -g) img",
      "curl -u $USER:$PASS https://x.test",
      "curl -u$USER:$PASS x",
      `curl -u "\${USER}:\${PASS}" https://x.test`,
      'curl -u "$USER":"$PASS" https://x.test',
      'curl -u "$USER:$PASS" https://x.test',
      "curl -u <user>:<password> https://x.test",
      'sqlmap -u "http://site.test/?id=1"',
      "ffuf -u https://site.test:8443/FUZZ",
      "pip install --user git+https://github.com/x/y",
      'the "-u" option: it sets the user',
      "'-u' means: unbuffered output",
      "-u: the user name",
      "use -u/--user: name and password",
      '{"--user": "admin", "x": "y"}',
      '["curl","-u","admin","https://x.test:8443"]',
      'p.add_argument("--user")  # note: required',
      'p.add_argument("-u", "--user", help="login: name")',
    ]) {
      expect(redact(input), input).toBe(input);
    }
  });

  it("returns long repeated flags with no password unchanged", () => {
    // Flags with no value, quotes that never close and runs near the caps: a pattern that rescans
    // the rest of the text from each flag runs past the test timeout.
    for (const unit of [
      "-u ",
      '-u "',
      '"-u", ',
      `-u ${"a".repeat(250)} `,
      `-u "${"a".repeat(250)}" `,
      "-u$",
    ]) {
      const input = unit.repeat(Math.ceil(110_000 / unit.length));
      expect(redact(input) === input, unit).toBe(true);
    }
  });
});

describe("redact credential shapes", () => {
  it.each(keywords)("redacts a value assigned to %s", (keyword) => {
    expect(redact(`${keyword}=abcdef123456`)).toBe("[REDACTED]");
    expect(redact(`${keyword}: abcdef123456`)).toBe("[REDACTED]");
  });

  it("redacts a quoted keyword value, quote included on the opening side", () => {
    expect(redact(`secret="abcdef123456"`)).toBe(`[REDACTED]"`);
    expect(redact(`secret='abcdef123456'`)).toBe(`[REDACTED]'`);
  });

  it("keeps a keyword value shorter than six characters", () => {
    expect(redact("secret=abcde")).toBe("secret=abcde");
    expect(redact("secret=abcdef")).toBe("[REDACTED]");
  });

  it("stops a keyword value at whitespace, quotes, commas, semicolons and braces", () => {
    for (const end of [" x", '"x', "'x", ",x", ";x", "}x"]) {
      expect(redact(`pwd=abcdef123456${end}`)).toBe(`[REDACTED]${end}`);
    }
  });

  it("redacts bearer values of eight or more characters and keeps shorter ones", () => {
    expect(redact("Authorization: Bearer abc.def-123_x")).toBe("Authorization: [REDACTED]");
    expect(redact("bearer abcdefgh")).toBe("[REDACTED]");
    expect(redact("bearer abcdefg")).toBe("bearer abcdefg");
  });

  it("redacts sk- keys of sixteen or more characters and keeps shorter ones", () => {
    expect(redact("sk-abcdefghijklmnop")).toBe("[REDACTED]");
    expect(redact("sk-abcdefghijklmno")).toBe("sk-abcdefghijklmno");
  });

  it.each(["p", "o", "u", "s", "r"])("redacts a gh%s_ GitHub token", (kind) => {
    expect(redact(`gh${kind}_${"A".repeat(20)}`)).toBe("[REDACTED]");
  });

  it("keeps a GitHub token with fewer than twenty characters after the prefix", () => {
    expect(redact(`ghp_${"A".repeat(19)}`)).toBe(`ghp_${"A".repeat(19)}`);
    expect(redact(`gho_${"A".repeat(19)}`)).toBe(`gho_${"A".repeat(19)}`);
  });

  it("keeps an AKIA key id that is not sixteen characters after the prefix", () => {
    expect(redact(`AKIA${"A".repeat(16)}`)).toBe("[REDACTED]");
    expect(redact(`AKIA${"A".repeat(15)}`)).toBe(`AKIA${"A".repeat(15)}`);
  });

  it.each(["b", "a", "p", "r", "s"])("redacts an xox%s- Slack token", (kind) => {
    expect(redact(`xox${kind}-1234567890`)).toBe("[REDACTED]");
  });

  it("redacts a Slack token with hyphenated segments and keeps one under ten characters", () => {
    expect(redact("xoxb-123456789-abcdef")).toBe("[REDACTED]");
    expect(redact("xoxb-123456789")).toBe("xoxb-123456789");
  });

  it("keeps a JWT-like string whose segment is under ten characters", () => {
    for (const jwt of [
      "eyJabcdefghi.abcdefghij.abcdefghij",
      "eyJabcdefghij.abcdefghi.abcdefghij",
      "eyJabcdefghij.abcdefghij.abcdefghi",
    ]) {
      expect(redact(jwt)).toBe(jwt);
    }
  });

  it("redacts a private key header without the RSA qualifier", () => {
    expect(redact("-----BEGIN PRIVATE KEY-----")).toBe("[REDACTED]");
    expect(redact("-----BEGIN OPENSSH PRIVATE KEY-----")).toBe("[REDACTED]");
  });
});

describe("redact nested JSON", () => {
  const value = "hunter22secret";

  it("redacts a secret in JSON nested 0 to 4 further levels, for every keyword", () => {
    const shapes: ((keyword: string) => string)[] = [
      (keyword) => JSON.stringify({ [keyword]: value }),
      (keyword) => JSON.stringify({ m: `${keyword}="${value}"` }),
      (keyword) => JSON.stringify({ m: `${keyword}:\n ${value}` }),
      (keyword) => JSON.stringify({ m: `${keyword}:\r\n\t${value}` }),
      (keyword) => JSON.stringify({ m: `"${keyword}" => "${value}"` }),
      (keyword) => JSON.stringify({ m: `'${keyword}' => '${value}'` }),
      (keyword) => JSON.stringify({ [keyword]: `Bearer ${value}` }),
      (keyword) => JSON.stringify({ [keyword]: value }, null, 2),
    ];
    for (const keyword of keywords) {
      for (const shape of shapes) {
        for (let levels = 0; levels <= 4; levels += 1) {
          const input = nest(shape(keyword), levels);
          const out = redact(input);
          expect(out, input).not.toContain(value);
          expect(out, input).toContain("[REDACTED]");
        }
      }
    }
  });

  it("keeps the text around a nested secret", () => {
    const input = nest(JSON.stringify({ password: value, x: "keep" }), 2);
    expect(redact(input)).toBe(
      String.raw`{"m":"{\"m\":\"{\\\"[REDACTED]",\\\"x\\\":\\\"keep\\\"}\"}"}`,
    );
  });

  it("does not let an escaped name hide the assignment after it", () => {
    for (let levels = 0; levels <= 4; levels += 1) {
      const input = nest(JSON.stringify({ m: `secret:\n  db_password: ${value}` }), levels);
      expect(redact(input), input).not.toContain(value);
    }
  });

  it("keeps nested text that assigns no secret", () => {
    const cases: [string, number][] = [
      ['the "token": it is important here', 5],
      ["we need a token\nfor this", 5],
      ["token count\n= 12", 5],
      [JSON.stringify({ token: "", x: "keepme" }), 2],
    ];
    for (const [text, deepest] of cases) {
      for (let levels = 0; levels <= deepest; levels += 1) {
        const input = nest(text, levels);
        expect(redact(input), input).toBe(input);
      }
    }
  });
});

describe("redact Authorization: Token", () => {
  // Joined at run time so no complete token literal sits in the repository.
  const token = "9944b09199c6" + "2bcf9418ad84" + "6dd0e4bbdfc6ee4b";

  it("redacts only the value in an Authorization: Token header, in every header form", () => {
    const lines = [
      `Authorization: Token ${token}`,
      `-H 'Authorization: token ${token}'`,
      `{"Authorization": "Token ${token}"}`,
      // JSON-escaped: one and three literal backslashes before each quote.
      `{\\"Authorization\\": \\"Token ${token}\\"}`,
      `{\\\\\\"Authorization\\\\\\": \\\\\\"Token ${token}\\\\\\"}`,
      `conn.setRequestProperty("Authorization", "Token ${token}")`,
      `Proxy-Authorization: Token ${token}`,
      `proxy_set_header Authorization "Token ${token}";`,
      `{'Authorization' => 'Token ${token}'}`,
      `headers['Authorization'] = 'Token ${token}'`,
      `HTTP_AUTHORIZATION=Token ${token}`,
      `AUTHORIZATION: TOKEN ${token}`,
      // Literal backslash escapes, and a percent-escaped line break.
      `x\\nAuthorization: Token ${token}`,
      `x\\rAuthorization: Token ${token}`,
      `x\\tAuthorization: Token ${token}`,
      `x\\u000aAuthorization: Token ${token}`,
      `a%0aAuthorization: Token ${token}`,
    ];
    for (const line of lines) {
      expect(redact(line), line).toBe(line.replace(token, "[REDACTED]"));
    }
  });

  it("redacts Authorization: Token values that are not hex", () => {
    for (const value of [
      "YnhveTpR" + "VkhzSXZvZUxz",
      "admin:" + "hunterhunter",
      "abcdefghijklmnop" + "==",
      "abc" + "123",
    ]) {
      expect(redact(`Authorization: Token ${value}`), value).toBe(
        "Authorization: Token [REDACTED]",
      );
    }
  });

  it("redacts a long Authorization: Token value whole", () => {
    const value = `${"A1b2C3".repeat(100)}tail9`;
    expect(redact(`Authorization: Token ${value}`)).toBe("Authorization: Token [REDACTED]");
  });

  it("redacts both an Authorization: Token value and the secret after it", () => {
    expect(redact(`Authorization: Token ${token} password=hunter2hunter2`)).toBe(
      "Authorization: Token [REDACTED] [REDACTED]",
    );
    expect(redact("Authorization: Token token=ab:cdefghijkl")).toBe(
      "Authorization: Token [REDACTED]",
    );
    // The password span ends inside the token span, which must still go to its end.
    expect(redact("Authorization: Token a1password=abcdef}rest9rest9")).toBe(
      "Authorization: Token [REDACTED]",
    );
  });

  it("finds an Authorization: Token header right after a value it refused", () => {
    expect(redact(`Authorization: Token proxy-authorization: Token ${token}`)).toBe(
      "Authorization: Token proxy-authorization: Token [REDACTED]",
    );
  });

  it("keeps Token prose, placeholders and a five-character value", () => {
    for (const input of [
      "Authorization: token expired",
      "Authorization: Token expired: sign in again",
      "Authorization: token missing/invalid",
      "Authorization: Token Authentication is off",
      "Authorization: Token $API_TOKEN1",
      "Authorization: Token <token1>",
      "Authorization: Token {token1}",
      'headers={"Authorization": f"Token {token1}"}',
      "Authorization: Token YOUR_TOKEN_HERE",
      "Authorization: token\nabcdef123456 is the build",
      "Authorization: Token abc12",
      // Capitals before lower case do not count as a credential shape.
      "Authorization: Token ABCdef",
      // The tail of a longer word is not the header name.
      "xauthorization: Token abc123",
    ]) {
      expect(redact(input), input).toBe(input);
    }
  });

  it("keeps a 200,000-letter lower-case word after Authorization: Token", () => {
    const input = `Authorization: Token ${"a".repeat(200_000)}`;
    expect(redact(input)).toBe(input);
  });
});

describe("redact: current API key formats", () => {
  // Placeholder values in the shape of real keys, joined at run time so no complete key literal
  // sits in the repository.
  const BODY = "A1b2C3d4E5f6G7h8J9k0L1m2N3p4Q5r6";
  const FINE_GRAINED = ["github", "_pat_", BODY, "_", BODY].join("");
  const keys: [string, string][] = [
    ["OpenAI project key", ["sk-", "proj-", BODY].join("")],
    ["OpenAI service-account key", ["sk-", "svcacct-", BODY].join("")],
    ["Anthropic API key", ["sk-", "ant-api03-", BODY].join("")],
    ["GitHub fine-grained token", FINE_GRAINED],
  ];

  it.each(keys)("removes a %s pasted into a prompt", (_name, key) => {
    const out = redact(`please use ${key} for the deploy`);
    expect(out).not.toContain(BODY);
    expect(out).toBe("please use [REDACTED] for the deploy");
  });

  it.each(keys)("removes only the %s, whatever text surrounds it", (_name, key) => {
    const contexts: ((k: string) => string)[] = [
      (k) => k,
      (k) => `(${k}).`,
      (k) => `"${k}"`,
      (k) => `\`${k}\``,
      (k) => `${k},${k}`,
      (k) => `a\n${k}\nb`,
      // The escape ends in a letter, so there is no word boundary before the key.
      (k) => JSON.stringify(`a\n${k}\tb`),
      (k) => JSON.stringify({ m: JSON.stringify({ m: `a\r${k}` }) }),
      (k) => `\\u003d${k}`,
      (k) => `https://example.com/?q=a%3D${k}&b=1`,
    ];
    for (const context of contexts) {
      expect(redact(context(key)), context("KEY")).toBe(context("[REDACTED]"));
    }
  });

  it("removes a dashed sk- key from sixteen characters after sk-", () => {
    expect(redact("sk-proj-abcdefghijk")).toBe("[REDACTED]");
    expect(redact("sk-proj-abcdefghij")).toBe("sk-proj-abcdefghij");
  });

  it("does not let a key or a dashed sk- name hide the secret after it", () => {
    const cases: [string, string][] = [
      ["sk-prod-db-password: hunter2hunter2", "hunter2"],
      [`sk-${"a".repeat(16)}-token=supersecretvalue`, "supersecret"],
      [`sk-build-key-eyJ${"h".repeat(12)}.${"p".repeat(12)}.${"SIG".repeat(4)}`, "SIG"],
      [`${FINE_GRAINED}password=hunter2hunter2`, "hunter2"],
      [`${FINE_GRAINED}bearer abcdefgh12345678`, "abcdefgh"],
    ];
    for (const [input, secret] of cases) {
      expect(redact(input), input).not.toContain(secret);
    }
  });

  it("keeps names that only look like a dashed sk- key or a GitHub token", () => {
    const pat = (first: number, second: number) =>
      ["github", "_pat_", "a".repeat(first), "_", "b".repeat(second)].join("");
    for (const input of [
      "multi-task-learning-pipeline-tuning",
      "check the disk-space-monitoring-dashboard",
      "github_pat_expiry_warning_threshold",
      pat(22, 59).toUpperCase(),
      pat(15, 59),
      pat(22, 31),
    ]) {
      expect(redact(input), input).toBe(input);
    }
  });
});

// All values are made up or vendor documentation examples. Only the secret part must be gone.
const cases: [name: string, text: string, secret: string][] = [
  [
    "an AWS secret access key assignment",
    "AWS_SECRET_ACCESS_KEY=wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
    "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
  ],
  [
    "an Authorization: Basic header",
    "Authorization: Basic dXNlcjpzM2NyZXRwYXNz",
    "dXNlcjpzM2NyZXRwYXNz",
  ],
  [
    "the password in a scheme://user:password@host URL",
    "postgres://admin:s3cretPassw0rd@db.internal:5432/app",
    "s3cretPassw0rd",
  ],
  // Joined here so that secret scanners do not take the made-up value for a real key.
  ...["live", "test"].map((mode): [string, string, string] => {
    const key = ["sk", mode, "51Habcdefghijklmnopqrstuv"].join("_");
    return [`a Stripe sk_${mode}_ key`, `use ${key} here`, key];
  }),
];

describe("redact: more credential shapes", () => {
  it.each(cases)("redacts %s", (_name, text, secret) => {
    const out = redact(text);
    expect(out).not.toContain(secret);
    expect(out).toContain("[REDACTED]");
  });

  const awsKey = "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY";
  // Access key IDs, long-term and temporary.
  const awsId = ["AKIA", "IOSFODNN7EXAMPLE"].join("");
  const awsTempId = ["ASIA", "IOSFODNN7EXAMPLE"].join("");
  const basic = "dXNlcjpzM2NyZXRwYXNz";
  const stripe = (prefix: string, mode: string, body: string) => [prefix, mode, body].join("_");

  it("redacts a value assigned to every ...key name, in every quoting, separator and JSON nesting", () => {
    const names = [
      "AWS_SECRET_ACCESS_KEY",
      "aws_secret_access_key",
      "SecretAccessKey",
      "SECRET_KEY",
      "secret-key",
      "secretkey",
      "JWT_SECRET_SIGNING_KEY",
      "private_key",
      "private-key",
      "privateKey",
      "access_key",
      "ACCESS-KEY",
      "AccountKey",
      "account_key",
    ];
    const value = "abcdef123456";
    for (const name of names) {
      for (const quote of ["", '"', "'", '\\"']) {
        for (const separator of [":", "=", ": ", " = ", " => "]) {
          for (let levels = 0; levels <= 4; levels += 1) {
            const line = `${quote}${name}${quote}${separator}${quote}${value}${quote}`;
            const input = nest(line, levels);
            const out = redact(input);
            expect(out, input).not.toContain(value);
            expect(out, input).toContain("[REDACTED]");
          }
        }
      }
    }
    expect(redact(`AWS_SECRET_ACCESS_KEY=${awsKey}`)).toBe("AWS_[REDACTED]");
    expect(redact(`{"SecretAccessKey": "${awsKey}"}`)).toBe('{"[REDACTED]"}');
    expect(redact("access_key=abcde")).toBe("access_key=abcde");
  });

  it("redacts only the key in an AWS secret access key pasted without an assignment, in every JSON nesting", () => {
    const around: [string, string][] = [
      ["AWS Secret Access Key [None]: ", ""],
      ["AWS Secret Access Key [****************ABCD]: ", ""],
      ["Secret access key: ", ""],
      ["Secret access key\t", ""],
      ["Secret access key\n", ""],
      ["| Secret access key | ", " |"],
      ["aws configure set aws_secret_access_key ", ""],
      ['aws configure set aws_secret_access_key "', '"'],
      ["aws configure set aws_secret_access_key '", "'"],
      ["<SecretAccessKey>", "</SecretAccessKey>"],
      ["my secret access key is ", ""],
    ];
    for (const [before, after] of around) {
      for (let levels = 0; levels <= 4; levels += 1) {
        const input = nest(`${before}${awsKey}${after}`, levels);
        expect(redact(input), input).toBe(nest(`${before}[REDACTED]${after}`, levels));
      }
    }
    // The words of the name may be joined by a blank, a tab, '_', '-' or nothing.
    for (const join of [" ", "\t", "_", "-", ""]) {
      const name = ["SECRET", "ACCESS", "KEY"].join(join);
      expect(redact(`${name} ${awsKey}`), name).toBe(`${name} [REDACTED]`);
    }
  });

  it("redacts an AWS secret key that follows its access key ID, with or without a header row, in every JSON nesting", () => {
    const gone = "[REDACTED]";
    const rows: [string, string][] = [
      [
        `Access key ID,Secret access key\r\n${awsId},${awsKey}`,
        `Access key ID,Secret access key\r\n${gone},${gone}`,
      ],
      [
        `Access key ID,Secret access key\n${awsTempId},${awsKey}`,
        `Access key ID,Secret access key\n${awsTempId},${gone}`,
      ],
      [
        `Access key\tSecret access key\n${awsId}\t${awsKey}`,
        `Access key\tSecret access key\n${gone}\t${gone}`,
      ],
      [
        `User name,Password,Access key ID,Secret access key,Console login link\r\nbob,,${awsId},${awsKey},https://example.com/console`,
        `User name,Password,Access key ID,Secret access key,Console login link\r\nbob,,${gone},${gone},https://example.com/console`,
      ],
      [
        `| Access key ID | Secret access key |\n| --- | --- |\n| ${awsId} | ${awsKey} |`,
        `| Access key ID | Secret access key |\n| --- | --- |\n| ${gone} | ${gone} |`,
      ],
      [`${awsId}\n${awsKey}`, `${gone}\n${gone}`],
    ];
    for (const [text, want] of rows) {
      for (let levels = 0; levels <= 4; levels += 1) {
        const input = nest(text, levels);
        expect(redact(input), input).toBe(nest(want, levels));
      }
    }
  });

  it("redacts only the credential in a Basic header, in every header form", () => {
    // The header forms of the 'Authorization: Token' tests.
    const forms: ((credential: string) => string)[] = [
      (c) => `Authorization: Basic ${c}`,
      (c) => `-H 'Authorization: basic ${c}'`,
      (c) => `{"Authorization": "Basic ${c}"}`,
      (c) => `{\\"Authorization\\": \\"Basic ${c}\\"}`,
      (c) => `{\\\\\\"Authorization\\\\\\": \\\\\\"Basic ${c}\\\\\\"}`,
      (c) => `conn.setRequestProperty("Authorization", "Basic ${c}")`,
      (c) => `Proxy-Authorization: Basic ${c}`,
      (c) => `proxy_set_header Authorization "Basic ${c}";`,
      (c) => `{'Authorization' => 'Basic ${c}'}`,
      (c) => `headers['Authorization'] = 'Basic ${c}'`,
      (c) => `HTTP_AUTHORIZATION=Basic ${c}`,
      (c) => `AUTHORIZATION: BASIC ${c}`,
      (c) => `x\\nAuthorization: Basic ${c}`,
      (c) => `x\\rAuthorization: Basic ${c}`,
      (c) => `x\\tAuthorization: Basic ${c}`,
      (c) => `x\\u000aAuthorization: Basic ${c}`,
      (c) => `a%0aAuthorization: Basic ${c}`,
    ];
    for (const credential of [
      basic,
      "dXNlcjpwYXNzd29yZA==",
      // Base64 of letters only.
      "YnhveTpR" + "VkhzSXZvZUxz",
      "deploy:s3cretPassword",
    ]) {
      for (const form of forms) {
        const input = form(credential);
        expect(redact(input), input).toBe(form("[REDACTED]"));
      }
    }
  });

  it("redacts a Basic credential longer than 512 characters whole", () => {
    const value = `${"A1b2C3".repeat(200)}tail9`;
    expect(redact(`Authorization: Basic ${value}`)).toBe("Authorization: Basic [REDACTED]");
  });

  it("a value after Basic or Token does not hide the header that starts inside or after it", () => {
    expect(redact(`Authorization: Basic authorization: Basic ${basic}`)).toBe(
      "Authorization: Basic [REDACTED] Basic [REDACTED]",
    );
    expect(
      redact(`Authorization: Basic YOUR_CREDENTIALS_HERE then Authorization: Basic ${basic}`),
    ).toBe("Authorization: Basic YOUR_CREDENTIALS_HERE then Authorization: Basic [REDACTED]");
    for (const input of [
      `Authorization: Token a1_authorization: Basic ${basic}`,
      `Authorization: Token a1_authorization: Token ${basic}`,
    ]) {
      expect(redact(input), input).not.toContain(basic);
    }
  });

  it("redacts only the password in a URL and keeps the scheme, user and host", () => {
    const urls: [string, string][] = [
      [
        "postgres://admin:s3cretPassw0rd@db.internal:5432/app",
        "postgres://admin:[REDACTED]@db.internal:5432/app",
      ],
      ["redis://:hunter2pass@cache:6379/0", "redis://:[REDACTED]@cache:6379/0"],
      ["postgres://app:p@ss@db/app", "postgres://app:[REDACTED]@db/app"],
      [
        "postgres://a:s3cretone@h1,postgres://b:s3crettwo@h2",
        "postgres://a:[REDACTED]@h1,postgres://b:[REDACTED]@h2",
      ],
    ];
    for (const [input, want] of urls) {
      expect(redact(input), input).toBe(want);
      for (let levels = 0; levels <= 4; levels += 1) {
        const nested = nest(`see\n${input}`, levels);
        expect(redact(nested), nested).toBe(nest(`see\n${want}`, levels));
      }
    }
  });

  it("redacts live and test sk_ and rk_ keys, whatever text surrounds them", () => {
    const body = "A1b2C3d4E5f6G7h8J9k0";
    const contexts: ((key: string) => string)[] = [
      (k) => k,
      (k) => `use ${k} here`,
      (k) => `"${k}"`,
      (k) => `'${k}'`,
      (k) => `a\\n${k}`,
      (k) => `a%3D${k}`,
      (k) => `a%3d${k}`,
      (k) => `\\u003d${k}`,
      (k) => `KEY_${k}`,
    ];
    for (const prefix of ["sk", "rk"]) {
      for (const mode of ["live", "test"]) {
        const key = stripe(prefix, mode, body);
        for (const context of contexts) {
          expect(redact(context(key)), context("KEY")).toBe(context("[REDACTED]"));
        }
        const short = stripe(prefix, mode, body.slice(1));
        expect(redact(short), short).toBe(short);
      }
    }
  });

  it("the new rules do not expose a secret that was already redacted", () => {
    for (const input of [
      'access_key: password="hunter2hunter2"',
      'private_key: token="hunter2hunter2"',
      `${stripe("sk", "live", "A1b2C3d4E5f6G7h8J9k0")}password=hunter2hunter2`,
      "postgres://a:b@h password=hunter2hunter2",
      `Authorization: Basic ${basic} password=hunter2hunter2`,
      "Secret access key: password=hunter2hunter2",
      `Secret access key: ${awsKey} password=hunter2hunter2`,
      `${awsId},${awsKey} password=hunter2hunter2`,
      `${awsTempId} password=hunter2hunter2`,
    ]) {
      expect(redact(input), input).not.toContain("hunter2");
    }
  });

  it("keeps prose, placeholders, plain URLs and names that only look like these credentials", () => {
    for (const input of [
      "the secret key is stored in vault",
      "the secret access key is stored in vault",
      "Secret access key: ask Anna for it",
      "AWS Secret Access Key [None]:",
      `Secret access key: ${"a".repeat(39)}`,
      `Secret access key: ${"a".repeat(41)}`,
      "<SecretAccessKey>changeme</SecretAccessKey>",
      "my secret access key is wrong",
      "Access key ID,Secret access key",
      `${awsTempId},${"a".repeat(39)}`,
      `${awsTempId},${"a".repeat(41)}`,
      `${awsTempId} was rotated on Monday`,
      "secret_keyboard=abcdefgh",
      "primary_key: customer_id",
      "Authorization: Basic authentication is weak",
      "Authorization: Basic Authentication is weak",
      "Authorization: Basic YOUR_CREDENTIALS_HERE",
      "Authorization: Basic $CREDS",
      "Authorization: Basic <credentials>",
      "Authorization: Basic\nSomething happened here",
      "xauthorization: basic dXNlcjpzM2NyZXRwYXNz",
      "ssh://git@github.com:22/org/repo",
      "git@github.com:org/repo.git",
      "http://example.com:8080/path@v2",
      "https://user@host/path",
      "http://localhost:3000?email=a@b.com",
      "the Stripe sk_live_ key goes in the vault",
      "risk_test_validateEverythingHere",
      `task_test_${"abcdefghijklmnopqrstuvwxyz"}`,
      stripe("SK", "LIVE", "ABCDEFGHIJKLMNOPQRSTUVWX"),
      // Publishable, not secret.
      stripe("pk", "live", "A1b2C3d4E5f6G7h8J9k0"),
    ]) {
      expect(redact(input), input).toBe(input);
    }
  });

  it("returns long repeated prefixes that hold no credential unchanged", () => {
    // A pattern that rescans the rest of the text from each prefix runs past the test timeout.
    const repeated = [
      "a.",
      "a://",
      "a://a:",
      "secret",
      "secret-a",
      "access_key ",
      "sk_live_",
      "secret access key ",
      "secret access key [",
      "secret access key is ",
      awsTempId,
      `${awsTempId},`,
    ].map((unit): [string, string] => [unit, unit.repeat(Math.ceil(110_000 / unit.length))]);
    repeated.push(["Authorization: Basic aaa…", `Authorization: Basic ${"a".repeat(200_000)}`]);
    for (const [name, input] of repeated) {
      expect(redact(input) === input, name).toBe(true);
    }
  });
});

describe("redact private key bodies", () => {
  // Placeholder text in the shape of a key body, not a real key.
  const BODY = "QUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVo";
  const label = ["PRIVATE", "KEY"].join(" ");

  it("removes the body of a PEM key, not only its BEGIN line", () => {
    const pem = `-----BEGIN ${label}-----\n${BODY}\n-----END ${label}-----`;
    expect(redact(`use this:\n${pem}\nthanks`)).not.toContain(BODY);
  });

  it("removes the private lines of a PuTTY key", () => {
    expect(redact(`Private-Lines: 1\n${BODY}\nPrivate-MAC: 00ff`)).not.toContain(BODY);
  });

  const begin = (name: string) => `-----BEGIN ${name}-----`;
  const end = (name: string) => `-----END ${name}-----`;
  const rsa = `RSA ${label}`;
  const full = "A".repeat(64);
  const last = `${"B".repeat(63)}=`;
  const block = (name: string, headers = "") =>
    `${begin(name)}\n${headers}${full}\n${last}\n${end(name)}`;

  it("replaces a whole PEM, OpenSSH or PGP private key block and keeps the text around it", () => {
    const blocks = [
      block(label),
      block(rsa),
      block(`EC ${label}`),
      block(`OPENSSH ${label}`),
      block(`ENCRYPTED ${label}`),
      block(rsa, `Proc-Type: 4,ENCRYPTED\nDEK-Info: AES-128-CBC,${"0F".repeat(16)}\n\n`),
      block(`PGP ${label} BLOCK`, "Version: GnuPG v2\n\n"),
    ];
    for (const key of blocks) {
      expect(redact(`x ${key} y`), key).toBe("x [REDACTED] y");
    }
    const quoted = [begin(rsa), "", full, "", last, end(rsa)].map((line) => `> ${line}`);
    expect(redact(`${quoted.join("\n")} after`)).toBe("> [REDACTED] after");
  });

  it("removes the base64 lines of a key with no END line and keeps the prose after it", () => {
    const cut = `${begin(rsa)}\n${full}\n${last}`;
    expect(redact(`${cut}\nNote: cut off`)).toBe("[REDACTED]\nNote: cut off");
    expect(redact(`${begin(rsa)}\n${full}\n${begin(rsa)}\n${full}\n${end(rsa)} after`)).toBe(
      "[REDACTED] after",
    );
  });

  it("looks for the END line up to 16384 characters after the BEGIN line", () => {
    const within = `${begin(rsa)}${".".repeat(16384)}${end(rsa)} after`;
    expect(redact(within)).toBe("[REDACTED] after");
    const beyond = `${begin(rsa)}${".".repeat(16385)}${end(rsa)} after`;
    expect(redact(beyond)).toBe(`[REDACTED]${".".repeat(16385)}${end(rsa)} after`);
  });

  it("replaces a key and the secret name in front of it together", () => {
    expect(redact(`set JWT_SECRET=${block(rsa)} done`)).toBe("set JWT_[REDACTED] done");
    expect(redact(`set password: ${block(rsa)} done`)).toBe("set [REDACTED] done");
    const file = JSON.stringify({ key: `${block(rsa)}\n`, client_email: "a@b.c" });
    expect(redact(file)).toBe(String.raw`{"key":"[REDACTED]\n","client_email":"a@b.c"}`);
  });

  it("replaces a PuTTY key from Private-Lines to its MAC, under every line prefix and line break", () => {
    const cases: [string, string][] = [
      [
        "Public-Lines: 1\nAAAAB3\nPrivate-Lines: 2\nAAA\nBBB\nPrivate-MAC: 0123abcd\nthanks",
        "Public-Lines: 1\nAAAAB3\n[REDACTED]\nthanks",
      ],
      ["Private-Lines: 1\nZz9Yy8Xx\nPrivate-Hash: 0123abcd", "[REDACTED]"],
      ["> Private-Lines: 1\n> AAA\n> Private-MAC: 0f", "> [REDACTED]"],
      ["Private-Lines: 2\n\nAAA\n  \nBBB\n\nkeep", "[REDACTED]\n\nkeep"],
    ];
    for (const [input, want] of cases) {
      expect(redact(input), input).toBe(want);
    }

    const prefixes = ["", "  ", "\t", "> ", "# ", "// ", "- ", "1: "];
    // Real breaks, then the same written as escapes with one and with two backslashes.
    const breaks = ["\n", "\r\n", "\\n", "\\r\\n", "\\\\n", "\\\\r\\\\n"];
    const [first, second] = ["q".repeat(64), "Zz9Yy8Xx"];
    for (const prefix of prefixes) {
      for (const eol of breaks) {
        for (const mac of [["Private-MAC: 00ff00ff"], []]) {
          const lines = ["Public-Lines: 1", "AAAAB3", "Private-Lines: 2", first, second, ...mac];
          const input = [...lines, "what is wrong?"].map((line) => prefix + line).join(eol);
          const out = redact(input);
          for (const gone of [first, second, "Private-MAC"]) {
            expect(out, input).not.toContain(gone);
          }
          expect(out, input).toContain("AAAAB3");
          expect(out, input).toContain("what is wrong?");
        }
      }
    }
  });

  it("takes only as many lines as the Private-Lines count states", () => {
    const cases: [string, string][] = [
      ["Private-Lines: 3\nAAA", "[REDACTED]"],
      ["Private-Lines: 0\nkeep", "[REDACTED]\nkeep"],
      [
        "set Private-Lines: 2 in the header\nnext line\nthird\nfourth line",
        "set [REDACTED]\nfourth line",
      ],
    ];
    for (const [input, want] of cases) {
      expect(redact(input), input).toBe(want);
    }
  });

  it("removes a key body inside JSON nested 0 to 5 levels deep", () => {
    const shapes = [
      `${begin(rsa)}\n\t${full}`,
      `Private-Lines: 1\r\n${full}\r\nend`,
      `Private-Lines:\t1\r\n${full}\r\nend`,
    ];
    for (const shape of shapes) {
      for (let levels = 0; levels <= 5; levels += 1) {
        const input = nest(shape, levels);
        expect(redact(input), input).not.toContain(full);
      }
    }
  });

  it("still removes a password that follows a key block", () => {
    const out = redact(`${block(rsa)}\npassword=hunter2hunter2`);
    expect(out).not.toContain("hunter2");
    expect(out.endsWith("\n[REDACTED]")).toBe(true);
  });

  it("keeps public keys, certificates and a Private-Lines header with no usable count", () => {
    for (const input of [
      block("PUBLIC KEY"),
      block("CERTIFICATE"),
      "Private-Lines: 1234\nkeep",
      "Private-Lines: many\nkeep",
    ]) {
      expect(redact(input), input).toBe(input);
    }
  });

  it("returns within the test timeout on long repeated key headers", () => {
    const units = [
      begin(rsa),
      `${begin(rsa)}-----END `,
      `${begin(rsa)}\n${full}\n`,
      "Private-Lines: 0\n",
      "Private-Lines: 1\n",
      "Private-Lines: 1\n\n",
    ];
    const inputs = units.map((unit) => unit.repeat(Math.ceil(200_000 / unit.length)));
    inputs.push(`Private-Lines: 500${"\\".repeat(200_000)}`);
    for (const input of inputs) {
      expect(redact(input).length).toBeGreaterThan(0);
    }
  });
});

describe("redact: Go := declarations", () => {
  it.each([
    ['password := "hunter2hunter2"', "hunter2hunter2"],
    ['password:="hunter2hunter2"', "hunter2hunter2"],
    ['token := "abcdef123456"', "abcdef123456"],
    ['secret := []byte("abcdef123456")', "abcdef123456"],
    ['authorization := "Basic dXNlcjpodW50ZXIy"', "dXNlcjpodW50ZXIy"],
  ])("redacts the value in %s", (input, value) => {
    expect(redact(input)).not.toContain(value);
  });

  // Passes today: a fix must not lose it.
  it("still redacts a credential nested in a declared struct", () => {
    expect(redact('token := &oauth2.Token{AccessToken: "abcdef123456"}')).not.toContain(
      "abcdef123456",
    );
  });

  // Passes today: the same values with '=' are caught, so only the separator differs.
  it.each([
    ['password = "hunter2hunter2"', "hunter2hunter2"],
    ['token = "abcdef123456"', "abcdef123456"],
    ['authorization = "Basic dXNlcjpodW50ZXIy"', "dXNlcjpodW50ZXIy"],
  ])("redacts the value in %s", (input, value) => {
    expect(redact(input)).not.toContain(value);
  });

  it("redacts a declared value for every name, spacing and conversion, in every JSON nesting", () => {
    const names = [
      ...keywords,
      "private_key",
      "access_key",
      "account_key",
      "AWS_SECRET_ACCESS_KEY",
    ];
    const value = "hunter2hunter2";
    const forms: ((name: string) => string)[] = [
      (name) => `${name} := "${value}"`,
      (name) => `${name}:="${value}"`,
      (name) => `${name} := '${value}'`,
      (name) => `${name} := ${value}`,
      (name) => `${name} := []byte("${value}")`,
      (name) => `${name} := [32]byte([]byte("${value}"))`,
      (name) => `${name} := []rune("${value}")`,
      (name) => `${name} := string("${value}")`,
      (name) => `${name} :=\n\t"${value}"`,
    ];
    for (const name of names) {
      for (const form of forms) {
        for (let levels = 0; levels <= 4; levels += 1) {
          const input = nest(form(name), levels);
          expect(redact(input), input).not.toContain(value);
        }
      }
    }
  });

  it("redacts only the declared value and keeps the text around it", () => {
    const cases: [string, string][] = [
      ['password := "abc123" next', '[REDACTED]" next'],
      ['secret := []byte("hunter2hunter2")', '[REDACTED]")'],
      ['password := "correct horse battery"', '[REDACTED]"'],
      ['dbPassword := "hunter2hunter2"', 'db[REDACTED]"'],
      ['authorization := "Basic dXNlcjpodW50ZXIy"', 'authorization := "Basic [REDACTED]"'],
      ['authorization := "Token hunter2hunter2"', 'authorization := "Token [REDACTED]"'],
    ];
    for (const [input, want] of cases) {
      expect(redact(input), input).toBe(want);
    }
    for (const credential of ["Basic dXNlcjpodW50ZXIy", "Token hunter2hunter2"]) {
      for (let levels = 1; levels <= 4; levels += 1) {
        const input = nest(`authorization := "${credential}"`, levels);
        expect(redact(input), input).not.toContain(credential.split(" ")[1]);
      }
    }
  });

  it("does not hide a secret inside or after a declared value", () => {
    for (const input of [
      'token := &oauth2.Token{AccessToken: "hunter2hunter2"}',
      'token := login(password="hunter2hunter2")',
      'secret := Config{Password: "hunter2hunter2"}',
      'token := "see password="hunter2hunter2"',
      'secret := []byte(cfg{Password: "hunter2hunter2"})',
    ]) {
      expect(redact(input), input).not.toContain("hunter2hunter2");
    }
  });

  it("keeps prose, counts, empty and short values around :=", () => {
    for (const input of [
      "use `token :=`, then `x` here",
      "use `token:=` and then `x` here",
      "token_count := 123456",
      "TOKEN_COUNT := 123456",
      'token := ""',
      "token := nil",
      'password := "abc12"',
      "we use := for the token here",
      "password, err := readPassword()",
      'authorization := "Basic $CREDS"',
      'authorization := "Basic auth header"',
      'tokens := strings.Split(line, ",")',
    ]) {
      expect(redact(input), input).toBe(input);
    }
  });

  it("returns long repeated declarations that hold no credential unchanged", () => {
    for (const unit of [
      `token :=${" ".repeat(40)}`,
      `authorization :=${" ".repeat(16)}`,
      'token := "ab"\n',
    ]) {
      const input = unit.repeat(Math.ceil(110_000 / unit.length));
      expect(redact(input), unit).toBe(input);
    }
  });
});

describe("redact: vendor keys, suffixed names and quoted values", () => {
  // Placeholder values in the shape of real keys, joined at run time.
  const BODY = "A1b2C3d4E5f6G7h8J9k0L1m2N3p4Q5r6S7t";
  it.each([
    ["Google API key", ["AI", "za", BODY].join("")],
    ["GitLab token", ["gl", "pat-", BODY].join("")],
    ["upper-case name with a suffix", `DB_PASSWORD_PROD=${BODY}`],
    ["quoted passphrase with spaces", `password: "correct horse ${BODY}"`],
  ])("removes a %s", (_name, text) => {
    expect(redact(text)).not.toContain(BODY);
  });

  const googleKey = ["AI", "za", BODY].join("");
  const gitlabToken = ["gl", "pat-", BODY].join("");
  const suffixed = [
    "API_KEY_X",
    "APIKEY_X",
    "API_TOKEN_X",
    "ACCESS_TOKEN_X",
    "AUTH_TOKEN_X",
    "TOKEN_X",
    "SECRET_X",
    "PRIVATE_KEY_X",
    "ACCESS_KEY_X",
    "ACCOUNT_KEY_X",
    "PASSWORD_X",
    "PASSWD_X",
    "PWD_X",
    "PASSWORD2",
    "DB_PASSWORD2_PROD",
    "TOKEN_A_B_C_D_E_F",
  ];

  it("removes a whole quoted value for every name, quoting and JSON nesting", () => {
    const names = [
      "api_key",
      "api-key",
      "apikey",
      "api_token",
      "access_token",
      "auth_token",
      "token",
      "secret",
      "password",
      "passwd",
      "pwd",
      "private_key",
      "access_key",
      "account_key",
      "AWS_SECRET_ACCESS_KEY",
      ...suffixed,
    ];
    type Form = (name: string, value: string) => string;
    const forms: Form[] = [
      (k, v) => `${k}: "${v}"`,
      (k, v) => `${k}='${v}'`,
      (k, v) => `{"${k}": "${v}"}`,
      (k, v) => `{\\"${k}\\": \\"${v}\\"}`,
      (k, v) => `${k} => "${v}"`,
    ];
    const words = ["correct", "horse", "battery;", "staple"];
    for (const name of names) {
      for (const form of forms) {
        for (let levels = 0; levels <= 4; levels += 1) {
          const input = nest(form(name, "correct horse, battery; staple"), levels);
          const out = redact(input);
          for (const word of words) expect(out, input).not.toContain(word);
        }
      }
    }
    // Words of three letters Q, so that any part of the value left behind shows.
    const long = (length: number) =>
      "QQQ "
        .repeat(length)
        .slice(0, length - 1)
        .concat("Q");
    for (const name of ["password", "TOKEN_X"]) {
      for (const [index, form] of forms.entries()) {
        // The escaped-quote form's own backslash counts toward the 256.
        const longest = index === 3 ? 255 : 256;
        for (let levels = 0; levels <= 4; levels += 1) {
          for (const length of [6, levels === 0 ? longest : 200]) {
            const input = nest(form(name, long(length)), levels);
            expect(redact(input), input).not.toContain("Q");
          }
        }
      }
    }
  });

  it("removes the value of every upper-case name with a suffix, in every separator and JSON nesting", () => {
    const value = "hunter2hunter2";
    for (const name of suffixed) {
      for (const separator of ["=", ": ", " = ", " => "]) {
        for (let levels = 0; levels <= 4; levels += 1) {
          const input = nest(`${name}${separator}${value}`, levels);
          expect(redact(input), input).not.toContain(value);
        }
      }
    }
    expect(redact(`DB_PASSWORD_PROD=${value}`)).toBe("DB_[REDACTED]");
    expect(redact("SECRET_KEY_BASE=abcdef123456")).toBe("[REDACTED]");
  });

  it("redacts only the value and keeps the closing quote and the text around it", () => {
    const cases: [string, string][] = [
      ['password: "correct horse battery" next', '[REDACTED]" next'],
      ['{"password": "correct horse battery", "x": "keep"}', '{"[REDACTED]", "x": "keep"}'],
      ['password: "ab cd efgh"', '[REDACTED]"'],
      [`use ${googleKey} here`, "use [REDACTED] here"],
      [`use ${gitlabToken} here`, "use [REDACTED] here"],
      [`TOKEN_COUNT=${"1".repeat(65)}`, "[REDACTED]"],
    ];
    for (const [input, want] of cases) {
      expect(redact(input), input).toBe(want);
    }
  });

  it("keeps counts, lower-case suffixed names, short quoted values and near-miss keys", () => {
    for (const input of [
      "TOKEN_COUNT=123456",
      "TOKEN_COUNT => 123456",
      "MAX_TOKEN_LIMIT=4096000",
      `TOKEN_COUNT=${"1".repeat(64)}`,
      "SECRET_ROTATION_DAYS=90",
      "PASSWORD_MIN_LENGTH=12",
      "db_password_prod=hunter2",
      "TOKEN_A_B_C_D_E_F_G=valueabc123",
      'password: "my pw"',
      'my password is "correct horse battery"',
      ["AI", "za", BODY.slice(0, 34)].join(""),
      ["gl", "pat-", BODY.slice(0, 19)].join(""),
    ]) {
      expect(redact(input), input).toBe(input);
    }
    // An unclosed quote is cut at the first blank.
    expect(redact('password: "correct horse')).toBe("[REDACTED] horse");
  });

  it("the quoted, suffixed and vendor-key rules do not hide the secret after them", () => {
    for (const input of [
      `${googleKey}password=hunter2hunter2`,
      `${gitlabToken}-password=hunter2hunter2`,
      "TOKEN_COUNT=123456 password=hunter2hunter2",
      'SECRET_NAME: password="hunter2hunter2"',
      'token: "see password="hunter2hunter2"',
    ]) {
      expect(redact(input), input).not.toContain("hunter2");
    }
  });

  it("removes a whole quoted value after a prompt string that ends with a name", () => {
    // The prompt's closing quote reads as an opening one, so its "value" holds the next name.
    for (const input of [
      'read -p "Password: " pw; export SECRET="correct horse battery"',
      'print("Enter password: "); password = "correct horse battery"',
      'echo -n "Password: "; PASSWORD="correct horse battery"',
      "read -p 'Password: ' pw; export SECRET='correct horse battery'",
      'read -p "Secret key: " pw; export private_key="correct horse battery"',
    ]) {
      for (let levels = 0; levels <= 4; levels += 1) {
        const nested = nest(input, levels);
        expect(redact(nested), nested).not.toMatch(/correct|horse|battery/);
      }
    }
  });

  it("removes the value of a suffixed name that follows one with no value", () => {
    for (const [empty, name] of [
      ["PASSWORD_OLD:", "PASSWORD_NEW: "],
      ["PASSWORD_OLD=", "PASSWORD_NEW="],
      ["TOKEN_A=", "TOKEN_B="],
      ["DB_PASSWORD_OLD:", "DB_PASSWORD_NEW: "],
      ["DB_PASSWORD_OLD=", "DB_PASSWORD_NEW="],
      ["MY_TOKEN_A=", "MY_TOKEN_B="],
      ["PASSWORD_OLD:", "DB_PASSWORD_NEW: "],
      ["DB_SECRET_OLD=", "export app.DB_SECRET_NEW="],
      ["PASSWORD_OLD=", `${"LONG_PREFIX_".repeat(10)}PASSWORD_NEW=`],
    ]) {
      for (const value of ["hunter2hunter2", '"correct horse battery"']) {
        for (let levels = 0; levels <= 4; levels += 1) {
          const input = nest(`${empty}\n${name}${value}`, levels);
          expect(redact(input), input).not.toMatch(/hunter2|horse|battery/);
        }
      }
    }
  });

  it("removes both values when a second suffixed name is glued into the first value", () => {
    for (const glue of [".", "-", "&", "/"]) {
      const input = `PASSWORD_A=hunter2hunter2${glue}PASSWORD_B=correcthorse`;
      expect(redact(input), input).not.toMatch(/hunter2|correcthorse/);
    }
  });

  it("returns long repeated names and quotes that hold no credential unchanged", () => {
    // A pattern that rescans the rest of the text from each name runs past the test timeout.
    for (const unit of [
      "TOKEN_A",
      "PASSWORD1",
      "SECRET_AAAAAAAAAAAAAAAA",
      "AIza ",
      "glpat- ",
      'password="a\n',
    ]) {
      const input = unit.repeat(Math.ceil(110_000 / unit.length));
      expect(redact(input) === input, unit).toBe(true);
    }
  });

  it("redacts a long unbroken run of suffixed names without reading its value once per name", () => {
    // Reading the rest of the run from each name runs past the test timeout.
    for (const unit of ["PASSWORD_1=", "TOKEN_A:"]) {
      const input = unit.repeat(Math.ceil(440_000 / unit.length));
      expect(redact(input), unit).toBe("[REDACTED]");
    }
  });
});
