#!/usr/bin/env node
/**
 * The site chat on the service kit, through the real server against a fake NOAN and a fake
 * model on localhost: closed until read, a reply that opens with the disclosure line on the
 * first turn only, refused when switched off or when the Config has no spec, and, without
 * SITE_CHAT_KIT_ENFORCE, a closed kit that only logs.
 *
 * Run:  node agents/test-site-chat-kit.mjs
 */
import { createServer } from "node:http";
import { readFileSync } from "node:fs";

let pass = 0, fail = 0;
const ok = (n, c, d = "") => { if (c) { pass++; console.log(`  ok   ${n}`); } else { fail++; console.log(`  FAIL ${n}${d ? ` - ${d}` : ""}`); } };
const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));
const blueprint = read("../blueprints/customer-service.json");
const { guides } = read("../subtype-guides/write-guides.json");

const LINE = "You're chatting with Kettlewell's AI assistant.";
const spec = {
  ...blueprint.spec, name: "Kettlewell Chat", owner: "priya@kettlewell.example",
  profile: { triggers: [{ kind: "conversation", surface: "chat-widget", access: "anyone", verify: "none" }], audience: "external", runtime: ["service"] },
  host: { name: "render-web-service", kind: "web-service", plan: "starter" },
  disclosure: { render: { "chat-widget": LINE } },
};
const configOf = (s) => `## Spec\n\n\`\`\`json\n${JSON.stringify(s, null, 2)}\n\`\`\`\n\nYou are the chat on Kettlewell's site.`;
const required = [...spec.needs.filter((n) => n.level === "required").map((n) => n.subtype), "Process/hand-off-rules", "Agent/disclosure"];

let enabled = true;
const facts = [
  { id: "f-config", blockId: "b-config", slug: "kettlewell-chat-config", content: configOf(spec) },
  { id: "f-playbook", blockId: "b-playbook", slug: "kettlewell-chat-playbook", content: "Short and warm." },
  ...required.map((sub, i) => ({ id: `f-${i}`, blockId: `b-${i}`, slug: `need-${i}`, content: guides[sub].examples.good, subtype: sub, subtypeFrom: "pinned", approvedAt: "2026-11-01T00:00:00Z" })),
];
const page = (items) => ({ items, meta: { totalItems: items.length, hasNext: false } });

const noan = createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  const reply = (code, out) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(out ?? {})); };
  const p = url.pathname.replace(/^\/v1/, "");
  if (p === "/me") return reply(200, { identity: { id: "id-chat", role: "bot", name: "Kettlewell Chat", isEnabled: enabled } });
  if (p === "/agents/id-chat/needs") {
    const unmet = required.filter((s) => !facts.some((f) => f.subtype === s)).map((subtype) => ({ subtype, level: "required", state: "missing", gate: "block", blocks: [] }));
    return reply(200, { needs: { blocked: unmet.length > 0, unmet } });
  }
  if (p === "/facts") {
    const block = url.searchParams.get("block_id");
    const slug = url.searchParams.get("block_slug");
    return reply(200, page(block ? facts.filter((f) => f.blockId === block) : slug ? facts.filter((f) => f.slug === slug) : facts));
  }
  if (p === "/stacks" || p === "/tags" || p === "/members") return reply(200, page([]));
  reply(404, { code: "NotFound" });
});

const model = createServer((req, res) => {
  req.resume();
  req.on("end", () => {
    res.writeHead(200, { "content-type": "text/event-stream" });
    const ev = (o) => res.write(`event: ${o.type}\ndata: ${JSON.stringify(o)}\n\n`);
    ev({ type: "message_start", message: { usage: { input_tokens: 10, output_tokens: 0 } } });
    ev({ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } });
    ev({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Plans start at $10 a month." } });
    ev({ type: "content_block_stop", index: 0 });
    ev({ type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 8 } });
    ev({ type: "message_stop" });
    res.end();
  });
});

await new Promise((r) => noan.listen(0, "127.0.0.1", r));
await new Promise((r) => model.listen(0, "127.0.0.1", r));

Object.assign(process.env, {
  NODE_ENV: "test",
  NOAN_API_URL: `http://127.0.0.1:${noan.address().port}`,
  NOAN_AGENT_API_KEY: "chat-key",
  ANTHROPIC_BASE_URL: `http://127.0.0.1:${model.address().port}`,
  ANTHROPIC_API_KEY: "test-model-key",
  SESSION_SECRET: "test-secret-not-a-credential",
  SITE_DAILY_BUDGET_USD: "0",
  SITE_CHAT_CONFIG_BLOCK_SLUG: "kettlewell-chat-config",
  SITE_CHAT_PLAYBOOK_BLOCK_SLUG: "kettlewell-chat-playbook",
  SITE_CHAT_CONFIG_BLOCK_ID: "b-config",
  SITE_CHAT_PLAYBOOK_BLOCK_ID: "b-playbook",
  SITE_CHAT_KIT_ENFORCE: "1",
});
const { server, kit } = await import("../site-web/server.mjs");
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const site = `http://127.0.0.1:${server.address().port}`;

async function chat(history) {
  const r = await fetch(`${site}/chat`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ history }) });
  if (!r.ok) return { status: r.status, error: (await r.json()).error };
  const events = (await r.text()).split("\n").filter((l) => l.startsWith("data: ")).map((l) => JSON.parse(l.slice(6)));
  return { status: r.status, deltas: events.filter((e) => e.delta).map((e) => e.delta), done: events.find((e) => e.done) };
}
const first = [{ role: "user", content: "How much is it?" }];
const second = [...first, { role: "assistant", content: "Plans start at $10 a month." }, { role: "user", content: "And yearly?" }];

let r = await chat(first);
ok("closed before the kit's first reading, with the hand-off line", r.status === 503 && /reach out through the site/.test(r.error), JSON.stringify(r));

await kit.refresh();
r = await chat(first);
ok("open: the first turn opens with the disclosure line, said by code before the model's words",
  r.status === 200 && r.deltas[0] === `${LINE}\n\n` && r.done?.reply === `${LINE}\n\nPlans start at $10 a month.`, JSON.stringify(r));

r = await chat(second);
ok("a later turn does not repeat it", r.status === 200 && r.done?.reply === "Plans start at $10 a month.", JSON.stringify(r));

enabled = false;
await kit.refresh();
r = await chat(second);
ok("switched off in NOAN: an open conversation's next turn gets the hand-off line", r.status === 503, JSON.stringify(r));
enabled = true;

facts[0].content = "You are the chat on Kettlewell's site.";
await kit.refresh();
r = await chat(first);
ok("a Config with no spec closes it", r.status === 503 && /^the Config's spec can't be read/.test(kit.state().reason), kit.state().reason);
facts[0].content = configOf(spec);

const { createChatKit } = await import("../site-web/service.mjs");
const lines = [];
const shadow = createChatKit({ env: { ...process.env, SITE_CHAT_KIT_ENFORCE: "" }, log: (l) => lines.push(l) });
enabled = false;
await shadow.refresh();
const g1 = shadow.gate(), g2 = shadow.gate();
ok("without SITE_CHAT_KIT_ENFORCE a closed kit refuses nothing and says no disclosure line", g1.closed === null && g1.disclosure === null && g2.closed === null);
ok("and logs why, once per reason", lines.length === 1 && /logging only, still replying\): switched off in NOAN/.test(lines[0]), JSON.stringify(lines));
enabled = true;

const off = createChatKit({ env: { NOAN_AGENT_API_KEY: "chat-key" } });
ok("unset block ids leave the kit off", off.on === false && off.gate().closed === null && /kit off/.test(off.describe()));

kit.stop();
for (const s of [server, noan, model]) s.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
