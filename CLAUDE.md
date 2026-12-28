# CLAUDE.md

Notes for working in this repo. `CONTRIBUTING.md` has the requirements, scripts and test setup;
this file holds the traps that are easy to miss.

## Toolchain

- pnpm and vitest need Node >= 24.16 (`engines` in `package.json`). If the machine's Node is
  older, install one locally without touching the system: `npm i --prefix /tmp/n24 node-linux-x64@24`,
  then put `/tmp/n24/node_modules/node-linux-x64/bin` first on `PATH`.
- When `/tmp` is on a different filesystem from the checkout, `git clone --local` into it fails
  with "Invalid cross-device link". Use `git clone --no-hardlinks` instead.
- If `.git/config` is read-only, `git switch` prints "could not write config file" but still
  switches the branch. Commit and push still work.
- Run `pnpm install --frozen-lockfile` in a fresh clone before biome or vitest.
- `README.md` already exists on `main`: edit that file, don't add a new one.
- To bump `openclaw`, edit the exact version in `package.json`, run
  `pnpm install --no-frozen-lockfile` and compare the lockfile's resolved versions.
  `pnpm update openclaw@<version>` also moves unrelated packages (rolldown, postcss, undici, hono).
- OpenClaw's GitHub release bodies are summaries. Read `CHANGELOG/<version>.md` on
  `openclaw/openclaw` main; breaking notes mostly have no "Breaking" heading, so search for
  "Removes", "Requires", "deprecat" and "Plugin authors".

## OpenClaw host behaviour

- Notes that name 2026.10.5 were observed on that release. Re-check them against the installed
  `openclaw` before relying on them. Search `dist` by function name, not file name: files move
  between releases, and from 2026.11.35 the code is minified onto long lines (use `rg -o`).
- OpenClaw resolves the manifest's `secretInputs` (including `ownerKind: "capability"`, and a
  SecretRef `apiKey`) into `api.pluginConfig` before `register` runs.
  `getPreparedPluginSecretInput` is the only per-call, reload-aware read, and it returns a
  value only when the authored config holds a SecretRef (see `dist/secret-input-runtime-*.mjs`).
- OpenClaw 2026.10.5 builds a different hook `ctx` at each call site of the same hook.
  `before_compaction` gets `{ sessionKey }` only on the embedded runtime's auto-compaction
  (`runBestEffortCompactionHook`), and no `memoryAudience` on queued compaction
  (`executeQueuedContextEngineCompaction`).
  Before gating a hook on `ctx` fields, grep every `run<HookName>(` call site in `dist`.
- OpenClaw 2026.10.5 keeps the session key, and in replies also the `sessionId`, across `/new`,
  `/reset` and idle/daily rotation, and `session_end` sets `nextSessionId` on compaction too.
  Decide session lifecycle by `event.reason`, not by the key or `nextSessionId`. Idle/daily
  rotation replays up to 6 old user/assistant messages into the new window (reset boundary
  `preserve-tail`); `/new` and `/reset` start a cleared window (`clear`). See
  `compaction-successor-*.mjs`, `session-reset-service-*.mjs`,
  `active-sessions-shutdown-tracker-*.mjs` and `session-accessor.sqlite-reset-boundary-*.mjs`.
- `src/capture/prompts.ts` mirrors OpenClaw's `stripInboundMetadata`, which changed in 2026.11.3
  (legacy `requester_profile` hint, CRLF trims). When the supported host range moves, diff
  `dist/strip-inbound-meta-*.mjs` across the releases (`npm pack openclaw@<version>`).
- OpenClaw does not refuse incognito sessions when it grants a `memoryAudience`
  (`resolveMemoryAudienceFromEntry`): an owner's incognito thread can get `owner-private`. Check
  the session key as well as the audience.
- The plugin tool context (`resolveOpenClawPluginToolInputs`) carries `memoryAudience` and
  `sessionKey` but no `trigger`, unlike the hook contexts, so the `ctx.trigger` check in
  `memoryAllowed` never fires for the tools factory.
- Look for a typed host export before copying host logic: `isIncognitoSessionKey`, for example,
  comes from `openclaw/plugin-sdk/routing`.

## Redaction (`src/capture/redact.ts`)

- Before a change, read kemory-cli `internal/hook/redact.go` and kemory-plugin
  `plugin/scripts/redact.py` on main, with their `git log`. They are usually ahead, so the pattern
  and its test tables may be there to port. Also check there before writing that a gap is "the
  same as kemory-cli".
- Give each new credential shape its own pattern that adds to `spans` in `redact()`. Never add a
  branch or keyword to `CREDENTIAL_PATTERN`, or widen its separator or value: the leftmost match
  wins, so a match that starts earlier can swallow the start of a later credential and leave the
  rest in clear. With `access_key` added there, the token in ``access_key: `Bearer ...` `` leaks.
- If you must touch an existing pattern, compare main's `redact()` with the new one on inputs
  where another credential shape follows a keyword, including a backtick or bracket before
  `Bearer `.
- `NESTED_ASSIGNMENT` also redacts plain `password=...` and `token: ...`, so a test that uses one
  as the later secret cannot show that a new branch hides it. Use `bearer ...` or a JWT there.
- In a new pattern whose match is accepted or refused in code, set `lastIndex` back to the start of
  the value, or a header that starts inside it is skipped and its secret leaks. Anchor its case
  check like `TOKEN_SHAPE`: an unanchored `[a-z].*[A-Z]` is quadratic on a long word.
- Porting a Python regex: write `\\.` as `\\[^\n]`, because a JavaScript `.` also refuses `\r` and
  U+2028. Python's `\w` matches any Unicode letter, JavaScript's only ASCII, so test a
  non-ASCII name.

## Tests

- To overlap two hooks without timers, start the second inside a `fake.on` route function
  (`test/helpers/fake-kemory.ts`): it runs when the request arrives, before the answer.
- Credential refresh tests can time out on a slow disk because `writeCredentials` syncs the file.
  Run vitest with `TMPDIR` set to a directory under `/dev/shm` to rule that out.

## Code

- Percent-encoding a dot as `%2E` does not keep it in a `fetch` URL path: the WHATWG URL parser
  treats `%2e`/`%2E` (and `.%2e`, `%2e.`) as dot segments and resolves them. To keep a
  caller-supplied id inside one path segment, refuse `''`, `'.'` and `'..'` instead of encoding
  them (see `DOT_SEGMENT_IDS` in `src/provider.ts`).
