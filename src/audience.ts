import { isCronSessionKey, isIncognitoSessionKey } from "openclaw/plugin-sdk/routing";

export { isIncognitoSessionKey };

export interface AudienceContext {
  memoryAudience?: { kind: string };
  trigger?: string;
  sessionKey?: string;
  inputProvenance?: { kind: string };
}

/**
 * The one privacy gate for recall, capture, tools and the memory provider:
 * memory is only read or written for a direct turn from the agent's owner.
 * Groups, other senders, cron, heartbeat, incognito sessions and inter-session
 * input are all refused. Scheduled runs are recognised by trigger or by session
 * key: OpenClaw's tool context and provider authority carry no trigger, and a
 * job that runs in an existing chat has no cron key.
 */
export function memoryAllowed(ctx: AudienceContext | undefined): boolean {
  if (!ctx) return false;
  if (ctx.memoryAudience?.kind !== "owner-private") return false;
  if (ctx.trigger !== undefined && ctx.trigger !== "user") return false;
  // OpenClaw puts no incognito flag on the hook context, so its own classifier reads the key.
  if (isIncognitoSessionKey(ctx.sessionKey)) return false;
  if (isCronSessionKey(ctx.sessionKey)) return false;
  if (ctx.inputProvenance !== undefined && ctx.inputProvenance.kind !== "external_user") {
    return false;
  }
  return true;
}
