import type { KemoryClient } from "./client.js";
import { asRecord, clampInt, cut } from "./values.js";

export const DEFAULT_LIMIT = 5;
export const MAX_LIMIT = 20;
const EXCERPT_CODE_POINTS = 1000;

export interface SearchQuery {
  query: unknown;
  /** Unchecked input: clamped here to 1..MAX_LIMIT. */
  limit: unknown;
  namespace?: string;
  minScore?: number;
}

export interface SearchHit {
  id: string;
  namespace?: string;
  excerpt: string;
  /** True when the content was longer than the excerpt. */
  truncated: boolean;
}

/**
 * Sends one memory search. The reply is parsed separately by `parseHits`, so a
 * caller can recheck who is asking before it reads any memory content.
 */
export function searchMemories(
  client: KemoryClient,
  { query, limit, namespace, minScore }: SearchQuery,
  timeoutMs: number,
) {
  const body: Record<string, unknown> = {
    query,
    limit: clampInt(limit, DEFAULT_LIMIT, 1, MAX_LIMIT),
    search_mode: "hybrid",
  };
  if (namespace !== undefined) body.namespace = namespace;
  // Sent as min_score for the server to apply: its replies carry no score to filter on here.
  if (minScore !== undefined) body.min_score = minScore;

  return client.request("POST", "/api/v1/memories/search", { body, timeoutMs });
}

/** The items of a search reply that have a memory_id. */
export function parseHits(body: unknown): SearchHit[] {
  const items = asRecord(body).items;
  return (Array.isArray(items) ? items : []).flatMap((item) => {
    const { memory_id: id, namespace, content } = asRecord(item);
    if (typeof id !== "string") return [];
    const text = typeof content === "string" ? content : "";
    const excerpt = cut(text, EXCERPT_CODE_POINTS);
    return [
      {
        id,
        namespace: typeof namespace === "string" ? namespace : undefined,
        excerpt,
        truncated: excerpt !== text,
      },
    ];
  });
}
