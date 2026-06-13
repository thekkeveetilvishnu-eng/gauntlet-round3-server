// THE GAUNTLET — Round 3: The Auction Floor
// Auction engine. Pure functions — no I/O, no sockets. Easy to test.

const { KEYWORDS } = require("./data");
const KW = Object.fromEntries(KEYWORDS.map((k) => [k.id, k]));

// ---------------------------------------------------------------------------
// QUALITY SCORE (1–10)
// Mirrors Google Ads logic: relevance + expected CTR + clarity.
// Computed from the team's ad copy relative to the keyword.
// ---------------------------------------------------------------------------
function computeQualityScore(keywordId, headline, description) {
  const k = KW[keywordId];
  if (!k) return 1;
  const h = (headline || "").toLowerCase();
  const d = (description || "").toLowerCase();
  const copy = `${h} ${d}`;

  // 1) Relevance — how many keyword tokens appear in the copy (0..1)
  const hits = k.tokens.filter((t) => copy.includes(t)).length;
  const relevance = hits / k.tokens.length;

  // 2) Headline clarity — rewards a focused headline (~12–30 chars),
  //    penalises empty or rambling headlines. Bonus if keyword is in headline.
  const hLen = h.trim().length;
  let clarity;
  if (hLen === 0) clarity = 0;
  else if (hLen < 8) clarity = 0.4;
  else if (hLen <= 30) clarity = 1;
  else clarity = 0.6;
  const headlineHasKw = k.tokens.some((t) => h.includes(t));
  if (headlineHasKw) clarity = Math.min(1, clarity + 0.15);

  // 3) Description quality — rewards a substantive, on-topic description
  //    and a call-to-action verb.
  const dLen = d.trim().length;
  let descQuality;
  if (dLen === 0) descQuality = 0;
  else if (dLen < 20) descQuality = 0.4;
  else if (dLen <= 90) descQuality = 1;
  else descQuality = 0.7;
  const ctaWords = ["buy","shop","order","get","try","save","free","now","today","off"];
  const hasCta = ctaWords.some((w) => copy.includes(w));
  if (hasCta) descQuality = Math.min(1, descQuality + 0.15);

  // Weighted blend → 1..10
  const blended = 0.45 * relevance + 0.3 * clarity + 0.25 * descQuality;
  const score = 1 + Math.round(blended * 9);
  return Math.max(1, Math.min(10, score));
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function jitter(center, spread) {
  // returns center * (1 ± spread)
  return center * (1 + (Math.random() * 2 - 1) * spread);
}

// Impressions available for a keyword in a single tick (1 sim hour).
// The campaign "captures" a slice of the keyword's monthly volume each tick.
// CAPTURE is tuned so a disciplined team bidding across ~8–12 keywords can
// approach the 500-purchase goal over 7 days while a high-bid / low-quality
// team burns its budget early.
const CAPTURE = Number(process.env.CAPTURE) || 0.2;
function keywordTickImpressions(keyword) {
  return Math.max(1, Math.round(jitter(keyword.volume * CAPTURE, 0.25)));
}

// Expected CTR for a bidder = keyword base CTR scaled by quality score.
// QS 10 ≈ 1.5x base, QS 1 ≈ 0.4x base.
function expectedCtr(keyword, qs) {
  const factor = 0.4 + (qs - 1) * (1.1 / 9); // 0.4 .. 1.5
  return Math.max(0.005, jitter(keyword.baseCtr * factor, 0.15));
}

// ---------------------------------------------------------------------------
// RUN ONE AUCTION TICK across all teams, all keywords.
// `teams` is an array of mutable team objects (see server state shape).
// Mutates each team's running totals and returns a compact event log.
// ---------------------------------------------------------------------------
function runTick(teams) {
  const log = [];

  for (const keyword of KEYWORDS) {
    // Gather eligible bidders: bid on this keyword, budget remaining,
    // not bankrupt.
    const bidders = [];
    for (const team of teams) {
      const entry = team.bids[keyword.id];
      if (!entry || !entry.maxCpc || entry.maxCpc <= 0) continue;
      if (team.spend >= team.budget) {
        team.bankrupt = true;
        continue;
      }
      const qs = entry.qualityScore || 1;
      // Ad Rank = max CPC × Quality Score
      const adRank = entry.maxCpc * qs;
      bidders.push({ team, entry, qs, adRank });
    }
    if (bidders.length === 0) continue;

    // Sort by Ad Rank descending (highest wins the most share).
    bidders.sort((a, b) => b.adRank - a.adRank);

    const totalImpr = keywordTickImpressions(keyword);
    const totalRank = bidders.reduce((s, b) => s + b.adRank, 0);

    for (let i = 0; i < bidders.length; i++) {
      const b = bidders[i];
      const below = bidders[i + 1]; // next-lower ad rank (second price)

      // Actual CPC = (AdRank of bidder below / own QS) + 0.01,
      // capped at own max CPC and the keyword floor.
      let actualCpc;
      if (below) {
        actualCpc = below.adRank / b.qs + 0.01;
      } else {
        actualCpc = Math.max(keyword.floorCpc, b.entry.maxCpc * 0.7);
      }
      actualCpc = Math.min(actualCpc, b.entry.maxCpc);
      actualCpc = Math.max(actualCpc, keyword.floorCpc * 0.5);

      // Impression share proportional to ad rank.
      const share = b.adRank / totalRank;
      let impressions = Math.round(totalImpr * share);
      if (impressions <= 0) continue;

      const ctr = expectedCtr(keyword, b.qs);
      let clicks = Math.round(impressions * ctr);

      // Budget guard: never spend past remaining budget.
      const remaining = b.team.budget - b.team.spend;
      let spend = clicks * actualCpc;
      if (spend > remaining) {
        clicks = Math.floor(remaining / actualCpc);
        spend = clicks * actualCpc;
        b.team.bankrupt = true;
      }
      if (clicks <= 0) continue;

      // Conversions = clicks × hidden CVR, lifted slightly by quality.
      const qsLift = 0.85 + (b.qs - 1) * (0.3 / 9); // 0.85 .. 1.15
      const convRate = Math.max(0, jitter(keyword.cvr * qsLift, 0.2));
      const conversions = Math.round(clicks * convRate);

      // Apply to running totals.
      b.team.impressions += impressions;
      b.team.clicks += clicks;
      b.team.spend += spend;
      b.team.conversions += conversions;

      // Per-keyword breakdown for the team's own analytics.
      const kb = (b.team.byKeyword[keyword.id] ||= {
        impressions: 0, clicks: 0, spend: 0, conversions: 0,
      });
      kb.impressions += impressions;
      kb.clicks += clicks;
      kb.spend += spend;
      kb.conversions += conversions;

      log.push({
        team: b.team.name,
        keyword: keyword.term,
        position: i + 1,
        cpc: round2(actualCpc),
        clicks,
        conversions,
        spend: round2(spend),
      });
    }
  }
  return log;
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

// Derived metrics for display (CTR, avg CPC, CPA).
function deriveMetrics(team) {
  const ctr = team.impressions ? team.clicks / team.impressions : 0;
  const avgCpc = team.clicks ? team.spend / team.clicks : 0;
  const cpa = team.conversions ? team.spend / team.conversions : null;
  return {
    impressions: team.impressions,
    clicks: team.clicks,
    spend: round2(team.spend),
    conversions: team.conversions,
    ctr: round2(ctr * 100), // %
    avgCpc: round2(avgCpc),
    cpa: cpa === null ? null : round2(cpa),
    budgetLeft: round2(Math.max(0, team.budget - team.spend)),
    bankrupt: !!team.bankrupt,
  };
}

module.exports = { computeQualityScore, runTick, deriveMetrics };
