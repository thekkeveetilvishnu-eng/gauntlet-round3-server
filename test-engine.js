// Quick sanity test for the auction engine — no network needed.
const { computeQualityScore, runTick, deriveMetrics } = require("./auction");
const { CLIENT_BRIEF } = require("./data");

function team(id, name) {
  return {
    id, name, budget: CLIENT_BRIEF.budgetPerTeam, bids: {},
    impressions: 0, clicks: 0, spend: 0, conversions: 0,
    byKeyword: {}, bankrupt: false,
  };
}

// Quality score checks
const qsGood = computeQualityScore("k02", "Best Whey Protein", "Shop best whey protein online, buy now and save");
const qsBad  = computeQualityScore("k02", "Click here!!!", "");
console.log("QS good copy (expect high):", qsGood);
console.log("QS bad  copy (expect low ):", qsBad);
console.assert(qsGood > qsBad, "good copy should beat bad copy");

// Three teams:
//  Alpha  — disciplined: good copy, moderate bids, focused on high-intent kws
//  Bravo  — reckless: very high bids, lazy copy, bids on everything
//  Gamma  — broad: decent copy, moderate bids across many keywords
const A = team("A", "Alpha");
const B = team("B", "Bravo");
const G = team("G", "Gamma");

function setBid(t, kid, maxCpc, headline, description) {
  t.bids[kid] = { keywordId: kid, maxCpc, headline, description,
    qualityScore: computeQualityScore(kid, headline, description) };
}

// Alpha: high-intent keywords, strong copy, sensible bids
setBid(A, "k08", 30, "Isolate Protein", "Buy isolate protein, fast recovery, order now");
setBid(A, "k12", 28, "Protein Supplement Gym", "Protein supplement for gym, shop today");
setBid(A, "k14", 30, "Buy Whey Protein Online", "Buy whey protein online, free shipping");
setBid(A, "k04", 26, "Muscle Gain Supplement", "Muscle gain supplement, get results, order now");
setBid(A, "k07", 18, "Post Workout Recovery", "Post workout recovery fuel, try it today");

// Bravo: bids huge on everything with junk copy
["k01","k02","k03","k04","k05","k09","k10","k11","k15"].forEach((kid) =>
  setBid(B, kid, 60, "buy", "x"));

// Gamma: broad spread, decent copy, moderate bids
["k01","k02","k04","k05","k06","k08","k10","k12"].forEach((kid) =>
  setBid(G, kid, 27, "Protein Powder Deal", "Shop protein powder, buy online now"));

const teams = [A, B, G];
for (let day = 1; day <= 7; day++) {
  for (let tick = 0; tick < 5; tick++) runTick(teams);
}

console.log("\n--- After 7 days x 5 ticks ---");
for (const t of teams) {
  const m = deriveMetrics(t);
  console.log(`${t.name.padEnd(6)} conv=${String(m.conversions).padStart(4)}  spend=₹${String(m.spend).padStart(9)}  CPA=${m.cpa===null?" n/a":("₹"+m.cpa).padStart(7)}  CTR=${m.ctr}%  budgetLeft=₹${m.budgetLeft}  bankrupt=${m.bankrupt}`);
}
console.log("\nExpectation: smart bidder (Alpha) should have a competitive/lower CPA");
console.log("and the high-bid-lazy-copy team (Bravo) should burn budget faster.\n");
