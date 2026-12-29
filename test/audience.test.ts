import { describe, expect, it } from "vitest";
import { isIncognitoSessionKey, memoryAllowed } from "../src/audience.js";

const allows = (sessionKey: string) =>
  memoryAllowed({ memoryAudience: { kind: "owner-private" }, sessionKey });

describe("memoryAllowed", () => {
  it("allows only owner-private, user or absent trigger, non-incognito, external_user or absent provenance", () => {
    const owner = { memoryAudience: { kind: "owner-private" } };

    expect(memoryAllowed(owner)).toBe(true);
    expect(memoryAllowed({ ...owner, trigger: "user" })).toBe(true);
    expect(memoryAllowed({ ...owner, inputProvenance: { kind: "external_user" } })).toBe(true);
    expect(memoryAllowed({ ...owner, sessionKey: "agent:main:telegram:direct:42" })).toBe(true);

    expect(memoryAllowed(undefined)).toBe(false);
    expect(memoryAllowed({})).toBe(false);
    expect(memoryAllowed({ memoryAudience: { kind: "conversation" } })).toBe(false);
    expect(memoryAllowed({ ...owner, trigger: "cron" })).toBe(false);
    expect(memoryAllowed({ ...owner, trigger: "heartbeat" })).toBe(false);
    expect(memoryAllowed({ ...owner, trigger: "webhook" })).toBe(false);
    expect(memoryAllowed({ ...owner, inputProvenance: { kind: "webhook" } })).toBe(false);
    expect(memoryAllowed({ ...owner, inputProvenance: { kind: "inter_session" } })).toBe(false);
    expect(memoryAllowed({ ...owner, sessionKey: "agent:main:dashboard:incognito-abc" })).toBe(
      false,
    );
  });

  // OpenClaw's tool context has no trigger, so a scheduled run is only visible in its session key.
  it("refuses memory tools to a scheduled run that inherits the owner's audience", () => {
    expect(
      memoryAllowed({
        memoryAudience: { kind: "owner-private" },
        sessionKey: "agent:main:cron:job-1:run:run-1",
      }),
    ).toBe(false);
  });

  it("refuses every spelling of a cron session key", () => {
    for (const sessionKey of [
      "agent:main:cron:job-1",
      "AGENT:MAIN:CRON:JOB-1:RUN:RUN-1",
      " agent:main:cron:job-1\n",
    ]) {
      expect(allows(sessionKey), JSON.stringify(sessionKey)).toBe(false);
    }
  });

  it("still allows an owner's key that only contains the word cron", () => {
    for (const sessionKey of [
      "agent:main:main",
      "agent:main:telegram:direct:cron:1",
      "agent:cron:main",
      "agent:main:cronjob",
    ]) {
      expect(allows(sessionKey), JSON.stringify(sessionKey)).toBe(true);
    }
  });
});

describe("isIncognitoSessionKey", () => {
  it("matches incognito dashboard, subagent and internal session keys only", () => {
    expect(isIncognitoSessionKey("agent:main:dashboard:incognito-1")).toBe(true);
    expect(isIncognitoSessionKey("agent:a:subagent:incognito-x")).toBe(true);
    expect(isIncognitoSessionKey("agent:a:internal-session-effects:incognito-x")).toBe(true);
    expect(isIncognitoSessionKey("agent:main:dashboard:abc")).toBe(false);
    expect(isIncognitoSessionKey("agent:main:telegram:incognito-1")).toBe(false);
    expect(isIncognitoSessionKey("agent:main:dashboard:incognito-1:extra")).toBe(false);
    expect(isIncognitoSessionKey(undefined)).toBe(false);
  });
});

describe("isIncognitoSessionKey matches OpenClaw's trim and case folding", () => {
  it.each([
    "Agent:main:dashboard:incognito-1",
    "agent:main:Dashboard:incognito-1",
    "agent:main:dashboard:Incognito-1",
    " agent:main:dashboard:incognito-1",
  ])("treats %j as incognito", (key) => {
    expect(isIncognitoSessionKey(key)).toBe(true);
    expect(memoryAllowed({ memoryAudience: { kind: "owner-private" }, sessionKey: key })).toBe(
      false,
    );
  });

  it("refuses memory for every incognito kind however the key is spelled", () => {
    const spellings: ((key: string) => string)[] = [
      (key) => key.toUpperCase(),
      (key) => `\t${key}`,
      (key) => `${key} `,
      (key) => `${key}\n`,
      (key) => ` ${key.toUpperCase()} `,
    ];

    for (const kind of ["dashboard", "subagent", "internal-session-effects"]) {
      for (const spell of spellings) {
        const sessionKey = spell(`agent:main:${kind}:incognito-1`);
        expect(allows(sessionKey), JSON.stringify(sessionKey)).toBe(false);
      }
    }
  });

  it("still allows memory for a mixed-case or padded key that is not incognito", () => {
    for (const sessionKey of [
      "Agent:main:Dashboard:abc",
      " agent:main:main ",
      "agent:main:telegram:Incognito-1",
      "agent:main:dashboard:Incognito-1:extra",
      "",
    ]) {
      expect(allows(sessionKey), JSON.stringify(sessionKey)).toBe(true);
    }
  });
});
