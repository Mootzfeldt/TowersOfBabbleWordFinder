/* Meta words, and the stats and secret classes of placed buildings. Loaded after board.js, before app.js.

   A meta word is spelled by the first letters of 3+ buildings side by side in an unbroken row (left to right)
   or column (top to bottom), following the game's MetaWords.CollectRun. Every building in it gets 50% of
   what the word itself is better at than a plain building (MetaWords.MakeSource).

   state.run.meta = [{ id, w, on: [building ids, in letter order] }]; an id of 0 is a building you plan to make */

const META_MIN = 3;
function readMeta(raw, made) {
  const ids = new Set(made.map((m) => m.id)), out = [];
  for (const m of Array.isArray(raw) ? raw : []) {
    if (!m || typeof m.w !== "string" || !/^[a-z]{3,}$/.test(m.w) || !Array.isArray(m.on) || m.on.length !== m.w.length) continue;
    const real = m.on.filter((id) => id !== 0);
    if (real.every((id) => ids.has(id)) && new Set(real).size === real.length) out.push({ id: out.length + 1, w: m.w, on: m.on.slice() });
  }
  return out;
}
const metaWhole = (m) => m.on.every((id) => { const b = boardItem(id); return b && !b.gone; });
const metaPlanned = (m) => m.on.includes(0);
const liveMeta = () => state.run.meta.filter(metaWhole);
const metaOn = (b) => liveMeta().filter((m) => m.on.includes(b.id));
/** What one line of buildings counts as: MIRRORED also reads it backwards. */
function metaReads(m) {
  const back = [...m.w].reverse().join("");
  return state.run.relics.includes("mirrored") && DB.byWord.has(back) ? [m.w, back] : [m.w];
}

// ---------------------------------------------------------------------------
// Stats of a placed building: its word, upgrades, mods and meta words (not auras or neighbours)
// ---------------------------------------------------------------------------
/** [stat, "add" | "mult" | "grant", amount] that a meta word gives each of its buildings. */
function metaGives(word) {
  const raw = DB.byWord.get(word);
  if (!raw) return [];
  const r = plainRecord(raw), run = state.run, out = [];
  const eloquent = run.talentsOn && run.talents.some((p, i) => p >= 0 && TALENT_ROWS[i][p][0] === "ELOQUENT");
  const k = 0.5 * (eloquent ? 1.25 : 1);
  const give = (stat, op, v) => { if (v >= 0.005) out.push([stat, op, v]); };
  if (r.kind === "MOD") {
    for (const [stat, op, v] of r.deltas) give(stat, op, (op === "mult" ? v - 1 : v) * k);
    return out;
  }
  const tower = r.kind === "TOWER", D = tower ? T : H, over = (f) => ((r[f] ?? D[f]) - (D[f] ?? 0)) * k;
  if (tower) {
    give("damage", "add", over("damage"));
    give("range", "add", over("range"));
    give("attack_speed", "add", (attacksPerSecondFrom(r.attackSpeed ?? T.attackSpeed) - attacksPerSecondFrom(T.attackSpeed)) * k);
  } else {
    give("harvest_amount", "add", over("harvestAmount"));
    give("harvest_speed", "add", ((H.harvestInterval / Math.max(0.01, r.harvestInterval ?? H.harvestInterval) - 1) / 1.2) * k);
    give("harvest_range", "add", over("harvestRange"));
  }
  give("toughness", "add", over("health"));
  give("armor", "add", over("armor"));
  for (const [name, v] of r.specials) give(name, "grant", v * k);
  return out;
}
const PLAIN_STATS = new Set(["damage", "range", "attack_speed", "harvest_amount", "harvest_speed", "harvest_range", "toughness", "armor", "harvest_reduce"]);

/** Everything on one building, for applyRunBonuses. */
function buildingExtras(b, plusMod = null, plusSem = null) {
  const mods = modsOn(b), x = { add: {}, mult: {}, grant: {}, harvAdd: 0, harvMult: 1, sem: 0, mods: 0 };
  const add = (k, v) => { x.add[k] = (x.add[k] || 0) + v; }, mult = (k, v) => { x.mult[k] = (x.mult[k] || 1) * v; };
  const grant = (k, v) => { x.grant[k] = (x.grant[k] || 0) + v; };
  for (const m of plusMod && plusMod.on !== b.id ? [...mods, plusMod] : mods) {
    const rec = m.up ? madeRecord(m) : DB.byWord.get(m.w); // a mod you're only considering gets the upgrades you have now
    if (!rec) continue;
    if (m.up) applyRunBonuses(rec, runContext(true), null, m.up);
    x.mods++;
    x.sem += (m === plusMod && plusSem !== null ? plusSem : boardSem(m.w, b.w, true)) / 100;
    for (const [stat, op, v] of rec.deltas) {
      if (stat === "harvest_speed") { if (op === "mult") x.harvMult *= 1 + (v - 1) * 1.5; else x.harvAdd += v * 1.5; }
      else if (op === "mult") mult(stat, v);
      else if (PLAIN_STATS.has(stat)) add(stat, v);
      else grant(stat, v);
    }
  }
  const words = metaOn(b).flatMap(metaReads);
  const k = words.length >= 2 && state.run.relics.includes("cruciverbalist") ? 3 : 1, metaMult = {};
  for (const w of words) for (const [stat, op, v] of metaGives(w)) {
    if (op === "mult") metaMult[stat] = (metaMult[stat] || 1) * (1 + v);
    else if (stat === "harvest_speed") x.harvAdd += v * k;
    else if (op === "add" && PLAIN_STATS.has(stat)) add(stat, v * k);
    else grant(stat, v * k);
  }
  for (const [stat, v] of Object.entries(metaMult)) { const f = 1 + (v - 1) * k; if (stat === "harvest_speed") x.harvMult *= f; else mult(stat, f); }
  return x;
}
/** A copy of the word's record with this building's own stats and classes, or null. */
function buildingRecord(b, plusMod, plusSem) {
  const r = madeRecord(b);
  if (!r || r.kind === "MOD") return null;
  applyRunBonuses(r, runContext(true), buildingExtras(b, plusMod, plusSem), lettersOf(b));
  r.classes = classesWithArmor(r, classReqScale());
  return r;
}
const classNames = (ids) => ids.map((id) => CLASS_BY_ID[id][1]);
/** The class this building is nearest to, when at least one of its needs is already met or it's most of the way. */
function nextClass(r) {
  const scale = classReqScale(), side = r.kind === "TOWER" ? "T" : "H";
  let best = null;
  for (const [id, name, who, reqs] of SECRET_CLASSES) {
    if ((who !== "B" && who !== side) || r.classes.includes(id)) continue;
    const parts = reqs.map(([key, need]) => {
      const v = classValue(r, key), n = key === "harvest_interval" ? need / scale : need * scale;
      return key === "harvest_interval" ? { key, part: Math.min(1, n / v), short: v - n } : { key, part: Math.max(0, Math.min(1, v / n)), short: n - v };
    });
    const part = parts.reduce((s, p) => s + p.part, 0) / parts.length;
    if (part >= 0.6 && (!best || part > best.part)) best = { name, part, miss: parts.filter((p) => p.short > 0) };
  }
  if (!best) return "";
  const up = (v) => fmtNum(Math.ceil(v * 100 - 1e-6) / 100, 2);
  return `${best.name} needs ${listText(best.miss.map((p) => (p.key === "harvest_interval" ? `${up(p.short)}s less Harvest Interval` : `${up(p.short)} more ${REQ_NAMES[p.key] || prettyName(p.key)}`)))}`;
}

// ---------------------------------------------------------------------------
// Finding mods for the picked building: ones that add a secret class, or have a semantic bonus on it
// ---------------------------------------------------------------------------
const find = { cls: false, sem: false };
let findHits = new Map(), findKey = "", findCache = { key: "", got: new Map() }; // mod -> { cls: [ids], sem }

function findFor() {
  const b = !spell && (find.cls || find.sem) ? boardItem(boardPick) : null;
  return b && !b.gone && !isModWord(b.w) && freeSlots(b) ? b : null;
}
/** Keep the mods that help this building. Words that do both come first (see runSearch). */
function findMods(list, b) {
  const sems = DB.semanticState === "ready" ? new Map(DB.semantic.bonusesForHost(b.w)) : new Map();
  const useCls = find.cls && !isHidden("classes"), useSem = find.sem && !isHidden("semantic");
  const key = JSON.stringify([DB.revision, DB.semanticState, b.id, b.w, lettersOf(b), modsOn(b).map((m) => [m.w, m.up]), metaOn(b).map((m) => m.w), state.run.relics, state.run.talentsOn && state.run.talents]);
  if (findCache.key !== key) findCache = { key, got: new Map() };
  const had = useCls ? buildingRecord(b).classes : [];
  findHits = new Map();
  return list.filter((r) => {
    if (r.kind !== "MOD") return false;
    const sem = semPct(sems.get(r.word) || 0);
    let cls = NO_CLASSES;
    if (useCls) {
      cls = findCache.got.get(r.word);
      if (!cls) findCache.got.set(r.word, cls = buildingRecord(b, { w: r.word, on: 0 }, sem).classes.filter((c) => !had.includes(c)));
    }
    if (!cls.length && !(useSem && sem)) return false;
    findHits.set(r.word, { cls, sem });
    return true;
  });
}
const findBoth = (r) => { const h = findHits.get(r.word); return h && h.cls.length && h.sem ? 1 : 0; };
function findFlagsHtml(r) {
  const b = findFor(), h = b && findHits.get(r.word);
  return h ? h.cls.map((id) => `<span class="cflag gained" title="${escapeHtml(`Makes ${b.w.toUpperCase()} a ${CLASS_BY_ID[id][1]}: ${CLASS_BY_ID[id][4]}`)}">◆ +${CLASS_BY_ID[id][1]}</span>`).join("") : "";
}
function findButtonsHtml(b, rules) {
  if (!freeSlots(b, rules)) return "";
  const btn = (k, label, tip) => `<button type="button" class="pill toggle small-pill${find[k] ? " on" : ""}" data-find="${k}" aria-pressed="${find[k]}" title="${tip} ${b.w.toUpperCase()}">${label}</button>`;
  const html = (isHidden("classes") ? "" : btn("cls", "◆ ADDS A CLASS", "Only list mods that would add a secret class to")) + (isHidden("semantic") ? "" : btn("sem", "⚭ SEMANTIC BONUS", "Only list mods with a semantic bonus on"));
  return html ? `<div class="b-line"><span class="small muted">Find mods for it:</span>${html}</div>` : "";
}
/** Search again when what we're finding mods for changed. Letting go of the building turns it off. */
function syncFind() {
  const cur = boardItem(boardPick);
  if (!cur || isModWord(cur.w)) find.cls = find.sem = false;
  if (seek && !planFor()) seek = null;
  const b = findFor(), p = b ? null : planFor(), key = b ? `${b.id} ${find.cls} ${find.sem}` : p ? `plan ${p.m.id} ${p.at}` : "", note = $("find-note");
  note.hidden = !b && !p;
  if (p) note.textContent = `${p.ch.toUpperCase()} buildings for ${p.m.w.toUpperCase()} ✕`;
  if (b) note.textContent = `Mods for ${b.w.toUpperCase()} ✕`;
  if (key === findKey) return;
  findKey = key;
  queueMicrotask(() => runSearch(true));
}

// ---------------------------------------------------------------------------
// Spelling one: the Words made box in META mode
// ---------------------------------------------------------------------------
let spell = null; // null, or [{ ch, id }] in the order they were clicked; id 0 is a new building
let metaPick = 0;

const initial = (b) => b.w[0];
const metaText = () => spell.map((s) => s.ch).join("");
/** Buildings that can still join a meta word: each can be in one row and one column. */
const metaFree = () => { const n = new Map(); for (const m of liveMeta()) for (const id of m.on) n.set(id, (n.get(id) || 0) + 1); return boardBuildings().filter((b) => (n.get(b.id) || 0) < 2); };

/** Why the spelled word can't be added, or "". */
function spellProblem() {
  const text = metaText();
  const ids = new Set(spell.map((s) => s.id)), clash = liveMeta().find((m) => m.on.filter((id) => ids.has(id)).length > 1);
  return clash ? `This uses two buildings from ${clash.w.toUpperCase()}. A row and a column can share only one`
    : text.length >= META_MIN && !DB.byWord.has(text) ? `${text.toUpperCase()} isn't a word yet` : "";
}
const spellReady = () => spell.length >= META_MIN && !spellProblem();

function setSpell(on) {
  spell = on ? [] : null;
  boardPick = metaPick = 0;
  $("inp-made").value = "";
  renderBoard();
  if (!on) $("inp-made").focus();
}
function syncMetaMode() {
  const can = boardBuildings().length > 0 && !isHidden("meta_words");
  if (!can) spell = null;
  $("made-mode").hidden = !can;
  for (const b of $("made-mode").children) { const on = (b.dataset.mode === "meta") === !!spell; b.classList.toggle("on", on); b.setAttribute("aria-pressed", on); }
  $("inp-made").placeholder = spell ? "Click buildings…" : "Add by hand…";
  $("inp-made").setAttribute("aria-label", spell ? "Meta word spelled so far" : "Add words made on this level");
  $("inp-made").readOnly = !!spell;
  $("btn-made-add").disabled = !!spell && !spellReady();
}
function spellClick(b) {
  const at = spell.findIndex((s) => s.id === b.id);
  if (at >= 0) spell.splice(at, 1);
  else if (metaFree().includes(b)) spell.push({ ch: initial(b), id: b.id });
  else return toast(`${b.w.toUpperCase()} is already in two meta words, one across and one down`, "err");
  metaPick = 0;
  $("inp-made").value = metaText();
  renderBoard();
}
function addMeta() {
  const why = spellProblem();
  if (why || !spellReady()) return toast(why || "Meta words need 3 or more buildings", "err");
  const list = state.run.meta, w = metaText();
  const m = { id: list.reduce((n, x) => Math.max(n, x.id), 0) + 1, w, on: spell.map((s) => s.id) };
  list.push(m);
  spell = []; // stay ready for the next one
  metaPick = metaPlanned(m) ? m.id : 0; // a plan shows what it still needs
  $("inp-made").value = "";
  boardChanged();
  toast(`${w.toUpperCase()} ${metaPlanned(m) ? "planned" : "added to your meta words"}`, "ok");
}

// ---------------------------------------------------------------------------
// Planning: letters in a meta word for buildings you haven't made yet
// ---------------------------------------------------------------------------
let seek = null; // { id, at }: the planned letter results are narrowed to
let startsCache = { key: "", n: new Map() };

/** First letter -> how many buildings starting with it your available letters can make. */
function rackStarts() {
  const letters = cleanRack($("inp-letters").value), run = state.run;
  if (!letters.length) return new Map();
  const key = JSON.stringify([letters, DB.revision, state.includeTwo, run.levelFilter && run.level && run.level.word, run.made.length]);
  if (startsCache.key !== key) {
    const n = new Map(), check = run.levelFilter ? levelChecker(false) : () => "";
    for (const r of DB.search({ letters, kinds: new Set(["TOWER", "HARVESTER"]), contains: "", starts: "", ends: "", includeTwo: state.includeTwo, minLen: null, maxLen: null })) if (!check(r)) n.set(r.word[0], (n.get(r.word[0]) || 0) + 1);
    startsCache = { key, n };
  }
  return startsCache.n;
}
function newLettersHtml() {
  const n = rackStarts(), text = metaText();
  const chips = [...n.keys()].sort().map((ch) => {
    const word = text + ch, done = word.length >= META_MIN && DB.byWord.has(word);
    return `<button type="button" class="b-new${done ? " done" : ""}" data-new="${ch}" title="${fmtInt(n.get(ch))} ${n.get(ch) === 1 ? "building" : "buildings"} you can make start with ${ch.toUpperCase()}${done ? `. Completes ${word.toUpperCase()}` : ""}">+${ch.toUpperCase()}</button>`;
  }).join("");
  return `<div class="b-row"><span class="field-lbl">Plan a new building</span>${chips || `<span class="small muted">${cleanRack($("inp-letters").value).length ? "Your letters can't make a building." : "Enter your available letters below to use them here."}</span>`}</div>`;
}
function planFor() {
  const m = seek && metaPick === seek.id ? state.run.meta.find((x) => x.id === seek.id) : null;
  return m && m.on[seek.at] === 0 ? { m, at: seek.at, ch: m.w[seek.at] } : null;
}
function fillPlan(m, at, id) {
  if (!metaFree().some((b) => b.id === id)) return toast(`${boardItem(id).w.toUpperCase()} is already in two meta words, one across and one down`, "err");
  const ids = new Set([...m.on, id]), clash = liveMeta().find((x) => x.on.filter((i) => ids.has(i)).length > 1);
  if (clash) return toast(`${m.w.toUpperCase()} would share two buildings with ${clash.w.toUpperCase()}`, "err");
  m.on[at] = id;
  seek = null;
  if (!metaPlanned(m)) { metaPick = 0; toast(`${m.w.toUpperCase()} is complete`, "ok"); }
}

// ---------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------
const givesText = (w) => metaGives(w).map(([stat, op, v]) => `${op === "mult" ? `×${fmtNum(1 + v, 2)}` : `+${fmtNum(v, 2)}`} ${stat === "toughness" ? "HP" : prettyName(stat)}`).join(", ") || "no stat bonus";

/** A ◆ per class on a card; with a mod picked, also what it would add. */
function classPips(r, then) {
  if (!r || isHidden("classes")) return "";
  const n = r.classes.length, plus = then ? then.classes.filter((c) => !r.classes.includes(c)) : [];
  if (!n && !plus.length) return "";
  const tip = [n ? `Secret classes: ${classNames(r.classes).join(", ")}` : "", plus.length ? `This would add ${listText(classNames(plus))}` : ""].filter(Boolean).join("\n");
  return `<span class="b-cls${n >= 3 ? " triple" : ""}" title="${escapeHtml(tip)}">${"◆".repeat(n)}${plus.length ? `<b>+${"◆".repeat(plus.length)}</b>` : ""}</span>`;
}
function classLine(r) {
  if (!r || isHidden("classes")) return "";
  const have = r.classes.map((id) => `<span class="cflag" title="${escapeHtml(CLASS_BY_ID[id][4])}">◆ ${CLASS_BY_ID[id][1]}</span>`).join("");
  const next = r.classes.length < 3 ? nextClass(r) : "";
  return have || next ? `<div class="b-line">${have}${next ? `<span class="small muted">Closest: ${next}</span>` : ""}</div>` : "";
}
function metaRowHtml() {
  const list = state.run.meta;
  if (!list.length || isHidden("meta_words")) return "";
  return `<div class="b-row"><span class="field-lbl">Meta words</span>${list.map((m) => {
    const plan = metaPlanned(m), ok = metaWhole(m), tip = ok || plan ? `${plan ? "Planned. " : ""}Each building gets ${metaReads(m).map(givesText).join(", ")}` : "Broken: one of its buildings is gone";
    const tiles = m.on.map((id, i) => { if (!id) return `<i class="todo">${m.w[i].toUpperCase()}</i>`; const b = boardItem(id), r = DB.byWord.get(b.w); return `<i class="c-${r ? r.meta.cls : "tower"}${b.gone ? " lost" : ""}">${m.w[i].toUpperCase()}</i>`; }).join("");
    return `<button type="button" class="b-meta${m.id === metaPick ? " picked" : ""}${ok || plan ? "" : " broken"}" data-meta="${m.id}" aria-pressed="${m.id === metaPick}" aria-label="Meta word ${m.w.toUpperCase()}${ok ? "" : plan ? ", planned" : ", broken"}" title="${escapeHtml(tip)}">${tiles}</button>`;
  }).join("")}</div>`;
}
function metaActionsHtml() {
  const m = state.run.meta.find((x) => x.id === metaPick);
  if (!m || isHidden("meta_words")) return "";
  const names = m.on.map((id, i) => (id ? boardItem(id).w.toUpperCase() : `${m.w[i].toUpperCase()}…`)).join(" · "), p = planFor();
  const find = m.on.map((id, i) => (id ? "" : `<button type="button" class="pill toggle small-pill${p && p.at === i ? " on" : ""}" data-seek="${i}" aria-pressed="${!!p && p.at === i}" title="List the ${m.w[i].toUpperCase()} buildings you can make. USE puts one here">FIND ${m.w[i].toUpperCase()} BUILDINGS</button>`)).join("");
  const line = metaPlanned(m) || metaWhole(m) ? `Each gets ${escapeHtml(metaReads(m).map(givesText).join(", "))}` : "Broken: one of its buildings is gone.";
  return `<div class="b-row b-actions"><b class="small">${m.w.toUpperCase()}</b><button type="button" class="mini ghost" data-unmeta="${m.id}">REMOVE</button><span class="small muted">${names}</span><span class="small">${line}</span>${find ? `<div class="b-line"><span class="small muted">Still needs:</span>${find}${spell ? "" : `<span class="small muted">or click one you've already made.</span>`}</div>` : ""}</div>`;
}
function spellHtml() {
  const text = metaText(), why = spellProblem();
  const line = !spell.length ? `<span class="small muted">Click buildings, or letters for new ones, in the order they'd stand on the map.</span>`
    : why ? `<span class="small ${why.endsWith("yet") ? "muted" : "b-why"}">${escapeHtml(why)}</span>`
    : spellReady() ? `<span class="small"><b>${text.toUpperCase()}</b> gives each building ${escapeHtml(givesText(text))}</span>`
    : `<span class="small muted">Click one again to take it out.</span>`;
  return `<div class="b-row b-actions">${line}</div>`;
}

function bindMeta() {
  $("find-note").addEventListener("click", () => { find.cls = find.sem = false; seek = null; renderBoard(); });
  $("made-mode").addEventListener("click", (e) => { const b = e.target.closest("[data-mode]"); if (b && (b.dataset.mode === "meta") !== !!spell) setSpell(!spell); });
  $("board").addEventListener("click", (e) => {
    const b = e.target.closest("[data-meta], [data-unmeta], [data-find], [data-new], [data-unplan], [data-seek]");
    if (!b) return;
    if (b.dataset.new || b.dataset.unplan) {
      if (b.dataset.new) spell.push({ ch: b.dataset.new, id: 0 }); else spell.splice(+b.dataset.unplan, 1);
      metaPick = 0;
      $("inp-made").value = metaText();
      return renderBoard();
    }
    if (b.dataset.seek) { const at = +b.dataset.seek, p = planFor(); seek = p && p.at === at ? null : { id: metaPick, at }; state.applied = formSnapshot(); updatePending(); return renderBoard(); }
    if (b.dataset.find) { find[b.dataset.find] = !find[b.dataset.find]; return renderBoard(); }
    if (b.dataset.unmeta) { state.run.meta = state.run.meta.filter((m) => m.id !== +b.dataset.unmeta); metaPick = 0; return boardChanged(); }
    metaPick = metaPick === +b.dataset.meta ? 0 : +b.dataset.meta;
    boardPick = 0;
    renderBoard();
  });
}
