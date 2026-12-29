import type { MemoryPluginCapability } from "openclaw/plugin-sdk/memory-host-core";
import { memoryAllowed } from "./audience.js";
import { NOT_SIGNED_IN } from "./auth.js";
import { KemoryError } from "./client.js";
import { parseHits, searchMemories } from "./search.js";
import type { PluginDeps } from "./types.js";
import { asRecord } from "./values.js";

export type MemoryProviderRuntime = NonNullable<MemoryPluginCapability["providerRuntime"]>;
type OpenParams = Parameters<MemoryProviderRuntime["open"]>[0];
type MemoryProviderHandle = NonNullable<
  Awaited<ReturnType<MemoryProviderRuntime["open"]>>["provider"]
>;
type CallerContext = OpenParams["context"];

const PROVIDER_ID = "kemory";
const DENIED = "kemory: memory is only available in the owner's direct sessions";
// The URL parser resolves '.' and '..' as dot segments and drops an empty one, so these ids would leave /api/v1/memories/.
const DOT_SEGMENT_IDS = new Set(["", ".", ".."]);

/**
 * Search and get expose the owner's private memory, so they run only for the
 * agent's own direct sessions. Operator and host authority never qualify, and
 * a missing audience is no audience: the host decides who the owner is. An
 * owner audience is not enough for a cron or incognito session key.
 */
function assertOwnerSession(context: CallerContext, agentId: string): void {
  const { authority } = context;
  if (
    authority.kind !== "session" ||
    authority.audience?.kind !== "owner-private" ||
    authority.audience.agentId !== agentId ||
    !memoryAllowed({ memoryAudience: authority.audience, sessionKey: authority.sessionKey })
  ) {
    throw new Error(DENIED);
  }
}

function isNotFound(err: unknown): boolean {
  return err instanceof KemoryError && err.kind === "http" && err.status === 404;
}

function createHandle(
  deps: PluginDeps,
  agentId: string,
  context: CallerContext,
): MemoryProviderHandle {
  const { config, client, auth } = deps;

  return {
    capabilities: { sources: ["memory"], pagination: false, candidates: [], projectFilter: false },

    async search(request) {
      assertOwnerSession(context, agentId);
      const memorySearch = {
        query: request.query,
        limit: request.maxResults,
        minScore: request.minScore,
      };

      context.assertCurrent();
      const res = await searchMemories(client, memorySearch, config.requestTimeoutMs);
      context.assertCurrent();

      const hits = parseHits(res.body).map(({ id, excerpt }) => ({
        reference: { providerId: PROVIDER_ID, id },
        excerpt,
        source: "memory",
      }));
      return { hits };
    },

    async get(request) {
      assertOwnerSession(context, agentId);
      const { reference } = request;
      if (reference.providerId !== PROVIDER_ID) {
        throw new Error(`kemory: cannot read a reference from provider "${reference.providerId}"`);
      }
      if (DOT_SEGMENT_IDS.has(reference.id)) return { status: "not_found" };
      const path = `/api/v1/memories/${encodeURIComponent(reference.id)}`;

      context.assertCurrent();
      let content: unknown;
      let found = true;
      try {
        const res = await client.request("GET", path, { timeoutMs: config.requestTimeoutMs });
        content = asRecord(res.body).content;
      } catch (err) {
        if (!isNotFound(err)) throw err;
        found = false;
      }
      context.assertCurrent();

      if (!found) return { status: "not_found" };
      if (typeof content !== "string") throw new KemoryError("bad_response", "GET", path);
      return { status: "ok", reference, text: content };
    },

    // Answerable for every caller, including operator and host status checks:
    // it reads only the local credential and sends nothing to Kemory.
    async health() {
      try {
        const resolved = await auth.resolve(AbortSignal.timeout(config.requestTimeoutMs));
        if (!resolved) return { status: "unavailable", message: NOT_SIGNED_IN };
        return { status: "ready", message: `signed in (${resolved.source})` };
      } catch (err) {
        deps.log.failure("health", err);
        return { status: "degraded", message: "sign-in check failed" };
      }
    },

    async close() {},
  };
}

/**
 * OpenClaw mints `memoryAudience` for a turn only when the memory slot's owner
 * registered a provider runtime, so without this no hook or tool would ever be
 * told whose turn it is. The provider is read-only: writes go through the tools.
 */
export function createProviderRuntime(deps: PluginDeps): MemoryProviderRuntime {
  return {
    async open({ agentId, context }) {
      return { provider: createHandle(deps, agentId, context) };
    },
  };
}
