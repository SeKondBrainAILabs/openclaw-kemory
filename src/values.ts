// Small readers for values whose type is not known. This file imports nothing, so any module can use it.

export function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
}

/** An integer inside [min, max]; anything else (including a non-number) is the fallback. */
export function clampInt(
  value: unknown,
  fallback: number,
  min: number,
  max = Number.MAX_SAFE_INTEGER,
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(value)));
}

/** The first `max` code points, so a surrogate pair is never split. */
export function cut(text: string, max: number): string {
  if (text.length <= max) return text; // never more code points than UTF-16 units
  return Array.from(text).slice(0, max).join("");
}
