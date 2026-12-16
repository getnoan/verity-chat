/**
 * The service kit (reference/service/kit.mjs) for the site chat: the agent's On switch, its
 * Config and Playbook by block id, the spec and the self-check, re-read every minute, and the
 * disclosure line said first in a conversation.
 *
 * SITE_CHAT_CONFIG_BLOCK_ID and SITE_CHAT_PLAYBOOK_BLOCK_ID turn it on. Until
 * SITE_CHAT_KIT_ENFORCE=1 it only logs what it would refuse, so a deployment can see it
 * open before it decides who gets a reply. SITE_CHAT_KIT_GRACE_SEC keeps the last good
 * reading through a NOAN outage that short; unset, an unreadable NOAN closes it at once.
 */

import { noanKey } from "../agents/noan.mjs";
import { createService } from "../reference/service/kit.mjs";

export function createChatKit({ env = process.env, log = console.log, now = Date.now, everyMs } = {}) {
  const configId = (env.SITE_CHAT_CONFIG_BLOCK_ID || "").trim();
  const playbookId = (env.SITE_CHAT_PLAYBOOK_BLOCK_ID || "").trim();
  const enforce = env.SITE_CHAT_KIT_ENFORCE === "1";
  if (!configId || !playbookId) {
    return { on: false, enforce: false, describe: () => "service kit off (SITE_CHAT_CONFIG_BLOCK_ID or SITE_CHAT_PLAYBOOK_BLOCK_ID unset)", start: async () => null, stop() {}, gate: () => ({ closed: null, disclosure: null }) };
  }
  // The kit's NOAN client reads NOAN_API_KEY; this service's key is the agent's own.
  if (!env.NOAN_API_KEY && noanKey()) env.NOAN_API_KEY = noanKey();
  const graceMs = Math.max(0, parseFloat(env.SITE_CHAT_KIT_GRACE_SEC || "0")) * 1000;
  const service = createService({
    env: { ...env, CONFIG_BLOCK_ID: configId, PLAYBOOK_BLOCK_ID: playbookId },
    surface: "chat-widget", graceMs, now, log, ...(everyMs ? { everyMs } : {}),
  });
  let lastLogged = null;

  return {
    on: true,
    enforce,
    describe: () => `service kit ${enforce ? "enforcing" : "logging only (SITE_CHAT_KIT_ENFORCE unset)"}, grace ${graceMs / 1000}s`,
    start: () => service.start(),
    stop: () => service.stop(),
    refresh: () => service.refresh(),
    state: () => service.state(),
    // closed: why this turn is refused, or null. disclosure: the line to say first, or null.
    gate() {
      const s = service.state();
      if (s.open) {
        lastLogged = null;
        return { closed: null, disclosure: enforce ? s.disclosure : null };
      }
      if (s.reason !== lastLogged) {
        log(`[site-chat] service kit closed${enforce ? "" : " (logging only, still replying)"}: ${s.reason}`);
        lastLogged = s.reason;
      }
      return { closed: enforce ? s.reason : null, disclosure: null };
    },
  };
}
