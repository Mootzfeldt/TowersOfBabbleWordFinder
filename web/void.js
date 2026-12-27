"use strict";
// Void levels: the relics you are offered and your starting letters depend only on the level's word.
// Ports of Relics.BuildDecks / DealNext / GrantIndecisiveBonus, GameController.DealStartingHand, and Letters.DrawBalanced.

const VOID_TIER = 7, VOID_RULE = "Deterministic relics and starting letters";
const START_TILES = 10, RELIC_LIMIT = 15; // GameController.startingTiles in the game's scene, GameController.RelicLimit
const isVoid = (info) => !!info && info.tier === VOID_TIER;

/** .NET's System.Random with a seed. */
class NetRandom {
  constructor(seed) {
    const M = 2147483647, a = this.a = new Int32Array(56);
    let mj = 161803398 - Math.abs(seed), mk = 1;
    a[55] = mj;
    for (let i = 1; i < 55; i++) {
      const ii = (21 * i) % 55;
      a[ii] = mk;
      mk = mj - mk;
      if (mk < 0) mk += M;
      mj = a[ii];
    }
    for (let k = 1; k < 5; k++) for (let i = 1; i < 56; i++) { a[i] -= a[1 + ((i + 30) % 55)]; if (a[i] < 0) a[i] += M; }
    this.n = 0;
    this.p = 21;
  }
  double() {
    const M = 2147483647, a = this.a;
    if (++this.n >= 56) this.n = 1;
    if (++this.p >= 56) this.p = 1;
    let r = a[this.n] - a[this.p];
    if (r === M) r--;
    if (r < 0) r += M;
    a[this.n] = r;
    return r * (1 / M);
  }
  next(max) { return Math.trunc(this.double() * max); }
}

/** LevelContext.StableSeed: 32-bit FNV-1a of the word. */
function levelSeed(word) {
  let h = -2128831035;
  for (const ch of word.toUpperCase()) if (ch >= "A" && ch <= "Z") h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h;
}
const levelRandom = (word, salt) => new NetRandom((levelSeed(word) ^ salt) & 0x7fffffff);

// ---------------------------------------------------------------------------
// Starting letters
// ---------------------------------------------------------------------------
const TILE_FREQ = { A: 9, B: 2, C: 2, D: 4, E: 12, F: 2, G: 3, H: 2, I: 9, J: 1, K: 1, L: 4, M: 2, N: 6, O: 8, P: 2, Q: 1, R: 6, S: 4, T: 6, U: 4, V: 2, W: 2, X: 1, Y: 2, Z: 1 };
const TILE_VOWELS = "AEIOU", TILE_CONSONANTS = "BCDFGHJKLMNPQRSTVWXYZ";
function pickTile(pool, rng) {
  let roll = rng.next([...pool].reduce((s, c) => s + TILE_FREQ[c], 0));
  for (const c of pool) if ((roll -= TILE_FREQ[c]) < 0) return c;
  return pool[0];
}
function drawBalanced(rng, held) {
  const share = held.length ? held.filter((c) => TILE_VOWELS.includes(c)).length / held.length : 0.4;
  const chance = Math.min(0.7, Math.max(0.3, 0.4 + 0.35 * (0.4 - share)));
  return pickTile(rng.double() < chance ? TILE_VOWELS : TILE_CONSONANTS, rng);
}
/** The letters a Void level starts you with. `bonus` is the extra rack slots from CLEVER and BRILLIANT. */
function startingLetters(info, bonus = rackBonus()) {
  const has = (re) => info.descs.some((d) => re.test(d)), rng = levelRandom(info.word, 1212239428);
  const noCommon = has(/^You never receive L, N, S, T/), unique = has(/^Your rack never holds two/);
  const drawn = info.descs.map((d) => /^(\d+)% of drawn tiles become '(\w)'/.exec(d)).find(Boolean);
  const chance = drawn ? info.curse ?? +drawn[1] / 100 : 0; // the text is rounded, the level data has the exact chance
  const vowel = has(/^Each wave only one vowel/) ? TILE_VOWELS[rng.next(5)] : "";
  const count = START_TILES + bonus - (has(/^Your starting rack is 2 slots smaller/) ? 2 : 0), held = [];
  const oneVowel = (c) => (!vowel || c === vowel || !TILE_VOWELS.includes(c) ? c : rng.double() < 0.699999988079071 ? vowel : pickTile(TILE_CONSONANTS, rng));
  const bad = (c) => (noCommon && "LNSTR".includes(c)) || (unique && held.includes(c));
  while (held.length < count) {
    let c = drawBalanced(rng, held);
    if (chance && rng.double() < chance) c = drawn[2].toUpperCase();
    c = oneVowel(c);
    for (let t = 0; t < 60 && bad(c); t++) c = oneVowel(drawBalanced(rng, held));
    if (unique && held.includes(c)) {
      const left = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"].filter((x) => !bad(x));
      if (left.length) c = left[rng.next(left.length)];
    }
    held.push(c);
  }
  return held.join("");
}
/** Extra rack slots from the permanent talents that are on. */
function rackBonus() {
  const { talentsOn, talents } = state.run;
  return talentsOn ? 2 * TALENT_ROWS.filter((row, i) => row[talents[i]] && row[talents[i]][1] === "+2 rack slots").length : 0;
}

// ---------------------------------------------------------------------------
// Relic offers
// ---------------------------------------------------------------------------
function shuffledRelics(word, salt) {
  const rng = levelRandom(word, salt), list = RELICS.map((r) => r[0]);
  for (let i = list.length - 1; i > 0; i--) { const j = rng.next(i + 1); [list[i], list[j]] = [list[j], list[i]]; }
  return list;
}
const INDECISIVE_SKIPS = ["scorched", "minted", "focused", "overflow", "superstar"];
/**
 * Every relic offer of a Void level, in order, whether it comes from a wave or is bought:
 * { ids, took, bonus, canReroll, rerolled }. `relics` are the ones you have, oldest first: an offer you haven't
 * taken from yet counts as one relic you will have, since COLLECTOR depends on how many you own.
 */
function relicOffers(info, relics = [], rerolls = []) {
  const deck = shuffledRelics(info.word, 1145389899), one = info.descs.some((d) => /^Relic drafts offer only 1 choice/.test(d));
  const owned = new Set(), offers = [];
  let pos = 0, count = 0;
  const offerable = (id) => !owned.has(id) && !(one && id === "scorched") && (id !== "collector" || count < 4);
  const deal = () => {
    const ids = [];
    while (ids.length < (one ? 1 : 3) && pos < deck.length) { const id = deck[pos++]; if (offerable(id)) ids.push(id); }
    return ids;
  };
  while (count < RELIC_LIMIT) {
    const canReroll = owned.has("indecisive"), rerolled = canReroll && rerolls.includes(offers.length);
    let ids = deal();
    if (rerolled) ids = deal();
    if (!ids.length) break;
    // The one you got first: INDECISIVE can later give you another relic from an offer you already took from.
    const took = relics.find((id) => ids.includes(id)) || "";
    count++;
    if (took) owned.add(took);
    let bonus = "";
    if (ids.includes("indecisive")) {
      // What INDECISIVE gives on top, if you take it from this offer.
      const had = owned.has("indecisive");
      owned.add("indecisive");
      bonus = shuffledRelics(info.word, 1229866053).find((id) => offerable(id) && !ids.includes(id) && !INDECISIVE_SKIPS.includes(id)) || "";
      if (!had) owned.delete("indecisive");
      if (took === "indecisive" && bonus) { owned.add(bonus); count++; }
    }
    offers.push({ ids, took, bonus, canReroll, rerolled });
  }
  return offers;
}
