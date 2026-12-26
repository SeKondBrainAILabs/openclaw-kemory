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
