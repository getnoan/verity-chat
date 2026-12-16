#!/usr/bin/env node
/**
 * One chat turn through the real service, from the terminal: no browser, no widget.
 *
 *   node site-web/try.mjs "How much does it cost?"
 *
 * Uses the same env as the service (its NOAN key, model key, block ids and budget) and
 * prints what a visitor would see, the disclosure line included, or why the turn was refused.
 */

process.env.NODE_ENV = "test";
const question = process.argv.slice(2).join(" ").trim();
if (!question) {
  console.error('Usage: node site-web/try.mjs "<a visitor\'s question>"');
  process.exit(2);
}

const { server, kit } = await import("./server.mjs");
if (kit.on) {
  const s = await kit.refresh();
  console.error(s.open ? "service kit: open" : `service kit: closed (${s.reason})`);
}
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const res = await fetch(`http://127.0.0.1:${server.address().port}/chat`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ history: [{ role: "user", content: question }] }),
});
let code = 0;
if (!res.ok) {
  console.log(`refused (${res.status}): ${(await res.json().catch(() => ({}))).error ?? ""}`);
  code = 1;
} else {
  for (const line of (await res.text()).split("\n")) {
    if (!line.startsWith("data: ")) continue;
    const ev = JSON.parse(line.slice(6));
    if (ev.done) console.log(ev.reply);
    if (ev.error) { console.log(`error: ${ev.error}`); code = 1; }
  }
}
kit.stop();
server.close();
process.exit(code);
