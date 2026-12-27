/* Your board: the buildings made on this level and the mods on each. Loaded after extras.js, before app.js.

   state.run.made is the one list behind it, in the order the words were made:
   { id, w, on, gone, slot3, start, one, up }
   - on:    for a mod, the id of the building it sits on (0 = not placed)
   - gone:  destroyed or deleted in the game; still counts as a word made
   - slot3: has the major quest's bonus slot
   - start: a starting building; one: cursed with a single mod slot
   - up:    the letter upgrades it was made with, { letter: [key, tier, value] }; null = not known yet.
            The game stores these on a word when it's formed (LetterBuffs.Snapshot), so later ones don't change it

   Slot rules follow the game's Building.SlotCount, LevelModCap and CanAttach. */

const madeItem = (id, w, extra) => ({ id, w, on: 0, gone: false, slot3: false, start: false, one: false, up: null, ...extra });
/** The letter upgrades you have now, including ones picked while the upgrades dialog is still open. */
const lettersNow = () => statsLate || DB.activeUpgrades;
const pickLetters = (w, from) => Object.fromEntries([...new Set(w)].filter((ch) => from[ch]).map((ch) => [ch, from[ch].slice()]));
// Starting buildings never have any: the game gives them an empty snapshot (GiveLoadoutUnits, MakeStarter).
const lettersOf = (m) => m.start ? {} : m.up || pickLetters(m.w, DB.activeUpgrades);
function readLetters(up, w) {
  if (!up || typeof up !== "object" || Array.isArray(up)) return null;
  return Object.fromEntries(Object.entries(up).filter(([ch, v]) => /^[a-z]$/.test(ch) && w.includes(ch) && Array.isArray(v) && typeof v[0] === "string" && [1, 2, 3].includes(v[1]) && v[2] > 0));
}
/** Words saved before upgrades were kept with them: take the ones you have now. Returns whether anything changed. */
function settleLetters() {
  const unknown = state.run.made.filter((m) => !m.up);
  for (const m of unknown) m.up = pickLetters(m.w, DB.activeUpgrades);
  return unknown.length > 0;
}
/** A fresh copy of a made word's record with the letter upgrades it was made with, and no run bonuses yet. */
function madeRecord(m) {
  const rec = DB.byWord.get(m.w);
  if (!rec) return null;
  const r = Object.assign(Object.create(Object.getPrototypeOf(rec)), rec), up = lettersOf(m);
  if (r._snapshot) SNAPSHOT_FIELDS.forEach((f, i) => { r[f] = r._snapshot[i]; });
  else r._snapshot = SNAPSHOT_FIELDS.map((f) => r[f]);
  r.hasLetterUpgrade = r.hasRun = false;
  if (Object.keys(up).length) r.applyLetterUpgrades(up);
  return r;
}
const madeWords = () => state.run.made.map((m) => m.w);

/** Saved list -> clean list. Older saves only had the words. */
function readMade(raw) {
  const isWord = (w) => typeof w === "string" && /^[a-z]+$/.test(w);
  if (!Array.isArray(raw.made)) return (Array.isArray(raw.words) ? raw.words : []).filter(isWord).map((w, i) => madeItem(i + 1, w));
  const seen = new Set(), out = [];
  for (const m of raw.made) {
    if (!m || !isWord(m.w) || !Number.isInteger(m.id) || m.id < 1 || seen.has(m.id)) continue;
    seen.add(m.id);
    out.push(madeItem(m.id, m.w, { on: Number.isInteger(m.on) ? m.on : 0, gone: !!m.gone, slot3: !!m.slot3, start: !!m.start, one: !!m.one, up: readLetters(m.up, m.w) }));
  }
  for (const m of out) if (m.on && !seen.has(m.on)) m.on = 0;
  return out;
}
function addMade(words) {
  const made = state.run.made;
  let id = made.reduce((n, m) => Math.max(n, m.id), 0);
  for (const w of words) {
    made.push(madeItem(++id, w, { start: state.run.starterOnly && !isModWord(w), up: pickLetters(w, lettersNow()) }));
    const plan = isModWord(w) ? null : planFor();
    if (plan && plan.ch === w[0]) fillPlan(plan.m, plan.at, id);
  }
}

// ---------------------------------------------------------------------------
// Slots
// ---------------------------------------------------------------------------
const isModWord = (w) => { const r = DB.byWord.get(w); return !!r && r.kind === "MOD"; };
const isTowerWord = (w) => { const r = DB.byWord.get(w); return !!r && r.kind === "TOWER"; };
const boardItem = (id) => state.run.made.find((m) => m.id === id);
const boardBuildings = () => state.run.made.filter((m) => !m.gone && !isModWord(m.w));
const looseMods = () => state.run.made.filter((m) => !m.gone && !m.on && isModWord(m.w));
const modsOn = (b) => state.run.made.filter((m) => m.on === b.id && !m.gone);

function slotRules() {
  const descs = state.run.level ? state.run.level.descs : [], has = (re) => descs.some((d) => re.test(d));
  const limit = descs.map((d) => /^Only (\d+) of your towers can hold modifiers/.exec(d)).find(Boolean);
  return { one: has(/^Towers can hold only 1 modifier/), startOne: has(/^Starting towers can only hold one mod/), towers: limit ? +limit[1] : 0, back: has(/\(mods (are )?return/) };
}
function slotsOf(b, rules = slotRules()) {
  const capped = b.one || (isTowerWord(b.w) && (rules.one || (rules.startOne && b.start)));
  return (capped ? 1 : 2) + (b.slot3 ? 1 : 0);
}
/** Slots a mod could go in right now, and why not when there are none. */
function freeSlots(b, rules = slotRules()) {
  const used = modsOn(b).length;
  if (!used && rules.towers && isTowerWord(b.w) && boardBuildings().filter((x) => isTowerWord(x.w) && modsOn(x).length).length >= rules.towers) return 0;
  return Math.max(0, slotsOf(b, rules) - used);
}
function whyNoSlot(b) {
  const rules = slotRules(), name = b.w.toUpperCase();
  return rules.towers && !modsOn(b).length ? `Only ${rules.towers} towers can hold mods on this level` : `${name} has no free mod slot`;
}

// ---------------------------------------------------------------------------
// Building limits, as GameController.TryPlaceStructure checks them. Every building made counts until it's GONE.
// ---------------------------------------------------------------------------
const NEAR_LIMIT = 2; // the game starts warning with this many spots left (BuildLimitCallout)
function buildLimits() {
  const run = state.run, descs = run.level ? run.level.descs : [], all = boardBuildings();
  const low = descs.map((d) => /^Your building limit is (\d+)/.exec(d)).find(Boolean);
  const towers = all.filter((b) => isTowerWord(b.w)).length;
  return {
    built: all.length, max: (low ? +low[1] : 30) + communalValue("build_limit"),
    towers, harvesters: all.length - towers, capped: descs.some((d) => /^You cannot have more towers than harvesters/.test(d)),
  };
}
/** Warnings under Results when you're close to a limit on buildings. */
function renderLimits() {
  const { built, max, towers, harvesters, capped } = buildLimits(), left = max - built, spare = harvesters - towers, notes = [];
  const n = (c, one) => `${c} ${one}${c === 1 ? "" : "s"}`;
  if (left <= NEAR_LIMIT) {
    const text = left > 0 ? `Room for ${left} more.` : left === 0 ? "You can't place another until one is gone." : "That's over the limit. Click any you no longer have and mark them GONE.";
    const ask = communalValue("build_limit") ? "" : ` <button type="button" class="linkish" title="This communal talent raises the limit. Set its level in Upgrades">Have EXPANSIVE?</button>`;
    notes.push([left > 0, `<b>${built} / ${max} buildings.</b> ${text}${ask}`]);
  }
  if (capped && spare <= NEAR_LIMIT) {
    const have = `<b>${n(towers, "tower")}, ${n(harvesters, "harvester")}.</b>`;
    notes.push([spare > 0, spare > 0 ? `${have} Room for ${n(spare, "more tower")} before you need another harvester.` : `${have} Place ${n(1 - spare, towers ? "more harvester" : "harvester")} before your ${towers ? "next" : "first"} tower.`]);
  }
  const el = $("limit-notes");
  el.hidden = !notes.length;
  el.innerHTML = notes.map(([near, html]) => `<div class="limit-note${near ? "" : " full"}"><span aria-hidden="true">⚠</span><span>${html}</span></div>`).join("");
}

/** Words whose semantic matches still matter: mods not placed yet, and buildings with room. */
function openWords() {
  const rules = slotRules();
  return [...new Set([...looseMods(), ...boardBuildings().filter((b) => freeSlots(b, rules))].map((m) => m.w))];
}

// Looked up from the building's side, as the game does: the mod's side is an estimate.
const semByHost = new Map(); // building -> Map(mod -> pct)
function boardSem(mod, host, always = false) {
  if ((!always && isHidden("semantic")) || DB.semanticState !== "ready") return 0;
  if (!semByHost.has(host)) semByHost.set(host, new Map(DB.semantic.bonusesForHost(host)));
  return semPct(semByHost.get(host).get(mod) || 0);
}

// Quests the board can count by itself.
const BOARD_QUESTS = {
  MetaWord8Plus: () => (liveMeta().some((m) => m.w.length >= 8) ? 1 : 0),
  ThreeClassBuildings: () => boardBuildings().filter((b) => { const r = buildingRecord(b); return r && r.classes.length >= 3; }).length,
  AllBuildings2Mods: () => boardBuildings().filter((b) => modsOn(b).length >= 2).length,
  ControlThreeSame: () => {
    const n = new Map();
    for (const b of boardBuildings()) n.set(b.w, (n.get(b.w) || 0) + 1);
    return Math.max(0, ...n.values());
  },
};

// ---------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------
let boardPick = 0; // id of the picked building or mod

function renderBoard() {
  const el = $("board"), made = state.run.made, rules = slotRules();
  const hadFocus = el.contains(document.activeElement) ? document.activeElement.dataset : null;
  const pick = boardItem(boardPick);
  if (!pick || pick.gone) boardPick = 0;
  const cur = boardItem(boardPick), curMod = cur && isModWord(cur.w) ? cur : null, curB = cur && !curMod ? cur : null;
  const builds = boardBuildings(), loose = looseMods(), gone = made.filter((m) => m.gone && !(m.on && isModWord(m.w)));
  if (spell) state.boardShut = false;
  el.hidden = !made.length || state.boardShut;
  const fold = $("btn-board");
  fold.hidden = !made.length;
  fold.textContent = state.boardShut ? `▸ ${builds.length + loose.length}` : "▾";
  fold.title = state.boardShut ? "Show your buildings" : "Hide your buildings";
  fold.setAttribute("aria-label", fold.title);
  fold.setAttribute("aria-expanded", String(!state.boardShut));
  const cross = state.run.meta.find((m) => m.id === metaPick), free = spell ? new Set(metaFree()) : null;

  const pct = (n) => (n ? `<span class="b-pct">⚭ +${n}%</span>` : "");
  const modBtn = (m, bonus, glow, tip = "") => `<button type="button"${tip ? ` title="${tip}"` : ""} class="b-mod${m.id === boardPick ? " picked" : ""}${glow ? " fits" : ""}" data-item="${m.id}" aria-pressed="${m.id === boardPick}"><span>${madeNameHtml(m)}</span>${pct(bonus)}</button>`;
  const cards = builds.map((b) => {
    const rec = DB.byWord.get(b.w), on = modsOn(b), open = freeSlots(b, rules), name = b.w.toUpperCase();
    const fits = curMod && curMod.on !== b.id && open, bonus = fits ? boardSem(curMod.w, b.w) : 0;
    const empty = Array.from({ length: open }, (_, i) => `<button type="button" class="b-slot" data-item="${b.id}" aria-label="Empty mod slot on ${name}">${fits && !i ? (bonus ? pct(bonus) : "+") : ""}</button>`).join("");
    if (spell) {
      const at = spell.findIndex((s) => s.id === b.id);
      return `<button type="button" class="b-card b-letter c-${rec ? rec.meta.cls : "tower"}${cross ? (cross.on.includes(b.id) ? " inmeta" : " dim") : at >= 0 ? " picked" : free.has(b) ? "" : " dim"}" data-item="${b.id}" aria-pressed="${at >= 0}"><b>${name[0]}</b>${name.slice(1)}${at >= 0 ? `<span class="b-at">${at + 1}</span>` : ""}</button>`;
    }
    const star = b.start || rules.startOne ? `<button type="button" class="b-star${b.start ? " on" : ""}" data-star="${b.id}" aria-pressed="${b.start}" aria-label="${name} is a starting building" title="${b.start ? "Starting building" : "Mark as a starting building"}${rules.startOne ? (isTowerWord(b.w) ? ": starting towers hold one mod on this level" : ": harvesters keep both mod slots") : ""}">${b.start ? "★" : "☆"}</button>` : "";
    const own = buildingRecord(b), then = fits ? buildingRecord(b, curMod) : null;
    const cls = `b-card c-${rec ? rec.meta.cls : "tower"}${b.id === boardPick ? " picked" : ""}${fits ? " fits" : ""}${bonus ? " bonus" : ""}${curMod && !fits && curMod.on !== b.id ? " dim" : ""}${open ? "" : " full"}${cross ? (cross.on.includes(b.id) ? " inmeta" : " dim") : ""}`;
    return `<div class="${cls}">${star}<button type="button" class="b-name" data-item="${b.id}" aria-pressed="${b.id === boardPick}">${madeNameHtml(b)}</button>${classPips(own, then)}${on.map((m) => { const n = boardSem(m.w, b.w); return modBtn(m, 0, false, n ? `Semantic bonus with ${name}: +${n}%` : ""); }).join("")}${empty}</div>`;
  }).join("") + (spell ? spell.map((s, i) => (s.id ? "" : `<button type="button" class="b-card b-letter b-plan" data-unplan="${i}" title="Take this letter out"><b>${s.ch.toUpperCase()}</b>new<span class="b-at">${i + 1}</span></button>`)).join("") : "");
  const canAdd = curB && freeSlots(curB, rules) > 0;
  el.innerHTML = `${builds.length ? `<div class="b-row"><span class="field-lbl">Buildings</span>${cards}</div>${!spell && rules.startOne && !builds.some((b) => b.start) ? `<div class="small b-hint">Click ☆ on the buildings you started with. Starting towers hold one mod on this level; harvesters still hold two.</div>` : ""}` : ""}
    ${spell ? newLettersHtml() : ""}
    ${metaRowHtml()}
    ${spell && !cross ? spellHtml() : ""}
    ${loose.length && !spell ? `<div class="b-row"><span class="field-lbl">Unplaced mods</span>${loose.map((m) => modBtn(m, canAdd ? boardSem(m.w, curB.w) : 0, canAdd)).join("")}</div>` : ""}
    ${cur ? boardActionsHtml(cur, !!curMod, rules) : metaActionsHtml()}
    ${gone.length ? `<div class="b-row tiny muted"><span>Gone:</span>${gone.map((m) => `<button type="button" class="linkish" data-back="${m.id}" title="Put ${m.w.toUpperCase()} back on the board">${m.w.toUpperCase()}</button>`).join("")}</div>` : ""}`;
  syncMetaMode();
  syncFind();
  renderLimits();
  if (hadFocus) {
    const same = hadFocus.item ? `[data-item="${hadFocus.item}"]` : hadFocus.act ? `[data-act="${hadFocus.act}"]` : hadFocus.up ? `[data-up="${hadFocus.up}"]` : hadFocus.star ? `[data-star="${hadFocus.star}"]` : hadFocus.find ? `[data-find="${hadFocus.find}"]` : "";
    const next = (same && el.querySelector(same)) || (boardPick && el.querySelector(`[data-item="${boardPick}"]`)) || el.querySelector("button");
    if (next) next.focus({ preventScroll: true });
  }
}

const letterTier = (tier) => (DB.upgrades ? DB.upgrades.tierInfo(tier) : DEFAULT_TIERS[tier] || DEFAULT_TIERS[1]);
const letterText = ([key, , val]) => (DB.upgrades ? `${DB.upgrades.formatValue(key, val)} ${DB.upgrades.buffLabel(key)}` : `+${fmtNum(val, 2)} ${prettyName(key)}`);
/** The word with the letters that were upgraded when it was made in their tier colors. */
function madeNameHtml(m) {
  const up = lettersOf(m);
  return [...m.w].map((ch) => { const t = up[ch] && letterTier(up[ch][1]); return t ? `<span class="upg-ch" style="background:${t.color};border-color:${t.border}">${ch.toUpperCase()}</span>` : ch.toUpperCase(); }).join("");
}
/** Letter upgrades the picked word has, or could have had. */
function letterLineHtml(m) {
  if (m.start) return Object.keys(lettersNow()).some((ch) => m.w.includes(ch)) ? `<div class="b-line"><span class="small muted">Starting buildings don't get letter upgrades.</span></div>` : "";
  const up = lettersOf(m), now = lettersNow();
  const chips = [...new Set(m.w)].filter((ch) => up[ch] || now[ch]).map((ch) => {
    const on = !!up[ch], v = up[ch] || now[ch], t = letterTier(v[1]);
    return `<button type="button" class="b-up${on ? " on" : ""}" data-up="${ch}" aria-pressed="${on}"${on ? ` style="background:${t.color};border-color:${t.border}"` : ""} title="${on ? "It was made with this upgrade. Click if it wasn't" : "It was made before this upgrade. Click if it wasn't"}">${on ? "✓ " : ""}${ch.toUpperCase()}: ${escapeHtml(letterText(v))}</button>`;
  });
  return chips.length ? `<div class="b-line"><span class="small muted">Letters when it was made:</span>${chips.join("")}</div>` : "";
}

function boardActionsHtml(cur, isMod, rules) {
  const name = cur.w.toUpperCase(), rec = DB.byWord.get(cur.w), acts = [];
  const toggle = (act, label, on, tip) => acts.push(`<button type="button" class="pill toggle small-pill${on ? " on" : ""}" data-act="${act}" aria-pressed="${on}" title="${tip}">${label}</button>`);
  const button = (act, label, tip) => acts.push(`<button type="button" class="mini ghost" data-act="${act}" title="${tip}">${label}</button>`);
  let hint = "";
  if (isMod) {
    const room = boardBuildings().some((b) => b.id !== cur.on && freeSlots(b, rules));
    const host = cur.on && boardItem(cur.on), n = host ? boardSem(cur.w, host.w) : 0;
    hint = (n ? `Semantic bonus with ${host.w.toUpperCase()}: +${n}%. ` : "") + (room ? `Click a building to put ${name} on it.` : "No building has a free mod slot.");
    if (cur.on) button("unplace", "TAKE OFF", "Move it back to your unplaced mods");
  } else {
    if (freeSlots(cur, rules)) hint = looseMods().length ? `Click a mod to put it on ${name}.` : "";
    else hint = `${whyNoSlot(cur)}.`;
    toggle("slot3", "3RD SLOT", cur.slot3, "Has the bonus mod slot from a major quest");
    toggle("start", "★ STARTING", cur.start, "You brought this building into the level");
    if (rec && rec.isCursed && !isHidden("curse")) toggle("one", "ONE-SLOT CURSE", cur.one, "Its curse leaves it one mod slot");
    button("gone", "GONE", `Destroyed or deleted in the game. It stays in your words made.${rules.back ? " Its mods come back to you on this level." : ""}`);
  }
  button("remove", "REMOVE", "Added by mistake: take the word off your list");
  return `<div class="b-row b-actions"><b class="small">${name}</b>${acts.join("")}${hint ? `<span class="small muted">${hint}</span>` : ""}${letterLineHtml(cur)}${isMod ? "" : classLine(buildingRecord(cur)) + findButtonsHtml(cur, rules)}</div>`;
}

// ---------------------------------------------------------------------------
// Changing it
// ---------------------------------------------------------------------------
/** Mods moved or slots changed: the words are the same, but what matches is not. */
function boardChanged() {
  saveRun();
  renderBoard();
  renderQuestCounts();
  refreshSemantic();
}
function placeMod(mod, b) {
  if (!freeSlots(b)) return toast(whyNoSlot(b), "err");
  mod.on = b.id;
  // Keep a picked building picked while it can take another mod.
  if (boardPick === mod.id || !freeSlots(b) || !looseMods().length) boardPick = 0;
  boardChanged();
}
function boardClick(id) {
  const item = boardItem(id), cur = boardItem(boardPick);
  if (!item) return;
  if (spell) return spellClick(item);
  const plan = state.run.meta.find((m) => m.id === metaPick), gap = plan && !isModWord(item.w) ? plan.on.findIndex((x, i) => !x && plan.w[i] === item.w[0]) : -1;
  if (gap >= 0 && !plan.on.includes(item.id)) { fillPlan(plan, gap, item.id); return boardChanged(); }
  metaPick = 0;
  if (cur && cur !== item) {
    const mod = isModWord(cur.w), other = isModWord(item.w);
    if (mod && !other && cur.on !== item.id) return placeMod(cur, item);
    if (!mod && other && !item.on) return placeMod(item, cur);
  }
  boardPick = boardPick === id ? 0 : id;
  renderBoard();
}
function boardAction(act) {
  const cur = boardItem(boardPick), run = state.run;
  if (!cur) return;
  if (act === "slot3" || act === "start" || act === "one") { cur[act] = !cur[act]; return boardChanged(); }
  if (act === "unplace") { cur.on = 0; return boardChanged(); }
  const mods = modsOn(cur);
  boardPick = 0;
  if (act === "gone") {
    cur.gone = true;
    for (const m of mods) if (slotRules().back) m.on = 0; else m.gone = true;
    return boardChanged();
  }
  // remove
  for (const m of run.made) if (m.on === cur.id) { m.on = 0; m.gone = false; }
  run.made = run.made.filter((m) => m !== cur);
  run.meta = run.meta.filter((m) => !m.on.includes(cur.id));
  madeWordsChanged();
}
function bindBoard() {
  $("btn-board").addEventListener("click", () => { state.boardShut = !state.boardShut; if (state.boardShut) { spell = null; boardPick = metaPick = 0; } savePrefs(); renderBoard(); });
  bindMeta();
  let sure = 0;
  const clear = $("btn-made-clear"), calm = () => { clearTimeout(sure); sure = 0; clear.textContent = "CLEAR"; };
  $("board").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.item) return boardClick(+b.dataset.item);
    if (b.dataset.star) { const m = boardItem(+b.dataset.star); m.start = !m.start; return boardChanged(); }
    if (b.dataset.act) return boardAction(b.dataset.act);
    if (b.dataset.up) {
      const m = boardItem(boardPick), ch = b.dataset.up;
      if (!m) return;
      const up = { ...lettersOf(m) };
      if (up[ch]) delete up[ch]; else if (lettersNow()[ch]) up[ch] = lettersNow()[ch].slice();
      m.up = up;
      return boardChanged();
    }
    if (!b.dataset.back) return; // meta words: see bindMeta
    const back = boardItem(+b.dataset.back);
    if (!back) return;
    back.gone = false;
    for (const m of state.run.made) if (m.on === back.id) m.gone = false;
    boardChanged();
  });
  // Clearing loses every placement, so it takes a second click.
  clear.addEventListener("click", () => {
    if (!sure) { clear.textContent = "CLEAR ALL?"; sure = setTimeout(calm, 4000); return; }
    calm();
    state.run.made = [];
    state.run.meta = [];
    spell = null;
    madeWordsChanged();
  });
}
