/* Level Select, run bonuses (quest rewards, harvest, relics, talents), secret classes, words made on
 * the level with their semantic matches, and the show/hide settings.
 * Loaded before app.js; everything here runs after app.js has defined its helpers. */
"use strict";

// ---------------------------------------------------------------------------
// Saved state for the current level ("run")
// ---------------------------------------------------------------------------
const RUN_KEY = "tob-word-finder:run";
const HIDE_KEY = "tob-word-finder:hidden";
const MAX_HARVEST = 6; // GameController.HarvestUpgCosts

const emptyRun = () => ({
  level: null, levelFilter: true, starterOnly: false, claimed: 0, cursor: 2, made: [], meta: [], semOnly: false,
  harvest: 0, relics: [], rerolls: [], talentsOn: false, talents: TALENT_ROWS.map(() => -1), communal: {},
});

function readStore(key) { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } }

function loadRun() {
  const raw = readStore(RUN_KEY), run = emptyRun();
  if (!raw || typeof raw !== "object") return run;
  const int = (v, lo, hi) => Math.min(hi, Math.max(lo, Math.trunc(Number(v)) || 0));
  if (raw.level && typeof raw.level.word === "string" && ["descs", "majors", "minors"].every((k) => Array.isArray(raw.level[k]))) run.level = raw.level;
  run.levelFilter = raw.levelFilter !== false;
  run.starterOnly = !!raw.starterOnly;
  run.semOnly = !!raw.semOnly;
  run.claimed = int(raw.claimed, 0, 999);
  run.cursor = int(raw.cursor ?? 2, 0, 9999);
  run.made = readMade(raw);
  run.meta = readMeta(raw.meta, run.made);
  run.harvest = int(raw.harvest, 0, MAX_HARVEST);
  const known = new Set(RELICS.map((r) => r[0]));
  if (Array.isArray(raw.relics)) run.relics = [...new Set(raw.relics)].filter((r) => known.has(r));
  if (Array.isArray(raw.rerolls)) run.rerolls = raw.rerolls.filter((n) => Number.isInteger(n) && n >= 0);
  run.talentsOn = !!raw.talentsOn;
  if (Array.isArray(raw.talents)) run.talents = TALENT_ROWS.map((row, i) => (row[raw.talents[i]] ? raw.talents[i] : -1));
  // Older saves kept two of them apart, and only counted them with permanent talents on.
  const com = raw.communal && typeof raw.communal === "object" ? raw.communal : raw.talentsOn ? { build_limit: raw.expansive, minor_quests: raw.diligent } : {};
  for (const [id] of COMMUNAL_TALENTS) { const lv = int(com[id], 0, 5); if (lv && Object.keys(run.communal).length < MAX_COMMUNAL) run.communal[id] = lv; }
  return run;
}
/** What a communal talent adds at the level you picked, or 0. */
const communalValue = (id) => { const lv = state.run.communal[id]; return lv ? COMMUNAL_TALENTS.find((t) => t[0] === id)[3][lv - 1] : 0; };
function saveRun() { try { localStorage.setItem(RUN_KEY, JSON.stringify({ ...state.run, words: madeWords() })); } catch { /* ignore */ } }

// ---------------------------------------------------------------------------
// Show / hide
// ---------------------------------------------------------------------------
const INFO_TOGGLES = [
  ["classes", "Secret classes"], ["semantic", "Semantic bonuses"], ["mystery", "Mystery word answers"],
  ["preview", "Stats under each word"], ["value", "Word value"],
  ["letters", "Letter upgrade breakdown"], ["curse_effects", "Possible curse effects"],
  ["curse", "Cursed words"], ["meta_words", "Meta words"],
];
const LEVEL_TOGGLES = [
  ["quest_order", "Upcoming quests (Level Select, NEXT QUESTS, and other possible majors)"], ["void_loadout", "Void level starting letters and relic offers"],
];
// These lists stay usable: hidden entries are blurred until clicked.
const LIST_TOGGLES = [["talents", "Talents (permanent and communal)"], ["relics", "Relics"], ["quest_table", "Quest table (the ? by the quests)"]];
const SPOILER_KEYS = new Set([...INFO_TOGGLES, ...LEVEL_TOGGLES, ...LIST_TOGGLES].map(([k]) => k));
// Blurred entries clicked open this visit, as "group:key".
const revealed = new Set();
/** Whether an entry of a blurred list stays blurred; `known` entries (picked or owned) never are. */
const spoiled = (group, key, known = false) => isHidden(group) && !known && !revealed.has(`${group}:${key}`);
const spoilAttrs = (group, key) => ` data-spoil="${group}:${key}" title="Spoiler: click to show"`;
function loadHidden() {
  const raw = readStore(HIDE_KEY);
  // Stats could be hidden one by one before; those are all shown again.
  return new Set(Array.isArray(raw) ? raw.filter((k) => SPOILER_KEYS.has(k)) : []);
}
const isHidden = (key) => state.hidden.has(key);
const HIDE_LABELS = {
  toughness: ["HP"], harvest_amount: ["Harvest Amount", "Harvest", "Harvest Rate"],
  harvest_speed: ["Harvest Speed", "Harvest Interval", "Harvest", "Harvest Rate"],
};
let hiddenLabels = new Set();
function refreshHiddenLabels() {
  hiddenLabels = new Set();
  for (const [k] of STAT_FILTERS) if (isHidden(k)) for (const l of HIDE_LABELS[k] || [prettyName(k)]) hiddenLabels.add(l);
}
const labelHidden = (label) => hiddenLabels.has(label);

function renderShowDialog() {
  const box = ([key, label]) => `<label class="check"><input type="checkbox" data-show="${key}"${isHidden(key) ? "" : " checked"}> ${escapeHtml(label)}</label>`;
  $("show-info").innerHTML = INFO_TOGGLES.map(box).join("");
  $("show-levels").innerHTML = LEVEL_TOGGLES.map(box).join("");
  $("show-lists").innerHTML = LIST_TOGGLES.map(box).join("");
}
function setHidden(keys, hide) {
  for (const k of keys) { if (hide) state.hidden.add(k); else state.hidden.delete(k); }
  try { localStorage.setItem(HIDE_KEY, JSON.stringify([...state.hidden])); } catch { /* ignore */ }
  refreshHiddenLabels();
  // A hidden stat can't stay selected as a filter.
  for (const k of [...state.statFilters]) if (isHidden(k) || (k === "class" && isHidden("classes"))) state.statFilters.delete(k);
  if (isHidden("semantic")) state.run.semOnly = false;
  syncSortKey();
  if (keys.includes("mystery")) {
    for (const q of state.quests) if (q.answer) q.pick = hide ? "" : q.answer;
    saveQuests();
  }
  if (keys.includes("mystery") || keys.includes("quest_order")) renderQuests();
  if (isHidden("quest_order")) { questPeek = false; lv.major = ""; }
  if (isHidden("meta_words")) spell = null;
  if (keys.some((k) => LIST_TOGGLES.some(([g]) => g === k))) for (const r of [...revealed]) if (keys.includes(r.split(":")[0])) revealed.delete(r);
  if ($("dlg-upgrades").open) renderBonusTabs();
  if ($("dlg-quests").open) renderQuestGuide();
  renderBoard();
  if (isHidden("void_loadout")) { relicPeek = false; lv.peek.clear(); }
  renderQuestNext();
  if ($("dlg-level").open) renderLevelResults();
  syncShowButton();
  renderLevelPanel();
  runSearch(false);
}
function syncShowButton() {
  const n = state.hidden.size, badge = $("show-count");
  badge.hidden = !n;
  badge.textContent = n;
  $("btn-show").title = n ? `Spoilers: ${n} hidden` : "Choose what to hide so you can discover it in the game";
}

// ---------------------------------------------------------------------------
// Run bonuses -> unit stats. Same order of operations as the game's Building.Effective* methods,
// for a building with no mods, auras or meta words.
// ---------------------------------------------------------------------------
const AURAS = new Set(["heal_aura", "slow_aura", "burn_aura", "dmg_buff_aura", "firerate_buff_aura", "armor_buff_aura", "harvest_aura"]);
const FLAT_BUFFS = new Set(["damage", "range", "armor", "health", "harvest_amount", "harvest_interval", "attack_speed"]);
// Specials that do nothing on a harvester (they still count where the game counts specials).
const TOWER_ONLY = new Set(["splash", "poison", "chain", "multishot", "pierce", "slow", "stun", "knockback", "armor_shred"]);
const SHOT_SPECIALS = ["pierce", "multishot", "chain", "splash"];

/** Everything that changes stats right now, or null when nothing does. */
function runContext(always = false) {
  const run = state.run, c = {
    flat: {}, specials: new Map(), relics: new Set(run.relics), wood: run.harvest,
    dmg: 0, dmgPct: 0, atkPct: 0, harvPct: 0, auraPct: 0, range: 0, harvest: 0, base: {},
  };
  for (const { key, value } of state.boosts) {
    if (FLAT_BUFFS.has(key)) c.flat[key] = (c.flat[key] || 0) + value;
    else c.specials.set(key, (c.specials.get(key) || 0) + value);
  }
  if (run.talentsOn) run.talents.forEach((pick, row) => {
    const eff = pick >= 0 && TALENT_ROWS[row][pick][2];
    if (eff) for (const [k, v] of Object.entries(eff)) c[k] += v;
  });
  if (run.level) c.base = levelRules().base;
  const live = state.boosts.length || c.wood || run.relics.length || Object.keys(c.base).length
    || c.dmg || c.dmgPct || c.atkPct || c.harvPct || c.auraPct || c.range || c.harvest;
  return live || always ? c : null;
}

const countIn = (word, set) => { let n = 0; for (const ch of word) if (set.includes(ch)) n++; return n; };
const letterPts = (ch) => SCRABBLE_POINTS[ch] || 0;
const noVowels = (w) => !/[aeiou]/.test(w);

/** x: what is on one placed building (see buildingExtras), or nothing for a new one. */
function applyRunBonuses(r, c, x = null, letters = DB.activeUpgrades) {
  if (!r._snapshot) r._snapshot = SNAPSHOT_FIELDS.map((f) => r[f]);
  r.hasRun = true;
  r._preview = null;
  const has = (id) => c.relics.has(id), w = r.word;
  const own = (f) => r._snapshot[SNAPSHOT_FIELDS.indexOf(f)];
  const allUpgraded = has("bling") && [...w].every((ch) => ch in letters);

  if (r.kind === "MOD") {
    const basic = has("basic") && [...w].every((ch) => letterPts(ch) <= 1) ? 2.5 : 1;
    if (basic === 1 && !allUpgraded) return;
    // Letter upgrades on the mod aren't scaled, so scale only its own (snapshot) values.
    const base = own("deltas");
    r.deltas = r.deltas.map(([stat, op, v], i) => {
      if (!base[i]) return [stat, op, v];
      if (op === "mult") return [stat, op, 1 + (v - 1) * basic];
      const k = op === "grant" && allUpgraded ? basic * 2 : basic;
      return [stat, op, v + (k - 1) * base[i][2]];
    });
    return;
  }

  const tower = r.kind === "TOWER", flat = (k) => c.flat[k] || 0;
  const plus = (k) => (x && x.add[k]) || 0, times = (k) => (x && x.mult[k]) || 1, sem = 1 + (x ? x.sem : 0);
  const grow = (k, v) => (v + plus(k)) * times(k) - v; // mods and meta words on a stat that later bonuses aren't multiplied with
  // Specials
  const m = new Map();
  for (const [k, v] of r.specials) m.set(k, (m.get(k) || 0) + v);
  for (const [k, v] of c.specials) m.set(k, (m.get(k) || 0) + v);
  if (x) for (const [k, v] of Object.entries(x.grant)) m.set(k, (m.get(k) || 0) + v);
  const val = (k) => m.get(k) || 0;
  const scale = (f) => { for (const [k, v] of m) m.set(k, v * f); };
  if (c.auraPct) for (const [k, v] of m) if (AURAS.has(k)) m.set(k, v * (1 + c.auraPct));
  if (has("chained") && val("chain") >= 1) m.set("chain", val("chain") + 2);
  if (has("multiball") && val("multishot") >= 2) m.set("multishot", val("multishot") + 2);
  if (has("aloe") && [...w].filter((ch) => !"aeiou".includes(ch)).length <= 2) scale(2);
  if (allUpgraded) scale(2);
  if (tower && has("specialized") && m.size === 1) scale(2);
  if (tower && has("revolution") && SHOT_SPECIALS.every((k) => val(k) <= 0)) for (const k of SHOT_SPECIALS) m.set(k, 1);
  const noSpecials = m.size === 0;
  const honest = SHOT_SPECIALS.every((k) => val(k) < 0.5);
  for (const k of [...m.keys()]) if (tower ? k === "multi_harvest" : TOWER_ONLY.has(k)) m.delete(k);

  // "Your towers have 1 base ..." levels: base = 1 + whatever the word has above the default.
  const base1 = (f, def) => { const v = own(f) ?? def; return 1 + Math.max(0, v - def) - v; };
  const D = tower ? T : H;

  // Health and armor feed each other (PLATED, then CALLOUSED)
  const armorFlat = (r.armor ?? 0) + grow("armor", own("armor") ?? 0) + flat("armor") + (tower && has("armored") ? 10 : 0);
  let hp = (r.health ?? D.health) + flat("health") + (c.base.health ? base1("health", D.health) : 0);
  hp += grow("toughness", (own("health") ?? D.health) + (c.base.health ? base1("health", D.health) : 0));
  if (tower && has("tough")) hp *= 1.5;
  if (has("plated")) hp += Math.max(0, armorFlat) * 20;
  hp = Math.max(1, hp);
  r.health = hp;
  r.armor = armorFlat + (has("calloused") ? hp / 35 : 0);

  const fancy = has("fancy") ? 1 + 0.15 * [...w].filter((ch) => letterPts(ch) > 2).length : 1;
  let pos = r.positiveMask;
  const mark = (key, on) => { pos = on ? pos | BIT[key] : pos & ~BIT[key]; };

  if (tower) {
    let range = (r.range ?? T.range) + flat("range") + c.range + (has("farsighted") ? 5 : 0)
      + (has("sniper") ? Math.min(30, val("armor_shred") / 5) : 0);
    if (c.base.range) range += base1("range", T.range);
    range = (range + plus("range") + plus("harvest_range")) * times("range") * times("harvest_range");
    let spd = (r.attackSpeed ?? T.attackSpeed) + flat("attack_speed") + (has("minted") ? 4 : 0) + (has("slick") ? val("slow") / 40 : 0);
    spd = (spd + plus("attack_speed")) * times("attack_speed");
    spd *= (1 + c.atkPct) * fancy * (has("unburdened") && !(x && x.mods) ? 3 : 1);
    let dmg = (r.damage ?? T.damage) + flat("damage") + c.dmg + (c.base.damage ? base1("damage", T.damage) : 0);
    if (has("sharpened")) dmg += 20;
    if (has("focused")) dmg += 35 * val("splash");
    if (has("longshot") && range > 8) dmg += range * 3;
    if (has("frenzied") && spd >= 8) dmg += spd * 3;
    dmg = (dmg + plus("damage")) * times("damage") * sem;
    dmg *= 1 + c.dmgPct;
    if (has("ending")) dmg *= 1 + 0.5 * countIn(w, "xyz");
    if (has("quirky")) dmg *= 1 + 0.66 * countIn(w, "qk");
    if (has("myrrh") && noVowels(w)) dmg *= 3;
    if (has("bruiser")) dmg *= 1 + (0.1 * hp) / 100;
    if (has("honest") && honest) dmg *= 3;
    if (has("ancient")) dmg *= 1 + 0.1 * c.relics.size;
    if (has("vanilla") && noSpecials) dmg *= 3.5;
    const aps = attacksPerSecondFrom(spd);
    Object.assign(r, { range, attackSpeed: spd, damage: dmg, attacksPerSecond: aps, dps: dmg * aps * (1.1 + 0.007 * val("crit")) });
    mark("damage", dmg > TOWER_DMG_POS);
    mark("range", range > TOWER_RNG_POS);
    mark("attack_speed", spd > TOWER_SPD_POS);
    mark("toughness", hp > TOWER_HP_POS);
    mark("armor", r.armor > TOWER_ARM_POS);
    mark("dps", r.dps > TOWER_DPS_POS);
  } else {
    const range = ((r.harvestRange ?? H.harvestRange) + flat("range") + c.range + (has("sprawling") ? 10 : 0) + (has("farsighted") ? 5 : 0)
      + plus("range") + plus("harvest_range")) * times("range") * times("harvest_range");
    let amt = Math.max(0, (r.harvestAmount ?? H.harvestAmount) + flat("harvest_amount") + c.wood + c.harvest + (has("bountiful") ? 3 : 0) + plus("harvest_amount")) * times("harvest_amount") * sem;
    if (has("myrrh") && noVowels(w)) amt *= 3;
    const int = Math.max(0.3, (r.harvestInterval ?? H.harvestInterval) - flat("harvest_interval") - plus("harvest_reduce"))
      / (1 + (x ? x.harvAdd * 1.2 : 0)) / (x ? x.harvMult : 1)
      / ((1 + c.harvPct) * fancy * (has("harvesting") ? 1.65 : 1));
    Object.assign(r, { harvestRange: range, harvestAmount: amt, harvestInterval: int, harvestSpeed: 1 / int, harvestRate: amt / int });
    mark("range", range > HARV_RNG_POS);
    mark("harvest_amount", amt > HARV_AMT_POS);
    mark("harvest_speed", 1 / int > HARV_SPD_POS);
    mark("toughness", hp > HARV_HP_POS);
    mark("armor", r.armor > 0.01);
  }
  for (const [k, v] of m) if (BIT[k] !== undefined && v > 0.01) pos |= BIT[k];
  r.specials = [...m];
  r.positiveMask = pos;
}

// ---------------------------------------------------------------------------
// Secret classes
// ---------------------------------------------------------------------------
const NO_CLASSES = [];
const CLASS_BY_ID = Object.fromEntries(SECRET_CLASSES.map((c) => [c[0], c]));

function classValue(r, key) {
  switch (key) {
    case "armor": return r.armor ?? 0;
    case "max_hp": return r.health ?? 0;
    case "range": return r.range ?? 0;
    case "attack_speed": return r.attackSpeed ?? 0;
    case "harvest_amount": return r.harvestAmount ?? 0;
    case "harvest_interval": return r.harvestInterval ?? Infinity;
    default: for (const [n, v] of r.specials) if (n === key) return v; return 0;
  }
}

/** Ids of the secret classes this word's building has as soon as it is placed (no mods). */
function classesOf(r, reqScale = 1) {
  if (r.kind === "MOD") return NO_CLASSES;
  let out = NO_CLASSES;
  const side = r.kind === "TOWER" ? "T" : "H";
  for (const [id, , who, reqs] of SECRET_CLASSES) {
    if (who !== "B" && who !== side) continue;
    let ok = true;
    for (const [key, need] of reqs) {
      const v = classValue(r, key);
      if (key === "harvest_interval" ? v > need / reqScale : v < need * reqScale) { ok = false; break; }
    }
    if (ok) { if (out === NO_CLASSES) out = []; out.push(id); }
  }
  return out;
}

/** HEAVY ARMOR adds up to 150% max HP, which can in turn reach another class. */
function classesWithArmor(r, reqScale) {
  const cls = classesOf(r, reqScale);
  if (!cls.includes("heavy_armor")) return cls;
  const hp = r.health;
  r.health = hp * (1 + 1.5 * Math.min(1, Math.max(0, (r.armor ?? 0) / 50)));
  const more = classesOf(r, reqScale);
  r.health = hp;
  return more;
}

/** Second pass after letter upgrades: run bonuses, then classes. Called by DB.applyLetterUpgrades. */
function finishUnit(r, ctx, reqScale) {
  if (ctx) applyRunBonuses(r, ctx);
  const cls = r.classes = r.hasRun || r.hasLetterUpgrade || r.baseClasses.includes("heavy_armor") ? classesWithArmor(r, reqScale) : r.baseClasses;
  if (cls.length) r.positiveMask |= BIT.class; else r.positiveMask &= ~BIT.class;
}

const REQ_NAMES = { max_hp: "Max HP", harvest_interval: "Harvest Interval" };
const classReqScale = () => (state.run.relics.includes("classist") ? 0.6666667 : 1);
function classReqText(id) {
  const s = classReqScale();
  return CLASS_BY_ID[id][3].map(([k, v]) => (k === "harvest_interval" ? `${REQ_NAMES[k]} ${fmtNum(v / s, 2)}s or less` : `${REQ_NAMES[k] || prettyName(k)} ${fmtNum(v * s, 2)}+`)).join(", ");
}
function classFlagsHtml(r) {
  if (isHidden("classes")) return "";
  if (r.kind === "MOD") return findFlagsHtml(r);
  if (!r.classes || !r.classes.length) return "";
  return r.classes.map((id) => {
    const c = CLASS_BY_ID[id], gained = !r.baseClasses.includes(id);
    return `<span class="cflag${gained ? " gained" : ""}" title="${escapeHtml(`Secret class: ${c[1]}${gained ? " (thanks to your upgrades)" : ""}\n${c[4]}\nNeeds ${classReqText(id)}`)}">${gained ? "▲" : "◆"} ${c[1]}</span>`;
  }).join("");
}
function classDetailsHtml(r) {
  if (isHidden("classes") || !r.classes || !r.classes.length) return "";
  return sepHtml("Secret classes") + r.classes.map((id) => {
    const c = CLASS_BY_ID[id], gained = !r.baseClasses.includes(id);
    return `<div class="small"><b class="class-name">${c[1]}</b>${gained ? ` <span class="tiny bold class-gain">▲ from your upgrades</span>` : ""}: ${escapeHtml(c[4])} <span class="muted">(needs ${escapeHtml(classReqText(id))})</span></div>`;
  }).join("");
}
/** Bonuses already included in this word's stats, for its details. */
function bonusNoteHtml(r) {
  if (!r.hasRun || r.kind === "MOD") return "";
  const parts = [], run = state.run;
  if (boostsFor(r).length) parts.push("quest rewards");
  if (run.harvest && r.kind === "HARVESTER") parts.push("harvest upgrades");
  if (run.relics.some((id) => RELICS_IN_STATS.has(id))) parts.push("relics");
  if (run.talentsOn && run.talents.some((p, i) => p >= 0 && TALENT_ROWS[i][p][2])) parts.push("talents");
  if (run.level && Object.keys(levelRules().base).length) parts.push("level restrictions");
  return parts.length ? `<div class="tiny muted">Stats include your ${listText(parts)}.</div>` : "";
}

// ---------------------------------------------------------------------------
// Level restrictions (matched on the game's own descriptions)
// ---------------------------------------------------------------------------
const VOWELS = "aeiou";
const distinctVowels = (w) => [...VOWELS].filter((v) => w.includes(v)).length;
const firstOf = (r) => r.word[0], lastOf = (r) => r.word[r.length - 1];
// Hard rules: GameController.WordRuleFail (Y passes both as a starting/ending vowel and as a consonant).
const HARD_RULES = [
  [/^Only words (\d+)\+ letters allowed/, (n) => (r) => r.length >= +n],
  [/^Words must total (\d+)\+ letter points/, (n) => (r) => scrabbleSum(r.word) >= +n],
  [/^Words need a letter worth (\d+)\+ points/, (n) => (r) => [...r.word].some((ch) => letterPts(ch) >= +n)],
  [/^Words need two letters worth (\d+)\+ points/, (n) => (r) => [...r.word].filter((ch) => letterPts(ch) >= +n).length >= 2],
  [/^Words must use the same letter twice/, () => (r) => maxRepeat(r) >= 2],
  [/^Words cannot repeat a letter/, () => (r) => maxRepeat(r) < 2],
  [/^Words must start with a vowel/, () => (r) => (VOWELS + "y").includes(firstOf(r))],
  [/^Words must start with a consonant/, () => (r) => !VOWELS.includes(firstOf(r))],
  [/^Words must end with a vowel/, () => (r) => (VOWELS + "y").includes(lastOf(r))],
  [/^Words must end with a consonant/, () => (r) => !VOWELS.includes(lastOf(r))],
  [/^Every word you make must include the letter '(\w)'/, (l) => (r) => r.word.includes(l.toLowerCase())],
];
// Depend on what you have already made (the "words made" list).
const MADE_RULES = [
  [/^Towers must all start with different letters/, "TOWER", (a, b) => firstOf(a) !== firstOf(b)],
  [/^Each new tower needs a unique word length/, "TOWER", (a, b) => a.length !== b.length],
  [/^Each new modifier needs a unique word length/, "MOD", (a, b) => a.length !== b.length],
];
// Limits on the tiles you are given, not on the word. Only used while browsing without letters.
const TILE_RULES = [
  [/^You never receive L, N, S, T or R tiles/, () => (r) => !/[lnstr]/.test(r.word)],
  [/^Your rack never holds two of the same letter/, () => (r) => maxRepeat(r) < 2],
  [/^Each wave only one vowel is offered/, () => (r) => distinctVowels(r.word) <= 1],
];
const STARTER_RULES = [
  [/^Your starting buildings must have the same letter twice in a row/, () => (r) => /(.)\1/.test(r.word)],
  [/^Your starting buildings can't have more than one of the same letter/, () => (r) => maxRepeat(r) < 2],
  [/^Your starting buildings must be (\d+) letters or less/, (n) => (r) => r.length <= +n],
  [/^Your starting buildings must begin and end with the same letter/, () => (r) => firstOf(r) === lastOf(r)],
  [/^Your starting buildings must start with the letter '(\w)'/, (l) => (r) => firstOf(r) === l.toLowerCase()],
  [/^Your starting buildings must start with a vowel/, () => (r) => VOWELS.includes(firstOf(r))],
];
const BASE_RULES = [[/^Your towers have 1 base damage/, "damage"], [/^Your towers have 1 base range/, "range"], [/^Your buildings have 1 base HP/, "health"]];
const isWordRule = (d) => [...HARD_RULES, ...MADE_RULES, ...TILE_RULES].some(([re]) => re.test(d)) || /^A letter used \d+ times/.test(d);

let rulesCache = null;
function levelRules() {
  const L = state.run.level;
  if (!L) return { hard: [], made: [], tiles: [], starter: [], base: {}, exhaust: 0 };
  if (rulesCache && rulesCache.word === L.word) return rulesCache;
  const pick = (table) => L.descs.flatMap((d) => table.filter(([re]) => re.test(d)).map(([re, mk]) => [d, mk(...re.exec(d).slice(1))]));
  const out = { word: L.word, hard: pick(HARD_RULES), tiles: pick(TILE_RULES), starter: pick(STARTER_RULES), made: [], base: {}, exhaust: 0 };
  for (const d of L.descs) {
    for (const [re, kind, ok] of MADE_RULES) if (re.test(d)) out.made.push([d, kind, ok]);
    for (const [re, key] of BASE_RULES) if (re.test(d)) out.base[key] = true;
    const ex = /^A letter used (\d+) times/.exec(d);
    if (ex) out.exhaust = +ex[1];
  }
  return (rulesCache = out);
}
const madeRecords = () => madeWords().map((w) => DB.byWord.get(w)).filter(Boolean);
/** Letters used up on "a letter used N times is never drawn again" levels. */
function exhaustedLetters() {
  const { exhaust } = levelRules();
  if (!exhaust) return "";
  const n = new Uint16Array(26);
  for (const w of madeWords()) for (const ch of w) n[ch.charCodeAt(0) - 97]++;
  return [...ALPHABET.toLowerCase()].filter((_, i) => n[i] >= exhaust).join("");
}

/** Returns rec -> the restriction it breaks, or "" when it can be made. */
function levelChecker(browsing) {
  if (!state.run.level) return () => "";
  const rules = levelRules();
  const made = rules.made.length ? madeRecords() : [];
  const gone = browsing ? exhaustedLetters() : "";
  return (r) => {
    if (r.length < 3) return "Words must be 3+ letters on a level";
    for (const [d, ok] of rules.hard) if (!ok(r)) return d;
    for (const [d, kind, ok] of rules.made) if (r.kind === kind && made.some((m) => m.kind === kind && !ok(r, m))) return d;
    if (browsing) {
      for (const [d, ok] of rules.tiles) if (!ok(r)) return d;
      for (const ch of gone) if (r.word.includes(ch)) return `You have used up the letter ${ch.toUpperCase()}`;
    }
    return "";
  };
}
let checkWord = () => "";

/** Level, class and semantic filters on top of the normal search. */
function applyLevelFilters(list, browsing) {
  const run = state.run;
  checkWord = levelChecker(browsing);
  state.levelHidden = 0;
  if (run.level && run.levelFilter) {
    const kept = list.filter((r) => !checkWord(r));
    state.levelHidden = list.length - kept.length;
    list = kept;
  }
  const starter = run.level && run.starterOnly ? levelRules().starter : [];
  if (starter.length) list = list.filter((r) => r.kind !== "MOD" && starter.every(([, ok]) => ok(r)));
  if (run.semOnly && run.made.length) list = list.filter((r) => state.sem.has(r.word));
  return list;
}
/** A level rule as shown: the game's text with a comma before the last item of a list. Rules are matched on the original. */
const descText = (d) => d.replace(/((?:[\w#]+, )+[\w#]+) (and|or) (?=[\w#])/g, "$1, $2 ");
const notAllowedHtml = (r) => {
  const why = state.run.level && !state.run.levelFilter ? checkWord(r) : "";
  return why ? `<span class="nflag" title="${escapeHtml(descText(why))}">✕ BLOCKED</span>` : "";
};

// ---------------------------------------------------------------------------
// Words made on this level and their semantic matches
// ---------------------------------------------------------------------------
let semJob = 0;
/** Map of spellable word -> [[word made, pct]], in both directions (mod on a building, building for a mod). */
async function refreshSemantic(rerun = true) {
  const job = ++semJob, words = openWords();
  if (state.run.made.length && DB.semanticState !== "ready") {
    await loadSemantic();
    if (job !== semJob) return;
  }
  const out = new Map();
  if (DB.semanticState === "ready") {
    for (const w of words) {
      const rec = DB.byWord.get(w);
      if (!rec) continue;
      for (const [other, pct] of DB.semantic.bonusesFor(rec, DB.activeBlacklist)) {
        if (!out.has(other)) out.set(other, []);
        out.get(other).push([w, pct]);
      }
    }
    for (const l of out.values()) l.sort((a, b) => b[1] - a[1] || cmpStr(a[0], b[0]));
  }
  state.sem = out;
  if (rerun) runSearch(false);
}
const semPct = (pct) => pct * (state.run.relics.includes("poetic") ? 4 : 1);
function semFlagsHtml(r) {
  if (isHidden("semantic")) return "";
  let hits = state.sem.get(r.word);
  if (!hits) return "";
  const b = findFor(), at = b ? hits.findIndex(([w]) => w === b.w) : -1;
  if (at > 0) hits = [hits[at], ...hits.filter((_, i) => i !== at)]; // the building you're finding mods for comes first
  const tip = `Semantic bonus ${r.kind === "MOD" ? "on" : "with"} ${hits.map(([w, p]) => `${w.toUpperCase()} +${semPct(p)}%`).join(", ")}`;
  return `<span class="sflag" title="${escapeHtml(tip)}">⚭ ${hits[0][0].toUpperCase()} +${semPct(hits[0][1])}%${hits.length > 1 ? ` · ${hits.length - 1} more` : ""}</span>`;
}

function addMadeWords(text) {
  const words = text.toLowerCase().match(/[a-z]+/g) || [];
  const good = words.filter((w) => DB.byWord.has(w)), bad = words.filter((w) => !DB.byWord.has(w));
  if (bad.length) toast(`Not in the word list: ${bad.slice(0, 5).join(", ").toUpperCase()}`, "err");
  if (!good.length) return;
  addMade(good);
  madeWordsChanged();
}
function madeWordsChanged() {
  if (!state.run.made.length) state.run.semOnly = false;
  saveRun();
  runSearch(false); // right away for the level rules; again once the semantic matches are known
  refreshSemantic();
}

// ---------------------------------------------------------------------------
// Level data (data/levels.bin.gz, written by tools/extract)
// ---------------------------------------------------------------------------
const TIERS = ["Normal", "Intermediate", "Advanced", "Hard", "Very Hard", "Nightmare", "Abyssal", "Void"];
const DISPLAY_WAVES = [5, 7, 8, 10, 12, 13, 14, 16]; // WaveManager.DisplayWaveOf(total waves)
const MINOR_STATS = ["damage", "health", "range", "armor"]; // reward stat ids
const ONE_SIDE = "Enemies attack from one side";
let LEVELS = null, levelsLoading = null;

function loadLevels() {
  if (LEVELS) return Promise.resolve(LEVELS);
  if (!levelsLoading) {
    levelsLoading = fetch("data/levels.bin.gz")
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.arrayBuffer(); })
      .then(gunzipIfNeeded).then((buf) => (LEVELS = parseLevels(buf)))
      .catch((e) => { levelsLoading = null; throw e; });
  }
  return levelsLoading;
}

const restrictionTemplate = (d) => d.replace(/'\w'/, "'?'").replace(/\d+(\.\d+)?/g, "#");
function restrictionGroup(t) {
  if (/starting (buildings|towers|rack)/i.test(t)) return "Starting loadout";
  if (/^(Only words|Words|Every word|Each wave only|Your rack|You never receive|A letter used|#% of drawn|Towers must all|Each new|Rack rerolls|You can hold)/.test(t)) return "Words and letters";
  if (/^(Enemies|\+#|Extra|Double)/.test(t)) return "Enemies and waves";
  return "Towers and economy";
}

function parseLevels(buf) {
  const bytes = new Uint8Array(buf), view = new DataView(buf);
  if (String.fromCharCode(...bytes.subarray(0, 4)) !== "TOBL") throw new Error("Unknown level data format");
  const len = view.getUint32(4, true), meta = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + len)));
  const words = meta.words.split(" "), n = words.length, off = new Uint32Array(n), tier = new Uint8Array(n);
  const tmplIx = new Map(), templates = [], counts = [];
  const tmplOf = [...meta.descs, ONE_SIDE].map((d) => {
    const t = restrictionTemplate(d);
    if (!tmplIx.has(t)) { tmplIx.set(t, templates.length); templates.push(t); counts.push(0); }
    return tmplIx.get(t);
  });
  // A restriction that only ever has one value keeps its number.
  const texts = templates.map(() => new Set());
  [...meta.descs, ONE_SIDE].forEach((d, i) => texts[tmplOf[i]].add(d));
  texts.forEach((t, i) => { if (t.size === 1) templates[i] = [...t][0]; });
  const sideDesc = meta.descs.map((d) => /^Enemies (attack from|can spawn anywhere)/.test(d));
  const oneSide = meta.descs.length;
  const self = {
    meta, words, n, tier, templates, counts,
    /** Letters a restriction such as "must start with the letter '?'" comes with. */
    letters: templates.map((t, i) => (t.includes("'?'") ? [...texts[i]].map((d) => /'(\w)'/.exec(d)[1]).sort() : [])),
    letterOf: (id) => { const m = /'(\w)'/.exec(meta.descs[id] || ""); return m ? m[1] : ""; },
    index: new Map(words.map((w, i) => [w, i])),
    /** Restriction ids of level i (one-sided attacks have no text in the game, so they get their own id). */
    descIds(i) {
      const p = off[i], c = bytes[p], out = [];
      let sided = false;
      for (let k = 0; k < c; k++) { const id = view.getUint16(p + 1 + 2 * k, true); out.push(id); sided = sided || sideDesc[id]; }
      if (!sided) out.unshift(oneSide);
      return out;
    },
    templateOf: (id) => tmplOf[id],
    faction: (i) => bytes[off[i] + 1 + 2 * bytes[off[i]]] & 15,
    terrain: (i) => bytes[off[i] + 1 + 2 * bytes[off[i]]] >> 4,
    hasMajor(i, kind) { let p = off[i] + 2 + 2 * bytes[off[i]]; for (let k = bytes[p++]; k > 0; k--, p += 4) if (bytes[p] === kind) return true; return false; },
    info(i) {
      let p = off[i] + 1 + 2 * bytes[off[i]];
      const ex = bytes[p++], majors = [], minors = [];
      for (let k = bytes[p++]; k > 0; k--, p += 4) majors.push([meta.majors[bytes[p]], bytes[p + 1] ? String.fromCharCode(bytes[p + 1]) : "", view.getUint16(p + 2, true)]);
      const goal = meta.goals[bytes[p]] || "", mystery = meta.mystery[view.getUint16(p + 1, true)] || "", k = bytes[p + 3];
      for (let j = 0; j < k; j++) minors.push([meta.minors[bytes[p + 4 + j] & 15], bytes[p + 4 + j] >> 4]);
      return {
        word: words[i], tier: tier[i], faction: meta.factions[ex & 15], terrain: meta.terrains[ex >> 4],
        descs: self.descIds(i).map((d) => meta.descs[d] ?? ONE_SIDE), majors, minors, goal, mystery,
        ...(meta.curse && meta.curse[words[i]] ? { curse: meta.curse[words[i]] } : {}),
      };
    },
  };
  let p = 8 + len;
  for (let i = 0; i < n; i++) {
    off[i] = p;
    const w = words[i], v = computeWordValue(scrabbleSum(w), w.length);
    let t = 0;
    while (t < DIFFICULTY_THRESHOLDS.length && v >= DIFFICULTY_THRESHOLDS[t][0]) t++;
    tier[i] = t;
    p += 2 + 2 * bytes[p];
    p += 1 + 4 * bytes[p];
    p += 4 + bytes[p + 3];
    for (const t2 of new Set(self.descIds(i).map((d) => tmplOf[d]))) counts[t2]++;
  }
  if (p !== bytes.length) throw new Error("Level data is incomplete");
  return self;
}

// ---------------------------------------------------------------------------
// Level Select dialog
// ---------------------------------------------------------------------------
const LV_PAGE = 40;
const lv = { text: "", tiers: new Set(), faction: "", terrain: "", major: "", rules: [], sort: "easy", usedOnly: false, limit: LV_PAGE, shapes: new Set(), kinds: new Set(), stats: new Set(), cls: "", peek: new Set() };
// What levels ask of starting buildings, as filters on the level's own word.
const LV_SHAPES = [
  ["short", "6 LETTERS OR LESS", (w) => w.length <= 6],
  ["ends", "SAME FIRST AND LAST LETTER", (w) => w[0] === w[w.length - 1]],
  ["double", "SAME LETTER TWICE IN A ROW", (w) => /(.)\1/.test(w)],
  ["unique", "NO REPEATED LETTERS", (w) => new Set(w).size === w.length],
  ["vowel", "STARTS WITH A VOWEL", (w) => VOWELS.includes(w[0])],
];
let lvRecs = null; // level -> record with the word's own stats; rebuilt each time the dialog opens
/** A word's stats before this level's upgrades, since none of those carry over to another level. */
function plainRecord(r) {
  if (!r || !(r.hasRun || r.hasLetterUpgrade)) return r;
  const c = Object.assign(Object.create(Object.getPrototypeOf(r)), r);
  SNAPSHOT_FIELDS.forEach((f, k) => { c[f] = r._snapshot[k]; });
  return Object.assign(c, { classes: r.baseClasses, hasRun: false, hasLetterUpgrade: false, _preview: null, _snapshot: null });
}
function levelRecord(i) {
  if (!lvRecs) lvRecs = new Map();
  if (!lvRecs.has(i)) lvRecs.set(i, plainRecord(DB.byWord.get(LEVELS.words[i])) || null);
  return lvRecs.get(i);
}
const hasStat = (r, key) => (key === "class" ? r.baseClasses.length > 0 && (!lv.cls || r.baseClasses.includes(lv.cls)) : (r.positiveMask & BIT[key]) !== 0);
const levelStatFilters = () => STAT_FILTERS.filter(([k]) => !isHidden(k === "class" ? "classes" : k));

async function openLevelSelect() {
  lvRecs = null;
  for (const k of [...lv.stats]) if (isHidden(k === "class" ? "classes" : k)) lv.stats.delete(k);
  $("dlg-level").showModal();
  if (!LEVELS) {
    $("lv-results").innerHTML = `<div class="row small muted"><div class="spinner tiny-spin"></div>Loading every level (about 2.5 MB, only once)…</div>`;
    try { await loadLevels(); } catch (e) {
      $("lv-results").innerHTML = `<p class="err-text small bold">Could not load the levels: ${escapeHtml(e.message)}</p>`;
      return;
    }
  }
  renderLevelFilters();
  renderLevelResults();
}

function renderLevelFilters() {
  $("lv-tiers").innerHTML = TIERS.map((t, i) => {
    const on = lv.tiers.has(i), col = DIFFICULTY_COLORS[t];
    return `<button type="button" class="chip${on ? " on" : ""}" data-lv-tier="${i}" aria-pressed="${on}" style="background:${on ? col : lighten(col)}">${t.toUpperCase()}</button>`;
  }).join("");
  const opt = (v, l, cur) => `<option value="${escapeHtml(v)}"${v === cur ? " selected" : ""}>${escapeHtml(l)}</option>`;
  $("lv-faction").innerHTML = opt("", "Any faction", lv.faction) + LEVELS.meta.factions.map((f, i) => opt(String(i), f, lv.faction)).join("");
  $("lv-terrain").innerHTML = opt("", "Any map type", lv.terrain) + LEVELS.meta.terrains.map((t, i) => (i ? opt(String(i), t, lv.terrain) : "")).join(""); // the game never rolls 0, Grasslands
  $("lv-major").innerHTML = opt("", "Any major quest", lv.major) + LEVELS.meta.majors.map((k, i) => opt(String(i), QUEST_KINDS[k] ? QUEST_KINDS[k].label : k, lv.major)).join("");
  const groups = new Map();
  LEVELS.templates.forEach((t, i) => { if (LEVELS.counts[i]) { const g = restrictionGroup(t); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(i); } });
  const options = ["Words and letters", "Enemies and waves", "Towers and economy", "Starting loadout"].filter((g) => groups.has(g)).map((g) =>
    `<optgroup label="${g}">${groups.get(g).sort((a, b) => cmpStr(LEVELS.templates[a], LEVELS.templates[b])).map((i) => `<option value="${i}">${escapeHtml(descText(LEVELS.templates[i]))} (${fmtInt(LEVELS.counts[i])})</option>`).join("")}</optgroup>`).join("");
  $("lv-rule").innerHTML = `<option value="">Must have restriction…</option>${options}`;
  $("lv-not").innerHTML = `<option value="">Exclude restriction…</option>${options}`;
  $("lv-rules").innerHTML = lv.rules.map(([id, want, letter], i) => {
    const pick = `<select data-lv-letter="${i}" aria-label="Letter">${opt("", "any letter", letter)}${LEVELS.letters[id].map((l) => opt(l, l, letter)).join("")}</select>`;
    const text = escapeHtml(descText(LEVELS.templates[id])).split(escapeHtml("'?'")).join(pick);
    return `<span class="rule-chip${want ? "" : " not"}"><button type="button" class="rule-mode" data-lv-flip="${i}" title="Switch between must have and exclude">${want ? "MUST HAVE" : "EXCLUDE"}</button><span>${text}</span><button type="button" data-lv-drop="${i}" aria-label="Remove">✕</button></span>`;
  }).join("");
  const chip = (attr, key, label, on, color) => `<button type="button" class="chip${on ? " on" : ""}" data-lv-${attr}="${key}" aria-pressed="${on}" style="background:${on ? color : lighten(color)}">${label}</button>`;
  $("lv-shapes").innerHTML = [["TOWER", "TOWER", "#c94200"], ["HARVESTER", "HARVESTER", "#1e7d32"]].map(([k, l, c]) => chip("kind", k, l, lv.kinds.has(k), c)).join("")
    + LV_SHAPES.map(([k, l]) => chip("shape", k, l, lv.shapes.has(k), "#37474f")).join("");
  fillStatChips($("lv-stats"), $("lv-class"), levelStatFilters().map(([k, l, c]) => chip("stat", k, l, lv.stats.has(k), c)).join(""));
  $("lv-stat-on").hidden = !lv.stats.size;
  $("lv-stat-on").textContent = `${lv.stats.size} chosen`;
  $("lv-class").hidden = !lv.stats.has("class");
  $("lv-class").innerHTML = opt("", "Any secret class", lv.cls) + SECRET_CLASSES.map(([id, name]) => opt(id, name, lv.cls)).join("");
  $("lv-sort").querySelector('[value="stats"]').hidden = !lv.stats.size;
  $("lv-sort").value = lv.sort;
  $("lv-used").hidden = !hasUsedWords();
  setToggle($("lv-used"), lv.usedOnly && hasUsedWords());
}

function searchLevels() {
  const L = LEVELS, raw = lv.text.toLowerCase().replace(/[^a-z?*]/g, ""), wild = /[?*]/.test(raw);
  let test = null;
  if (raw) {
    if (wild) { const re = new RegExp(`^${raw.replace(/\*+/g, ".*").replace(/\?/g, ".")}$`); test = (w) => re.test(w); }
    else test = (w) => w.includes(raw);
  }
  const out = [], used = lv.usedOnly && hasUsedWords(), stats = [...lv.stats], shapes = LV_SHAPES.filter(([k]) => lv.shapes.has(k));
  for (let i = 0; i < L.n; i++) {
    if (lv.tiers.size && !lv.tiers.has(L.tier[i])) continue;
    if (test && !test(L.words[i])) continue;
    if (used && !state.usedWords.has(L.words[i])) continue;
    if (lv.terrain !== "" && L.terrain(i) !== +lv.terrain) continue;
    if (lv.faction !== "" && L.faction(i) !== +lv.faction) continue;
    if (lv.major !== "" && !L.hasMajor(i, +lv.major)) continue;
    if (shapes.some(([, , ok]) => !ok(L.words[i]))) continue;
    if (lv.kinds.size || lv.stats.size) {
      const r = levelRecord(i);
      if (!r || (lv.kinds.size && !lv.kinds.has(r.kind)) || stats.some((k) => !hasStat(r, k))) continue;
    }
    if (lv.rules.length) {
      const ids = L.descIds(i);
      const has = ([id, , letter]) => ids.some((d) => L.templateOf(d) === id && (!letter || L.letterOf(d) === letter));
      // The same restriction with several letters means any of those letters.
      if (lv.rules.some((r) => (r[1] ? !lv.rules.some((o) => o[1] && o[0] === r[0] && has(o)) : has(r)))) continue;
    }
    out.push(i);
  }
  if (lv.sort === "stats" && stats.length) {
    // Each stat counts as a share of the best one found; a secret class counts per class.
    const val = (i, k) => (k === "class" ? levelRecord(i).baseClasses.length : levelRecord(i).positiveChange(k) || 0);
    const best = stats.map((k) => out.reduce((m, i) => Math.max(m, val(i, k)), 0) || 1);
    const score = new Map(out.map((i) => [i, stats.reduce((s, k, j) => s + val(i, k) / best[j], 0)]));
    out.sort((a, b) => score.get(b) - score.get(a) || a - b);
  } else if (lv.sort !== "alpha") {
    const v = new Map(out.map((i) => [i, computeWordValue(scrabbleSum(L.words[i]), L.words[i].length)])), s = lv.sort === "hard" ? -1 : 1;
    out.sort((a, b) => s * (v.get(a) - v.get(b)) || a - b);
  }
  // The exact word first, then words that start with what was typed.
  if (test && !wild) {
    const rank = (i) => (L.words[i] === raw ? 0 : L.words[i].startsWith(raw) ? 1 : 2);
    out.sort((a, b) => rank(a) - rank(b));
  }
  return out;
}

const questLabel = ([kind, letter, target]) => questTitle(QUEST_KINDS[kind], { ...emptyQuest(), kind, letter, target });
const minorLabel = (info, [kind]) => questTitle(QUEST_KINDS[kind], { ...emptyQuest(), kind, goal: info.goal });
const levelMetaHtml = (info) => `<b style="color:${DIFFICULTY_COLORS[TIERS[info.tier]]}">${TIERS[info.tier]}</b> · ${DISPLAY_WAVES[info.tier]} waves · ${escapeHtml(info.faction)} · ${escapeHtml(info.terrain)}`;
// Void levels have one more rule, which the game shows from the difficulty alone.
const restrictionChips = (info) => [...info.descs, ...(isVoid(info) ? [VOID_RULE] : [])].map((d) => `<span class="restr${isWordRule(d) ? " word" : ""}">${escapeHtml(descText(d))}</span>`).join("");

/** Every stat the word has beyond a plain building, with the ones being filtered on highlighted. */
function levelStatsHtml(rec) {
  if (!rec || isHidden("preview")) return "";
  const wanted = new Set([...lv.stats].filter((k) => k !== "class").map((k) => rec.formatPriority(k, 1)[1]));
  if (lv.stats.has("harvest_amount") || lv.stats.has("harvest_speed")) wanted.add("Harvest");
  const items = rec.defaultPreview(99).filter((x) => !labelHidden(x[1]));
  if (!items.length) return `<div class="preview muted">No special stats</div>`;
  return `<div class="preview">${items.map(([v, l, t], i) => `${i ? '<span class="dot">·</span>' : ""}<span${wanted.has(l) ? ' class="lv-hit"' : ""}><span class="${t}">${escapeHtml(v)}</span>${l ? ` ${escapeHtml(l)}` : ""}</span>`).join("")}</div>`;
}

function renderLevelResults() {
  $("lv-major").hidden = isHidden("quest_order");
  const found = searchLevels(), shown = found.slice(0, lv.limit);
  $("lv-count").textContent = `${fmtInt(found.length)} ${found.length === 1 ? "level" : "levels"}`;
  $("lv-results").innerHTML = shown.length ? shown.map((i) => {
    const info = LEVELS.info(i), rec = levelRecord(i), cls = rec ? rec.meta.cls : "tower";
    const [first, ...rest] = info.majors.map(questLabel);
    const maj = first ? first + (rest.length ? ` (or ${rest.join(", or ")} if the map has too little)` : "") : "";
    return `<div class="lv-row k-${cls}">
      <div class="row between"><div class="row wrap gap-sm"><span class="unit-word c-${cls}">${info.word.toUpperCase()}</span>${rec ? `<span class="unit-kind c-${cls}">(${rec.meta.display})</span>${classFlagsHtml(rec)}` : ""}<span class="small">${levelMetaHtml(info)}</span></div>
        <button type="button" class="mini" data-lv-pick="${i}">SELECT</button></div>
      ${levelStatsHtml(rec)}
      <div class="row wrap gap-sm">${restrictionChips(info)}${isVoid(info) && !isHidden("void_loadout") ? `<button type="button" class="mini" data-lv-peek="${i}" aria-expanded="${lv.peek.has(i)}" title="Spoiler: what this level starts you with and offers first">${lv.peek.has(i) ? "HIDE" : "SHOW"} LETTERS AND RELICS</button>` : ""}</div>
      ${isVoid(info) && lv.peek.has(i) && !isHidden("void_loadout") ? voidPeekHtml(info) : ""}
      ${isHidden("quest_order") ? "" : `<div class="row wrap gap-sm tiny bold">${maj ? `<span><span class="qflag qt-0">MAJOR</span> ${escapeHtml(maj)}</span>` : ""}${info.minors.slice(0, 2).map((m, k) => `<span><span class="qflag qt-${k + 1}">Q${k + 1}</span> ${escapeHtml(minorLabel(info, m))}</span>`).join("")}</div>`}
    </div>`;
  }).join("") + (found.length > shown.length ? `<div class="more-row"><span class="small bold muted">Showing ${fmtInt(shown.length)} of ${fmtInt(found.length)}</span><button type="button" class="pill" data-lv-more="1">SHOW ${fmtInt(Math.min(LV_PAGE, found.length - shown.length))} MORE</button></div>` : "")
    : emptyHtml("No levels match.", "Remove a filter or try another word.");
}

// ---------------------------------------------------------------------------
// Starting a level
// ---------------------------------------------------------------------------
/** What starting a new level would clear, as text for the warning. Talents are permanent, so they stay. */
function levelProgress() {
  const run = state.run, out = [], n = (c, one, many = `${one}s`) => { if (c) out.push(`${c} ${c === 1 ? one : many}`); };
  if (run.level) out.push(`Level ${run.level.word.toUpperCase()} and its quests`);
  else n(state.quests.filter((q) => q.kind).length, "quest");
  n(run.made.length, "word made", "words made");
  n(Object.keys(state.letterUpgrades).length, "letter upgrade");
  n(run.harvest, "harvest upgrade");
  n(run.relics.length, "relic");
  n(state.boosts.length, "quest reward");
  return out;
}
/** Ask before clearing; resolves to whether to go ahead. */
function confirmNewLevel(info, items) {
  const dlg = $("dlg-new-level");
  $("nl-title").textContent = info ? `Start ${info.word.toUpperCase()}?` : "Start a new level?";
  $("btn-nl-go").textContent = info ? "CLEAR AND START" : "CLEAR EVERYTHING";
  $("nl-list").innerHTML = items.map((t) => `<li>${escapeHtml(t)}</li>`).join("");
  $("chk-nl-skip").checked = false;
  dlg.returnValue = "";
  dlg.showModal();
  return new Promise((done) => dlg.addEventListener("close", () => {
    const go = dlg.returnValue === "go";
    if (go && $("chk-nl-skip").checked) { state.skipLevelWarning = true; savePrefs(); }
    done(go);
  }, { once: true }));
}
async function startLevel(info) {
  const items = levelProgress();
  // Picking a level with nothing else set up is the start of that level, so the letters already typed stay.
  const clearLetters = !info || items.length > 0;
  if (clearLetters && $("inp-letters").value.trim()) items.push("Your available letters");
  if (items.length && !state.skipLevelWarning && !(await confirmNewLevel(info, items))) return false;
  const keep = state.run;
  state.run = { ...emptyRun(), levelFilter: keep.levelFilter, talentsOn: keep.talentsOn, talents: keep.talents, communal: keep.communal, level: info };
  if (clearLetters) {
    clearSearch();
    updateLetterCount();
  }
  if (isVoid(info) && !$("inp-letters").value.trim()) {
    $("inp-letters").value = startingLetters(info);
    updateLetterCount();
    toast("Filled in your starting letters", "ok");
  }
  state.applied = formSnapshot();
  updatePending();
  syncControls();
  state.boosts = [];
  state.letterUpgrades = {};
  state.sem = new Map();
  semJob++;
  rulesCache = null;
  questPeek = relicPeek = false;
  state.quests = [0, 1, 2].map((i) => (info ? levelQuest(i) : emptyQuest()));
  state.mysteryHits = [null, null, null];
  saveRun(); saveBoosts(); saveQuests();
  applyLetterUpgrades(false);
  renderQuests();
  runSearch(true);
  return true;
}

/** Fill in what the level's data says about a quest of this kind. */
function questFromLevel(kind) {
  const q = { ...emptyQuest(), kind }, L = state.run.level;
  if (!L || !kind) return q;
  const maj = L.majors.find((m) => m[0] === kind);
  if (maj) { q.letter = maj[1]; q.target = maj[2]; return q; }
  const min = L.minors.find((m) => m[0] === kind);
  if (!min) return q;
  q.stat = MINOR_STATS[min[1]];
  if (kind === "SpecificWord") q.goal = L.goal;
  if (kind === "DefinitionWord" && L.mystery) { q.answer = L.mystery; q.pick = isHidden("mystery") ? "" : L.mystery; }
  return q;
}
function levelQuest(slot) {
  const L = state.run.level, m = slot === 0 ? L.majors[0] : L.minors[slot - 1];
  return m ? questFromLevel(m[0]) : emptyQuest();
}

// Quests.MinorRewardValue: damage 5 + 1 per 3 quests claimed; the other stats cost-matched to it.
function minorReward(stat, claimed = state.run.claimed) {
  const dmg = (5 + Math.floor(claimed / 3)) * (1 + communalValue("minor_quests") / 100);
  if (stat === "damage") return pyRound(dmg);
  if (stat === "health") return pyRound((dmg * 2) / 0.167);
  return Math.max(0.25, pyRound(((dmg * 2) / (stat === "range" ? 6 : 3)) * 4) / 4);
}

/** The level's next minor quest from this place in its fixed order, skipping a kind that is still active (Quests.SpawnMinor). */
function nextMinor(cursor, active) {
  const list = state.run.level ? state.run.level.minors : [];
  for (let t = 0; t < list.length; t++) {
    const pos = cursor++, kind = list[pos % list.length][0];
    if (kind !== active) return { q: pos < list.length ? questFromLevel(kind) : { ...emptyQuest(), kind }, cursor }; // later rounds re-roll word and reward
  }
  return { q: emptyQuest(), cursor };
}
let questPeek = false;
/** What comes after the two active quests, if they are finished in order: the rest of this round, at least 3. */
function renderQuestNext() {
  const L = state.run.level, box = $("quest-next");
  if (!L || !L.minors.length) questPeek = false;
  box.hidden = !questPeek;
  if (!questPeek) { box.innerHTML = ""; return; }
  let { cursor } = state.run, active = state.quests[2].kind;
  const items = [];
  while (items.length < 3 || cursor < L.minors.length) {
    const n = nextMinor(cursor, active);
    if (!n.q.kind) break;
    const title = questTitle(QUEST_KINDS[n.q.kind], n.q), answer = n.q.answer && !isHidden("mystery") ? ` (${n.q.answer.toUpperCase()})` : "";
    items.push(`<li><b>${escapeHtml(title)}${answer}</b> <span class="${n.q.stat ? "q-reward" : "muted"}">${n.q.stat ? `+${n.q.stat === "health" ? "HP" : prettyName(n.q.stat)}` : "new reward"}</span></li>`);
    ({ cursor } = n);
    active = n.q.kind;
  }
  box.innerHTML = `<ol>${items.join("")}</ol><div class="tiny muted">After the last one, the same order starts over with new words and rewards.</div>`;
}

// ---------------------------------------------------------------------------
// Void levels: relic offers and starting letters (worked out in void.js)
// ---------------------------------------------------------------------------
let relicPeek = false;
const relicDef = (id) => RELICS.find((r) => r[0] === id);
function renderRelicOffers() {
  const run = state.run, box = $("relic-next");
  if (!isVoid(run.level)) relicPeek = false;
  box.hidden = !relicPeek;
  if (!relicPeek) { box.innerHTML = ""; return; }
  const offers = relicOffers(run.level, run.relics, run.rerolls), now = offers.reduce((n, o, k) => (o.took ? k + 1 : n), 0);
  const item = (o, k) => {
    const reroll = o.canReroll ? `<button type="button" class="mini${o.rerolled ? " on" : ""}" data-reroll="${k}" aria-pressed="${o.rerolled}" title="${o.rerolled ? "Go back to the relics before the reroll" : "INDECISIVE: see what a reroll gives. The offers after it move up too"}">${o.rerolled ? "REROLLED" : "REROLL"}</button>` : "";
    const pick = (id) => {
      const [, name, desc] = relicDef(id), on = o.took === id, gift = id === "indecisive" && o.bonus ? `Also gives you ${relicDef(o.bonus)[1]}` : "";
      const attrs = `data-offer="${id}" data-at="${k}" aria-pressed="${on}"`;
      return k === now
        ? `<button type="button" class="upg-choice" ${attrs}><b class="small">${name}</b><span class="tiny">${escapeHtml(desc)}</span>${gift ? `<span class="tiny bold">${gift}</span>` : ""}</button>`
        : `<button type="button" class="offer-chip${on ? " on" : o.took ? " passed" : ""}" ${attrs} title="${escapeHtml(desc)}${gift ? `. ${gift}` : ""}">${name}${gift ? ` + ${relicDef(o.bonus)[1]}` : ""}</button>`;
    };
    return `<li class="${k === now ? "now" : ""}"><span class="offer-n">${k + 1}</span><span class="${k === now ? "offer-cards" : "offer-chips"}">${o.ids.map(pick).join("")}${reroll}</span></li>`;
  };
  box.innerHTML = `<div class="small bold">Click the relic you take. The others in that offer won't come back.</div><ol class="offers">${offers.map(item).join("")}</ol>
    <div class="tiny muted">Offers you get from waves and offers you buy both come from this list, in this order.</div>`;
}
/** Add or remove a relic. On a Void level the one INDECISIVE comes with is known, so it goes along. */
function setRelic(id, on) {
  const run = state.run;
  const gift = () => { const o = id === "indecisive" && isVoid(run.level) && relicOffers(run.level, run.relics, run.rerolls).find((x) => x.took === id); return o ? o.bonus : ""; };
  const was = on ? "" : gift();
  run.relics = run.relics.filter((x) => x !== id && x !== was);
  if (!on) return;
  run.relics.push(id);
  const extra = gift();
  if (extra && !run.relics.includes(extra)) { run.relics.push(extra); toast(`INDECISIVE also gave you ${relicDef(extra)[1]}`, "ok"); }
}
/** Take a relic from an offer, or put it back. Only one can be taken from each offer. */
function takeOffer(k, id) {
  const run = state.run, o = relicOffers(run.level, run.relics, run.rerolls)[k];
  if (!o || !o.ids.includes(id)) return;
  if (o.took) setRelic(o.took, false);
  if (o.took !== id) setRelic(id, true);
}
/** CLEVER and BRILLIANT change how many letters you start with, so letters you haven't touched yet follow. */
function keepStartingLetters(change) {
  const L = state.run.level, box = $("inp-letters"), same = isVoid(L) && box.value.trim().toUpperCase() === startingLetters(L);
  change();
  if (same) { box.value = startingLetters(L); updateLetterCount(); state.applied = formSnapshot(); }
}
/** What a Void level starts you with and offers first, for Level Select. */
function voidPeekHtml(info) {
  const offers = relicOffers(info).slice(0, 4);
  return `<div class="void-peek"><div><b class="small">Starting letters</b> <span class="peek-letters">${startingLetters(info).split("").join(" ")}</span></div><b class="small">First relic offers</b>
    <ol>${offers.map((o) => `<li>${o.ids.map((id) => `<span title="${escapeHtml(relicDef(id)[2])}">${relicDef(id)[1]}</span>`).join(", ")}</li>`).join("")}</ol></div>`;
}

/** Claim a minor quest's reward. The other one moves up and, on a known level, the next one joins after it. */
function claimMinor(slot, stat) {
  const run = state.run;
  let msg = "Quest complete";
  if (stat) {
    const value = minorReward(stat);
    state.boosts.push({ key: stat, value });
    saveBoosts();
    msg = `Added ${boostText(stat, value)}`;
  }
  run.claimed++;
  if (slot === 1) {
    state.quests[1] = state.quests[2];
    state.mysteryHits[1] = state.mysteryHits[2];
    if (state.questFilter.has(2) && !state.questFilter.has(1)) { state.questFilter = new Set([...state.questFilter].map((i) => (i === 2 ? 1 : i))); savePrefs(); }
  }
  const { q: next, cursor } = nextMinor(run.cursor, state.quests[1].kind);
  run.cursor = cursor;
  state.quests[2] = next;
  state.mysteryHits[2] = null;
  state.questOpen = -1;
  if (next.kind) msg += `. Next: ${questTitle(QUEST_KINDS[next.kind], next)}`;
  saveQuests();
  toast(msg, "ok");
  bonusesChanged();
}

/** Something that changes stats changed: recompute, redraw. */
function bonusesChanged() {
  saveRun();
  applyLetterUpgrades(false);
  if (upgradesOpen()) return; // see finishUpgrades
  renderQuests();
  runSearch(false);
}

// ---------------------------------------------------------------------------
// Level panel: level bar, active bonuses, words made (redrawn with every search)
// ---------------------------------------------------------------------------
function renderLevelPanel() {
  const run = state.run, L = run.level, bar = $("level-bar");
  bar.hidden = !L;
  $("level-top").classList.toggle("has-level", !!L);
  $("lbl-level-btn").textContent = L ? "CHANGE LEVEL" : "LEVEL SELECT";
  $("lbl-level-sub").hidden = !!L;
  if (L) {
    const starter = levelRules().starter.length > 0, gone = exhaustedLetters();
    bar.innerHTML = `<span class="level-name">${L.word.toUpperCase()}</span><span class="small">${levelMetaHtml(L)}</span>
      ${restrictionChips(L)}${gone ? `<span class="restr word">Used up: ${gone.toUpperCase().split("").join(" ")}</span>` : ""}
      <span class="lv-break"></span>${starter ? `<button type="button" class="pill toggle small-pill${run.starterOnly ? " on" : ""}" data-level="starter" aria-pressed="${run.starterOnly}" title="Only list buildings you may bring into this level">STARTING BUILDINGS</button>` : ""}
        <button type="button" class="pill small-pill" data-level="filter" title="${run.levelFilter ? "Show words this level's restrictions don't allow, tagged BLOCKED" : "Hide words this level's restrictions don't allow"}">${run.levelFilter ? `SHOW BLOCKED${state.levelHidden ? ` (${fmtInt(state.levelHidden)})` : ""}` : "HIDE BLOCKED"}</button>${L.minors.length && !isHidden("quest_order") ? `<button type="button" class="pill toggle small-pill${questPeek ? " on" : ""}" data-level="next" aria-expanded="${questPeek}" aria-controls="quest-next" title="Spoiler: the minor quests coming up on this level">NEXT QUESTS</button>` : ""}${isVoid(L) && !isHidden("void_loadout") ? `<button type="button" class="pill toggle small-pill${relicPeek ? " on" : ""}" data-level="relics" aria-expanded="${relicPeek}" aria-controls="relic-next" title="Spoiler: every relic this level offers, in order">RELIC OFFERS</button>` : ""}`;
  }
  renderRelicOffers();
  const chips = state.boosts.map((b, i) =>
    `<span class="boost-chip" title="Quest reward for ${SCOPE_TEXT[GLOBAL_BUFF_BY_KEY[b.key][3]]}">${escapeHtml(boostText(b.key, b.value))}<button type="button" data-boost-remove="${i}" aria-label="Remove ${escapeHtml(boostText(b.key, b.value))}">✕</button></span>`);
  const letters = Object.keys(state.letterUpgrades).length;
  if (letters) chips.push(`<button type="button" class="boost-chip plain" data-open-tab="letters" title="${escapeHtml(Object.keys(state.letterUpgrades).sort().join(" "))}">${letters} ${letters === 1 ? "letter" : "letters"}</button>`);
  if (run.harvest) chips.push(`<button type="button" class="boost-chip plain" data-open-tab="harvest">+${run.harvest} Harvest (wood)</button>`);
  for (const id of run.relics) {
    const r = RELICS.find((x) => x[0] === id);
    chips.push(`<button type="button" class="boost-chip plain relic" data-open-tab="relics" title="${escapeHtml(r[2])}">${r[1]}</button>`);
  }
  if (run.talentsOn) run.talents.forEach((p, i) => { if (p >= 0 && TALENT_ROWS[i][p][2]) chips.push(`<button type="button" class="boost-chip plain talent" data-open-tab="talents" title="${escapeHtml(TALENT_ROWS[i][p][1])}">${TALENT_ROWS[i][p][0]}</button>`); });
  for (const [id, name, text, , use] of COMMUNAL_TALENTS) if (use && run.communal[id]) chips.push(`<button type="button" class="boost-chip plain talent" data-open-tab="communal" title="${escapeHtml(text.replace("{0}", communalValue(id)))}">${name}</button>`);
  const el = $("quest-boosts");
  el.innerHTML = chips.join("") || `<span class="small muted">Add your letters, harvest, relics, quest rewards, and talents so every word shows its real stats.</span>`;

  renderBoard();
  const sb = $("btn-sem-only");
  sb.hidden = !run.made.length || isHidden("semantic");
  setToggle(sb, run.semOnly);
  $("btn-made-clear").hidden = !run.made.length;
}

// ---------------------------------------------------------------------------
// Upgrades dialog: harvest, relics, quest rewards, and talents tabs
// ---------------------------------------------------------------------------
let upgTab = "letters", relicQuery = "";
function openUpgrades(tab = upgTab) {
  upgTab = tab;
  renderUpgradesDialog();
  renderBonusTabs();
  if (!$("dlg-upgrades").open) $("dlg-upgrades").showModal();
}
function upgradeCounts() {
  const run = state.run;
  return {
    letters: Object.keys(state.letterUpgrades).length, harvest: run.harvest, relics: run.relics.length, rewards: state.boosts.length,
    talents: run.talentsOn ? run.talents.filter((t) => t >= 0).length : 0,
    communal: Object.keys(run.communal).length,
  };
}
function renderBonusTabs() {
  const run = state.run;
  for (const b of document.querySelectorAll("#upg-tabs [data-tab]")) { const on = b.dataset.tab === upgTab; b.classList.toggle("on", on); b.setAttribute("aria-selected", on); }
  for (const p of document.querySelectorAll("#dlg-upgrades [data-tab-panel]")) p.hidden = p.dataset.tabPanel !== upgTab;
  for (const [k, v] of Object.entries(upgradeCounts())) { const c = document.querySelector(`#upg-tabs [data-tab="${k}"] .count`); c.textContent = v; c.hidden = !v; }

  $("harvest-pick").innerHTML = Array.from({ length: MAX_HARVEST + 1 }, (_, i) => `<button type="button" class="pill toggle${run.harvest === i ? " on" : ""}" data-harvest="${i}" aria-pressed="${run.harvest === i}">${i ? `+${i}` : "NONE"}</button>`).join("");

  const q = relicQuery.trim().toLowerCase(), own = new Set(run.relics);
  const list = RELICS.filter(([, name, desc]) => !q || name.toLowerCase().includes(q) || desc.toLowerCase().includes(q))
    .sort((a, b) => own.has(b[0]) - own.has(a[0]) || cmpStr(a[1], b[1]));
  $("relic-list").innerHTML = list.length ? list.map(([id, name, desc]) => `<button type="button" class="upg-choice${own.has(id) ? " active" : ""}${spoiled("relics", id, own.has(id)) ? ` spoiler"${spoilAttrs("relics", id)}` : '"'} data-relic="${id}" aria-pressed="${own.has(id)}">
      <span class="row between relic-head"><b class="small">${name}</b>${RELICS_IN_STATS.has(id) ? `<span class="in-stats" title="Included in the stats shown">IN STATS</span>` : ""}</span><span class="tiny">${escapeHtml(desc)}</span></button>`).join("")
    : `<div class="small muted">No relic matches.</div>`;

  $("reward-list").innerHTML = state.boosts.length ? state.boosts.map((b, i) => `<span class="boost-chip">${escapeHtml(boostText(b.key, b.value))}<button type="button" data-boost-remove="${i}" aria-label="Remove">✕</button></span>`).join("") : `<span class="small muted">No quest rewards yet.</span>`;

  $("chk-talents").checked = run.talentsOn;
  $("talent-rows").classList.toggle("off", !run.talentsOn);
  $("talent-rows").innerHTML = TALENT_ROWS.map((row, i) => `<div class="talent-row">${row.map(([name, desc, eff], j) => { const hide = spoiled("talents", `${i}:${j}`, run.talents[i] === j); return `<button type="button" class="upg-choice${run.talents[i] === j ? " active" : ""}${hide ? ` spoiler"${spoilAttrs("talents", `${i}:${j}`)}` : '"'} data-talent="${i}:${j}" aria-pressed="${run.talents[i] === j}"${run.talentsOn ? "" : hide ? ' data-off="1"' : " disabled"}><b class="small">${name}</b><span class="tiny">${desc}${eff ? "" : ` <span class="muted">(not a word stat)</span>`}</span></button>`; }).join("")}</div>`).join("");

  const full = Object.keys(run.communal).length >= MAX_COMMUNAL;
  $("communal-list").innerHTML = COMMUNAL_TALENTS.map(([id, name, text, at, use]) => {
    const lv = run.communal[id] || 0, off = !lv && full;
    const what = text.replace("{0}", lv ? at[lv - 1] : `${at[0]} to ${at[4]}`);
    const btn = (n) => `<button type="button" class="com-lv${lv === n ? " on" : ""}" data-communal="${id}:${n}" aria-pressed="${lv === n}" aria-label="${name} ${n ? `level ${n}` : "off"}"${n ? ` title="${escapeHtml(text.replace("{0}", at[n - 1]))}"` : ""}${off && n ? " disabled" : ""}>${n || "OFF"}</button>`;
    const hide = spoiled("talents", id, !!lv);
    return `<div class="com-row${lv ? " active" : ""}${off ? " off" : ""}${hide ? ` spoiler"${spoilAttrs("talents", id)}` : '"'}><div class="com-text"><b class="small">${name}</b><span class="tiny">${escapeHtml(what)}${use ? ` <span class="in-stats" title="${use}">USED HERE</span>` : ""}</span></div><div class="com-lvs" role="group" aria-label="${name} level">${[0, 1, 2, 3, 4, 5].map(btn).join("")}</div></div>`;
  }).join("");
  $("communal-note").textContent = full ? `That's all ${MAX_COMMUNAL} picks. Turn one off to choose another.` : "";
}
function clearUpgradeTab() {
  const run = state.run;
  if (upgTab === "letters") { clearLetterUpgrades(); return renderBonusTabs(); }
  if (upgTab === "harvest") run.harvest = 0;
  if (upgTab === "relics") run.relics = run.rerolls = [];
  if (upgTab === "rewards") { state.boosts = []; saveBoosts(); }
  if (upgTab === "talents") keepStartingLetters(() => { run.talents = TALENT_ROWS.map(() => -1); });
  if (upgTab === "communal") run.communal = {};
  bonusesChanged();
  renderBonusTabs();
}

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------
function bindExtras() {
  refreshHiddenLabels();
  syncShowButton();
  const removeBoost = (e) => {
    const b = e.target.closest("[data-boost-remove]");
    if (!b) return false;
    state.boosts.splice(+b.dataset.boostRemove, 1);
    saveBoosts();
    bonusesChanged();
    return true;
  };
  $("quest-boosts").addEventListener("click", (e) => {
    if (removeBoost(e)) return;
    const t = e.target.closest("[data-open-tab]");
    if (t) openUpgrades(t.dataset.openTab);
  });

  // Level panel
  $("btn-level").addEventListener("click", openLevelSelect);
  // Capture, so clicking a word's check doesn't also open the word.
  $("results-panel").addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-unuse]");
    if (!b) return;
    ev.stopPropagation();
    state.usedWords.delete(b.dataset.unuse);
    saveUsed();
    syncControls();
    runSearch(false);
    toast(`${b.dataset.unuse.toUpperCase()} is no longer marked as used`);
  }, true);
  $("level-bar").addEventListener("click", (e) => {
    const b = e.target.closest("[data-level]");
    if (!b) return;
    if (b.dataset.level === "next") { questPeek = !questPeek; renderQuestNext(); return renderLevelPanel(); }
    if (b.dataset.level === "relics") { relicPeek = !relicPeek; return renderLevelPanel(); }
    const key = b.dataset.level === "filter" ? "levelFilter" : "starterOnly";
    state.run[key] = !state.run[key];
    saveRun();
    runSearch(true);
  });
  $("relic-next").addEventListener("click", (e) => {
    const b = e.target.closest("[data-offer], [data-reroll]");
    if (!b) return;
    const run = state.run, n = +b.dataset.reroll;
    if (b.dataset.offer) takeOffer(+b.dataset.at, b.dataset.offer);
    else run.rerolls = run.rerolls.includes(n) ? run.rerolls.filter((x) => x !== n) : [...run.rerolls, n];
    const same = b.dataset.offer ? `[data-offer="${b.dataset.offer}"]` : `[data-reroll="${n}"]`;
    bonusesChanged();
    const again = $("relic-next").querySelector(same);
    if (again) again.focus({ preventScroll: true });
  });
  $("made-form").addEventListener("submit", (e) => { e.preventDefault(); if (spell) return addMeta(); addMadeWords($("inp-made").value); $("inp-made").value = ""; });
  $("btn-sem-only").addEventListener("click", () => { state.run.semOnly = !state.run.semOnly; saveRun(); runSearch(true); });
  $("sel-class").addEventListener("change", (e) => { state.classFilter = e.target.value; runSearch(true); });

  // Level Select
  const redo = (filters = true) => { lv.limit = LV_PAGE; if (!LEVELS) return; if (filters) renderLevelFilters(); renderLevelResults(); };
  let timer = 0;
  $("lv-text").addEventListener("input", (e) => { lv.text = e.target.value; clearTimeout(timer); timer = setTimeout(() => redo(false), 120); });
  $("lv-text").addEventListener("keydown", (e) => { if (e.key === "Enter") e.preventDefault(); });
  $("lv-terrain").addEventListener("change", (e) => { lv.terrain = e.target.value; redo(); });
  $("lv-faction").addEventListener("change", (e) => { lv.faction = e.target.value; redo(); });
  $("lv-major").addEventListener("change", (e) => { lv.major = e.target.value; redo(); });
  $("lv-sort").addEventListener("change", (e) => { lv.sort = e.target.value; redo(); });
  $("lv-used").addEventListener("click", () => { lv.usedOnly = !lv.usedOnly; redo(); });
  const addRule = (want) => (ev) => {
    const id = +ev.target.value;
    if (ev.target.value === "") return;
    const same = lv.rules.find((r) => r[0] === id && !r[2]);
    if (same) same[1] = want; else lv.rules.push([id, want, ""]);
    redo();
  };
  $("lv-rule").addEventListener("change", addRule(true));
  $("lv-not").addEventListener("change", addRule(false));
  $("lv-rules").addEventListener("change", (ev) => { const i = ev.target.dataset.lvLetter; if (i !== undefined) { lv.rules[i][2] = ev.target.value; redo(); } });
  $("lv-class").addEventListener("change", (ev) => { lv.cls = ev.target.value; redo(); });
  $("lv-clear").addEventListener("click", () => { Object.assign(lv, { text: "", tiers: new Set(), faction: "", terrain: "", major: "", rules: [], usedOnly: false, shapes: new Set(), kinds: new Set(), stats: new Set(), cls: "", sort: lv.sort === "stats" ? "easy" : lv.sort }); $("lv-text").value = ""; redo(); });
  $("dlg-level").addEventListener("click", (e) => {
    const at = (name) => { const el = e.target.closest(`[data-lv-${name}]`); return el ? el.getAttribute(`data-lv-${name}`) : null; };
    let v;
    if ((v = at("tier")) !== null) { if (lv.tiers.has(+v)) lv.tiers.delete(+v); else lv.tiers.add(+v); return redo(); }
    const flip = (set, k) => { if (set.has(k)) set.delete(k); else set.add(k); };
    if ((v = at("shape")) !== null) { flip(lv.shapes, v); return redo(); }
    if ((v = at("kind")) !== null) { flip(lv.kinds, v); return redo(); }
    if ((v = at("stat")) !== null) {
      const had = lv.stats.size;
      flip(lv.stats, v);
      if (!lv.stats.has("class")) lv.cls = "";
      if (!had) lv.sort = "stats";
      else if (!lv.stats.size && lv.sort === "stats") lv.sort = "easy";
      return redo();
    }
    if ((v = at("flip")) !== null) { lv.rules[v][1] = !lv.rules[v][1]; return redo(); }
    if ((v = at("drop")) !== null) { lv.rules.splice(+v, 1); return redo(); }
    if ((v = at("peek")) !== null) { flip(lv.peek, +v); renderLevelResults(); const b = $("lv-results").querySelector(`[data-lv-peek="${v}"]`); if (b) b.focus(); return; }
    if (at("more") !== null) { lv.limit += LV_PAGE; return renderLevelResults(); }
    if ((v = at("pick")) !== null) startLevel(LEVELS.info(+v)).then((ok) => { if (ok) $("dlg-level").close(); });
  });

  // Upgrades dialog
  $("upg-tabs").addEventListener("click", (e) => { const b = e.target.closest("[data-tab]"); if (b) { upgTab = b.dataset.tab; renderBonusTabs(); } });
  $("inp-relic").addEventListener("input", (e) => { relicQuery = e.target.value; renderBonusTabs(); });
  for (const id of ["inp-relic", "add-val"]) $(id).addEventListener("keydown", (e) => { if (e.key === "Enter") e.preventDefault(); });
  $("dlg-upgrades").addEventListener("click", (e) => {
    const run = state.run, h = e.target.closest("[data-harvest]"), r = e.target.closest("[data-relic]"), t = e.target.closest("[data-talent]");
    if (removeBoost(e)) return renderBonusTabs();
    if (h) run.harvest = +h.dataset.harvest;
    else if (r) { const id = r.dataset.relic; setRelic(id, !run.relics.includes(id)); }
    else if (t) { const [i, j] = t.dataset.talent.split(":").map(Number); keepStartingLetters(() => { run.talents[i] = run.talents[i] === j ? -1 : j; }); }
    else return;
    const top = $("relic-list").scrollTop;
    bonusesChanged();
    renderBonusTabs();
    $("relic-list").scrollTop = top;
  });
  $("chk-talents").addEventListener("change", (e) => { keepStartingLetters(() => { state.run.talentsOn = e.target.checked; }); bonusesChanged(); renderBonusTabs(); });
  $("communal-list").addEventListener("click", (e) => {
    const b = e.target.closest("[data-communal]");
    if (!b) return;
    const [id, n] = b.dataset.communal.split(":"), key = b.dataset.communal;
    if (+n) state.run.communal[id] = +n; else delete state.run.communal[id];
    bonusesChanged();
    renderBonusTabs();
    const same = $("communal-list").querySelector(`[data-communal="${key}"]`);
    if (same) same.focus({ preventScroll: true });
  });
  $("limit-notes").addEventListener("click", (e) => { if (e.target.closest("button")) openUpgrades("communal"); });
  $("add-type").innerHTML = GLOBAL_BUFFS.map(([k, label, , sc]) => `<option value="${k}">${escapeHtml(label)} (${SCOPE_TEXT[sc]})</option>`).join("");
  const syncAdd = () => { $("add-val").value = GLOBAL_BUFF_BY_KEY[$("add-type").value][2]; };
  syncAdd();
  $("add-type").addEventListener("change", syncAdd);
  $("btn-add-reward").addEventListener("click", () => {
    const key = $("add-type").value, value = parseFloat($("add-val").value);
    if (!(value > 0)) { toast("Enter the value shown in the game.", "err"); return; }
    state.boosts.push({ key, value });
    saveBoosts();
    bonusesChanged();
    renderBonusTabs();
  });

  // Spoilers: the first click on a blurred entry only shows it.
  document.addEventListener("click", (e) => {
    const el = e.target.closest(".spoiler[data-spoil]");
    if (!el) return;
    e.preventDefault();
    e.stopPropagation();
    revealed.add(el.dataset.spoil);
    el.classList.remove("spoiler");
    el.removeAttribute("title");
    if (el.dataset.off) el.disabled = true;
  }, true);
  $("btn-show").addEventListener("click", () => { renderShowDialog(); $("dlg-show").showModal(); });
  $("dlg-show").addEventListener("change", (e) => { const k = e.target.dataset.show; if (k) setHidden([k], !e.target.checked); });
  const all = (hide) => { setHidden([...SPOILER_KEYS], hide); renderShowDialog(); };
  $("btn-show-all").addEventListener("click", () => all(false));
  $("btn-hide-all").addEventListener("click", () => all(true));
}
