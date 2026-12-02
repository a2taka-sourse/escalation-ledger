// As-of rivalry history from ICB v16 (the "past performance" features of v3, borrowed from horse-racing form lines).
// Uses only crises with a strictly earlier trigger year than the assessment year.
import { readFileSync } from "node:fs";

const H = JSON.parse(readFileSync(new URL("./model/icb_history.json", import.meta.url), "utf8")).rows; // [year, actorCode, triggerCode, viol]
const NAMES = JSON.parse(readFileSync(new URL("./model/cow_names.json", import.meta.url), "utf8"));    // code -> {abb, name}

const norm = s => String(s || "").toLowerCase().normalize("NFKD").replace(/[^a-z ]/g, " ").replace(/\s+/g, " ").trim();
const ALIASES = { "united states": "2", "usa": "2", "us": "2", "america": "2", "uk": "200", "britain": "200", "great britain": "200",
  "south korea": "732", "republic of korea": "732", "north korea": "731", "dprk": "731", "iran": "630", "syria": "652", "russia": "365",
  "soviet union": "365", "ussr": "365", "vietnam": "816", "dr congo": "490", "drc": "490", "congo kinshasa": "490", "congo brazzaville": "484",
  "ivory coast": "437", "cote d ivoire": "437", "czechia": "316", "burma": "775", "east timor": "860", "timor leste": "860", "taiwan": "713", "prc": "710", "serbia": "345", "north macedonia": "343", "eswatini": "572" };
const BY_NAME = new Map();
for (const [code, v] of Object.entries(NAMES)) { BY_NAME.set(norm(v.name), code); BY_NAME.set(norm(v.abb), code); }
for (const [a, code] of Object.entries(ALIASES)) BY_NAME.set(a, code);

/** state name (or COW abbreviation) -> COW code, or null */
export function cowCode(name) { return BY_NAME.get(norm(name)) ?? null; }

/** the four v3 rivalry features; null when a state cannot be matched */
export function rivalryFeatures(defenderName, attackerName, year = new Date().getUTCFullYear()) {
  return rivalryByCodes(cowCode(defenderName), cowCode(attackerName), year);
}

const DYAD_CAVEATS = {
  "530-531": "Ethiopia–Eritrea fought each other in 1998–2000, then fought on the same side in the 2020–22 Tigray war; how datasets code 2020–22 swings the base rate.",
  "365-369": "Russia–Ukraine is a post-1991 dyad only; the full-scale war from 2022 falls after ICB v16's 2021 cutoff.",
  "630-666": "Iran–Israel were pre-1979 allies; post-1979 rivalry was largely proxy-mediated until direct exchanges in 2024 (after ICB v16's 2021 cutoff).",
  "710-713": "China–Taiwan: Taiwan Strait crises are coded interstate in ICB, whereas gray-zone and airspace incursions fall below the crisis threshold.",
  "750-770": "India–Pakistan mixes full-scale wars with recurring sub-conventional/LoC crises; crisis-vs-war thresholds affect the ratio.",
  "350-640": "Greece–Turkey have both been NATO allies since 1952; alliance constraints differ from standard rival dyads.",
  "371-373": "Armenia–Azerbaijan is a post-1991 dyad; the 2020 war and 2023 Nagorno-Karabakh offensive sit at or after ICB v16's 2021 cutoff.",
  "731-732": "North Korea–South Korea remain under the 1953 armistice (no peace treaty); ICB counts discrete post-1953 crises separately.",
  "345-347": "Serbia–Kosovo: Kosovo's 2008 independence means pre-2008 clashes are coded under Yugoslavia/internal conflict.",
};

export function rivalryByCodes(D, A, year) {
  if (!D || !A) return { matched: false, D, A, x: null };
  const pair = H.filter(h => h[0] < year && ((h[1] === D && h[2] === A) || (h[1] === A && h[2] === D)));
  const dpast = H.filter(h => h[0] < year && h[1] === D);
  const war = rows => rows.filter(h => h[3] === 4).length;
  const key = [Number(D), Number(A)].sort((a, b) => a - b).join("-");
  const caveats = [];
  if (DYAD_CAVEATS[key]) caveats.push(DYAD_CAVEATS[key]);
  if (year > 2021 && !caveats.some(c => c.includes("2021"))) {
    caveats.push("ICB v16 ends in 2021; crises or wars after 2021 are not in this count.");
  }
  return {
    matched: true, D, A,
    summary: { pair_crises: pair.length, pair_wars: war(pair), defender_crises: dpast.length, defender_wars: war(dpast), data_until: 2021, caveats },
    x: { pair_crises_log: Math.log1p(pair.length), pair_war_share: war(pair) / (pair.length + 1),
         def_crises_log: Math.log1p(dpast.length), def_war_share: war(dpast) / (dpast.length + 2) },
  };
}
