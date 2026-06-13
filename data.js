// THE GAUNTLET — Round 3: The Auction Floor
// Keyword marketplace, client brief, and HIDDEN seeds.
// Conversion rates and CTR baselines are never sent to teams.

const CLIENT_BRIEF = {
  brand: "VANTA Protein",
  category: "D2C protein supplement",
  audience: "Gym-goers, 20–30, metros",
  goal: 500, // target purchases (conversions)
  budgetPerTeam: 500000, // ₹5,00,000
  summary:
    "D2C protein supplement brand targeting gym-goers 20–30 in metros. " +
    "Goal: 500 purchases in the campaign. ₹5,00,000 budget per team.",
};

// 15 keywords. Public fields: id, term, volume (monthly searches).
// Hidden fields (engine only): cvr (true conversion rate), baseCtr,
// floorCpc (auction floor), and `tokens` used for relevance scoring.
const KEYWORDS = [
  { id: "k01", term: "protein powder india",          volume: 90000, floorCpc: 28, baseCtr: 0.035, cvr: 0.021, tokens: ["protein","powder","india"] },
  { id: "k02", term: "best whey protein",             volume: 60500, floorCpc: 34, baseCtr: 0.041, cvr: 0.028, tokens: ["best","whey","protein"] },
  { id: "k03", term: "whey protein price",            volume: 49500, floorCpc: 22, baseCtr: 0.052, cvr: 0.012, tokens: ["whey","protein","price"] },
  { id: "k04", term: "muscle gain supplement",        volume: 33100, floorCpc: 31, baseCtr: 0.033, cvr: 0.034, tokens: ["muscle","gain","supplement"] },
  { id: "k05", term: "gym supplements online",        volume: 27100, floorCpc: 26, baseCtr: 0.038, cvr: 0.026, tokens: ["gym","supplements","online"] },
  { id: "k06", term: "vegan protein powder",          volume: 18100, floorCpc: 24, baseCtr: 0.044, cvr: 0.031, tokens: ["vegan","protein","powder"] },
  { id: "k07", term: "post workout recovery",         volume: 14800, floorCpc: 19, baseCtr: 0.029, cvr: 0.038, tokens: ["post","workout","recovery"] },
  { id: "k08", term: "isolate protein",              volume: 12100, floorCpc: 36, baseCtr: 0.036, cvr: 0.041, tokens: ["isolate","protein"] },
  { id: "k09", term: "cheap protein powder",          volume: 22200, floorCpc: 18, baseCtr: 0.061, cvr: 0.007, tokens: ["cheap","protein","powder"] },
  { id: "k10", term: "protein for weight loss",       volume: 40500, floorCpc: 20, baseCtr: 0.047, cvr: 0.011, tokens: ["protein","weight","loss"] },
  { id: "k11", term: "mass gainer",                   volume: 33100, floorCpc: 23, baseCtr: 0.034, cvr: 0.018, tokens: ["mass","gainer"] },
  { id: "k12", term: "protein supplement for gym",    volume: 8100,  floorCpc: 30, baseCtr: 0.031, cvr: 0.045, tokens: ["protein","supplement","gym"] },
  { id: "k13", term: "bcaa supplement",               volume: 9900,  floorCpc: 21, baseCtr: 0.027, cvr: 0.029, tokens: ["bcaa","supplement"] },
  { id: "k14", term: "buy whey protein online",       volume: 6600,  floorCpc: 33, baseCtr: 0.039, cvr: 0.052, tokens: ["buy","whey","protein","online"] },
  { id: "k15", term: "protein shake",                 volume: 60500, floorCpc: 17, baseCtr: 0.058, cvr: 0.009, tokens: ["protein","shake"] },
];

// Public view of a keyword — strips all hidden fields.
function publicKeyword(k) {
  return { id: k.id, term: k.term, volume: k.volume };
}

module.exports = { CLIENT_BRIEF, KEYWORDS, publicKeyword };
