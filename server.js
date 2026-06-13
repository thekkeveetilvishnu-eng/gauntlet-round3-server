// THE GAUNTLET — Round 3: The Auction Floor
// Real-time multiplayer server. Single live session.
//
// Roles:
//   team  — bids, writes ad copy, watches own metrics
//   host  — controls the campaign, sees the war room, runs the leaderboard
//   stage — read-only big-screen display
//
// Run:  node server.js   (PORT env optional, default 8787)

const http = require("http");
const { WebSocketServer } = require("ws");
const { CLIENT_BRIEF, KEYWORDS, publicKeyword } = require("./data");
const { computeQualityScore, runTick, deriveMetrics } = require("./auction");

const PORT = process.env.PORT || 8787;

// ---------------------------------------------------------------------------
// SESSION STATE
// ---------------------------------------------------------------------------
const config = {
  ticksPerDay: 5,        // 1 sim hour per tick
  tickSeconds: 60,       // real seconds per tick (spec: 60)
  totalDays: 7,          // 7 simulated days
  autoAdvanceDays: true, // host can turn off to control days manually
};

const session = {
  phase: "setup",        // setup | running | paused | between-days | finished
  day: 0,                // current sim day (1-based once running)
  tickInDay: 0,
  teams: new Map(),      // teamId -> team object
  log: [],               // recent auction events (capped)
  brief: { ...CLIENT_BRIEF },
};

let tickTimer = null;

function newTeam(id, name) {
  return {
    id, name,
    budget: session.brief.budgetPerTeam,
    bids: {},            // keywordId -> { maxCpc, headline, description, qualityScore }
    submitted: false,
    impressions: 0, clicks: 0, spend: 0, conversions: 0,
    byKeyword: {},
    bankrupt: false,
  };
}

// ---------------------------------------------------------------------------
// CONNECTIONS
// ---------------------------------------------------------------------------
const clients = new Set(); // { ws, role, teamId }

function send(ws, type, payload) {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify({ type, payload }));
}

function broadcast(type, payload) {
  const msg = JSON.stringify({ type, payload });
  for (const c of clients) if (c.ws.readyState === c.ws.OPEN) c.ws.send(msg);
}

// Public state for host/stage: full metrics + leaderboard.
function publicState() {
  const teams = [...session.teams.values()].map((t) => ({
    id: t.id,
    name: t.name,
    submitted: t.submitted,
    metrics: deriveMetrics(t),
  }));
  return {
    phase: session.phase,
    day: session.day,
    tickInDay: session.tickInDay,
    config,
    brief: session.brief,
    teams,
    leaderboard: buildLeaderboard(),
    log: session.log.slice(-12),
    goal: session.brief.goal,
  };
}

// Team-private state: only their own numbers + the public keyword board.
function teamState(team) {
  return {
    phase: session.phase,
    day: session.day,
    tickInDay: session.tickInDay,
    config,
    brief: session.brief,
    keywords: KEYWORDS.map(publicKeyword),
    you: {
      id: team.id,
      name: team.name,
      submitted: team.submitted,
      bids: team.bids,
      metrics: deriveMetrics(team),
      byKeyword: team.byKeyword,
    },
    goal: session.brief.goal,
    rank: leaderboardRankOf(team.id),
    teamsCount: session.teams.size,
  };
}

// Leaderboard: lowest CPA wins, but only teams with "meaningful volume"
// (>= 20% of the goal in conversions) qualify. Others sink to the bottom.
function buildLeaderboard() {
  const minConv = Math.ceil(session.brief.goal * 0.2);
  const rows = [...session.teams.values()].map((t) => {
    const m = deriveMetrics(t);
    return {
      id: t.id, name: t.name,
      cpa: m.cpa, conversions: m.conversions,
      spend: m.spend, qualifies: m.conversions >= minConv,
      bankrupt: m.bankrupt,
    };
  });
  rows.sort((a, b) => {
    if (a.qualifies !== b.qualifies) return a.qualifies ? -1 : 1;
    if (a.qualifies && b.qualifies) {
      if (a.cpa === null) return 1;
      if (b.cpa === null) return -1;
      return a.cpa - b.cpa; // lowest CPA first
    }
    return b.conversions - a.conversions; // non-qualifiers: most conversions
  });
  return rows.map((r, i) => ({ ...r, rank: i + 1 }));
}

function leaderboardRankOf(teamId) {
  const lb = buildLeaderboard();
  const row = lb.find((r) => r.id === teamId);
  return row ? row.rank : null;
}

function pushState() {
  // Host + stage get the full view; each team gets only its own.
  for (const c of clients) {
    if (c.role === "host" || c.role === "stage") {
      send(c.ws, "state", publicState());
    } else if (c.role === "team" && c.teamId) {
      const team = session.teams.get(c.teamId);
      if (team) send(c.ws, "team-state", teamState(team));
    }
  }
}

// ---------------------------------------------------------------------------
// CAMPAIGN LOOP
// ---------------------------------------------------------------------------
function startCampaign() {
  if (session.teams.size === 0) return;
  session.phase = "running";
  session.day = 1;
  session.tickInDay = 0;
  scheduleTick();
  pushState();
}

function scheduleTick() {
  clearTimeout(tickTimer);
  if (session.phase !== "running") return;
  tickTimer = setTimeout(doTick, config.tickSeconds * 1000);
}

function doTick() {
  if (session.phase !== "running") return;
  const teams = [...session.teams.values()];
  const events = runTick(teams);
  session.log.push(...events);
  if (session.log.length > 200) session.log = session.log.slice(-200);
  session.tickInDay += 1;

  if (session.tickInDay >= config.ticksPerDay) {
    // Day complete.
    if (session.day >= config.totalDays) {
      finishCampaign();
      return;
    }
    if (config.autoAdvanceDays) {
      session.day += 1;
      session.tickInDay = 0;
      scheduleTick();
    } else {
      session.phase = "between-days"; // wait for host to advance
      clearTimeout(tickTimer);
    }
  } else {
    scheduleTick();
  }
  pushState();
}

function advanceDay() {
  if (session.phase !== "between-days") return;
  if (session.day >= config.totalDays) return finishCampaign();
  session.day += 1;
  session.tickInDay = 0;
  session.phase = "running";
  scheduleTick();
  pushState();
}

function finishCampaign() {
  session.phase = "finished";
  clearTimeout(tickTimer);
  pushState();
}

function pauseCampaign() {
  if (session.phase !== "running") return;
  session.phase = "paused";
  clearTimeout(tickTimer);
  pushState();
}

function resumeCampaign() {
  if (session.phase !== "paused") return;
  session.phase = "running";
  scheduleTick();
  pushState();
}

function resetCampaign() {
  session.phase = "setup";
  session.day = 0;
  session.tickInDay = 0;
  session.log = [];
  clearTimeout(tickTimer);
  for (const t of session.teams.values()) {
    t.budget = session.brief.budgetPerTeam;
    t.impressions = 0; t.clicks = 0; t.spend = 0; t.conversions = 0;
    t.byKeyword = {};
    t.bankrupt = false;
    // keep bids + ad copy so teams don't have to re-enter
    for (const b of Object.values(t.bids)) b.qualityScore =
      computeQualityScore(b.keywordId, b.headline, b.description);
  }
  pushState();
}

// ---------------------------------------------------------------------------
// MESSAGE HANDLING
// ---------------------------------------------------------------------------
function handleMessage(client, raw) {
  let msg;
  try { msg = JSON.parse(raw); } catch { return; }
  const { type, payload } = msg;

  switch (type) {
    case "join": {
      client.role = payload.role; // team | host | stage
      if (client.role === "team") {
        const id = payload.teamId || `t_${Math.random().toString(36).slice(2, 8)}`;
        let team = session.teams.get(id);
        if (!team) {
          team = newTeam(id, payload.teamName || "Unnamed Team");
          session.teams.set(id, team);
        } else if (payload.teamName) {
          team.name = payload.teamName;
        }
        client.teamId = id;
        send(client.ws, "joined", { teamId: id, role: "team" });
        send(client.ws, "team-state", teamState(team));
      } else {
        send(client.ws, "joined", { role: client.role });
        send(client.ws, "state", publicState());
      }
      pushState();
      break;
    }

    case "submit-bids": {
      if (client.role !== "team" || !client.teamId) return;
      if (session.phase === "finished") return;
      const team = session.teams.get(client.teamId);
      if (!team) return;
      const next = {};
      for (const b of payload.bids || []) {
        const maxCpc = Number(b.maxCpc) || 0;
        if (maxCpc <= 0) continue;
        const headline = String(b.headline || "").slice(0, 30);
        const description = String(b.description || "").slice(0, 90);
        next[b.keywordId] = {
          keywordId: b.keywordId,
          maxCpc,
          headline,
          description,
          qualityScore: computeQualityScore(b.keywordId, headline, description),
        };
      }
      team.bids = next;
      team.submitted = true;
      send(client.ws, "team-state", teamState(team));
      pushState();
      break;
    }

    // Host controls
    case "host-start":     if (client.role === "host") startCampaign();   break;
    case "host-pause":     if (client.role === "host") pauseCampaign();   break;
    case "host-resume":    if (client.role === "host") resumeCampaign();  break;
    case "host-advance":   if (client.role === "host") advanceDay();      break;
    case "host-reset":     if (client.role === "host") resetCampaign();   break;
    case "host-config": {
      if (client.role !== "host") return;
      if (session.phase !== "setup") return;
      const p = payload || {};
      if (p.ticksPerDay)  config.ticksPerDay = Math.max(1, p.ticksPerDay);
      if (p.tickSeconds)  config.tickSeconds = Math.max(2, p.tickSeconds);
      if (p.totalDays)    config.totalDays = Math.max(1, p.totalDays);
      if (typeof p.autoAdvanceDays === "boolean") config.autoAdvanceDays = p.autoAdvanceDays;
      pushState();
      break;
    }
    case "host-brief": {
      if (client.role !== "host") return;
      if (session.phase !== "setup") return;
      const p = payload || {};
      if (p.summary) session.brief.summary = String(p.summary);
      if (p.goal)    session.brief.goal = Math.max(1, Number(p.goal));
      if (p.budgetPerTeam) {
        session.brief.budgetPerTeam = Math.max(1, Number(p.budgetPerTeam));
        for (const t of session.teams.values()) t.budget = session.brief.budgetPerTeam;
      }
      pushState();
      break;
    }
    case "host-remove-team": {
      if (client.role !== "host") return;
      if (payload?.teamId) session.teams.delete(payload.teamId);
      pushState();
      break;
    }
  }
}

// ---------------------------------------------------------------------------
// BOOT
// ---------------------------------------------------------------------------
const server = http.createServer((req, res) => {
  if (req.url === "/health") { res.writeHead(200); res.end("ok"); return; }
  res.writeHead(200, { "Content-Type": "text/plain" });
  res.end("The Auction Floor — WebSocket server. Connect a client.");
});

const wss = new WebSocketServer({ server });
wss.on("connection", (ws) => {
  const client = { ws, role: null, teamId: null };
  clients.add(client);
  ws.on("message", (raw) => handleMessage(client, raw.toString()));
  ws.on("close", () => clients.delete(client));
  ws.on("error", () => clients.delete(client));
  send(ws, "hello", { ok: true });
});

server.listen(PORT, () => {
  console.log(`\n  THE AUCTION FLOOR — server live on :${PORT}`);
  console.log(`  WebSocket ready. Open the client and pick a role.\n`);
});
