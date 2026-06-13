// Integration test — spins real ws clients against the running server.
const WebSocket = require("ws");
const URL = "ws://localhost:8787";

function client() {
  const ws = new WebSocket(URL);
  const c = { ws, last: {}, };
  ws.on("message", (raw) => {
    const { type, payload } = JSON.parse(raw.toString());
    c.last[type] = payload;
  });
  c.send = (type, payload) => ws.send(JSON.stringify({ type, payload }));
  c.ready = new Promise((res) => ws.on("open", res));
  return c;
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const host = client();
  const t1 = client();
  const t2 = client();
  const t3 = client();
  await Promise.all([host.ready, t1.ready, t2.ready, t3.ready]);

  host.send("join", { role: "host" });
  // fast config: 2 days x 2 ticks x ~0.3s
  host.send("host-config", { totalDays: 2, ticksPerDay: 2, tickSeconds: 1, autoAdvanceDays: true });

  t1.send("join", { role: "team", teamName: "Conversion Kings" });
  t2.send("join", { role: "team", teamName: "Big Spenders" });
  t3.send("join", { role: "team", teamName: "No-Show" });
  await wait(150);

  // t1: disciplined good copy
  t1.send("submit-bids", { bids: [
    { keywordId: "k08", maxCpc: 30, headline: "Isolate Protein", description: "Buy isolate protein online, order now" },
    { keywordId: "k14", maxCpc: 30, headline: "Buy Whey Protein Online", description: "Buy whey protein online, free shipping today" },
    { keywordId: "k12", maxCpc: 28, headline: "Protein Supplement Gym", description: "Protein supplement for gym, shop now" },
  ]});
  // t2: high bids junk copy
  t2.send("submit-bids", { bids: [
    { keywordId: "k01", maxCpc: 60, headline: "x", description: "y" },
    { keywordId: "k02", maxCpc: 60, headline: "x", description: "y" },
    { keywordId: "k15", maxCpc: 60, headline: "x", description: "y" },
  ]});
  // t3: no bids
  await wait(150);

  console.log("teams joined:", host.last.state.teams.map((t) => `${t.name}(${t.submitted?"bid":"no"})`).join(", "));
  console.log("QS check — t1 k14 should be high:", t1.last["team-state"].you.bids.k14.qualityScore,
              "| t2 k01 should be low:", t2.last["team-state"].you.bids.k01.qualityScore);

  host.send("host-start");
  // 2 days * 2 ticks * 1s = ~4s, plus margin
  await wait(6000);

  const st = host.last.state;
  console.log("\nfinal phase:", st.phase, "day:", st.day);
  console.log("leaderboard:");
  for (const r of st.leaderboard) {
    console.log(`  #${r.rank} ${r.name.padEnd(18)} conv=${r.conversions} CPA=${r.cpa==null?"n/a":("₹"+r.cpa)} qualifies=${r.qualifies} bust=${r.bankrupt}`);
  }
  console.log("\nteam-private view (t1) sees only own metrics:",
    JSON.stringify(t1.last["team-state"].you.metrics));
  console.log("team-private view has NO other teams' data:",
    t1.last["team-state"].teams === undefined ? "✓ correct" : "✗ leak!");
  console.log("auction log sample:", st.log.slice(0,2).map(e=>`${e.team}@${e.keyword}`).join(" | "));

  process.exit(0);
})();
