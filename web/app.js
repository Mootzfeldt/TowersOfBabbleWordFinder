/* Towers of Babble Word Finder: the program's interface, shown in its window by wordfinder/webapp.py.
 * Search, sorting, stat filters, clever mode, letter upgrades, semantic bonuses, favorites and used words. */
"use strict";

// ---------------------------------------------------------------------------
// Constants (mirror wordfinder/config.py)
// ---------------------------------------------------------------------------
const PAGE_SIZE = 200;
const SEMANTIC_PAGE_SIZE = 60;
const STORE = {
  favorites: "tob-word-finder:favorites",
  used: "tob-word-finder:used-words",
  prefs: "tob-word-finder:prefs",
  upgrades: "tob-word-finder:letter-upgrades",
  dictionary: "tob-word-finder:dictionary-url",
};

const KIND_META = {
  TOWER: { display: "tower", cls: "tower", color: "#FF5604" },
  MOD: { display: "mod", cls: "mod", color: "#e858a8" },
  HARVESTER: { display: "harvester", cls: "harvester", color: "#1E7D32" },
  CURSED: { display: "cursed", cls: "cursed", color: "#6e13be" },
};

const RESOURCE_COLORS = {
  ore: ["O", "#303030", "#AAAAAA"],
  crystal: ["C", "#1565c0", "#BBDEFB"], // the quest blue
  wood: ["W", "#2e7d32", "#C8E6C9"], // the quest green
};

const TOWER_DEFAULTS = { damage: 5, range: 4, attackInterval: 1, attackSpeed: 2, health: 100, armor: 1, dps: 5.5 };
const HARVESTER_DEFAULTS = { health: 120, armor: 0, harvestAmount: 2, harvestInterval: 3.2, harvestTypes: 1, harvestRange: 3 };

const RESOURCE_FILTER_OPTIONS = [["res:ore", "Ore", "ore"], ["res:wood", "Wood", "wood"], ["res:crystal", "Crystal", "crystal"]];

const DISPLAY_NAMES = {
  curse: "Curse", damage: "Damage", dps: "DPS",
  dmg_buff_aura: "Damage Aura", attack_speed: "Attack Speed",
  firerate_buff_aura: "Atk Spd Aura", toughness: "HP", health: "HP",
  heal_aura: "Heal Aura", armor: "Armor", armor_buff_aura: "Armor Aura",
  crit: "Crit", range: "Range", burn: "Burn", burn_aura: "Burn Aura",
  poison: "Poison", slow: "Slow", slow_aura: "Slow Aura",
  knockback: "Knockback", stun: "Stun", multishot: "Multishot",
  pierce: "Pierce", armor_shred: "Shred", splash: "Splash", chain: "Chain",
  "res:ore": "Resource Ore", "res:crystal": "Resource Crystal", "res:wood": "Resource Wood",
  harvest_amount: "Harvest Amount", harvest_speed: "Harvest Speed",
  harvest_reduce: "Harvest Interval",
  harvest_rate: "Harvest Rate", harvest_types: "Resource Types",
  multi_harvest: "Multi Harvest", harvest_aura: "Harvest Aura",
  base_range: "This tower has base range 1.", base_health: "This tower has base health 1.",
  no_healing: "This tower cannot benefit from any healing.", one_mod_slot: "This tower can hold only 1 modifier.",
  no_nearby_buildings: "Cannot be placed within range of friendly buildings.",
  no_nearby_resources: "Cannot be placed within range of resource nodes.",
};

// [key, label, active background]
const STAT_FILTERS = [
  ["toughness", "HEALTH", "#2A732E"], ["armor", "ARMOR", "#835C4F"], ["damage", "DAMAGE", "#C22727"],
  ["attack_speed", "ATTACK SPEED", "#9C2ACC"], ["range", "RANGE", "#1564BE"], ["multishot", "MULTISHOT", "#A44B07"],
  ["splash", "SPLASH", "#155FD2"], ["chain", "CHAIN", "#7D6100"], ["pierce", "PIERCE", "#C21862"],
  ["crit", "CRIT", "#AC4500"], ["poison", "POISON", "#237429"], ["slow", "SLOW", "#1564BE"],
  ["stun", "STUN", "#676900"], ["knockback", "KNOCKBACK", "#BF1871"], ["armor_shred", "SHRED", "#A84800"],
  ["dmg_buff_aura", "DAMAGE AURA", "#C51F1F"], ["firerate_buff_aura", "ATTACK SPEED AURA", "#962AD7"],
  ["armor_buff_aura", "ARMOR AURA", "#835C50"], ["heal_aura", "HEAL AURA", "#2C732F"],
  ["slow_aura", "SLOW AURA", "#155FD2"], ["burn_aura", "BURN AURA", "#C22727"],
  ["harvest_amount", "HARVEST AMOUNT", "#457024"], ["harvest_speed", "HARVEST SPEED", "#4E6E2F"],
  ["multi_harvest", "MULTI HARVEST", "#2A732E"], ["harvest_aura", "HARVEST AURA", "#237429"],
  ["curse", "CURSE", "#962AD7"], ["dps", "DPS", "#B71C1C"], ["class", "SECRET CLASS", "#4527A0"],
];
const HIDDEN_STAT_CHIPS = new Set(["dps"]); // DPS is a Sort by option instead of a chip
const SORT_MODES = ["value", "alphabetical", "length", "dps"];
const STAT_FILTER_TOOLTIPS = {
  dps: "Not a stat found in the game — an approximation based on Damage, Attack Speed, and Crit.",
  class: "Towers and harvesters that get a secret class as soon as they are placed, with your current upgrades.",
};
const BIT = Object.fromEntries(STAT_FILTERS.map(([k], i) => [k, 1 << i]));

const SCRABBLE_POINTS = {
  a: 1, b: 3, c: 3, d: 2, e: 1, f: 4, g: 2, h: 4, i: 1, j: 8, k: 5, l: 1, m: 3,
  n: 1, o: 1, p: 3, q: 10, r: 1, s: 1, t: 1, u: 1, v: 4, w: 4, x: 8, y: 4, z: 10,
};
const WORD_VALUE_LENGTH_WEIGHT = 1.5;

// Exact thresholds from SticksAndStones.Meta.LevelMods.DifficultyOf & PlayerRank.TierName
const DIFFICULTY_THRESHOLDS = [
  [13, "Normal"], [17, "Intermediate"], [21, "Advanced"], [26, "Hard"],
  [31, "Very Hard"], [36, "Nightmare"], [42, "Abyssal"],
];
const DIFFICULTY_TOP_TIER = "Void";
const DIFFICULTY_COLORS = {
  Normal: "#2E7D32", Intermediate: "#1565C0", Advanced: "#00838F", Hard: "#E65100",
  "Very Hard": "#C62828", Nightmare: "#8E24AA", Abyssal: "#4A148C", Void: "#1A1A1A",
};

const DEFAULT_DICTIONARY_URL = "https://onelook.com/?w=";

// Exact tier metadata from SticksAndStones.Sim.LetterBuffs & GameController
const DEFAULT_TIERS = {
  1: { name: "Silver", mult: 1.0, color: "#C7CFD9", border: "#8F9AA8", text: "#111111" },
  2: { name: "Gold", mult: 1.6, color: "#F2C24D", border: "#B8860B", text: "#111111" },
  3: { name: "Diamond", mult: 2.65, color: "#8CD9FF", border: "#2B8CC4", text: "#111111" },
};

// Cursed-word generation from cursed_words.txt (wordfinder/game_extractor.py defaults)
const CURSE_CONSTANTS = { coef: 1.05, lengthExp: 1.0, anchorWord: "sus", anchorValue: 35, curseExp: 0.66, bonusScale: 1.3 };
const CURSE_EFFECTS = ["base_range", "base_health", "no_healing", "one_mod_slot", "no_nearby_buildings", "no_nearby_resources"];

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
const $ = (id) => document.getElementById(id);
const nf = new Intl.NumberFormat("en-US");
const fmtInt = (n) => nf.format(n);
const cmpStr = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

function lighten(color, amount = 0.82) {
  const ch = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
  return "#" + ch.map((c) => Math.round(c + (255 - c) * amount).toString(16).padStart(2, "0")).join("");
}

/** Python's round(): round half to even. */
function pyRound(x) {
  const r = Math.round(x);
  return Math.abs(x - Math.trunc(x)) === 0.5 && r % 2 !== 0 ? r - 1 : r;
}

/** Python's str.title() after replacing underscores. */
const titleWords = (s) => s.replace(/[A-Za-z]+/g, (w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase());
const prettyName = (key) => DISPLAY_NAMES[key] || titleWords(key.replace(/_/g, " "));
/** "A", "A and B", or "A, B, and C". */
const listText = (list) => (list.length < 3 ? list.join(" and ") : `${list.slice(0, -1).join(", ")}, and ${list[list.length - 1]}`);
const titleCase = (s) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();

function fmtNum(val, decimals = 2) {
  if (val === null || val === undefined || Number.isNaN(val)) return "—";
  if (Math.abs(val - Math.round(val)) < 1e-6) return String(Math.round(val));
  // Match Python's float formatting: exact ties round half to even (toFixed rounds them up).
  const exact = Math.abs(val).toFixed(Math.min(100, decimals + 60)); // exact decimal expansion of the double
  const dot = exact.indexOf(".");
  if (/^50*$/.test(exact.slice(dot + 1 + decimals))) {
    const n = Number(exact.slice(0, dot) + exact.slice(dot + 1, dot + 1 + decimals));
    val = (Math.sign(val) * (n % 2 ? n + 1 : n)) / 10 ** decimals;
  }
  let s = val.toFixed(decimals);
  if (s.includes(".")) s = s.replace(/0+$/, "").replace(/\.$/, "");
  return s === "-0" ? "0" : s;
}

const critChanceFromStat = (stat) => 0.1 + 0.4 * Math.min(1, Math.max(0, stat / 1000));
const critMultiplierFromStat = (stat) => 1 + (0.1 + (7 * stat) / 1000) / critChanceFromStat(stat);
const formatCritSummary = (stat) => `${fmtNum(critChanceFromStat(stat) * 100, 0)}% x${fmtNum(critMultiplierFromStat(stat), 1)}`;
const attacksPerSecondFrom = (speed) => Math.pow((speed > 0.01 ? speed : 0.01) / 2, 0.78);

const computeWordValue = (scrabble, length) => scrabble + WORD_VALUE_LENGTH_WEIGHT * length;

function normalizeKind(raw) {
  const k = String(raw || "TOWER").toUpperCase();
  if (k.startsWith("MODIFIER") || k === "MOD") return "MOD";
  return k === "HARVESTER" ? "HARVESTER" : "TOWER";
}

const isRackChar = (ch) => (ch >= "a" && ch <= "z") || ch === "?" || ch === "*";
const cleanRack = (s) => [...String(s).toLowerCase()].filter(isRackChar).join("");
const cleanLetters = (s) => [...String(s).toLowerCase()].filter((ch) => ch >= "a" && ch <= "z").join("");
const optNum = (v) => (v === undefined || v === null ? null : Number(v));
const scrabbleSum = (w) => [...w].reduce((s, ch) => s + (SCRABBLE_POINTS[ch] || 0), 0);

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

/**
 * Matcher for the Starts / Ends fields (anchor "start" / "end") and Contains + IN ORDER
 * (anchor "any"), or null when empty. Letters match themselves,
 * `*` matches any run of letters (including none) and `?` matches exactly one letter,
 * e.g. Starts "s*t" = starts with S and has a T later; Ends "?ing" = at least one letter before ING.
 */
function affixMatcher(raw, anchor) {
  const pat = [...String(raw).toLowerCase()].filter((ch) => (ch >= "a" && ch <= "z") || ch === "*" || ch === "?").join("");
  // A * on the open side changes nothing, and a run of stars is the same as one.
  let core = pat.replace(/\*+/g, "*");
  if (anchor !== "end") core = core.replace(/\*$/, "");
  if (anchor !== "start") core = core.replace(/^\*/, "");
  if (!core) return null;
  if (!/[*?]/.test(core)) {
    if (anchor === "start") return (w) => w.startsWith(core);
    if (anchor === "end") return (w) => w.endsWith(core);
    return (w) => w.includes(core);
  }
  const body = core.replace(/\*/g, ".*").replace(/\?/g, ".");
  const re = new RegExp(anchor === "start" ? `^${body}` : anchor === "end" ? `${body}$` : body);
  return (w) => re.test(w);
}

function letterCounts(word) {
  const counts = new Uint8Array(26);
  for (let i = 0; i < word.length; i++) {
    const o = word.charCodeAt(i) - 97;
    if (o >= 0 && o < 26) counts[o]++;
  }
  return counts;
}

/** Matcher for words that can be made from `letters` (? and * are one blank each), or null if no letters were entered. */
function rackMatcher(letters) {
  const avail = cleanRack(letters);
  if (!avail) return null;
  let wildcards = 0, rackMask = 0;
  const rackCounts = new Uint8Array(26);
  for (const ch of avail) {
    if (ch === "?" || ch === "*") wildcards++;
    else { const o = ch.charCodeAt(0) - 97; rackCounts[o]++; rackMask |= 1 << o; }
  }
  const rackLen = avail.length;
  return (counts, length, mask = null) => {
    if (length > rackLen) return false;
    if (wildcards === 0 && mask !== null && mask & ~rackMask) return false;
    let needed = 0;
    for (let i = 0; i < 26; i++) {
      const diff = counts[i] - rackCounts[i];
      if (diff > 0 && (needed += diff) > wildcards) return false;
    }
    return true;
  };
}

/** Remove the letters needed for `word` from the rack (exact letters first, then wildcards). */
function consumeWordLetters(available, word) {
  const chars = [...available].filter((ch) => isRackChar(ch.toLowerCase())).map((ch) => ch.toUpperCase());
  if (!chars.length) return ["", 0];
  let consumed = 0;
  for (const needed of word.toUpperCase()) {
    if (needed < "A" || needed > "Z") continue;
    let idx = chars.indexOf(needed);
    if (idx < 0) idx = chars.indexOf("?");
    if (idx < 0) idx = chars.indexOf("*");
    if (idx >= 0) { chars.splice(idx, 1); consumed++; }
  }
  return [chars.join(""), consumed];
}

function normalizeDictionaryUrl(raw) {
  if (typeof raw !== "string") return DEFAULT_DICTIONARY_URL;
  const cleaned = raw.trim().replace(/["']/g, "");
  if (!cleaned) return DEFAULT_DICTIONARY_URL;
  const lower = cleaned.toLowerCase();
  if (lower.startsWith("http://") || lower.startsWith("https://")) return cleaned;
  if (cleaned.includes("://") || lower.startsWith("javascript:")) return DEFAULT_DICTIONARY_URL;
  return `https://${cleaned}`;
}

function buildDefinitionUrl(base, word) {
  const cleaned = normalizeDictionaryUrl(base);
  const encoded = encodeURIComponent(word).replace(/%20/g, "+");
  return cleaned.includes("{word}") ? cleaned.split("{word}").join(encoded) : cleaned + encoded;
}

// ---------------------------------------------------------------------------
// Quests: rules match the game's Quests class (SticksAndStones.Sim.Quests)
// ---------------------------------------------------------------------------
// The 24 words the "MAKE '...'" quest can ask for.
const QUEST_GOAL_WORDS = "elephant sandwich computer mountain treasure dinosaur umbrella hospital building children birthday keyboard painting vacation daughter shoulder magazine princess tomorrow football sunshine airplane notebook lighting".split(" ");
const QUEST_GOAL_SET = new Set(QUEST_GOAL_WORDS);
// "MYSTERY WORD" answers: 4-5 letter words from definition_quest_words.txt.
const QUEST_MYSTERY_WORDS = new Set("abbey abbot abyss acre admin adobe adult afro agent agony alarm alias alley alloy ally alpha altar alto angel anger anglo anime ankle ante apex apple apron arbor area aria armor army arrow arson aspen asset atlas atom attic audio aunt aura axle azure babe baby bacon badge bait baker ball band bank barb bard barge bark barn baron bash basil basin basis bass batch bath baton beach beam beard beast beau beef beer bell belle belly belt bench berry berth beta bias bible biker bill binge birch bird birth blade blah blaze bliss bloc block blog bloke blood blow blues bluff blur board boat body bolt bomb bond bone bonus book boon boot booth booty booze boss bout bowel boxer brain brake brand brat brawl bread bribe brick bride brig brink brook broom broth brow brute buddy buggy bulk bully bunch bunk bunny bush buyer cabin cable cadet cage cake calf camel cameo camp canal candy cane canon cape cargo cart case cash caste cave cedar cent chad chain chair chaos chap char charm cheek cheer chef chest child chili chill chin china chip choir chord chow chunk cider cigar city clan clash class claw clay clerk cliff clip cloak clock clone cloth cloud clown club clue coach coal coast coat coca coco code coin cola colon color colt coma comb comet cone coop copy coral cord core corn corps cost cosy couch coup court crab crate craze cream creed creek crest crew crib crime crook crop crowd crown crust cube cuff cult curb curve cutie cycle daddy daisy dale data date dawn death debit debt debut decay deck decor deed deer deity deli dell delta demo demon denim depot depth derby desk devil diary diet digit dime diner ding dino dirk disc dish ditch ditto diva dive diver dock doggy doll dome donor door dose doubt dough dozen drake drama dream drone drug drum duct dude duel dues duet duke dunes dusk dust duty dyer eagle earl east ebony edge elbow elder elite enemy entry envoy eric error essay ethic ethos euro event evil exec exit expo face fact fairy faith fang farce farm fart fate fault fauna fear feast feat fence fest fetus feud fever fiat fiber field fife film filth finch fire fish fist flag flair flame flare flea flesh flint flock flood floor flora flour flow fluid flute flux focus foil folk folks folly food fool foot force ford fork form fort forum frame fraud freak frog front fuel fund funds funk gala gale game gamma gang gate geez gene genie genre genus ghost giant gift gill gimme girl gland glass glee glen globe gloom glory gloss glove goal goat gold golf gong goods goose gown grace grade grain gram grape graph grass grave greed grid grief grill grit group grove guard guest guild guilt guise gulf guru guts habit hair half hall halo hand hare harm harp hart hash haste havoc hawk haze head heart heat heath hedge heel heir hell helm hemp herb herd hero hike hill hind hinge hive hoax hobby hole holly home honey hoop horn horse hose host hound hour house hulk hymn hype icing icon idiot idol image imam inbox inch index indie inlet input intel intro iris iron irony isle item ivory jacks jade jail java jazz jeans jedi jeep jelly jenny jesus jewel jock joey joint joke joker judas juice junk junta jury kale kappa karma khan kind king kitty kiwi knee knife knob knot kraft kudos lack lady lake lama lamb lamp lance land lane lapse laser lava lawn layer leaf leak lease leash ledge lemon lens lever lewis liar libel life lily limb lime limit line linen lion litre liver load loaf loan lobby logic login logo lord lore loser loss lotus lover luck lump lunch lung lust lyric mace macro madam mafia magic maid mains maize maker male mall mane manga mania manor mare marsh mart mask mason mass mast mate maxim mayor maze mead meal means meat medal medic melon meme memo menu mercy merit mesa mess meter meth metro midi midst might mill mimic mind mine miner mint mist mixer mode model modem mojo mole money monk month mood moon moose moron moss motel moth motif motor motto mound mouse mouth movie mule mummy mural music must myth name nana nanny navy neck neon nerd nerve nest news nexus niche night ninja node noel noise nope norm north nose noun nova novel nude nylon oasis oath ocean odds odor omega onion onset oops opera orbit order organ otter oven owner oxide ozone pace pact paddy pagan page pain pair palm panel panic pants papa paper park part party past pasta patch path patio patty paul pawn peace peak pedal peek penny peril phase phone piano piece pier pile pill pilot pine pipe piper pity pixel pizza plaid plane plank plant plate plaza plea plot plug plus poem poet poker pole poll polo pond pony poop pope pork port post pouch pound power prank prey price pride privy proof prop props prose proxy psalm puck pulp pulse pupil puppy purse quake queen quest queue quota rabbi race racer rack raft rage rail rain ramen ramp ranch range rank ratio razor realm rear rebel reed reef rehab rein relic remix resin rest retro rhyme rice rider riff rifle rift right riot rite river road robe rock rodeo rogue role romeo roof room root rope rose rotor rouge round route rover ruby ruin rule ruler rumor saga sage saint salad sale salsa salt sand satin sauce scalp scam scar scarf scene scent scoop scope score scrap scum seam seat sect sense setup sewer shack shade shaft shah sham shame shark shear sheen sheep sheet shelf shell ship shire shirt shiva shock shoe shop shore shot shred side siege sight sigma siren site size skate skill skin skirt skull slab slave slick slit slope slot smear smith smoke snail snake snow soap sock soda soil sole solo song sort soul sound soup south space spade spam spark speed spell spice spike spine spite spoke spoon sport spot spray spree spur squad squid stack staff stall star stash state steak steel stein step stick stint stock stone stool store storm story stove strap straw strip study stuff stump stunt surf sushi swamp swan swat sweat swine sword synod synth syrup table taco tail tale tang tank task taste taxi teens tempo tenor tense tent text theft theme thief thigh thing thorn thug thumb tick tide tiger till time timer titan title toad today token toll tomb tone tonic tool tooth topic torso tory tour towel tower town track tract trade trait tram trap trash tray tree trek trey trial trick trio trip troll troop trout truce trunk truth tube tummy tumor tuna turf tutor twin type tyre uncle union unit unity urine usage value valve vapor vase vault vegan vein venom vent venue verb verse veto vibe vicar vice video view villa vine viola virus vista vodka vogue voice volt voter vowel wage wager wagon waist wall waltz ware wasp water watt wave wedge weed week weir welsh west whale wharf wheat wheel while wick widow width wife wiki will wind wine wing wire witch wolf woman womb wont wood woods wool word world worm wound wrath wrist yacht yahoo yang yard yarn year yeast yoga youth yuan zinc zone".split(" "));
const QUEST_HIGH_SCORE = 14;
const QUESTS_KEY = "tob-word-finder:quests";

function maxRepeat(rec) { let m = 0; for (const c of rec.counts) if (c > m) m = c; return m; }
function pairCount(rec) { let n = 0; for (const c of rec.counts) if (c >= 2) n++; return n; }
function consonantCount(w) { let n = 0; for (const ch of w) if (ch >= "a" && ch <= "z" && !"aeiouy".includes(ch)) n++; return n; }
const isYOnlyVowel = (w) => !/[aeiou]/.test(w) && w.includes("y");
const isPalindrome = (w) => w.length > 1 && w === [...w].reverse().join("");
const letterIdx = (ch) => (ch ? ch.toLowerCase().charCodeAt(0) - 97 : -1);

// Each quest: label (dropdown), title(q) (slot heading, like the game's), desc,
// and test(rec, q) for word-based quests. board: true = not decided by words.
const useLetter = (target, pool, tier) => ({
  major: true, target, pool,
  label: `USE ${target} ${tier} LETTERS (${pool.split("").join(" ")})`,
  title: (q) => `USE ${target} ${q.letter ? q.letter + "s" : "…"}`,
  desc: `Use ${target} tiles of the chosen letter in completed words. The game picks the letter from ${pool.split("").join(" ")}.`,
  test: (r, q) => !!q.letter && r.counts[letterIdx(q.letter)] > 0,
  flag: (r, q) => { const n = r.counts[letterIdx(q.letter)]; return n > 1 ? `×${n}` : ""; },
});
const wordsOf = (target, label, desc, test) => ({ major: true, target, label: `${target} ${label}`, title: () => `${target} ${label}`, desc, test });
const board = (major, target, label, desc) => ({ major, target, label, title: () => label, desc, board: true });

const QUEST_KINDS = {
  // Major quests
  UseLetterRare: useLetter(3, "QXJZ", "RARE"),
  UseLetterHigh: useLetter(5, "FHVWYK", "HIGH"),
  UseLetterMid: useLetter(7, "DGBCMP", "MID"),
  UseLetterCommon: useLetter(12, "AEIOULNSTR", "COMMON"),
  Words7Plus: wordsOf(5, "WORDS OF 7+ LETTERS", "Make words of 7 or more letters.", (r) => r.length >= 7),
  Words8Plus: wordsOf(3, "WORDS OF 8+ LETTERS", "Make words of 8 or more letters.", (r) => r.length >= 8),
  WordsExactly3: wordsOf(15, "THREE-LETTER WORDS", "Make words of exactly 3 letters.", (r) => r.length === 3),
  WordsExactly4: wordsOf(12, "FOUR-LETTER WORDS", "Make words of exactly 4 letters.", (r) => r.length === 4),
  WordsExactly5: wordsOf(10, "FIVE-LETTER WORDS", "Make words of exactly 5 letters.", (r) => r.length === 5),
  WordsExactly6: wordsOf(7, "SIX-LETTER WORDS", "Make words of exactly 6 letters.", (r) => r.length === 6),
  WordsExactly7: wordsOf(4, "SEVEN-LETTER WORDS", "Make words of exactly 7 letters.", (r) => r.length === 7),
  Word12Plus: { major: true, target: 1, label: "A 12+ LETTER WORD", title: () => "A 12+ LETTER WORD", desc: "Make a word of 12 or more letters.", test: (r) => r.length >= 12 },
  CursedWordsMade: wordsOf(6, "CURSED WORDS", "Make cursed words.", (r) => r.isCursed && !isHidden("curse")),
  RackClears: {
    major: true, target: 5, label: "5 RACK CLEARS", title: () => "5 RACK CLEARS",
    desc: "Use every letter on your rack. Flags words that use all your available letters.",
    test: (r) => { const n = cleanRack(state.applied.letters).length; return n > 0 && r.length === n; },
  },
  MetaWord8Plus: board(true, 1, "AN 8+ LETTER META WORD", "Spell a meta word of 8+ letters with your buildings."),
  BuildingsDestroyed: board(true, 13, "13 BUILDINGS DESTROYED", "Have buildings destroyed by the enemy (deleting doesn't count)."),
  MineNodes: board(true, 3, "MINE OUT 3 NODES", "Mine resource nodes down to 0."),
  HoldWood: board(true, 1250, "HOLD 1250 WOOD", "Have this much wood at one time."),
  HoldOre: board(true, 1250, "HOLD 1250 ORE", "Have this much ore at one time."),
  HoldCrystal: board(true, 1000, "HOLD 1000 CRYSTAL", "Have this much crystal at one time."),
  ThreeClassBuildings: {
    major: true, target: 1, label: "1 TRIPLE-CLASS BUILDING", title: () => "1 TRIPLE-CLASS BUILDING",
    desc: "Control a building with 3+ secret classes. Flags words that reach 3 with your current upgrades; mods can add more.",
    test: (r) => r.classes.length >= 3,
  },
  // Minor quests
  Word8Plus: { target: 1, label: "AN 8+ LETTER WORD", title: () => "AN 8+ LETTER WORD", desc: "Make a word with 8 or more letters.", test: (r) => r.length >= 8 },
  TripleLetterWords: { target: 2, label: "2 TRIPLE-LETTER WORDS", title: () => "2 TRIPLE-LETTER WORDS", desc: "Make 2 words that each contain the same letter 3 or more times.", test: (r) => maxRepeat(r) >= 3 },
  QuadLetterWord: { target: 1, label: "A QUADRUPLE LETTER", title: () => "A QUADRUPLE LETTER", desc: "Make a word that contains the same letter 4 or more times.", test: (r) => maxRepeat(r) >= 4 },
  TwoPairWords: { target: 2, label: "2 DOUBLE-PAIR WORDS", title: () => "2 DOUBLE-PAIR WORDS", desc: "Make 2 words that each contain two different letters twice.", test: (r) => pairCount(r) >= 2 },
  Word15Score: { target: 1, label: "A 14+ POINT WORD", title: () => "A 14+ POINT WORD", desc: "Make a word worth 14 or more points across its tiles. Uses the fixed letter values; tile upgrades don't change it.", test: (r) => r.scrabble >= QUEST_HIGH_SCORE },
  YOnlyVowel: { target: 1, label: "Y AS THE ONLY VOWEL", title: () => "Y AS THE ONLY VOWEL", desc: "Make a word with no A/E/I/O/U that uses a Y.", test: (r) => isYOnlyVowel(r.word) },
  OneConsonant6: { target: 1, label: "A VOWEL-HEAVY WORD", title: () => "A VOWEL-HEAVY WORD", desc: "Make a word of 6+ letters with at most two consonants (Y counts as a vowel).", test: (r) => r.length >= 6 && consonantCount(r.word) <= 2 },
  BeginEndSame: { target: 3, label: "3 BOOKENDED WORDS", title: () => "3 BOOKENDED WORDS", desc: "Make 3 words that begin and end with the same letter.", test: (r) => r.length > 1 && r.word[0] === r.word[r.length - 1] },
  Palindromes: { target: 2, label: "2 PALINDROMES", title: () => "2 PALINDROMES", desc: "Make 2 words that read the same backwards.", test: (r) => isPalindrome(r.word) },
  SpecificWord: {
    target: 1, label: "MAKE '…' (8-letter goal word)", title: (q) => (q.goal ? `MAKE '${q.goal.toUpperCase()}'` : "MAKE '…'"),
    desc: "Make the given 8-letter word. Pick it below, or leave it on any to flag all 24 possible goal words.",
    test: (r, q) => (q.goal ? r.word === q.goal : QUEST_GOAL_SET.has(r.word)),
  },
  DefinitionWord: {
    target: 1, label: "MYSTERY WORD", title: () => "MYSTERY WORD",
    desc: "Make the 4–5 letter word whose definition the game shows. Optionally search the definition below.",
    test: (r, q, slot) => {
      if (q.pick) return r.word === q.pick;
      if (q.defLen && r.length !== +q.defLen) return false;
      const hits = state.mysteryHits[slot];
      return hits ? hits.has(r.word) : QUEST_MYSTERY_WORDS.has(r.word);
    },
  },
  AllBuildings2Mods: board(false, 4, "FULLY MODDED", "Control 4 buildings that each hold 2 modifiers."),
  ControlThreeSame: board(false, 3, "3 OF A KIND", "Control 3 copies of the same tower or harvester."),
};
const MAJOR_KIND_IDS = Object.keys(QUEST_KINDS).filter((k) => QUEST_KINDS[k].major);
const MINOR_KIND_IDS = Object.keys(QUEST_KINDS).filter((k) => !QUEST_KINDS[k].major);
const SLOT_NAMES = ["MAJOR QUEST", "MINOR QUEST 1", "MINOR QUEST 2"];
const SLOT_TAGS = ["MAJOR", "Q1", "Q2"];

const emptyQuest = () => ({ kind: "", letter: "", goal: "", defQuery: "", defLen: "", pick: "", done: false, reward: "", target: 0, stat: "", answer: "" });

/** Quest heading; major quest targets are lower on easy levels, so swap in the level's number. */
function questTitle(def, q) {
  const t = def.title(q);
  return q.target && q.target !== def.target ? t.replace(new RegExp(`\\b${def.target}\\b`), q.target) : t;
}

function loadQuests() {
  try {
    const raw = JSON.parse(localStorage.getItem(QUESTS_KEY) || "null");
    if (Array.isArray(raw) && raw.length === 3) {
      return raw.map((q, i) => {
        const out = { ...emptyQuest(), ...(q && typeof q === "object" ? q : {}) };
        const ids = i === 0 ? MAJOR_KIND_IDS : MINOR_KIND_IDS;
        if (!ids.includes(out.kind)) out.kind = "";
        return out;
      });
    }
  } catch { /* ignore */ }
  return [emptyQuest(), emptyQuest(), emptyQuest()];
}

function saveQuests() {
  try { localStorage.setItem(QUESTS_KEY, JSON.stringify(state.quests)); } catch { /* ignore */ }
}

// Slots whose quest can be checked against a word right now.
function activeWordQuests() {
  const out = [];
  state.quests.forEach((q, i) => {
    const def = QUEST_KINDS[q.kind];
    if (!def || def.board || q.done) return;
    if (def.pool && !q.letter) return;
    out.push([i, q, def]);
  });
  return out;
}

function questMatches(rec, active = activeWordQuests()) {
  const hits = [];
  for (const [i, q, def] of active) if (def.test(rec, q, i)) hits.push(i);
  return hits;
}

function questFlagsHtml(rec) {
  const active = activeWordQuests();
  if (!active.length) return "";
  const out = [];
  for (const [i, q, def] of active) {
    if (!def.test(rec, q, i)) continue;
    const extra = def.flag ? def.flag(rec, q) : "";
    out.push(`<span class="qflag qt-${i}" title="${escapeHtml(questTitle(def, q))}">${SLOT_TAGS[i]}${extra ? ` ${extra}` : ""}</span>`);
  }
  return out.join("");
}

// Major quest reward: "Draft a global upgrade, OR give one building a third mod slot".
// The game deals 3 cards from BuffType; each card's value is
// max(0.25, round4(34.32 * BuffPerBudget(type) * CrystalTypeScale(type))), from balance.json.
// applies: T = towers, H = harvesters, B = all buildings.
const GLOBAL_BUFFS = [
  ["damage", "Damage", 23.25, "T"],
  ["range", "Range", 5.75, "B"],
  ["armor", "Armor", 11.5, "B"],
  ["health", "Health", 205.5, "B"],
  ["harvest_amount", "Harvest Amount", 6, "H"],
  ["harvest_interval", "Harvest Speed", 1.75, "H", "s interval"],
  ["attack_speed", "Attack Speed", 1.5, "T"],
  ["splash", "Splash", 2.75, "B"],
  ["poison", "Poison", 23.75, "B"],
  ["chain", "Chain", 4.75, "B"],
  ["multishot", "Multishot", 2.75, "B"],
  ["pierce", "Pierce", 3.5, "B"],
  ["crit", "Crit", 137.25, "B", "%"],
  ["slow", "Slow", 85.75, "B"],
  ["stun", "Stun", 57.25, "B"],
  ["knockback", "Knockback", 11.5, "B"],
  ["heal_aura", "Heal Aura", 5.5, "B"],
  ["slow_aura", "Slow Aura", 6.75, "B"],
  ["burn_aura", "Burn Aura", 6.75, "B"],
  ["dmg_buff_aura", "Dmg Aura", 4.5, "B"],
  ["firerate_buff_aura", "Atk Spd Aura", 4.5, "B"],
  ["armor_buff_aura", "Armor Aura", 5.5, "B"],
  ["harvest_aura", "Harvest Aura", 6.25, "B"],
  ["multi_harvest", "Multi-Harvest", 1.25, "B"],
];
const GLOBAL_BUFF_BY_KEY = Object.fromEntries(GLOBAL_BUFFS.map((b) => [b[0], b]));
const BOOSTS_KEY = "tob-word-finder:boosts";

function loadBoosts() {
  try {
    const raw = JSON.parse(localStorage.getItem(BOOSTS_KEY) || "[]");
    return Array.isArray(raw) ? raw.filter((b) => b && GLOBAL_BUFF_BY_KEY[b.key] && Number.isFinite(+b.value)).map((b) => ({ key: b.key, value: +b.value })) : [];
  } catch { return []; }
}
function saveBoosts() {
  try { localStorage.setItem(BOOSTS_KEY, JSON.stringify(state.boosts)); } catch { /* ignore */ }
}
function boostText(key, value) {
  const b = GLOBAL_BUFF_BY_KEY[key];
  if (b[4] === "s interval") return `−${fmtNum(value, 2)}s Harvest Interval`;
  return `+${fmtNum(value, 2)}${b[4] === "%" ? "%" : ""} ${b[1]}`;
}
// Totals of the global boosts that apply to this word's unit type.
function boostsFor(rec) {
  if (!state.boosts.length || rec.kind === "MOD") return [];
  const tot = new Map();
  for (const { key, value } of state.boosts) {
    const scope = GLOBAL_BUFF_BY_KEY[key][3];
    if (scope === "T" && rec.kind !== "TOWER") continue;
    if (scope === "H" && rec.kind !== "HARVESTER") continue;
    tot.set(key, (tot.get(key) || 0) + value);
  }
  return [...tot];
}
// Mystery word definitions (data/mystery_defs.json, built from definitions.json)
let MYSTERY_DEFS = null;
let mysteryDefsLoading = null;
function loadMysteryDefs() {
  if (MYSTERY_DEFS) return Promise.resolve(MYSTERY_DEFS);
  if (!mysteryDefsLoading) {
    mysteryDefsLoading = fetch("data/mystery_defs.json")
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then((d) => (MYSTERY_DEFS = d))
      .catch((e) => { mysteryDefsLoading = null; throw e; });
  }
  return mysteryDefsLoading;
}

const DEF_STOP = new Set("a an the of or and to in on for by with as at is be from that which who its it this".split(" "));
function searchDefinitions(query, len) {
  if (!MYSTERY_DEFS) return [];
  const tokens = (query.toLowerCase().match(/[a-z0-9']+/g) || []).filter((t) => t.length > 1 && !DEF_STOP.has(t));
  if (!tokens.length) return [];
  const qNorm = query.toLowerCase().replace(/\s+/g, " ").trim();
  const res = [];
  for (const [word, def] of Object.entries(MYSTERY_DEFS)) {
    if (len && word.length !== +len) continue;
    const d = def.toLowerCase();
    let n = 0;
    for (const t of tokens) if (d.includes(t)) n++;
    if (!n) continue;
    const exact = d.replace(/\s+/g, " ").includes(qNorm) ? 1 : 0;
    res.push([word, def, n / tokens.length + exact]);
  }
  res.sort((a, b) => b[2] - a[2] || cmpStr(a[0], b[0]));
  const best = res.length ? res[0][2] : 0;
  // Keep full matches; when there are none, keep the closest partial matches.
  const cut = best >= 1 ? 1 : best;
  return res.filter((r) => r[2] >= cut).slice(0, 50);
}

// ---------------------------------------------------------------------------
// Unit record (port of wordfinder/database.py UnitRecord)
// ---------------------------------------------------------------------------
const T = TOWER_DEFAULTS, H = HARVESTER_DEFAULTS;
const TOWER_DMG_POS = T.damage + 0.01, TOWER_DPS_POS = T.dps + 0.01, TOWER_SPD_POS = T.attackSpeed + 0.01;
const TOWER_HP_TAG = T.health + 0.1, TOWER_HP_POS = T.health + 0.01, TOWER_ARM_POS = T.armor + 0.01, TOWER_RNG_POS = T.range + 0.01;
const HARV_HP_TAG = H.health + 0.1, HARV_HP_POS = H.health + 0.01, HARV_RNG_POS = H.harvestRange + 0.01;
const HARV_AMT_POS = H.harvestAmount + 0.01, HARV_INT_TAG = H.harvestInterval - 0.01, HARV_SPD_POS = 1 / H.harvestInterval + 0.01;

const SNAPSHOT_FIELDS = [
  "damage", "range", "attackSpeed", "attacksPerSecond", "dps", "health", "armor", "harvestAmount",
  "harvestInterval", "harvestSpeed", "harvestRate", "harvestRange", "specials", "deltas", "tags", "positiveMask",
];

const critOf = (specials) => { for (const [n, v] of specials) if (n === "crit") return v; return 0; };

class UnitRecord {
  constructor(u) {
    const w = String(u.word || "").trim().toLowerCase();
    this.word = w;
    this.upper = w.toUpperCase();
    this.length = w.length;
    this.counts = letterCounts(w);
    let mask = 0;
    for (let i = 0; i < 26; i++) if (this.counts[i]) mask |= 1 << i;
    this.mask = mask;
    const kind = (this.kind = normalizeKind(u.kind));

    let sc = parseInt(u.scrabble || 0, 10) || 0;
    if (sc <= 0 && w) sc = scrabbleSum(w);
    this.scrabble = sc;
    this.wordValue = computeWordValue(sc, this.length);

    const isCursed = (this.isCursed = !!u.isCursed);
    this.curseEffects = isCursed ? (u.curseEffects || []).map(String) : [];
    const specials = (this.specials = (u.specials || []).map((s) => [String(s.name ?? ""), Number(s.value ?? 0)]));
    const deltas = (this.deltas = (u.deltas || []).map((d) => [String(d.stat ?? ""), String(d.op ?? ""), Number(d.value ?? 0)]));

    let damage = null, range = null, attackInterval = null, attackSpeed = null, aps = null, dps = null;
    let health = null, armor = null, hAmt = null, hInt = null, hSpd = null, hRate = null, hRange = null, hTypes = null;
    let hRes = [];
    const tags = new Set();
    let pos = 0;
    let covered = BIT.curse;

    if (isCursed) {
      tags.add("curse");
      this.curseEffects.forEach((e) => tags.add(e));
      pos |= BIT.curse;
    }

    if (kind === "TOWER") {
      if (u.damage != null) {
        damage = Number(u.damage);
        covered |= BIT.damage;
        if (damage > TOWER_DMG_POS) { tags.add("damage"); pos |= BIT.damage; }
      }
      if (u.range != null) {
        range = Number(u.range);
        covered |= BIT.range;
        if (range > TOWER_RNG_POS) { tags.add("range"); pos |= BIT.range; }
      }
      if (u.attackInterval != null) {
        attackInterval = Number(u.attackInterval);
        if (attackInterval > 0) {
          attackSpeed = 1 / attackInterval + 1;
          aps = attacksPerSecondFrom(attackSpeed);
          covered |= BIT.attack_speed;
          if (attackSpeed > TOWER_SPD_POS) { tags.add("attack_speed"); pos |= BIT.attack_speed; }
        }
      }
      if (u.health != null) {
        health = Number(u.health);
        covered |= BIT.toughness;
        if (health > TOWER_HP_POS) { pos |= BIT.toughness; if (health > TOWER_HP_TAG) tags.add("toughness"); }
      }
      armor = u.armor != null ? Number(u.armor) : 0;
      covered |= BIT.armor;
      if (armor > TOWER_ARM_POS) { tags.add("armor"); pos |= BIT.armor; }
      if (damage !== null && aps !== null) {
        dps = damage * aps * (1.1 + 0.007 * critOf(specials));
        covered |= BIT.dps;
        if (dps > TOWER_DPS_POS) pos |= BIT.dps;
      }
    } else if (kind === "HARVESTER") {
      if (u.health != null) {
        health = Number(u.health);
        covered |= BIT.toughness;
        if (health > HARV_HP_POS) { pos |= BIT.toughness; if (health > HARV_HP_TAG) tags.add("toughness"); }
      }
      if (u.armor != null) {
        armor = Number(u.armor);
        covered |= BIT.armor;
        if (armor > 0.01) { tags.add("armor"); pos |= BIT.armor; }
      }
      if (u.harvestAmount != null) {
        hAmt = Number(u.harvestAmount);
        covered |= BIT.harvest_amount;
        if (hAmt > HARV_AMT_POS) { tags.add("harvest_amount"); pos |= BIT.harvest_amount; }
      }
      if (u.harvestInterval != null) {
        hInt = Number(u.harvestInterval);
        if (hInt > 0) {
          hSpd = 1 / hInt;
          if (hAmt !== null) hRate = hAmt / hInt;
          covered |= BIT.harvest_speed;
          if (hSpd > HARV_SPD_POS) pos |= BIT.harvest_speed;
        }
        if (hInt < HARV_INT_TAG) tags.add("harvest_speed");
      }
      if (u.harvestTypes != null) hTypes = parseInt(u.harvestTypes, 10);
      if (u.harvestRange != null) {
        hRange = Number(u.harvestRange);
        covered |= BIT.range;
        if (hRange > HARV_RNG_POS) { tags.add("range"); pos |= BIT.range; }
      }
      if (u.harvestResources && u.harvestResources.length) {
        hRes = u.harvestResources.map(String);
        hRes.forEach((r) => tags.add("res:" + r));
      }
    }

    if (deltas.length || specials.length) {
      let seen = covered;
      for (const [stat, op, value] of deltas) {
        tags.add(stat);
        const bit = BIT[stat];
        if (bit !== undefined && !(seen & bit)) {
          seen |= bit;
          if ((op.toLowerCase() === "mult" ? value - 1 : value) > 0.01) pos |= bit;
        }
      }
      for (const [name, value] of specials) {
        tags.add(name);
        const bit = BIT[name];
        if (bit !== undefined && !(seen & bit)) {
          seen |= bit;
          if (value > 0.01) pos |= bit;
        }
      }
    }

    Object.assign(this, {
      damage, range, attackInterval, attackSpeed, attacksPerSecond: aps, dps, health, armor,
      harvestAmount: hAmt, harvestInterval: hInt, harvestSpeed: hSpd, harvestRate: hRate,
      harvestTypes: hTypes, harvestRange: hRange, harvestResources: hRes, tags, positiveMask: pos,
    });
    this._preview = null;
    this._snapshot = null;
    this.hasLetterUpgrade = false;
    this.hasRun = false; // run bonuses (extras.js) are included in the stats
    this.baseClasses = classesOf(this); // secret classes without any upgrades
    this.classes = this.baseClasses;
  }

  resetLetterUpgrades() {
    if (this._snapshot) SNAPSHOT_FIELDS.forEach((f, i) => { this[f] = this._snapshot[i]; });
    this._preview = null;
    this.hasLetterUpgrade = this.hasRun = false;
  }

  /** Apply in-game letter upgrade bonuses (including duplicate letters) to this unit's stats. */
  applyLetterUpgrades(active, entries = Object.entries(active)) {
    if (!this._snapshot) this._snapshot = SNAPSHOT_FIELDS.map((f) => this[f]);
    let [damage, range, attackSpeed, aps, dps, health, armor, hAmt, hInt, hSpd, hRate, hRange,
      specials, deltas, baseTags, pos] = this._snapshot;

    let lbDmg = 0, lbRng = 0, lbArm = 0, lbHp = 0, lbSpd = 0, lbHamt = 0, lbHred = 0;
    const lbSpecials = new Map();
    for (const [ch, [bkey, , val]] of entries) {
      const cnt = this.counts[ch.charCodeAt(0) - 97];
      if (!cnt) continue;
      const total = val * cnt;
      switch (bkey) {
        case "damage": lbDmg += total; break;
        case "range": lbRng += total; break;
        case "armor": lbArm += total; break;
        case "hp": lbHp += total; break;
        case "attack_speed": lbSpd += total; break;
        case "harvest_amount": lbHamt += total; break;
        case "harvest_reduce": lbHred += total; break;
        default: lbSpecials.set(bkey, (lbSpecials.get(bkey) || 0) + total);
      }
    }

    const tags = new Set(baseTags);
    const mergeSpecials = () => {
      const m = new Map(specials);
      for (const [name, v] of lbSpecials) {
        m.set(name, (m.get(name) || 0) + v);
        tags.add(name);
        const bit = BIT[name];
        if (bit !== undefined && m.get(name) > 0.01) pos |= bit;
      }
      specials = [...m.entries()];
    };

    if (this.kind === "TOWER") {
      if (lbDmg) { damage = (damage ?? T.damage) + lbDmg; if (damage > TOWER_DMG_POS) { tags.add("damage"); pos |= BIT.damage; } }
      if (lbRng) { range = (range ?? T.range) + lbRng; if (range > TOWER_RNG_POS) { tags.add("range"); pos |= BIT.range; } }
      if (lbSpd) {
        attackSpeed = (attackSpeed ?? T.attackSpeed) + lbSpd;
        aps = attacksPerSecondFrom(attackSpeed);
        if (attackSpeed > TOWER_SPD_POS) { tags.add("attack_speed"); pos |= BIT.attack_speed; }
      }
      if (lbHp) {
        health = (health ?? T.health) + lbHp;
        if (health > TOWER_HP_POS) { pos |= BIT.toughness; if (health > TOWER_HP_TAG) tags.add("toughness"); }
      }
      if (lbArm) { armor = (armor ?? T.armor) + lbArm; if (armor > TOWER_ARM_POS) { tags.add("armor"); pos |= BIT.armor; } }
      if (lbSpecials.size) mergeSpecials();
      if (damage !== null && aps !== null) {
        dps = damage * aps * (1.1 + 0.007 * critOf(specials));
        if (dps > TOWER_DPS_POS) pos |= BIT.dps;
      }
    } else if (this.kind === "HARVESTER") {
      if (lbHp) {
        health = (health ?? H.health) + lbHp;
        if (health > HARV_HP_POS) { pos |= BIT.toughness; if (health > HARV_HP_TAG) tags.add("toughness"); }
      }
      if (lbArm) { armor = (armor ?? 0) + lbArm; if (armor > 0.01) { tags.add("armor"); pos |= BIT.armor; } }
      if (lbRng) { hRange = (hRange ?? H.harvestRange) + lbRng; if (hRange > HARV_RNG_POS) { tags.add("range"); pos |= BIT.range; } }
      if (lbHamt) {
        hAmt = (hAmt ?? H.harvestAmount) + lbHamt;
        if (hAmt > HARV_AMT_POS) { tags.add("harvest_amount"); pos |= BIT.harvest_amount; }
      }
      if (lbHred) {
        hInt = Math.max(0.3, (hInt ?? H.harvestInterval) - lbHred);
        hSpd = 1 / hInt;
        if (hSpd > HARV_SPD_POS) pos |= BIT.harvest_speed;
        if (hInt < HARV_INT_TAG) tags.add("harvest_speed");
      }
      if ((lbHamt || lbHred) && hAmt !== null && hInt !== null && hInt > 0) hRate = hAmt / hInt;
      if (lbSpecials.size) mergeSpecials();
    } else {
      const add = [];
      if (lbDmg) add.push(["damage", "add", lbDmg]);
      if (lbRng) add.push(["range", "add", lbRng]);
      if (lbArm) add.push(["armor", "add", lbArm]);
      if (lbHp) add.push(["toughness", "add", lbHp]);
      if (lbSpd) add.push(["attack_speed", "add", lbSpd]);
      if (lbHamt) add.push(["harvest_amount", "add", lbHamt]);
      if (lbHred) add.push(["harvest_reduce", "reduce", lbHred]);
      for (const [name, v] of lbSpecials) add.push([name, "add", v]);
      if (add.length) {
        const merged = deltas.map((d) => d.slice());
        for (const [stat, op, val] of add) {
          const row = merged.find((r) => r[0] === stat && ["add", "grant", "reduce"].includes(r[1].toLowerCase())
            && (r[1].toLowerCase() === "reduce") === (op === "reduce"));
          if (row) row[2] += val; else merged.push([stat, op, val]);
          tags.add(stat);
          const bit = BIT[stat === "harvest_reduce" ? "harvest_speed" : stat];
          if (bit !== undefined && val > 0.01) pos |= bit;
        }
        deltas = merged;
      }
    }

    Object.assign(this, {
      damage, range, attackSpeed, attacksPerSecond: aps, dps, health, armor, harvestAmount: hAmt,
      harvestInterval: hInt, harvestSpeed: hSpd, harvestRate: hRate, harvestRange: hRange,
      specials, deltas, tags, positiveMask: pos,
    });
    this._preview = null;
    this.hasLetterUpgrade = true;
    this.hasRun = false;
  }

  specialVal(name) { for (const [n, v] of this.specials) if (n === name) return v; return null; }
  deltaVal(stat) { for (const [s, , v] of this.deltas) if (s === stat) return v; return null; }

  baseStatChange(key) {
    if (this.kind === "TOWER") {
      if (key === "damage" && this.damage !== null) return this.damage - T.damage;
      if (key === "dps" && this.dps !== null) return this.dps - T.dps;
      if (key === "attack_speed" && this.attackSpeed !== null) return this.attackSpeed - T.attackSpeed;
      if ((key === "toughness" || key === "health") && this.health !== null) return this.health - T.health;
      if (key === "armor" && this.armor !== null) return this.armor - T.armor;
      if (key === "range" && this.range !== null) return this.range - T.range;
    } else if (this.kind === "HARVESTER") {
      if ((key === "toughness" || key === "health") && this.health !== null) return this.health - H.health;
      if (key === "armor" && this.armor !== null) return this.armor;
      if (key === "range" && this.harvestRange !== null) return this.harvestRange - H.harvestRange;
      if (key === "harvest_amount" && this.harvestAmount !== null) return this.harvestAmount - H.harvestAmount;
      if (key === "harvest_speed" && this.harvestSpeed !== null) return this.harvestSpeed - 1 / H.harvestInterval;
    }
    return null;
  }

  hasPositive(key) { return (this.positiveMask & BIT[key]) !== 0; }

  positiveChange(key) {
    if (key === "curse") return this.isCursed ? 1 : null;
    if (key === "class") return this.classes.length || null;
    const base = this.baseStatChange(key);
    if (base !== null) return base > 0.01 ? base : null;
    for (const [stat, op, value] of this.deltas) {
      if (stat === key || (key === "harvest_speed" && stat === "harvest_reduce")) {
        const change = op.toLowerCase() === "mult" ? value - 1 : value;
        return change > 0.01 ? change : null;
      }
    }
    const sp = this.specialVal(key);
    return sp !== null && sp > 0.01 ? sp : null;
  }

  statValue(key) {
    switch (key) {
      case "damage": return this.damage ?? this.deltaVal("damage");
      case "dps": return this.dps;
      case "attack_speed": return this.attackSpeed ?? this.deltaVal("attack_speed");
      case "toughness": case "health": return this.health ?? this.deltaVal("toughness");
      case "armor":
        if (this.armor !== null && (this.armor > 0 || this.kind === "TOWER")) return this.armor;
        return this.deltaVal("armor");
      case "range": return this.range ?? this.harvestRange ?? this.deltaVal("range");
      case "harvest_amount": return this.harvestAmount ?? this.deltaVal("harvest_amount");
      case "harvest_speed": return this.harvestSpeed ?? this.deltaVal("harvest_speed") ?? this.deltaVal("harvest_reduce");
      case "harvest_rate": return this.harvestRate;
      case "harvest_types": return this.harvestTypes;
      case "class": return this.classes.length || null;
      default: return this.specialVal(key) ?? this.deltaVal(key);
    }
  }

  /** What a collapsed card lists: the word's own bonuses, then what only your upgrades give it, then drawbacks. */
  rankedPreview() {
    const items = this.defaultPreview(99);
    if (!this.hasRun && !this.hasLetterUpgrade) return items;
    const own = new Set(plainRecord(this).defaultPreview(99).filter((x) => x[2] !== "neg").map((x) => x[1]));
    const rank = (x) => (x[2] === "neg" ? 2 : own.has(x[1]) ? 0 : 1);
    return items.sort((a, b) => rank(a) - rank(b));
  }

  /** The stats to show on a collapsed card, and the ones it has no room for. */
  previewStats(priorityKey) {
    if (this._preview === null) this._preview = this.rankedPreview();
    const cut = (list) => ({ top: list.slice(0, 3), more: list.slice(3) });
    const shown = this._preview.filter((x) => !labelHidden(x[1]));
    if (priorityKey && !["points", "value", "alphabetical", "class"].includes(priorityKey)) {
      const val = this.statValue(priorityKey);
      if (val !== null && val !== undefined) {
        const item = this.formatPriority(priorityKey, val);
        // A mod can both add to and multiply a stat, so only drop the one that moved to the front.
        const same = shown.findIndex((x) => x[1] === item[1] && x[0] === item[0]), at = same >= 0 ? same : shown.findIndex((x) => x[1] === item[1]);
        return cut([item, ...shown.filter((x, i) => i !== at)]);
      }
    }
    return cut(shown);
  }

  formatPriority(key, val) {
    const mod = this.kind === "MOD";
    const prefix = mod ? "+" : "";
    if (mod) { // a mod that multiplies the stat shows ×, not +
      const own = this.deltas.filter(([s]) => s === (key === "health" ? "toughness" : key)), d = own.find(([, op]) => op === state.modOp) || own[0];
      if (d && d[1] === "mult") return [fmtDelta("mult", d[2]), prettyName(d[0]), "pos"];
    }
    switch (key) {
      case "damage":
        return [`${prefix}${fmtNum(val, 1)}`, "Damage", mod || val > 5.01 ? "pos" : val < 4.99 ? "neg" : "neutral"];
      case "dps":
        return [fmtNum(val, 1), "DPS", val > TOWER_DPS_POS ? "pos" : val < T.dps - 0.01 ? "neg" : "neutral"];
      case "attack_speed":
        if (this.kind === "TOWER") {
          const d = val - T.attackSpeed;
          return [d > 0 ? `+${fmtNum(d, 2)}` : fmtNum(d, 2), "Attack Speed", d > 0.01 ? "pos" : d < -0.01 ? "neg" : "neutral"];
        }
        return [`+${fmtNum(val, 2)}`, "Attack Speed", "pos"];
      case "toughness": case "health": {
        if (mod) return [`+${fmtNum(val, 1)}`, "HP", "pos"];
        const d = this.kind === "TOWER" ? 100 : 120;
        return [fmtNum(val, 0), "HP", val > d + 0.1 ? "pos" : val < d - 0.1 ? "neg" : "neutral"];
      }
      case "armor":
        return [`${prefix}${fmtNum(val, 1)}`, "Armor", mod || val > 1.01 ? "pos" : this.kind === "TOWER" && val < 0.99 ? "neg" : "neutral"];
      case "range": {
        if (mod) return [`+${fmtNum(val, 2)}`, "Range", "pos"];
        const d = this.kind === "TOWER" ? 4 : 3;
        return [fmtNum(val, 1), "Range", val > d + 0.01 ? "pos" : val < d - 0.01 ? "neg" : "neutral"];
      }
      case "harvest_amount":
        return [`${prefix}${fmtNum(val, 1)}`, "Harvest Amount", mod || val > 2.01 ? "pos" : val < 1.99 ? "neg" : "neutral"];
      case "harvest_speed": {
        if (this.kind === "HARVESTER") {
          const d = 1 / 3.2;
          return [`${fmtNum(val, 2)}/s`, "Harvest Speed", val > d + 0.01 ? "pos" : val < d - 0.01 ? "neg" : "neutral"];
        }
        if (this.deltaVal("harvest_speed") === null && this.deltaVal("harvest_reduce") !== null)
          return [`-${fmtNum(val, 2)}s`, "Harvest Interval", "pos"];
        return [`+${fmtNum(val, 2)}`, "Harvest Speed", "pos"];
      }
      case "harvest_rate": {
        const d = 2 / 3.2;
        return [`${fmtNum(val, 2)}/s`, "Harvest Rate", val > d + 0.01 ? "pos" : val < d - 0.01 ? "neg" : "neutral"];
      }
      case "harvest_types": return [fmtNum(val, 0), "Resource Types", val > 1 ? "pos" : "neutral"];
      default: return [`+${fmtNum(val, 2)}`, prettyName(key), "pos"];
    }
  }

  /** Every stat that differs from a plain building. max: how many a harvester needs before its lesser ones are left out. */
  defaultPreview(max = 3) {
    const items = [];
    if (this.kind === "TOWER") {
      for (const [name, val] of this.specials) items.push([`+${fmtNum(val, 2)}`, prettyName(name), "pos"]);
      if (this.damage !== null && this.damage > T.damage + 0.01) items.push([fmtNum(this.damage, 1), "Damage", "pos"]);
      if (this.attackSpeed !== null && this.attackSpeed > T.attackSpeed + 0.01)
        items.push([`+${fmtNum(this.attackSpeed - T.attackSpeed, 2)}`, "Attack Speed", "pos"]);
      if (this.range !== null && this.range > T.range + 0.01) items.push([fmtNum(this.range, 1), "Range", "pos"]);
      if (this.health !== null && this.health > T.health + 0.1) items.push([fmtNum(this.health, 0), "HP", "pos"]);
      if (this.armor !== null && this.armor > T.armor + 0.01) items.push([fmtNum(this.armor, 1), "Armor", "pos"]);
      if (this.damage !== null && this.damage < T.damage - 0.01) items.push([fmtNum(this.damage, 1), "Damage", "neg"]);
      if (this.attackSpeed !== null && this.attackSpeed < T.attackSpeed - 0.01)
        items.push([fmtNum(this.attackSpeed - T.attackSpeed, 2), "Attack Speed", "neg"]);
      if (this.range !== null && this.range < T.range - 0.01) items.push([fmtNum(this.range, 1), "Range", "neg"]);
      if (this.health !== null && this.health < T.health - 0.1) items.push([fmtNum(this.health, 0), "HP", "neg"]);
      if (this.armor !== null && this.armor < T.armor - 0.01) items.push(["0", "Armor", "neg"]);
      return items;
    }
    if (this.kind === "HARVESTER") {
      if (this.harvestResources.length)
        items.push([this.harvestResources.map(titleCase).join("/"), "", this.harvestResources.length > 1 ? "pos" : "neutral"]);
      for (const [name, val] of this.specials) items.push([`+${fmtNum(val, 2)}`, prettyName(name), "pos"]);
      if (this.harvestAmount !== null && this.harvestInterval !== null) {
        const boosted = this.harvestAmount > H.harvestAmount + 0.01 || this.harvestInterval < H.harvestInterval - 0.01;
        const reduced = this.harvestAmount < H.harvestAmount - 0.01 || this.harvestInterval > H.harvestInterval + 0.01;
        if (boosted || reduced)
          items.push([`${fmtNum(this.harvestAmount, 1)}/${fmtNum(this.harvestInterval, 2)}s`, "Harvest", boosted ? "pos" : "neg"]);
      }
      if (items.length < max && this.harvestRange !== null && Math.abs(this.harvestRange - 3) > 0.01)
        items.push([fmtNum(this.harvestRange, 1), "Range", this.harvestRange > 3 ? "pos" : "neg"]);
      if (items.length < max && this.health !== null && Math.abs(this.health - 120) > 0.1)
        items.push([fmtNum(this.health, 0), "HP", this.health > 120 ? "pos" : "neg"]);
      if (items.length < max && this.armor !== null && this.armor > 0.01) items.push([fmtNum(this.armor, 1), "Armor", "pos"]);
      return items;
    }
    if (!this.deltas.length) return [["—", "No effects", "neutral"]];
    return this.deltas.map(([stat, op, val]) => [fmtDelta(op, val), prettyName(stat), "pos"]);
  }

  get meta() { return this.isCursed && !isHidden("curse") ? KIND_META.CURSED : KIND_META[this.kind] || KIND_META.TOWER; }
}

const fmtDelta = (op, val) => (op === "mult" ? `×${fmtNum(val, 3)}` : op === "reduce" ? `-${fmtNum(val, 2)}s` : `+${fmtNum(val, 2)}`);

// ---------------------------------------------------------------------------
// Letter upgrades (port of wordfinder/upgrades.py UpgradeCatalog)
// ---------------------------------------------------------------------------
const buffDisplayLabel = (key) => (key === "hp" ? "HP" : key === "harvest_reduce" ? "Harvest Speed" : prettyName(key));

class UpgradeCatalog {
  constructor(data) {
    if (!data || typeof data !== "object" || !data.letters || typeof data.letters !== "object" || !Object.keys(data.letters).length)
      throw new Error("Upgrades JSON is missing 'letters' data.");
    const rawTiers = data.tiers || {};
    this.tiers = {};
    for (const tid of [1, 2, 3]) {
      const e = rawTiers[String(tid)] || DEFAULT_TIERS[tid];
      const d = DEFAULT_TIERS[tid];
      this.tiers[tid] = {
        name: String(e.name ?? d.name), mult: Number(e.mult ?? d.mult), color: String(e.color ?? d.color),
        border: String(e.border ?? d.border), text: String(e.text ?? d.text),
      };
    }
    this.buffTypes = [];
    this.buffByKey = {};
    for (const item of data.buff_types || []) {
      if (!item || !item.key) continue;
      const key = String(item.key);
      const entry = {
        key, label: String(item.label || buffDisplayLabel(key)),
        tiers: (item.tiers || [1, 2, 3]).map(Number).sort((a, b) => a - b), isHarvest: !!item.is_harvest,
      };
      this.buffTypes.push(entry);
      this.buffByKey[key] = entry;
    }
    if (!this.buffTypes.length) throw new Error("Upgrades JSON contains no buff types.");
    this.letters = {};
    for (const [rawCh, info] of Object.entries(data.letters)) {
      if (rawCh.trim().length !== 1 || !info || typeof info !== "object") continue;
      const ch = rawCh.trim().toUpperCase();
      const upgrades = {};
      for (const [bkey, tmap] of Object.entries(info.upgrades || {})) {
        if (tmap && typeof tmap === "object") {
          upgrades[bkey] = {};
          for (const [tk, tv] of Object.entries(tmap)) upgrades[bkey][parseInt(tk, 10)] = Number(tv);
        }
      }
      this.letters[ch] = { scrabble: parseInt(info.scrabble ?? SCRABBLE_POINTS[ch.toLowerCase()] ?? 1, 10), upgrades };
    }
    if (!Object.keys(this.letters).length) throw new Error("Upgrades JSON contains no letter entries.");
  }

  availableTiers(letter, bkey) {
    const tmap = (this.letters[letter.toUpperCase()] || { upgrades: {} }).upgrades[bkey];
    if (tmap && Object.keys(tmap).length) return Object.keys(tmap).map(Number).sort((a, b) => a - b);
    const meta = this.buffByKey[bkey];
    return meta ? meta.tiers.slice() : [1, 2, 3];
  }

  value(letter, bkey, tier) {
    const tmap = (this.letters[letter.toUpperCase()] || { upgrades: {} }).upgrades[bkey];
    if (!tmap) return null;
    return tmap[tier] ?? null;
  }

  tierInfo(tier) { return this.tiers[tier] || DEFAULT_TIERS[1]; }
  buffLabel(bkey) { return this.buffByKey[bkey] ? this.buffByKey[bkey].label : buffDisplayLabel(bkey); }
  formatValue(bkey, value) { return bkey === "harvest_reduce" ? `-${fmtNum(value, 2)}s` : `+${fmtNum(value, 2)}`; }

  /** {'A': ['damage', 2]} -> {'a': ['damage', 2, 11.25]} */
  resolve(selections) {
    const out = {};
    for (const [ch, [bkey, tier]] of Object.entries(selections)) {
      const v = this.value(ch, bkey, tier);
      if (v !== null && v > 0) out[ch.toLowerCase()] = [bkey, tier, v];
    }
    return out;
  }
}

// ---------------------------------------------------------------------------
// Semantic bonuses (port of wordfinder/semantic.py SemanticIndex)
// ---------------------------------------------------------------------------
class SemanticIndex {
  constructor(o) {
    this.pairsByHost = new Map();
    const byMod = new Map();
    for (const [h, ms] of Object.entries(o.pairs || {})) {
      if (!Array.isArray(ms)) continue;
      const host = h.trim().toLowerCase();
      const mods = [...new Set(ms.map((m) => String(m).trim().toLowerCase()).filter(Boolean))];
      if (!host || !mods.length) continue;
      this.pairsByHost.set(host, mods);
      for (const m of mods) {
        if (!byMod.has(m)) byMod.set(m, []);
        if (!byMod.get(m).includes(host)) byMod.get(m).push(host);
      }
    }
    this.pairsByMod = byMod;
    this.dims = o.dims || 64;
    this.topN = o.topN ?? 150;
    this.fullN = o.fullN ?? 50;
    this.perModMax = o.perModMax ?? 0.5;
    this.minFraction = o.minFraction ?? 0.6;
    this.hostWords = o.hostWords || [];
    this.hostVecs = o.hostVecs || new Int8Array(0);
    this.hostIndex = new Map(this.hostWords.map((w, i) => [w, i]));
    this.qWords = o.qWords || [];
    this.qVecs = o.qVecs || new Int8Array(0);
    this.qIndex = new Map(this.qWords.map((w, i) => [w, i]));
    this.aWords = o.aWords || [];
    this.aVecs = o.aVecs || new Int8Array(0);
    this.aIndex = new Map(this.aWords.map((w, i) => [w, i]));
    this.thresholds = o.thresholds || null; // [t50q, t150q, t50a, t150a] Int16Array
    this.bare = null; // the game's second vector set (see addBare)
    this.hostCache = new Map();
    this.modCache = new Map();
  }

  addBare(bare) {
    this.bare = bare;
    this.hostCache.clear();
    this.modCache.clear();
  }

  get loaded() { return this.pairsByHost.size > 0 || this.hostWords.length > 0; }

  fractionForRank(rank) {
    if (rank <= 0 || rank > this.topN) return 0;
    if (rank <= this.fullN) return 1;
    const span = Math.max(1, this.topN - this.fullN);
    return 1 + (this.minFraction - 1) * ((rank - this.fullN) / span);
  }

  topModsForHost(hi, words, vecs) {
    const n = words.length;
    if (!n) return [];
    const d = this.dims, hv = this.hostVecs, ho = hi * d;
    const dots = new Int32Array(n);
    for (let m = 0; m < n; m++) {
      let s = 0;
      const mo = m * d;
      for (let k = 0; k < d; k++) s += hv[ho + k] * vecs[mo + k];
      dots[m] = s;
    }
    const k = Math.min(this.topN, n);
    const idx = Array.from({ length: n }, (_, i) => i);
    idx.sort((a, b) => dots[b] - dots[a] || cmpStr(words[a], words[b]));
    const maxPct = this.perModMax * 100;
    return idx.slice(0, k).map((i, r) => [words[i], pyRound(this.fractionForRank(r + 1) * maxPct), dots[i]]);
  }

  bonusesForHost(word) {
    const w = word.trim().toLowerCase();
    let cached = this.hostCache.get(w);
    if (!cached) {
      const best = new Map();
      const maxPct = pyRound(this.perModMax * 100);
      for (const mod of this.pairsByHost.get(w) || []) best.set(mod, [maxPct, 1 << 30]);
      for (const set of [this, this.bare]) {
        const hi = set ? set.hostIndex.get(w) : undefined;
        if (hi === undefined) continue;
        for (const [words, vecs] of [[set.qWords, set.qVecs], [set.aWords, set.aVecs]]) {
          for (const [mw, pct, dot] of set.topModsForHost(hi, words, vecs)) {
            const prev = best.get(mw);
            if (!prev || pct > prev[0] || (pct === prev[0] && dot > prev[1])) best.set(mw, [pct, dot]);
          }
        }
      }
      cached = [...best.entries()].sort((a, b) => b[1][0] - a[1][0] || b[1][1] - a[1][1] || cmpStr(a[0], b[0])).map(([mw, [pct]]) => [mw, pct]);
      if (this.hostCache.size > 512) this.hostCache.clear();
      this.hostCache.set(w, cached);
    }
    return cached;
  }

  bonusesForMod(word) {
    const w = word.trim().toLowerCase();
    let cached = this.modCache.get(w);
    if (!cached) {
      const best = new Map();
      const maxPct = pyRound(this.perModMax * 100);
      const minPct = pyRound(this.perModMax * this.minFraction * 100);
      for (const host of this.pairsByMod.get(w) || []) best.set(host, [maxPct, 1 << 30]);
      let vecs = null, mi = null, t50 = null, t150 = null;
      if (this.thresholds && this.qIndex.has(w)) { vecs = this.qVecs; mi = this.qIndex.get(w); [t50, t150] = this.thresholds; }
      else if (this.thresholds && this.aIndex.has(w)) { vecs = this.aVecs; mi = this.aIndex.get(w); [, , t50, t150] = this.thresholds; }
      if (vecs) {
        const d = this.dims, hv = this.hostVecs, mo = mi * d;
        const mv = vecs.subarray(mo, mo + d);
        for (let h = 0, n = this.hostWords.length; h < n; h++) {
          let s = 0;
          const ho = h * d;
          for (let k = 0; k < d; k++) s += hv[ho + k] * mv[k];
          const cut150 = t150[h];
          if (s < cut150) continue;
          const cut50 = t50[h];
          let pct;
          if (s >= cut50) pct = maxPct;
          else {
            const frac = (s - cut150) / Math.max(1, cut50 - cut150);
            pct = Math.min(maxPct, Math.max(minPct, pyRound(minPct + (maxPct - minPct) * frac)));
          }
          const hw = this.hostWords[h];
          const prev = best.get(hw);
          if (!prev || pct > prev[0] || (pct === prev[0] && s > prev[1])) best.set(hw, [pct, s]);
        }
      }
      const b = this.bare, act = b && b.aIndex.has(w);
      if (act || (b && b.qIndex.has(w))) {
        const d = b.dims, hv = b.hostVecs, mo = (act ? b.aIndex : b.qIndex).get(w) * d;
        const mv = (act ? b.aVecs : b.qVecs).subarray(mo, mo + d), cut = b.thresholds[act ? 1 : 0];
        for (let h = 0, n = b.hostWords.length; h < n; h++) {
          let s = 0;
          for (let k = 0, ho = h * d; k < d; k++) s += hv[ho + k] * mv[k];
          if (s < cut[h]) continue;
          const hw = b.hostWords[h], prev = best.get(hw);
          if (!prev || maxPct > prev[0] || s > prev[1]) best.set(hw, [maxPct, s]);
        }
      }
      cached = [...best.entries()].sort((a, b) => b[1][0] - a[1][0] || b[1][1] - a[1][1] || cmpStr(a[0], b[0])).map(([hw, [pct]]) => [hw, pct]);
      if (this.modCache.size > 256) this.modCache.clear();
      this.modCache.set(w, cached);
    }
    return cached;
  }

  bonusesFor(rec, blacklist) {
    const list = rec.kind === "MOD" ? this.bonusesForMod(rec.word) : this.bonusesForHost(rec.word);
    return blacklist && blacklist.size ? list.filter(([w]) => !blacklist.has(w)) : list;
  }
}

async function gunzipIfNeeded(buf) {
  const bytes = new Uint8Array(buf);
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return buf; // already decoded (e.g. served with Content-Encoding)
  if (typeof DecompressionStream === "undefined") throw new Error("This computer's system is too old to read the semantic data");
  return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
}

/** Parse web/data/semantic.bin(.gz) as written by web/tools/build_data.py. */
function semanticFromBinary(buf) {
  const view = new DataView(buf);
  if (String.fromCharCode(...new Uint8Array(buf, 0, 4)) !== "TOBS") throw new Error("Unknown semantic data format");
  const jsonLen = view.getUint32(4, true);
  const meta = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, jsonLen)));
  const d = meta.dims;
  let off = 8 + jsonLen;
  off += (4 - (off % 4)) % 4;
  const take = (n) => { const a = new Int8Array(buf, off, n); off += n; return a; };
  const hostVecs = take(meta.host_words.length * d);
  const qVecs = take(meta.q_words.length * d);
  const aVecs = take(meta.a_words.length * d);
  off += (4 - (off % 4)) % 4;
  const thresholds = [0, 1, 2, 3].map(() => { const a = new Int16Array(buf, off, meta.host_words.length); off += meta.host_words.length * 2; return a; });
  return new SemanticIndex({
    pairs: meta.pairs, dims: d, topN: meta.top_n, fullN: meta.full_n, perModMax: meta.per_mod_max, minFraction: meta.min_fraction,
    hostWords: meta.host_words, hostVecs, qWords: meta.q_words, qVecs, aWords: meta.a_words, aVecs, thresholds,
  });
}

/** Parse web/data/semantic_bare.bin.gz as written by web/tools/extract. */
function bareFromBinary(buf) {
  const view = new DataView(buf);
  if (String.fromCharCode(...new Uint8Array(buf, 0, 4)) !== "TOBB") throw new Error("Unknown semantic data format");
  const len = view.getUint32(4, true), meta = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, len)));
  const [hostWords, qWords, aWords] = [meta.host_words, meta.q_words, meta.a_words].map((w) => w.split(" "));
  let off = 8 + len;
  const align = () => { off += (4 - (off % 4)) % 4; };
  const take = (n) => { const a = new Int8Array(buf, off, n * meta.dims); off += n * meta.dims; return a; };
  align();
  const hostVecs = take(hostWords.length), qVecs = take(qWords.length), aVecs = take(aWords.length);
  align();
  const thresholds = [0, 1].map(() => { const a = new Int16Array(buf, off, hostWords.length); off += hostWords.length * 2; return a; });
  return new SemanticIndex({ dims: meta.dims, topN: meta.full_n, fullN: meta.full_n, hostWords, hostVecs, qWords, qVecs, aWords, aVecs, thresholds });
}

/** Parse a semantic.json file (zlib+base64 sections) as saved by earlier versions. */
async function semanticFromJson(data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("Semantic JSON must be an object.");
  if (data.pairs == null && !("hosts" in data)) throw new Error("Semantic JSON is missing 'pairs' and 'hosts' data.");
  if (typeof DecompressionStream === "undefined") throw new Error("This computer's system is too old to read semantic JSON");
  const unz = async (b64) => {
    const raw = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    return new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream("deflate"))).arrayBuffer();
  };
  const words = async (sec) => (sec && sec.words_b64 ? new TextDecoder().decode(await unz(sec.words_b64)).split(/\r?\n/).filter((x, i, a) => x || i < a.length - 1) : []);
  const vecs = async (sec) => (sec && sec.vecs_b64 ? new Int8Array(await unz(sec.vecs_b64)) : new Int8Array(0));
  const hosts = data.hosts || {};
  let thresholds = null;
  if (["t50_q_b64", "t150_q_b64", "t50_a_b64", "t150_a_b64"].every((k) => k in hosts)) {
    thresholds = [];
    for (const k of ["t50_q_b64", "t150_q_b64", "t50_a_b64", "t150_a_b64"]) thresholds.push(new Int16Array(await unz(hosts[k])));
  }
  const idx = new SemanticIndex({
    pairs: data.pairs || {}, dims: parseInt(data.dims ?? 64, 10), topN: parseInt(data.top_n ?? 150, 10),
    fullN: parseInt(data.full_n ?? 50, 10), perModMax: Number(data.per_mod_max ?? 0.5), minFraction: Number(data.min_fraction ?? 0.6),
    hostWords: await words(hosts), hostVecs: await vecs(hosts), qWords: await words(data.mods_q), qVecs: await vecs(data.mods_q),
    aWords: await words(data.mods_a), aVecs: await vecs(data.mods_a), thresholds,
  });
  if (!idx.loaded) throw new Error("Semantic JSON contains no semantic bonus data.");
  if (thresholds && thresholds[0].length !== idx.hostWords.length) idx.thresholds = null;
  return idx;
}

// ---------------------------------------------------------------------------
// Database
// ---------------------------------------------------------------------------
const KIND_CODES = ["TOWER", "HARVESTER", "MODIFIER"];

/** Expand a compact row from data/words.json into the raw units.json shape. */
function unpackRow(row, names) {
  const [word, kind, scrabble] = row;
  const u = { word, kind: KIND_CODES[kind], scrabble };
  let i = 3;
  if (kind === 0) {
    [u.damage, u.range, u.attackInterval, u.health, u.armor] = row.slice(3, 8);
    i = 8;
  } else if (kind === 1) {
    [u.health, u.armor, u.harvestAmount, u.harvestInterval, u.harvestTypes, u.harvestRange] = row.slice(3, 9);
    u.harvestResources = row[9].map((n) => names[n]);
    i = 10;
  }
  for (const k of Object.keys(u)) if (u[k] === null) delete u[k];
  const sp = row[i] || [];
  u.specials = [];
  for (let j = 0; j < sp.length; j += 2) u.specials.push({ name: names[sp[j]], value: sp[j + 1] });
  const de = row[i + 1] || [];
  u.deltas = [];
  for (let j = 0; j < de.length; j += 3) u.deltas.push({ stat: names[de[j]], op: names[de[j + 1]], value: de[j + 2] });
  if (row.length > i + 2) {
    u.isCursed = true;
    u.curseEffects = row[i + 2].map((n) => names[n]);
  }
  return u;
}

function validateUnits(data, requireCursed = false) {
  const raw = Array.isArray(data) ? data : data && data.units;
  if (!Array.isArray(raw)) throw new Error("JSON must contain a list of units.");
  const out = [];
  for (const u of raw) if (u && typeof u === "object" && String(u.word ?? "").trim()) out.push(new UnitRecord(u));
  if (!out.length) throw new Error("No word records were found.");
  if (requireCursed && !out.some((r) => r.isCursed)) throw new Error("No cursed towers were found.");
  return out;
}

/** Generate cursed tower records from cursed_words.txt (port of build_cursed_units_from_text). */
function cursedUnitsFromText(text) {
  const c = CURSE_CONSTANTS;
  const budgetOf = (w) => c.coef * scrabbleSum(w) * Math.pow(Math.max(1, w.length), c.lengthExp);
  const anchor = budgetOf(c.anchorWord) || 1;
  const baseCurse = c.anchorValue * c.bonusScale;
  const seen = new Set();
  const units = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const word = line.toLowerCase();
    if (seen.has(word)) continue;
    seen.add(word);
    const rawCurse = baseCurse * Math.pow(Math.max(0.01, budgetOf(word) / anchor), c.curseExp);
    units.push({
      word, kind: "TOWER", scrabble: scrabbleSum(word), damage: 5, range: 4, attackInterval: 1, health: 100, armor: 1,
      specials: [{ name: "curse", value: Math.max(5, pyRound(rawCurse / 5) * 5) }], isCursed: true, curseEffects: CURSE_EFFECTS.slice(),
    });
  }
  return { units };
}

const parseWordList = (text) => new Set(text.split(/\r?\n/).map((l) => l.trim().toLowerCase()).filter(Boolean));

const DB = {
  base: [],
  extra: [],
  blacklist: new Set(),
  useBlacklist: true,
  units: [],
  byWord: new Map(),
  maxLen: 15,
  revision: 0,
  activeUpgrades: {},
  upgrades: null,
  semantic: null,
  semanticState: "idle", // idle | loading | ready | error
  semanticError: "",

  get activeBlacklist() { return this.useBlacklist ? this.blacklist : new Set(); },

  refresh() {
    const bl = this.activeBlacklist;
    // Extra records (cursed towers) take precedence over matching base units.
    const extraByWord = new Map();
    for (const r of this.extra) if (!extraByWord.has(r.word) && !bl.has(r.word)) extraByWord.set(r.word, r);
    const records = [];
    const byWord = new Map();
    let maxLen = 2;
    for (const r of this.base) {
      if (bl.has(r.word) || extraByWord.has(r.word) || byWord.has(r.word)) continue;
      records.push(r);
      byWord.set(r.word, r);
      if (r.length > maxLen) maxLen = r.length;
    }
    for (const [w, r] of extraByWord) {
      records.push(r);
      byWord.set(w, r);
      if (r.length > maxLen) maxLen = r.length;
    }
    this.units = records;
    this.byWord = byWord;
    this.maxLen = maxLen;
    this.applyLetterUpgrades(this.activeUpgrades);
  },

  applyLetterUpgrades(active) {
    const clean = {};
    for (const [ch, [bkey, tier, val]] of Object.entries(active)) {
      const c = ch.toLowerCase();
      if (c >= "a" && c <= "z" && val > 0) clean[c] = [String(bkey), Number(tier), Number(val)];
    }
    this.activeUpgrades = clean;
    let upgMask = 0;
    for (const ch of Object.keys(clean)) upgMask |= 1 << (ch.charCodeAt(0) - 97);
    const ctx = runContext(), reqScale = classReqScale(), run = state.run;
    // Only words with a letter that changed need redoing, unless something that affects every word did.
    const entries = Object.entries(clean), rest = JSON.stringify([state.boosts, run.harvest, run.relics, run.talentsOn && run.talents, run.level && levelRules().base]);
    const last = this._applied, same = last && last.units === this.units && last.rest === rest;
    let changed = 0;
    if (same) for (const ch of "abcdefghijklmnopqrstuvwxyz") if (String(last.clean[ch] || "") !== String(clean[ch] || "")) changed |= 1 << (ch.charCodeAt(0) - 97);
    this._applied = { units: this.units, rest, clean };
    for (const r of this.units) {
      if (same && !(r.mask & changed)) continue;
      if (upgMask && r.mask & upgMask) r.applyLetterUpgrades(clean, entries);
      else if (r.hasLetterUpgrade || r.hasRun) r.resetLetterUpgrades();
      finishUnit(r, ctx, reqScale);
    }
    this.revision++;
  },

  search(q) {
    const fromRack = rackMatcher(q.letters);
    const starts = affixMatcher(q.starts, "start");
    const ends = affixMatcher(q.ends, "end");
    const cont = cleanLetters(q.contains);
    const contOrder = q.inOrder ? affixMatcher(q.contains, "any") : null;
    // Without IN ORDER, wildcards set the word length: each ? is one more letter, * allows any number more.
    const contRaw = String(q.contains || "");
    const contQ = (contRaw.match(/\?/g) || []).length, contStar = contRaw.includes("*");
    const contLen = !q.inOrder && (contQ || contStar) ? cont.length + contQ : 0;
    const contCounts = letterCounts(cont);
    const contIdx = [];
    for (let i = 0; i < 26; i++) if (contCounts[i]) contIdx.push(i);
    const favs = q.favorites, used = q.usedWords;
    const effects = q.effect ? q.effect.split(",") : [];
    let rec; // current record, for hasTag
    const hasTag = (e) => rec.tags.has(e);

    const results = [];
    for (rec of this.units) {
      if (!q.includeTwo && rec.length === 2) continue;
      if (q.favoritesOnly && !favs.has(rec.word)) continue;
      if (q.usedOnly && !used.has(rec.word)) continue;
      if (q.hideUsed && used.has(rec.word)) continue;
      if (!q.kinds.has(rec.kind)) continue;
      if (q.minLen !== null && rec.length < q.minLen) continue;
      if (q.maxLen !== null && rec.length > q.maxLen) continue;
      if (fromRack && !fromRack(rec.counts, rec.length, rec.mask)) continue;
      if (effects.length && rec.kind === "HARVESTER" && !(q.effectAny ? effects.some(hasTag) : effects.every(hasTag))) continue;
      const w = rec.word;
      if (starts && !starts(w)) continue;
      if (ends && !ends(w)) continue;
      if (contOrder && !contOrder(w)) continue;
      if (contLen && (contStar ? rec.length < contLen : rec.length !== contLen)) continue;
      if (cont) {
        if (q.exact) {
          if (contIdx.some((i) => rec.counts[i] !== contCounts[i])) continue;
        } else if (!q.inOrder) {
          if (contIdx.some((i) => rec.counts[i] < contCounts[i])) continue;
        }
      }
      results.push(rec);
    }
    return results;
  },
};

function sortResults(results, sortBy, desc, grouped) {
  if (sortBy === "alphabetical") {
    if (grouped) {
      results.sort(desc ? (a, b) => b.length - a.length || cmpStr(a.word, b.word) : (a, b) => a.length - b.length || cmpStr(b.word, a.word));
    } else {
      results.sort(desc ? (a, b) => cmpStr(a.word, b.word) : (a, b) => cmpStr(b.word, a.word));
    }
    return;
  }
  if (sortBy === "length") {
    // Longest (or shortest) first; ties by word value, highest first.
    results.sort(desc
      ? (a, b) => b.length - a.length || b.wordValue - a.wordValue || cmpStr(a.word, b.word)
      : (a, b) => a.length - b.length || b.wordValue - a.wordValue || cmpStr(a.word, b.word));
    return;
  }
  if (sortBy === "points" || sortBy === "value") {
    if (grouped) {
      results.sort(desc
        ? (a, b) => b.length - a.length || b.wordValue - a.wordValue || cmpStr(a.word, b.word)
        : (a, b) => a.length - b.length || a.wordValue - b.wordValue || cmpStr(a.word, b.word));
    } else {
      results.sort(desc
        ? (a, b) => b.wordValue - a.wordValue || b.length - a.length || cmpStr(a.word, b.word)
        : (a, b) => a.wordValue - b.wordValue || a.length - b.length || cmpStr(a.word, b.word));
    }
    return;
  }
  // Stat sort: units WITH the stat always come before units lacking it.
  const sign = desc ? -1 : 1;
  const vals = new Map(results.map((r) => [r, r.statValue(sortBy)]));
  results.sort((a, b) => {
    if (grouped) { const d = sign * (a.length - b.length); if (d) return d; }
    const va = vals.get(a), vb = vals.get(b);
    const ma = va === null || va === undefined ? 1 : 0, mb = vb === null || vb === undefined ? 1 : 0;
    if (ma !== mb) return ma - mb;
    const na = ma ? 0 : sign * va, nb = mb ? 0 : sign * vb;
    return na - nb || b.wordValue - a.wordValue || cmpStr(a.word, b.word);
  });
}

function sortCombined(results, baseResults, keys, statCounts, desc, grouped) {
  const scales = [];
  for (const key of keys) {
    let m = 0;
    if (key === "curse") m = statCounts[STAT_FILTERS.findIndex(([k]) => k === "curse")] > 0 ? 1 : 0;
    else for (const r of baseResults) if (r.positiveMask & BIT[key]) { const v = r.positiveChange(key); if (v !== null && v > m) m = v; }
    if (m > 0) scales.push([key, 1 / m]);
  }
  const score = new Map(results.map((r) => [r, scales.reduce((s, [k, inv]) => { const v = r.positiveChange(k); return v !== null ? s + v * inv : s; }, 0)]));
  const sign = desc ? -1 : 1;
  results.sort((a, b) => {
    if (grouped) { const d = sign * (a.length - b.length); if (d) return d; }
    return sign * (score.get(a) - score.get(b)) || b.wordValue - a.wordValue || cmpStr(a.word, b.word);
  });
}

// ---------------------------------------------------------------------------
// Persistence
// ---------------------------------------------------------------------------
function loadJson(key, fallback) {
  try { const v = JSON.parse(localStorage.getItem(key)); return v ?? fallback; } catch { return fallback; }
}
function saveJson(key, value, errMsg) {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; }
  catch { if (errMsg) toast(errMsg, "err"); return false; }
}
const loadWordSet = (key) => { const l = loadJson(key, []); return new Set(Array.isArray(l) ? l.filter((w) => typeof w === "string") : []); };
const saveFavorites = () => saveJson(STORE.favorites, [...state.favorites].sort(), "Could not save favorites.");
const saveUsed = () => saveJson(STORE.used, [...state.usedWords].sort(), "Could not save used words.");
const saveUpgrades = () => saveJson(STORE.upgrades, state.letterUpgrades);

function savePrefs() {
  saveJson(STORE.prefs, {
    kinds: [...state.kinds], sortMode: state.sortMode, descending: state.descending,
    groupByLength: state.groupByLength, includeTwo: state.includeTwo, useBlacklist: DB.useBlacklist,
    effectAny: state.effectAny,
    questFilter: [...state.questFilter], questAll: state.questAll, boardShut: state.boardShut, advanced: $("advanced").open, skipLevelWarning: state.skipLevelWarning,
  });
}

// ---------------------------------------------------------------------------
// UI state
// ---------------------------------------------------------------------------
const prefs = loadJson(STORE.prefs, {}) || {};
const storedUpgrades = loadJson(STORE.upgrades, {});
const state = {
  favorites: loadWordSet(STORE.favorites),
  usedWords: loadWordSet(STORE.used),
  dictionaryUrl: normalizeDictionaryUrl(loadJson(STORE.dictionary, DEFAULT_DICTIONARY_URL)),
  applied: { letters: "", contains: "", inOrder: false, exact: false, starts: "", ends: "", minLen: null, maxLen: null, effect: "" },
  form: { inOrder: false, exact: false },
  kinds: new Set(Array.isArray(prefs.kinds) ? prefs.kinds : ["TOWER", "HARVESTER", "MOD"]),
  sortBy: "points",
  sortMode: SORT_MODES.includes(prefs.sortMode) ? prefs.sortMode : "value",
  effects: new Set(), // selected resource filters
  effectAny: prefs.effectAny === true, // false: harvesters must gather ALL selected resources
  descending: prefs.descending !== false,
  groupByLength: !!prefs.groupByLength,
  includeTwo: !!prefs.includeTwo,
  clever: false,
  favoritesOnly: false,
  usedOnly: false,
  hideUsed: false,
  statFilters: new Set(),
  statCounts: new Array(STAT_FILTERS.length).fill(0),
  letterUpgrades: storedUpgrades && typeof storedUpgrades === "object" && !Array.isArray(storedUpgrades) ? storedUpgrades : {},
  selectedUpgradeLetter: null,
  matches: [],
  combos: [],
  combosTruncated: false,
  cleverSearching: false,
  cleverGen: 0,
  visibleLimit: PAGE_SIZE,
  collapsed: new Set(), // "length:7" or "clever:2"
  groupLimits: new Map(),
  open: new Set(), // words whose detail panel is open
  openCombos: new Set(), // "wc:index"
  semUi: new Map(), // word -> { shown, filter, limit, sort, desc, stats }
  quests: loadQuests(),
  boosts: loadBoosts(),
  run: loadRun(), // level, relics, harvest, talents, words made (extras.js)
  hidden: loadHidden(),
  sem: new Map(), // spellable word -> [[word made, pct]]
  classFilter: "",
  levelHidden: 0,
  questOpen: -1, // the quest whose details are open
  boardShut: prefs.boardShut === true, // buildings hidden
  modOp: "", // "add" or "mult": only mods that change a stat that way
  skipLevelWarning: prefs.skipLevelWarning === true,
  questFilter: new Set(Array.isArray(prefs.questFilter) ? prefs.questFilter.filter((i) => [0, 1, 2].includes(i)) : prefs.questOnly ? [0, 1, 2] : []), // quest slots to filter by
  questAll: prefs.questAll === true, // with several picked: false = any of them, true = all of them
  mysteryHits: [null, null, null],
  questCounts: [null, null, null],
  baseWords: null,
};
DB.useBlacklist = prefs.useBlacklist !== false;

const hasUsedWords = () => state.usedWords.size > 0;

function formSnapshot() {
  const [minLen, maxLen] = lengthRange();
  return {
    letters: $("inp-letters").value,
    contains: $("inp-contains").value,
    inOrder: state.form.inOrder,
    exact: state.form.exact,
    starts: $("inp-starts").value,
    ends: $("inp-ends").value,
    minLen,
    maxLen,
    effect: RESOURCE_FILTER_OPTIONS.map(([v]) => v).filter((v) => state.effects.has(v)).join(","),
    effectAny: state.effectAny,
  };
}

const sameQuery = (a, b) => Object.keys(a).every((k) => a[k] === b[k]);

// ---------------------------------------------------------------------------
// Clever mode (runs in a Web Worker so the page stays responsive)
// ---------------------------------------------------------------------------
let cleverWorker = null;

function stopCleverWorker() {
  if (cleverWorker) { cleverWorker.terminate(); cleverWorker = null; }
}

function runClever(records, letters, includeTwo) {
  return new Promise((resolve) => {
    const words = records.map((r) => r.word);
    const finish = ({ combos, truncated }) => resolve({ combos: combos.map((c) => c.map((i) => records[i])), truncated });
    stopCleverWorker();
    try {
      cleverWorker = new Worker("solver.js");
    } catch {
      cleverWorker = null;
    }
    if (!cleverWorker) {
      setTimeout(() => finish(findExactWordCombinations(words, letters, includeTwo)), 10);
      return;
    }
    const worker = cleverWorker;
    worker.onmessage = (e) => { if (cleverWorker === worker) cleverWorker = null; worker.terminate(); finish(e.data); };
    worker.onerror = (e) => {
      e.preventDefault();
      if (cleverWorker === worker) cleverWorker = null;
      worker.terminate();
      finish(findExactWordCombinations(words, letters, includeTwo));
    };
    worker.postMessage({ id: 0, words, letters, includeTwo });
  });
}

// ---------------------------------------------------------------------------
// Search + render
// ---------------------------------------------------------------------------
function resetPagination() {
  state.visibleLimit = PAGE_SIZE;
  state.collapsed.clear();
  state.groupLimits.clear();
  state.open.clear();
  state.openCombos.clear();
}

function runSearch(reset = true) {
  const q = state.applied;
  if (reset) resetPagination();
  const gen = ++state.cleverGen;
  stopCleverWorker();
  state.cleverSearching = false;
  const hasRack = cleanRack(q.letters).length > 0;
  if (!DB.units.length || (state.clever && !hasRack)) {
    state.matches = [];
    state.combos = [];
    state.combosTruncated = false;
    state.statCounts.fill(0);
    state.questCounts = [null, null, null];
    state.baseWords = null;
    finishRender();
    return;
  }

  const baseSort = state.sortMode !== "value" ? state.sortMode : state.sortBy === "combined_stats" ? "points" : state.sortBy;
  const forB = findFor(), plan = forB ? null : planFor(); // finding mods for one building, or a building for a planned meta word
  let base = DB.search({
    ...q, effect: forB || plan ? "" : q.effect, favoritesOnly: state.favoritesOnly, favorites: state.favorites,
    usedOnly: state.usedOnly, hideUsed: state.hideUsed, usedWords: state.usedWords,
    kinds: forB ? new Set(["MOD"]) : plan ? new Set(["TOWER", "HARVESTER"]) : state.kinds, includeTwo: state.includeTwo,
  });

  base = applyLevelFilters(base, !hasRack);
  if (forB) base = findMods(base, forB);
  if (plan) base = base.filter((r) => r.word[0] === plan.ch);
  const op = plan ? "" : state.modOp;
  if (op) base = base.filter((r) => r.kind !== "MOD" || opStats(r, op));

  // Quests: count words per active quest; the "Only show" buttons keep words for the picked quests.
  state.baseWords = new Set(base.map((r) => r.word));
  const activeQ = activeWordQuests();
  const qCounts = [null, null, null];
  for (const [i] of activeQ) qCounts[i] = 0;
  const picked = activeQ.map(([i]) => i).filter((i) => state.questFilter.has(i));
  const questHits = new Map(); // word -> how many of the picked quests it counts for
  if (activeQ.length) {
    for (const rec of base) {
      const hits = questMatches(rec, activeQ);
      for (const i of hits) qCounts[i]++;
      const n = picked.length ? hits.filter((i) => picked.includes(i)).length : 0;
      if (n) questHits.set(rec, n);
    }
    if (picked.length) {
      const need = state.questAll ? picked.length : 1;
      base = base.filter((r) => questHits.get(r) >= need);
    }
  }
  state.questCounts = qCounts;

  const counts = new Array(STAT_FILTERS.length).fill(0);
  for (const rec of base) {
    let m = op && rec.kind === "MOD" ? rec.positiveMask & opStats(rec, op) : rec.positiveMask;
    while (m) { const bit = m & -m; counts[31 - Math.clz32(bit)]++; m ^= bit; }
  }
  state.statCounts = counts;

  const selected = STAT_FILTERS.map(([k]) => k).filter((k) => state.statFilters.has(k));
  let matches = base;
  if (selected.length) {
    const req = selected.reduce((m, k) => m | BIT[k], 0);
    matches = base.filter((r) => (r.positiveMask & req) === req && (!op || r.kind !== "MOD" || opStats(r, op) & req));
    if (state.statFilters.has("class") && state.classFilter) matches = matches.filter((r) => r.classes.includes(state.classFilter));
  }

  if (!state.clever) {
    if (selected.length > 1 && state.sortBy === "combined_stats" && state.sortMode === "value") {
      sortCombined(matches, base, selected, counts, state.descending, state.groupByLength);
    } else {
      sortResults(matches, baseSort, state.descending, state.groupByLength);
    }
    if (forB && find.cls && find.sem && !state.groupByLength) matches.sort((a, b) => findBoth(b) - findBoth(a));
    // Words that count for more quests first (stable, so the chosen sort holds within each tier).
    if (picked.length > 1 && !state.questAll && !state.groupByLength) matches.sort((a, b) => questHits.get(b) - questHits.get(a));
  }
  state.matches = matches;

  if (state.clever) {
    state.combos = [];
    state.combosTruncated = false;
    state.cleverSearching = true;
    finishRender();
    runClever(matches, q.letters, state.includeTwo).then(({ combos, truncated }) => {
      if (gen !== state.cleverGen || !state.clever) return;
      state.cleverSearching = false;
      state.combos = combos;
      state.combosTruncated = truncated;
      finishRender();
    });
    return;
  }
  state.combos = [];
  state.combosTruncated = false;
  finishRender();
}

/** The stats a mod adds to (op "add") or multiplies ("mult"), as BIT flags. Amounts it grants, such as Slow, are added. */
function opStats(r, op) {
  let m = 0;
  for (const [stat, o] of r.deltas) if ((o === "mult") === (op === "mult")) m |= BIT[stat === "harvest_reduce" ? "harvest_speed" : stat] || 0;
  return m;
}

function finishRender() {
  const lbl = $("lbl-result-count");
  if (state.clever) {
    const n = state.combos.length;
    const noun = n === 1 ? "combination" : "combinations";
    lbl.textContent = state.cleverSearching ? "Searching combinations…"
      : state.combosTruncated ? `${fmtInt(n)}+ ${noun} found (limit reached)` : `${fmtInt(n)} ${noun} found`;
  } else {
    const n = state.matches.length;
    lbl.textContent = `${fmtInt(n)} ${n === 1 ? "word" : "words"} found`;
  }
  renderStatFilters();
  renderBanner();
  renderQuestCounts();
  renderLevelPanel();
  renderResults();
  syncCollapseButton();
}

/** Redraw a row of chips whose last one is SECRET CLASS, keeping that chip's class menu right beside it. */
function fillStatChips(box, sel, html) {
  const focused = document.activeElement === sel;
  sel.remove();
  box.innerHTML = html;
  const chip = box.querySelector('[data-stat="class"], [data-lv-stat="class"]');
  if (!chip) { box.append(sel); return; }
  const pair = document.createElement("span");
  pair.className = "chip-pair";
  chip.replaceWith(pair);
  pair.append(chip, sel);
  if (focused) sel.focus({ preventScroll: true });
}

function renderStatFilters() {
  const sel = $("sel-class");
  fillStatChips($("stat-filters"), sel, STAT_FILTERS.map(([key, label, color], i) => {
    if (HIDDEN_STAT_CHIPS.has(key) || isHidden(key === "class" ? "classes" : key)) return "";
    const on = state.statFilters.has(key);
    const count = state.statCounts[i];
    const tip = STAT_FILTER_TOOLTIPS[key] ? ` title="${escapeHtml(STAT_FILTER_TOOLTIPS[key])}"` : "";
    return `<button type="button" class="chip${on ? " on" : ""}${count || on ? "" : " zero"}" data-stat="${key}" style="background:${on ? color : lighten(color)}" aria-pressed="${on}"${tip}><span class="count">${fmtInt(count)}</span>${label}</button>`;
  }).join(""));
  sel.hidden = !state.statFilters.has("class");
  if (!sel.options.length) sel.innerHTML = `<option value="">Any secret class</option>${SECRET_CLASSES.map(([id, name]) => `<option value="${id}">${name}</option>`).join("")}`;
  sel.value = state.classFilter;
}

function renderBanner() {
  const fav = $("lbl-fav-count"), f = cleanRack(state.applied.letters).length ? state.matches.filter((r) => state.favorites.has(r.word)).length : 0;
  fav.hidden = f === 0;
  fav.textContent = `♥ ${fmtInt(f)} ${f === 1 ? "favorite" : "favorites"} found`;
}

function validWordFor(matches) {
  const exact = cleanRack(state.applied.letters);
  if (!exact || exact.includes("?") || exact.includes("*")) return null;
  return matches.find((r) => r.word === exact) || null;
}

function activeStat() {
  if (state.sortMode === "dps") return "dps";
  return state.sortMode === "value" && !["points", "combined_stats"].includes(state.sortBy) ? state.sortBy : null;
}

function comboGroups() {
  const byCount = new Map();
  for (const c of state.combos) {
    if (!byCount.has(c.length)) byCount.set(c.length, []);
    byCount.get(c.length).push(c);
  }
  return new Map([...byCount.entries()].sort((a, b) => a[0] - b[0]));
}

function groupTotals() {
  const totals = new Map();
  if (state.clever) {
    for (const [wc, list] of comboGroups()) totals.set(`clever:${wc}`, list.length);
    return totals;
  }
  if (!state.groupByLength) return totals;
  const valid = validWordFor(state.matches);
  for (const r of state.matches) if (r !== valid) totals.set(`length:${r.length}`, (totals.get(`length:${r.length}`) || 0) + 1);
  return totals;
}

function groupVisible(key, total, groupCount) {
  const def = Math.max(1, Math.floor(PAGE_SIZE / Math.max(groupCount, 1)));
  return Math.min(total, state.groupLimits.has(key) ? state.groupLimits.get(key) : def);
}

function syncCollapseButton() {
  const btn = $("btn-collapse");
  const totals = groupTotals();
  if (!totals.size) { btn.hidden = true; return; }
  const allCollapsed = [...totals.keys()].every((k) => state.collapsed.has(k));
  btn.hidden = false;
  btn.textContent = allCollapsed ? "EXPAND GROUPS" : "COLLAPSE GROUPS";
  btn.classList.toggle("collapsed", allCollapsed);
}

function renderResults() {
  renderResultsHtml();
  hydrateSemanticSections($("results"));
}

function renderResultsHtml() {
  const el = $("results");
  const html = [];
  if (state.clever) {
    if (state.cleverSearching) {
      el.innerHTML = `<div class="empty row" style="justify-content:center"><div class="spinner clever-spin"></div><div class="bold">Searching combinations…</div></div>`;
      return;
    }
    if (!state.combos.length) {
      const hasRack = cleanRack(state.applied.letters).length > 0;
      el.innerHTML = emptyHtml("No combinations found.", hasRack ? "No combination uses every available letter." : "Enter available letters and press FIND WORDS.");
      return;
    }
    if (state.combosTruncated)
      html.push(`<p class="small bold clever-note">Showing the first ${fmtInt(state.combos.length)} combinations (shortest word counts first). Add more filters to narrow results.</p>`);
    const groups = comboGroups();
    for (const [wc, list] of groups) {
      const key = `clever:${wc}`;
      const vis = groupVisible(key, list.length, groups.size);
      const body = list.slice(0, vis).map((combo, i) => comboHtml(combo, `${wc}:${i}`)).join("");
      html.push(groupHtml(key, `${wc} ${wc === 1 ? "WORD" : "WORDS"} PER COMBINATION`, vis, list.length, body));
    }
    html.push(groupedFooter("combinations"));
    el.innerHTML = html.join("");
    return;
  }

  const matches = state.matches;
  if (!matches.length) {
    el.innerHTML = emptyHtml("No matching words found.", "Type letters above and press FIND WORDS, or adjust your filters.");
    return;
  }
  const stat = activeStat();
  const valid = validWordFor(matches);
  if (valid) html.push(`<div class="valid-word">${valid.upper} is a valid word</div>`, unitHtml(valid, stat));
  const rest = valid ? matches.filter((r) => r !== valid) : matches;

  if (state.groupByLength) {
    const groups = new Map();
    for (const r of rest) {
      if (!groups.has(r.length)) groups.set(r.length, []);
      groups.get(r.length).push(r);
    }
    for (const [len, items] of groups) {
      const key = `length:${len}`;
      const vis = groupVisible(key, items.length, groups.size);
      html.push(groupHtml(key, `${len} LETTER WORDS`, vis, items.length, items.slice(0, vis).map((r) => unitHtml(r, stat)).join("")));
    }
    html.push(groupedFooter("words"));
    el.innerHTML = html.join("");
    return;
  }

  const visible = rest.slice(0, state.visibleLimit - (valid ? 1 : 0));
  for (const r of visible) html.push(unitHtml(r, stat));
  const remaining = rest.length - visible.length;
  if (remaining > 0) {
    html.push(`<div class="more-row"><span class="small bold muted">Showing ${fmtInt(visible.length)} of ${fmtInt(matches.length)} words</span>
      <button type="button" class="pill" data-action="more">SHOW ${fmtInt(Math.min(PAGE_SIZE, remaining))} MORE</button>
      ${remaining <= 600 ? `<button type="button" class="pill pill-blue" data-action="all">SHOW ALL (${fmtInt(matches.length)})</button>` : ""}</div>`);
  }
  el.innerHTML = html.join("");
}

function emptyHtml(title, msg) {
  return `<div class="empty"><div class="bold">${escapeHtml(title)}</div><div class="small muted">${escapeHtml(msg)}</div></div>`;
}

function groupHtml(key, title, visible, total, bodyHtml) {
  const collapsed = state.collapsed.has(key);
  const more = visible < total
    ? `<button type="button" class="pill center" data-action="group-more" data-group="${key}">SHOW ${fmtInt(Math.min(PAGE_SIZE, total - visible))} MORE</button>`
    : "";
  return `<div class="group"><button type="button" class="group-bar" data-group-toggle="${key}" aria-expanded="${!collapsed}">
    <span>${collapsed ? "▸" : "▾"}&nbsp; ${title}</span><span class="count">${visible < total ? `${fmtInt(visible)} / ` : ""}${fmtInt(total)}</span></button>
    <div class="group-body"${collapsed ? " hidden" : ""}>${bodyHtml}${more}</div></div>`;
}

function groupedFooter(noun) {
  const totals = groupTotals();
  if (!totals.size) return "";
  const gc = totals.size;
  let visible = 0, total = 0, next = 0;
  const step = Math.max(1, Math.floor(PAGE_SIZE / gc));
  for (const [k, t] of totals) {
    const v = groupVisible(k, t, gc);
    visible += v; total += t; next += Math.min(step, t - v);
  }
  if (total - visible <= 0) return "";
  return `<div class="more-row"><span class="small bold muted">Showing ${fmtInt(visible)} of ${fmtInt(total)} ${noun}</span>
    <button type="button" class="pill" data-action="groups-more">SHOW ${fmtInt(next)} MORE</button>
    ${total - visible <= 600 ? `<button type="button" class="pill pill-blue" data-action="groups-all">SHOW ALL (${fmtInt(total)})</button>` : ""}</div>`;
}

/** Word title with upgraded letters highlighted in their tier colors. */
function wordTitleHtml(rec, cls) {
  const active = DB.activeUpgrades;
  const cat = DB.upgrades;
  if (!Object.keys(active).length || ![...rec.word].some((ch) => ch in active)) return `<span class="${cls}">${rec.upper}</span>`;
  const parts = [...rec.upper].map((ch) => {
    const upg = active[ch.toLowerCase()];
    if (!upg) return escapeHtml(ch);
    const [bkey, tier, val] = upg;
    const t = cat ? cat.tierInfo(tier) : DEFAULT_TIERS[tier] || DEFAULT_TIERS[1];
    const tip = `${ch}: ${t.name} ${cat ? cat.buffLabel(bkey) : prettyName(bkey)} (${cat ? cat.formatValue(bkey, val) : `+${fmtNum(val, 2)}`})`;
    return `<span class="upg-ch" style="background:${t.color};border-color:${t.border}" title="${escapeHtml(tip)}">${escapeHtml(ch)}</span>`;
  });
  return `<span class="${cls}">${parts.join("")}</span>`;
}

/** Tags after a word: blocked by the level, quests, secret classes, semantic matches. */
const wordTagsHtml = (rec) => notAllowedHtml(rec) + questFlagsHtml(rec) + classFlagsHtml(rec) + semFlagsHtml(rec);
const usedMark = (rec) => (hasUsedWords() && state.usedWords.has(rec.word) ? `<button type="button" class="used-mark" data-unuse="${rec.word}" title="You have used this word before. Click to remove this check." aria-label="Used before. Remove check from ${rec.word}">✓</button>` : "");

function unitHeaderHtml(rec, { chevron, preview, open }) {
  const m = rec.meta;
  const fav = state.favorites.has(rec.word);
  const previewHtml = preview && preview.top.length && !isHidden("preview")
    ? `<div class="preview"${open ? " hidden" : ""}>${preview.top.map(([v, l, t], i) =>
      `${i ? '<span class="dot">·</span>' : ""}<span><span class="${t}">${escapeHtml(v)}</span>${l ? ` ${escapeHtml(l)}` : ""}</span>`).join("")}${preview.more.length
      ? `<span class="more-stats" title="${escapeHtml(`Also: ${preview.more.map(([v, l]) => `${v} ${l}`.trim()).join(", ")}`)}">${preview.more.length} more ▾</span>` : ""}</div>`
    : "";
  return `<div class="unit-top">
      <div class="unit-left">
        <div class="unit-title">
          <button type="button" class="heart${fav ? " on" : ""}" data-action="fav" title="${fav ? "Remove from" : "Add to"} favorites" aria-label="Favorite ${rec.word}">${fav ? "♥" : "♡"}</button>
          ${wordTitleHtml(rec, `unit-word c-${m.cls}`)}<span class="unit-kind c-${m.cls}">(${m.display})</span>${usedMark(rec)}${wordTagsHtml(rec)}
        </div>
        ${previewHtml}
      </div>
      <div class="unit-right">
        <div class="actions">
          <button type="button" class="mini" data-action="use" title="Copy word, remove its letters from Available Letters, and refresh">USE</button>
          <a class="mini" href="${escapeHtml(buildDefinitionUrl(state.dictionaryUrl, rec.word))}" target="_blank" rel="noopener" title="Open definition for '${rec.word}'" data-action="def">DEFINITION</a>
        </div>
        <div class="pts-col">
          <div class="pts-row">${isHidden("value") ? "" : `<span class="pts">${fmtNum(rec.wordValue, 1)} VALUE</span>`}${chevron ? `<span class="chev">${open ? "▾" : "▸"}</span>` : ""}</div>
          <span class="letters${chevron ? "" : " no-chev"}">${rec.length} letters</span>
        </div>
      </div>
    </div>`;
}

function unitHtml(rec, stat) {
  const open = state.open.has(rec.word);
  return `<div class="unit k-${rec.meta.cls}${open ? " open" : ""}" data-word="${rec.word}" tabindex="0" role="button" aria-expanded="${open}">
    ${unitHeaderHtml(rec, { chevron: true, preview: rec.previewStats(stat), open })}
    ${open ? detailsHtml(rec) : ""}
  </div>`;
}

function comboHtml(combo, key) {
  const open = state.openCombos.has(key);
  const words = combo.map((r, i) => `${i ? '<span class="plus">+</span>' : ""}<span class="combo-word">${wordTitleHtml(r, `w c-${r.meta.cls}`)}<span class="k c-${r.meta.cls}">(${r.meta.display})</span>${usedMark(r)}${wordTagsHtml(r)}</span>`).join("");
  const total = combo.reduce((s, r) => s + r.wordValue, 0);
  const details = open
    ? `<div class="combo-details">${combo.map((r) => `<div class="combo-unit k-${r.meta.cls}" data-word="${r.word}">${unitHeaderHtml(r, { chevron: false })}${detailsHtml(r)}</div>`).join("")}</div>`
    : "";
  return `<div class="combo${open ? " open" : ""}" data-combo="${key}" tabindex="0" role="button" aria-expanded="${open}">
    <div class="combo-top"><div class="combo-words">${words}</div>
      <div class="pts-row">${isHidden("value") ? "" : `<span class="pts">${fmtNum(total, 1)} VALUE</span>`}<span class="chev">${open ? "▾" : "▸"}</span></div></div>
    ${details}</div>`;
}

function cmpTone(val, def) {
  if (val === null || val === undefined) return "neutral";
  return val > def + 0.01 ? "pos" : val < def - 0.01 ? "neg" : "neutral";
}

const lineHtml = (val, label, extra = "") => (labelHidden(label) ? "" : `<div class="line"><span class="pos">${escapeHtml(val)}</span><span>${escapeHtml(label)}</span>${extra}</div>`);
const gridHtml = (items) => `<div class="stat-grid">${items.filter(([l]) => !labelHidden(l)).map(([l, v, t]) => `<div><span class="lbl">${l}:</span> <span class="${t}">${escapeHtml(v)}</span></div>`).join("")}</div>`;
const sepHtml = (label) => `<hr><span class="field-lbl">${label}</span>`;

function detailsHtml(rec) {
  const h = [];
  if (rec.kind === "TOWER") {
    if (rec.specials.length) {
      const lines = rec.specials.map(([name, val]) =>
        lineHtml(`+${fmtNum(val, 2)}`, prettyName(name), name === "crit" ? `<span>(${formatCritSummary(val)})</span>` : "")).join("");
      h.push(`<div class="col gap-xs">${lines}</div>`);
    }
    if (rec.isCursed && rec.curseEffects.length && !isHidden("curse_effects") && !isHidden("curse")) {
      h.push(sepHtml("Possible curse effects"));
      h.push(rec.curseEffects.map((e) => `<div class="line">${escapeHtml(prettyName(e))}</div>`).join(""));
    }
    h.push(sepHtml("Tower stats"));
    h.push(gridHtml([
      ["Damage", fmtNum(rec.damage, 2), cmpTone(rec.damage, T.damage)],
      ["DPS", fmtNum(rec.dps, 2), cmpTone(rec.dps, T.dps)],
      ["Attack Speed", `${fmtNum(rec.attackSpeed, 2)} (${fmtNum(rec.attacksPerSecond, 2)}/sec)`, cmpTone(rec.attackSpeed, T.attackSpeed)],
      ["Range", fmtNum(rec.range, 2), cmpTone(rec.range, T.range)],
      ["HP", fmtNum(rec.health, 1), cmpTone(rec.health, T.health)],
      ["Armor", fmtNum(rec.armor, 2), cmpTone(rec.armor, T.armor)],
    ]));
  } else if (rec.kind === "HARVESTER") {
    if (rec.harvestResources.length || rec.specials.length) {
      const res = rec.harvestResources.length
        ? `<div class="row wrap" style="gap:16px;padding-bottom:4px">${rec.harvestResources.map((r) => {
          const [letter, fg, bg] = RESOURCE_COLORS[r] || ["?", "#111", "#ccc"];
          return `<span class="row gap-sm"><span class="res-dot" style="background:${bg};color:${fg}">${letter}</span><span class="bold small">Resource ${escapeHtml(titleCase(r))}</span></span>`;
        }).join("")}</div>`
        : "";
      const lines = rec.specials.map(([name, val]) => lineHtml(`+${fmtNum(val, 2)}`, prettyName(name))).join("");
      h.push(`<div class="col gap-xs">${res}${lines}</div>`);
    }
    h.push(sepHtml("Harvester stats"));
    const arm = rec.armor ?? 0;
    h.push(gridHtml([
      ["Harvest Amount", fmtNum(rec.harvestAmount, 2), cmpTone(rec.harvestAmount, H.harvestAmount)],
      ["Harvest Speed", `${fmtNum(rec.harvestSpeed, 2)}/s (${fmtNum(rec.harvestInterval, 3)}s)`, cmpTone(rec.harvestSpeed, 1 / 3.2)],
      ["Harvest Rate", `${fmtNum(rec.harvestRate, 2)}/s`, cmpTone(rec.harvestRate, 2 / 3.2)],
      ["Range", fmtNum(rec.harvestRange, 2), cmpTone(rec.harvestRange, H.harvestRange)],
      ["Resource Types", String(rec.harvestTypes || 0), (rec.harvestTypes || 0) > 1 ? "pos" : "neutral"],
      ["HP", fmtNum(rec.health, 1), cmpTone(rec.health, H.health)],
      ["Armor", fmtNum(arm, 2), arm > 0.01 ? "pos" : "neutral"],
    ]));
  } else if (!rec.deltas.length) {
    h.push(`<div class="small muted">No modifier effects defined.</div>`);
  } else {
    for (const [stat, op, val] of rec.deltas) {
      let extra = op ? `<span class="tiny muted">(${escapeHtml(op.toLowerCase() === "grant" ? "add" : op)})</span>` : "";
      if (stat === "crit") extra += `<span>(${formatCritSummary(val)})</span>`;
      h.push(lineHtml(fmtDelta(op, val), prettyName(stat), extra));
    }
  }
  h.push(bonusNoteHtml(rec), classDetailsHtml(rec));
  if (rec.hasLetterUpgrade && Object.keys(DB.activeUpgrades).length && !isHidden("letters")) h.push(upgradeBreakdownHtml(rec));
  h.push(semanticSectionHtml(rec));
  return `<div class="details">${h.join("")}</div>`;
}

function upgradeBreakdownHtml(rec) {
  const active = DB.activeUpgrades, cat = DB.upgrades;
  const seen = new Set();
  const chips = [];
  for (const ch of rec.word) {
    if (seen.has(ch) || !(ch in active)) continue;
    seen.add(ch);
    const [bkey, tier, val] = active[ch];
    const cnt = rec.counts[ch.charCodeAt(0) - 97];
    const t = cat ? cat.tierInfo(tier) : DEFAULT_TIERS[tier] || DEFAULT_TIERS[1];
    const valStr = cat ? cat.formatValue(bkey, val * cnt) : `+${fmtNum(val * cnt, 2)}`;
    chips.push(`<span class="upg-chip" style="background:${t.color};border-color:${t.border}">${ch.toUpperCase()}${cnt > 1 ? ` ×${cnt}` : ""}: ${escapeHtml(valStr)} ${escapeHtml(cat ? cat.buffLabel(bkey) : prettyName(bkey))}</span>`);
  }
  if (!chips.length) return "";
  return `${sepHtml("Letter upgrades applied")}<div class="row wrap gap-sm">${chips.join("")}</div>`;
}

// ---------------------------------------------------------------------------
// Semantic bonus section (inside details)
// ---------------------------------------------------------------------------
function semUi(word) {
  if (!state.semUi.has(word)) state.semUi.set(word, { shown: false, filter: "", limit: SEMANTIC_PAGE_SIZE, sort: "bonus", desc: true, stats: new Set() });
  return state.semUi.get(word);
}

function semanticSectionHtml(rec) {
  if (isHidden("semantic")) return "";
  if (DB.semanticState === "idle") loadSemantic();
  if (DB.semanticState === "error") return "";
  const ui = semUi(rec.word);
  return `<div class="sem" data-sem="${rec.word}"><hr><div class="sem-head"><button type="button" class="field-lbl sem-title" data-action="sem-fold" aria-expanded="${ui.shown}"></button>
    <input type="search" class="text-input sem-filter upper" placeholder="LETTERS (? = WILDCARD)" spellcheck="false" value="${escapeHtml(ui.filter)}" aria-label="Search semantic bonuses for ${rec.word}" hidden>
    <span class="sem-sort row gap-sm" hidden><select class="text-input select sem-sort-by" aria-label="Sort semantic bonuses">${SEM_SORTS.map(([v, l]) => `<option value="${v}"${ui.sort === v ? " selected" : ""}>${l}</option>`).join("")}</select>
    <select class="text-input select sem-order" aria-label="Order"><option value="desc"${ui.desc ? " selected" : ""}>Descending</option><option value="asc"${ui.desc ? "" : " selected"}>Ascending</option></select></span></div>
    <div class="sem-stats stat-filters" aria-label="Filter semantic bonuses by boosted stat" hidden></div>
    <div class="sem-body"></div></div>`;
}

/** Fill every rendered semantic section (called after render and after the data loads). */
function hydrateSemanticSections(root = document) {
  for (const el of root.querySelectorAll(".sem[data-sem]")) fillSemanticSection(el);
}

function fillSemanticSection(el) {
  const word = el.dataset.sem;
  const rec = DB.byWord.get(word);
  const title = el.querySelector(".sem-title"), input = el.querySelector(".sem-filter"), body = el.querySelector(".sem-body");
  if (!rec || !title) return;
  if (DB.semanticState === "error") { el.remove(); return; }
  const ui = semUi(word), ready = DB.semanticState === "ready";
  const all = ready ? DB.semantic.bonusesFor(rec, DB.activeBlacklist) : [];
  title.textContent = `${ui.shown ? "▾" : "▸"} Semantic bonuses (${ready ? `${fmtInt(all.length)} total` : "loading…"})`;
  title.setAttribute("aria-expanded", ui.shown);
  if (!ready || !ui.shown) {
    input.hidden = true;
    el.querySelector(".sem-sort").hidden = true;
    el.querySelector(".sem-stats").hidden = true;
    body.innerHTML = ui.shown ? `<div class="row small muted"><div class="spinner tiny-spin"></div>Reading the semantic bonus data…</div>` : "";
    return;
  }
  const fromRack = rackMatcher(ui.filter);
  const q = !!fromRack;
  const fromLetters = fromRack ? all.filter(([w]) => fromRack(letterCounts(w), w.length)) : all;
  const statBox = el.querySelector(".sem-stats");
  statBox.hidden = all.length === 0;
  statBox.innerHTML = semStatChipsHtml(fromLetters, ui.stats);
  const req = [...ui.stats].reduce((m, k) => m | BIT[k], 0);
  const filtered = req ? fromLetters.filter(([w]) => { const p = DB.byWord.get(w); return p && (p.positiveMask & req) === req; }) : fromLetters;
  input.hidden = all.length === 0;
  el.querySelector(".sem-sort").hidden = all.length === 0;
  if (!filtered.length) {
    body.innerHTML = `<div class="small muted">${q || req ? "No matching semantic bonuses." : "No semantic bonuses for this word."}</div>`;
    return;
  }
  const sorted = sortSemantic(filtered, ui);
  const visible = sorted.slice(0, ui.limit);
  const stat = activeStat();
  const cards = visible.map(([w]) => {
    const p = DB.byWord.get(w);
    if (!p) return `<div class="sem-row"><span class="bold">${escapeHtml(w.toUpperCase())}</span></div>`;
    return `<div class="unit sem-unit k-${p.meta.cls}" data-word="${w}">${unitHeaderHtml(p, { chevron: false, preview: p.previewStats(stat) })}</div>`;
  }).join("");
  const rem = sorted.length - visible.length;
  body.innerHTML = `<div class="sem-list">${cards}</div>${rem > 0
    ? `<div class="row between"><span class="tiny muted">Showing ${fmtInt(visible.length)} of ${fmtInt(sorted.length)}</span><button type="button" class="pill small-pill" data-action="sem-more">SHOW ALL</button></div>`
    : ""}`;
}

// Stat chips for a semantic bonus list, as on the main page (no DPS, curse or secret class: those aren't boosted stats).
const SEM_STAT_KEYS = STAT_FILTERS.map(([k]) => k).filter((k) => !["dps", "curse", "class"].includes(k));
/** The stat chips over a semantic list, each counting the words in `list` that boost it. */
function semStatChipsHtml(list, on) {
  const counts = new Map(SEM_STAT_KEYS.map((k) => [k, 0]));
  for (const [w] of list) {
    const p = DB.byWord.get(w);
    if (p) for (const k of SEM_STAT_KEYS) if (p.positiveMask & BIT[k]) counts.set(k, counts.get(k) + 1);
  }
  return STAT_FILTERS.filter(([k]) => counts.has(k) && !isHidden(k)).map(([key, label, color]) => {
    const sel = on.has(key), count = counts.get(key);
    return `<button type="button" class="chip${sel ? " on" : ""}${count || sel ? "" : " zero"}" data-action="sem-stat" data-stat="${key}" style="background:${sel ? color : lighten(color)}" aria-pressed="${sel}"><span class="count">${fmtInt(count)}</span>${label}</button>`;
  }).join("");
}

const SEM_SORTS = [["bonus", "Bonus"], ["value", "Value"], ["alphabetical", "Alphabetical"], ["length", "Length"]];
/** The semantic bonus list in the order picked for it. Words that aren't in the word list go last.
    With stat chips on, Bonus sorts by how much of those stats each word gives (scaled as in sortCombined). */
function sortSemantic(list, ui) {
  const sign = ui.desc ? -1 : 1, rec = (w) => DB.byWord.get(w);
  if (ui.sort === "bonus" && ui.stats.size) {
    const scales = [];
    for (const k of ui.stats) {
      let m = 0;
      for (const [w] of list) { const v = rec(w)?.positiveChange(k); if (v != null && v > m) m = v; }
      if (m > 0) scales.push([k, 1 / m]);
    }
    const score = new Map(list.map(([w]) => [w, scales.reduce((t, [k, inv]) => { const v = rec(w)?.positiveChange(k); return v != null ? t + v * inv : t; }, 0)]));
    return list.slice().sort((x, y) => sign * (score.get(x[0]) - score.get(y[0])) || y[1] - x[1] || (rec(y[0])?.wordValue ?? 0) - (rec(x[0])?.wordValue ?? 0) || cmpStr(x[0], y[0]));
  }
  const key = {
    bonus: ([, pct]) => pct,
    value: ([w]) => rec(w)?.wordValue ?? -Infinity,
    length: ([w]) => w.length,
  }[ui.sort];
  return list.slice().sort((a, b) => {
    if (ui.sort === "alphabetical") return (ui.desc ? 1 : -1) * cmpStr(b[0], a[0]);
    const ka = key(a), kb = key(b);
    if (ka === -Infinity || kb === -Infinity) return ka === kb ? 0 : ka === -Infinity ? 1 : -1;
    return sign * (ka - kb) || b[1] - a[1] || cmpStr(a[0], b[0]);
  });
}

let semanticLoading = null;
/** Load the semantic data once; resolves when it is ready (or failed, see DB.semanticState). */
function loadSemantic() {
  if (!semanticLoading && DB.semanticState === "idle") semanticLoading = fetchSemantic();
  return semanticLoading || Promise.resolve();
}

async function fetchSemantic() {
  DB.semanticState = "loading";
  const get = async (url) => {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return gunzipIfNeeded(await res.arrayBuffer());
  };
  const barePromise = get("data/semantic_bare.bin.gz").then(bareFromBinary)
    .catch((err) => { console.warn("Could not load the second semantic set:", err); return null; });
  try {
    const idx = semanticFromBinary(await get("data/semantic.bin.gz"));
    const bare = await barePromise;
    if (bare) idx.addBare(bare);
    if (DB.semanticState === "loading") { // not replaced by a custom file meanwhile
      DB.semantic = idx;
      DB.semanticState = "ready";
      setStatus("status-semantic", bare ? "built-in" : "built-in (partial)", "");
    }
  } catch (err) {
    DB.semanticState = "error";
    DB.semanticError = err.message;
    setStatus("status-semantic", "not loaded", "err");
    console.warn("Could not load semantic bonuses:", err);
  }
  hydrateSemanticSections();
}

// ---------------------------------------------------------------------------
// Control syncing
// ---------------------------------------------------------------------------
function setToggle(btn, on) {
  btn.classList.toggle("on", on);
  btn.setAttribute("aria-pressed", on);
}

function syncControls() {
  document.querySelectorAll("#kind-buttons .kind").forEach((b) => setToggle(b, state.kinds.has(b.dataset.kind)));
  document.querySelectorAll("#op-buttons [data-op]").forEach((b) => setToggle(b, b.dataset.op === state.modOp));
  $("sel-sort").value = state.sortMode;
  document.querySelectorAll("#effect-buttons .res").forEach((b) => setToggle(b, state.effects.has(b.dataset.effect)));
  const em = $("btn-effect-mode");
  em.hidden = state.effects.size < 2;
  em.textContent = state.effectAny ? "MATCH ANY" : "MATCH ALL";
  em.title = state.effectAny ? "Showing harvesters that gather any selected resource. Click to require all of them."
    : "Showing harvesters that gather every selected resource. Click to allow any of them.";
  $("sel-order").value = state.descending ? "desc" : "asc";
  setToggle($("btn-group"), state.groupByLength);
  setToggle($("btn-two"), state.includeTwo);
  setToggle($("btn-clever"), state.clever);
  setToggle($("btn-favorites"), state.favoritesOnly);
  setToggle($("btn-in-order"), state.form.inOrder);
  setToggle($("btn-exact"), state.form.exact);
  syncUsedControls();
  syncUpgradesButton();
  $("chk-blacklist").checked = DB.useBlacklist;
  $("fav-total").textContent = `${fmtInt(state.favorites.size)} ${state.favorites.size === 1 ? "favorite" : "favorites"}`;
  $("used-total").textContent = `${fmtInt(state.usedWords.size)} used ${state.usedWords.size === 1 ? "word" : "words"}`;
  $("inp-dictionary").value = state.dictionaryUrl;
}

function syncUsedControls() {
  const has = hasUsedWords();
  if (!has) state.usedOnly = state.hideUsed = false;
  $("btn-hide-used").hidden = $("btn-used-only").hidden = !has;
  setToggle($("btn-hide-used"), state.hideUsed);
  setToggle($("btn-used-only"), state.usedOnly);
}

function syncUpgradesButton() {
  const n = Object.values(upgradeCounts()).reduce((a, b) => a + b, 0);
  $("btn-upgrades").innerHTML = `UPGRADES${n ? ` <span class="upg-n">${n}</span>` : ""}`;
}

const LETTERS_KEY = "tob-word-finder:letters";
function updateLetterCount() {
  const n = cleanRack($("inp-letters").value).length;
  try { localStorage.setItem(LETTERS_KEY, $("inp-letters").value); } catch { /* ignore */ }
  $("lbl-letter-count").textContent = n === 0 ? "0 letters (browsing all)" : n === 1 ? "1 letter" : `${n} letters`;
}

/** With Advanced closed, say which of its filters are on. */
function syncAdvanced() {
  const on = [["inp-contains", "Contains"], ["inp-starts", "Starts"], ["inp-ends", "Ends"]].filter(([id]) => $(id).value.trim()).map(([id, name]) => `${name} ${$(id).value.trim().toUpperCase()}`);
  const [lo, hi] = lengthRange();
  if (lo !== null || hi !== null) on.push(lo === hi ? `${lo} letters` : `${lo ?? "Any"} to ${hi ?? "any"} letters`);
  $("lbl-advanced").textContent = on.length ? on.join(" · ") : "Contains, starts, ends, length";
  $("lbl-advanced").classList.toggle("active", on.length > 0);
}

function updatePending() {
  syncAdvanced();
  $("lbl-pending").hidden = sameQuery(formSnapshot(), state.applied) || !DB.units.length;
}

/** [min, max] word length from the two Length selects (null = no limit); swaps them if reversed. */
function lengthRange() {
  const v = (id) => { const x = $(id).value; return x === "ALL" ? null : parseInt(x, 10); };
  let lo = v("sel-length-min"), hi = v("sel-length-max");
  if (lo !== null && hi !== null && lo > hi) [lo, hi] = [hi, lo];
  return [lo, hi];
}

function fillLengthOptions() {
  const minL = state.includeTwo ? 2 : 3;
  const top = Math.max(DB.maxLen, 15);
  for (const [id, anyLabel, suffix] of [["sel-length-min", "Any", ""], ["sel-length-max", "Any", ""]]) {
    const sel = $(id);
    const cur = sel.value || "ALL";
    let opts = `<option value="ALL">${anyLabel}</option>`;
    for (let n = minL; n <= top; n++) opts += `<option value="${n}">${n}${suffix}</option>`;
    sel.innerHTML = opts;
    sel.value = [...sel.options].some((o) => o.value === cur) ? cur : "ALL";
  }
  [state.applied.minLen, state.applied.maxLen] = lengthRange();
}

function fillResourceOptions() {
  $("effect-buttons").innerHTML = RESOURCE_FILTER_OPTIONS.map(([v, l, r]) => {
    const [, fg, bg] = RESOURCE_COLORS[r];
    return `<button type="button" class="pill res" data-effect="${v}" style="--res-fg:${fg};--res-bg:${bg}" aria-pressed="false">${l.toUpperCase()}</button>`;
  }).join("");
}

function toast(msg, type = "") {
  const t = document.createElement("div");
  t.className = `toast ${type}`;
  t.textContent = msg;
  $("toasts").appendChild(t);
  setTimeout(() => t.remove(), 2600);
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand("copy"); } catch { /* ignore */ }
    ta.remove();
    return ok;
  }
}

/** Re-render while keeping the page from jumping. */
function rerenderKeepScroll() {
  const y = window.scrollY;
  renderResults();
  syncCollapseButton();
  window.scrollTo(0, y);
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------
function applyForm() {
  state.applied = formSnapshot();
  updatePending();
  runSearch(true);
}

/** Empty the letters and every search filter; keeps view choices such as sorting. */
function clearSearch() {
  for (const id of ["inp-letters", "inp-contains", "inp-starts", "inp-ends"]) $(id).value = "";
  state.effects.clear();
  state.modOp = "";
  state.form.inOrder = state.form.exact = false;
  state.statFilters.clear();
  state.classFilter = "";
  syncSortKey();
  $("sel-length-min").value = $("sel-length-max").value = "ALL";
  fillLengthOptions();
}

function resetAll() {
  clearSearch();
  state.kinds = new Set(["TOWER", "HARVESTER", "MOD"]);
  state.sortBy = "points";
  state.sortMode = "value";
  state.descending = true;
  state.groupByLength = state.includeTwo = state.clever = false;
  state.favoritesOnly = state.usedOnly = state.hideUsed = false;
  state.run.semOnly = state.run.starterOnly = false;
  saveRun();
  syncControls();
  savePrefs();
  updateLetterCount();
  applyForm();
  $("inp-letters").focus();
}

async function useWord(word) {
  const copied = await copyText(word);
  state.usedWords.add(word);
  saveUsed();
  addMade([word]); // words made on this level
  saveRun();
  refreshSemantic();
  syncControls();
  const [remaining, removed] = consumeWordLetters($("inp-letters").value || state.applied.letters, word);
  $("inp-letters").value = remaining;
  state.applied.letters = remaining;
  updateLetterCount();
  updatePending();
  if (removed > 0) toast(`Used ${word.toUpperCase()}${copied ? " — copied" : ""} & removed ${removed} letters (${remaining.length} left)`, "ok");
  else toast(copied ? `Copied ${word.toUpperCase()} to clipboard` : word.toUpperCase());
  runSearch(true);
}

function toggleFavorite(word) {
  const on = !state.favorites.has(word);
  if (on) state.favorites.add(word); else state.favorites.delete(word);
  saveFavorites();
  syncControls();
  renderBanner();
  if (state.favoritesOnly) { runSearch(false); return; }
  for (const btn of document.querySelectorAll(`[data-word="${word}"] > .unit-top .heart`)) {
    btn.classList.toggle("on", on);
    btn.textContent = on ? "♥" : "♡";
    btn.title = `${on ? "Remove from" : "Add to"} favorites`;
  }
}

function syncSortKey() {
  const selected = STAT_FILTERS.map(([k]) => k).filter((k) => state.statFilters.has(k));
  state.sortBy = selected.length > 1 ? "combined_stats" : selected[0] || "points";
}

function toggleStatFilter(key) {
  if (state.statFilters.has(key)) state.statFilters.delete(key); else state.statFilters.add(key);
  if (state.sortMode === "alphabetical") state.sortMode = "value";
  if (key === "class") state.classFilter = "";
  syncSortKey();
  syncControls();
  savePrefs();
  runSearch(true);
}

function replaceWithHtml(el, html) {
  const tmp = document.createElement("div");
  tmp.innerHTML = html;
  const fresh = tmp.firstElementChild;
  el.replaceWith(fresh);
  hydrateSemanticSections(fresh);
  fresh.focus({ preventScroll: true });
}

function toggleUnit(unitEl) {
  const word = unitEl.dataset.word;
  const rec = DB.byWord.get(word);
  if (!rec) return;
  if (state.open.has(word)) state.open.delete(word); else state.open.add(word);
  replaceWithHtml(unitEl, unitHtml(rec, activeStat()));
}

function toggleCombo(comboEl) {
  const key = comboEl.dataset.combo;
  const [wc, i] = key.split(":").map(Number);
  const combo = (comboGroups().get(wc) || [])[i];
  if (!combo) return;
  if (state.openCombos.has(key)) state.openCombos.delete(key); else state.openCombos.add(key);
  replaceWithHtml(comboEl, comboHtml(combo, key));
}

function toggleGroup(key) {
  if (state.collapsed.has(key)) state.collapsed.delete(key); else state.collapsed.add(key);
  rerenderKeepScroll();
}

function toggleAllGroups() {
  const totals = groupTotals();
  const all = [...totals.keys()].every((k) => state.collapsed.has(k));
  for (const k of totals.keys()) if (all) state.collapsed.delete(k); else state.collapsed.add(k);
  rerenderKeepScroll();
}

function groupsMore(showAll) {
  const totals = groupTotals();
  const gc = totals.size;
  const step = Math.max(1, Math.floor(PAGE_SIZE / gc));
  for (const [k, t] of totals) state.groupLimits.set(k, showAll ? t : Math.min(t, groupVisible(k, t, gc) + step));
  rerenderKeepScroll();
}

function groupMore(key) {
  const totals = groupTotals();
  const t = totals.get(key) || 0;
  state.groupLimits.set(key, Math.min(t, groupVisible(key, t, totals.size) + PAGE_SIZE));
  rerenderKeepScroll();
}

// ---------------------------------------------------------------------------
// Letter upgrades dialog
// ---------------------------------------------------------------------------
/** Recalculating every word and searching again takes a moment, so while the upgrades dialog is open it waits until it closes. */
let statsLate = null; // the letter upgrades to apply then
const upgradesOpen = () => $("dlg-upgrades").open;
function recomputeStats(letters) {
  if (upgradesOpen()) statsLate = letters; else { statsLate = null; DB.applyLetterUpgrades(letters); }
}
function finishUpgrades() {
  if (!statsLate) return;
  DB.applyLetterUpgrades(statsLate);
  statsLate = null;
  renderQuests();
  runSearch(false);
}
function applyLetterUpgrades(refresh = true) {
  const cat = DB.upgrades;
  if (!cat) {
    recomputeStats({});
  } else {
    const valid = {};
    for (const [ch, sel] of Object.entries(state.letterUpgrades)) {
      if (!Array.isArray(sel) || !/^[A-Z]$/.test(ch)) continue;
      const [bkey, tier] = sel;
      const avail = cat.availableTiers(ch, bkey);
      if (!avail.length) continue;
      const use = avail.includes(tier) ? tier : avail[0];
      if (cat.value(ch, bkey, use) !== null) valid[ch] = [bkey, use];
    }
    state.letterUpgrades = valid;
    recomputeStats(cat.resolve(valid));
  }
  saveUpgrades();
  syncUpgradesButton();
  if (refresh && !upgradesOpen()) runSearch(false);
}

function setLetterUpgrade(ch, bkey) {
  const cat = DB.upgrades;
  if (!cat) return;
  const avail = cat.availableTiers(ch, bkey);
  const prev = state.letterUpgrades[ch];
  if (!avail.length || (prev && prev[0] === bkey && avail.includes(prev[1]))) return;
  state.letterUpgrades[ch] = [bkey, avail[0]];
  applyLetterUpgrades();
  renderUpgradesDialog();
}

function stepLetterTier(ch, delta) {
  const cat = DB.upgrades, cur = state.letterUpgrades[ch];
  if (!cat || !cur) return;
  const avail = cat.availableTiers(ch, cur[0]);
  const idx = Math.max(0, avail.indexOf(cur[1]));
  const next = idx + delta;
  if (next < 0) delete state.letterUpgrades[ch];
  else if (next < avail.length) state.letterUpgrades[ch] = [cur[0], avail[next]];
  else return;
  applyLetterUpgrades();
  renderUpgradesDialog();
}

function removeLetterUpgrade(ch) {
  if (!(ch in state.letterUpgrades)) return;
  delete state.letterUpgrades[ch];
  applyLetterUpgrades();
  renderUpgradesDialog();
}

function clearLetterUpgrades() {
  if (!Object.keys(state.letterUpgrades).length) return;
  state.letterUpgrades = {};
  applyLetterUpgrades();
  renderUpgradesDialog();
}

function upgChip(t, text, attrs = "") {
  return `<span class="upg-chip" style="background:${t.color};border-color:${t.border}"${attrs}>${escapeHtml(text)}</span>`;
}

/** Letter upgrades only reach words made after them, so say how many made words have this one, and let that be fixed at once. */
function madeWithHtml(ch) {
  const made = state.run.made.filter((m) => !m.gone && !m.start && m.w.includes(ch)), cur = lettersNow()[ch], have = made.filter((m) => lettersOf(m)[ch]).length;
  if (!made.length || (!cur && !have)) return "";
  return `<div class="row wrap gap-sm made-with"><span class="small">Words you've made with ${ch.toUpperCase()}: <b>${have} of ${made.length}</b> ${have === 1 ? "has" : "have"} this upgrade.</span>
    ${cur ? `<button type="button" class="mini" data-made-with="${ch}:1" title="You had this upgrade before making any of them">GIVE IT TO ALL</button>` : ""}
    ${have ? `<button type="button" class="mini ghost" data-made-with="${ch}:" title="You got this upgrade after making all of them">TAKE IT FROM ALL</button>` : ""}
    <span class="tiny muted">Or click a word on your board to change just that one.</span></div>`;
}

function renderUpgradesDialog() {
  const cat = DB.upgrades;
  renderBonusTabs();
  const grid = $("upg-grid"), picker = $("upg-picker"), summary = $("upg-summary");
  if (!cat) {
    grid.innerHTML = `<div class="small bold err-text">Upgrade data is not loaded. Load upgrades.json in Settings.</div>`;
    picker.innerHTML = summary.innerHTML = "";
    return;
  }
  grid.innerHTML = `<div class="letter-grid">${[...ALPHABET].map((ch) => {
    const cur = state.letterUpgrades[ch];
    const pts = (cat.letters[ch] || {}).scrabble ?? SCRABBLE_POINTS[ch.toLowerCase()] ?? 1;
    let plus = "", minus = "", style = "", tip = `Click to select an upgrade for ${ch}`;
    if (cur) {
      const [bkey, tier] = cur;
      const avail = cat.availableTiers(ch, bkey);
      const idx = Math.max(0, avail.indexOf(tier));
      const canUp = idx + 1 < avail.length;
      plus = `<button type="button" class="tier-btn" data-upg-step="${ch}:1" ${canUp ? `title="Upgrade ${ch} to ${cat.tierInfo(avail[idx + 1]).name}"` : `disabled title="Already at max tier for this upgrade"`}>+</button>`;
      minus = `<button type="button" class="tier-btn" data-upg-step="${ch}:-1" title="${idx > 0 ? `Downgrade ${ch} to ${cat.tierInfo(avail[idx - 1]).name}` : `Remove upgrade from ${ch}`}">−</button>`;
      const t = cat.tierInfo(tier);
      style = ` style="background:${t.color};border-color:${t.border}"`;
      tip = `${ch}: ${t.name} ${cat.buffLabel(bkey)} (${cat.formatValue(bkey, cat.value(ch, bkey, tier) || 0)}) — click to change`;
    }
    return `<div class="letter-slot"><div class="tier-slot">${plus}</div>
      <button type="button" class="letter-tile${state.selectedUpgradeLetter === ch ? " selected" : ""}" data-upg-letter="${ch}"${style} title="${escapeHtml(tip)}"><span class="letter-char">${ch}</span><span class="letter-pts">${pts}</span></button>
      <div class="tier-slot">${minus}</div></div>`;
  }).join("")}</div>`;

  const sel = state.selectedUpgradeLetter;
  if (!sel) {
    picker.innerHTML = `<div class="small muted">Click any letter tile above to select its upgrade type.</div>`;
  } else {
    const cur = state.letterUpgrades[sel];
    let head = `<span class="field-lbl">Select upgrade for "${sel}"</span>`;
    if (cur) {
      const t = cat.tierInfo(cur[1]);
      head += upgChip(t, `${t.name} ${cat.buffLabel(cur[0])} (${cat.formatValue(cur[0], cat.value(sel, cur[0], cur[1]) || 0)})`);
    }
    const choices = cat.buffTypes.map(({ key, label }) => {
      const avail = cat.availableTiers(sel, key);
      let vals = avail.map((t) => cat.value(sel, key, t)).filter((v) => v !== null).map((v) => cat.formatValue(key, v)).join(" / ");
      if (avail.length === 1) vals += ` (${cat.tierInfo(avail[0]).name} only)`;
      const active = cur && cur[0] === key;
      return `<button type="button" class="upg-choice${active ? " active" : ""}" data-upg-set="${sel}:${key}"><span class="bold tiny">${escapeHtml(label)}</span><span class="upg-vals">${escapeHtml(vals)}</span></button>`;
    }).join("");
    picker.innerHTML = `<div class="row between wrap"><div class="row wrap">${head}</div>${cur ? `<button type="button" class="pill small-pill" data-upg-remove="${sel}">REMOVE UPGRADE</button>` : ""}</div>
      <div class="upg-grid">${choices}</div>${madeWithHtml(sel.toLowerCase())}`;
  }

  const active = Object.keys(state.letterUpgrades).sort();
  summary.innerHTML = active.length
    ? active.map((ch) => {
      const [bkey, tier] = state.letterUpgrades[ch];
      return upgChip(cat.tierInfo(tier), `${ch}: ${cat.formatValue(bkey, cat.value(ch, bkey, tier) || 0)} ${cat.buffLabel(bkey)}`, ` data-upg-letter="${ch}" role="button" tabindex="0"`);
    }).join("")
    : `<span class="small muted">No letter upgrades active.</span>`;
}

function bindUpgradesDialog() {
  $("upg-legend").innerHTML = [1, 2, 3].map((t) => upgChip(DEFAULT_TIERS[t], DEFAULT_TIERS[t].name)).join("");
  $("btn-upgrades").addEventListener("click", () => openUpgrades());
  $("dlg-upgrades").addEventListener("close", () => setTimeout(finishUpgrades, 30)); // let the dialog disappear first
  $("btn-upg-clear").addEventListener("click", clearUpgradeTab);
  $("dlg-upgrades").addEventListener("click", (e) => {
    const t = e.target;
    const step = t.closest("[data-upg-step]");
    if (step) { const [ch, d] = step.dataset.upgStep.split(":"); return stepLetterTier(ch, Number(d)); }
    const letter = t.closest("[data-upg-letter]");
    if (letter) { state.selectedUpgradeLetter = letter.dataset.upgLetter; return renderUpgradesDialog(); }
    const set = t.closest("[data-upg-set]");
    if (set) { const [ch, key] = set.dataset.upgSet.split(":"); return setLetterUpgrade(ch, key); }
    const mw = t.closest("[data-made-with]");
    if (mw) {
      const [ch, give] = mw.dataset.madeWith.split(":"), cur = lettersNow()[ch];
      for (const m of state.run.made) {
        if (m.gone || m.start || !m.w.includes(ch)) continue;
        m.up = { ...lettersOf(m) };
        if (give && cur) m.up[ch] = cur.slice(); else delete m.up[ch];
      }
      boardChanged();
      return renderUpgradesDialog();
    }
    const rm = t.closest("[data-upg-remove]");
    if (rm) return removeLetterUpgrade(rm.dataset.upgRemove);
  });
}

// ---------------------------------------------------------------------------
// Files (import/export)
// ---------------------------------------------------------------------------
function readFile(input) {
  return new Promise((resolve, reject) => {
    const f = input.files && input.files[0];
    if (!f) return reject(new Error("No file selected"));
    const r = new FileReader();
    r.onload = () => resolve({ text: String(r.result), file: f });
    r.onerror = () => reject(r.error);
    r.readAsText(f);
  });
}

function formatSize(bytes) {
  let size = bytes;
  for (const u of ["B", "KB", "MB", "GB"]) {
    if (size < 1024 || u === "GB") return u === "B" ? `${size} B` : `${size.toFixed(1)} ${u}`;
    size /= 1024;
  }
  return "";
}

function setStatus(id, text, cls) {
  const el = $(id);
  if (!el) return;
  el.textContent = text;
  el.className = `status ${cls || ""}`;
}

function afterDataChange() {
  DB.refresh();
  applyLetterUpgrades(false);
  fillLengthOptions();
  state.applied = formSnapshot();
  updatePending();
  runSearch(true);
}

function onFile(id, handler) {
  $(id).addEventListener("change", async (e) => {
    try {
      const { text, file } = await readFile(e.target);
      await handler(text, file);
    } catch (err) {
      handler.onError && handler.onError(err);
    }
    e.target.value = "";
  });
}

function fileLoader(statusId, label, load) {
  const h = async (text, file) => {
    const msg = await load(text, file);
    setStatus(statusId, `${file.name} · ${formatSize(file.size)}`, "custom");
    toast(msg, "ok");
  };
  h.onError = (err) => { setStatus(statusId, "failed to load", "err"); toast(`Could not load ${label}: ${err.message}`, "err"); };
  return h;
}

function importUserData(text) {
  let favorites = [], used = [], dictionary = null;
  const trimmed = text.trim();
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    const data = JSON.parse(text);
    if (Array.isArray(data)) favorites = data;
    else if (data && typeof data === "object") {
      if (!Array.isArray(data.favorites)) throw new Error("User data must include a 'favorites' list.");
      favorites = data.favorites;
      used = data.used_words ?? [];
      if (!Array.isArray(used)) throw new Error("'used_words' must be a list of words.");
      if (typeof data.dictionary_url === "string") dictionary = data.dictionary_url;
    } else throw new Error("User data must be a JSON object.");
    if ([...favorites, ...used].some((w) => typeof w !== "string")) throw new Error("Lists must only contain words.");
  } else {
    favorites = [...parseWordList(text)]; // legacy favorites.txt
  }
  const add = (set, list) => { let n = 0; for (const w of list) { const c = w.trim().toLowerCase(); if (c && !set.has(c)) { set.add(c); n++; } } return n; };
  const nf2 = add(state.favorites, favorites), nu = add(state.usedWords, used);
  saveFavorites();
  saveUsed();
  if (dictionary !== null) {
    state.dictionaryUrl = normalizeDictionaryUrl(dictionary);
    saveJson(STORE.dictionary, state.dictionaryUrl);
  }
  syncControls();
  runSearch(false);
  return `Imported ${fmtInt(nf2)} new favorites and ${fmtInt(nu)} new used words`;
}

/** Words the player has made: known_words.txt lines, or save.json's `sns_unlocked_v1`. */
function gameSaveWords(text, name) {
  const words = new Set();
  const trimmed = text.trim();
  if (trimmed.startsWith("{")) {
    const blob = JSON.parse(trimmed);
    const keys = blob && blob.keys, values = blob && blob.values;
    if (!Array.isArray(keys) || !Array.isArray(values)) throw new Error(`${name} is not a Towers of Babble save file.`);
    const i = keys.indexOf("sns_unlocked_v1");
    if (i >= 0 && typeof values[i] === "string") for (const part of values[i].split(",")) { const w = part.trim().toLowerCase(); if (w) words.add(w); }
  } else {
    for (const line of text.split(/\r?\n/)) { const w = line.trim().toLowerCase(); if (w) words.add(w); }
  }
  return words;
}

async function importGameSave(input) {
  const files = [...(input.files || [])];
  if (!files.length) return;
  try {
    const words = new Set();
    for (const f of files) for (const w of gameSaveWords(await f.text(), f.name)) words.add(w);
    if (!words.size) throw new Error("No made words were found in the selected file(s).");
    const before = state.usedWords.size;
    state.usedWords = words;
    saveUsed();
    syncControls();
    runSearch(false);
    toast(`Used words replaced with ${fmtInt(words.size)} words from your game save (was ${fmtInt(before)})`, "ok");
  } catch (err) {
    toast(`Could not import game save: ${err.message}`, "err");
  }
  input.value = "";
}

function bindFileInputs() {
  $("file-game-save").addEventListener("change", (e) => importGameSave(e.target));
  onFile("file-units", fileLoader("status-units", "units", (text) => {
    DB.base = validateUnits(JSON.parse(text));
    afterDataChange();
    return `Loaded ${fmtInt(DB.base.length)} units`;
  }));
  onFile("file-cursed", fileLoader("status-cursed", "cursed words", (text, file) => {
    const data = file.name.toLowerCase().endsWith(".txt") ? cursedUnitsFromText(text) : JSON.parse(text);
    DB.extra = validateUnits(data, true);
    afterDataChange();
    return `Loaded ${fmtInt(DB.extra.length)} cursed words`;
  }));
  onFile("file-blacklist", fileLoader("status-blacklist", "blacklist", (text) => {
    DB.blacklist = parseWordList(text);
    afterDataChange();
    return `Blacklist has ${fmtInt(DB.blacklist.size)} words; ${fmtInt(DB.units.length)} units remain`;
  }));
  onFile("file-semantic", fileLoader("status-semantic", "semantic JSON", async (text) => {
    const idx = await semanticFromJson(JSON.parse(text));
    DB.semantic = idx;
    DB.semanticState = "ready";
    rerenderKeepScroll();
    refreshSemantic();
    return `Loaded semantic data (${fmtInt(idx.hostWords.length)} hosts, ${fmtInt(idx.pairsByHost.size)} curated entries)${idx.thresholds ? "" : " — no thresholds, so mods only show curated pairs"}`;
  }));
  onFile("file-upgrades", fileLoader("status-upgrades", "upgrades JSON", (text) => {
    const cat = new UpgradeCatalog(JSON.parse(text));
    DB.upgrades = cat;
    applyLetterUpgrades(true);
    return `Loaded letter upgrades (${Object.keys(cat.letters).length} letters, ${cat.buffTypes.length} upgrade types)`;
  }));
  const ud = async (text) => toast(importUserData(text), "ok");
  ud.onError = (err) => toast(`Could not import user data: ${err.message}`, "err");
  onFile("file-user-data", ud);

  $("btn-export").addEventListener("click", async () => {
    const data = { version: 1, favorites: [...state.favorites].sort(), used_words: [...state.usedWords].sort(), dictionary_url: state.dictionaryUrl };
    const text = JSON.stringify(data, null, 2) + "\n";
    if (window.pywebview && window.pywebview.api) { // the program's window can't download files, so ask where to save it
      const res = await window.pywebview.api.save_export(text);
      if (res.error) toast(`Could not export: ${res.error}`, "err");
      else if (res.ok) toast("Exported your favorites and used words", "ok");
      return;
    }
    const blob = new Blob([text], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "user_data.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  $("btn-clear-favs").addEventListener("click", () => {
    if (!state.favorites.size || !confirm(`Remove all ${state.favorites.size} favorites?`)) return;
    state.favorites.clear();
    saveFavorites();
    syncControls();
    runSearch(false);
  });
  $("btn-clear-used").addEventListener("click", () => {
    if (!state.usedWords.size || !confirm(`Forget all ${state.usedWords.size} used words?`)) return;
    state.usedWords.clear();
    saveUsed();
    syncControls();
    runSearch(false);
  });
  $("chk-blacklist").addEventListener("change", (e) => {
    DB.useBlacklist = e.target.checked;
    savePrefs();
    afterDataChange();
  });
  const saveDict = (raw) => {
    state.dictionaryUrl = normalizeDictionaryUrl(raw);
    saveJson(STORE.dictionary, state.dictionaryUrl);
    $("inp-dictionary").value = state.dictionaryUrl;
    rerenderKeepScroll();
    toast(raw === DEFAULT_DICTIONARY_URL ? `Dictionary link reset to default (${DEFAULT_DICTIONARY_URL})` : `Dictionary link saved: ${state.dictionaryUrl}`, "ok");
  };
  $("btn-dict-save").addEventListener("click", () => saveDict($("inp-dictionary").value));
  $("btn-dict-default").addEventListener("click", () => saveDict(DEFAULT_DICTIONARY_URL));
  $("inp-dictionary").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); saveDict(e.target.value); } });
}

// ---------------------------------------------------------------------------
// Quest slots UI
// ---------------------------------------------------------------------------
function kindOptions(ids, cur) {
  const word = ids.filter((k) => !QUEST_KINDS[k].board);
  const brd = ids.filter((k) => QUEST_KINDS[k].board);
  const opt = (k) => `<option value="${k}"${k === cur ? " selected" : ""}>${escapeHtml(QUEST_KINDS[k].label)}</option>`;
  return `<option value="">No quest</option>
    <optgroup label="Word quests">${word.map(opt).join("")}</optgroup>
    <optgroup label="Board quests (tracked in game)">${brd.map(opt).join("")}</optgroup>`;
}

/** What a quest still needs you to fill in, or "". */
function questAsks(i) {
  const q = state.quests[i], def = QUEST_KINDS[q.kind];
  if (!def) return "";
  if (q.done) return i > 0 || !q.reward ? "pick the reward" : "";
  if (def.pool && !q.letter) return "pick the letter";
  if (q.kind === "SpecificWord" && !q.goal) return "pick the word";
  return q.kind === "DefinitionWord" && !q.pick && !(q.defQuery || "").trim() ? "enter the definition" : "";
}
const openIfAsked = (i) => { state.questOpen = questAsks(i) ? i : -1; };

function questSlotHtml(i) {
  const q = state.quests[i];
  const def = QUEST_KINDS[q.kind];
  const ids = i === 0 ? MAJOR_KIND_IDS : MINOR_KIND_IDS;
  const extra = [];
  if (def && def.pool) {
    extra.push(`<div class="col"><label class="field-lbl" for="q-letter-${i}">Letter</label>
      <select id="q-letter-${i}" class="text-input select" data-q="letter">
        <option value="">Pick the letter…</option>
        ${def.pool.split("").map((ch) => `<option value="${ch}"${ch === q.letter ? " selected" : ""}>${ch}</option>`).join("")}
      </select></div>`);
  }
  if (q.kind === "SpecificWord") {
    extra.push(`<div class="col"><label class="field-lbl" for="q-goal-${i}">Word</label>
      <select id="q-goal-${i}" class="text-input select" data-q="goal">
        <option value="">Any of the 24 goal words</option>
        ${QUEST_GOAL_WORDS.map((w) => `<option value="${w}"${w === q.goal ? " selected" : ""}>${w.toUpperCase()}</option>`).join("")}
      </select></div>`);
  }
  if (q.kind === "DefinitionWord") {
    extra.push(`<div class="col"><label class="field-lbl" for="q-def-${i}">Definition (optional)</label>
      <div class="row nowrap gap-sm">
        <input id="q-def-${i}" class="text-input grow" data-q="defQuery" placeholder="Type or paste the definition…" spellcheck="false" value="${escapeHtml(q.defQuery)}">
        <select class="text-input select q-len" data-q="defLen" title="Word length shown in the quest">
          <option value=""${q.defLen ? "" : " selected"}>4–5</option>
          <option value="4"${q.defLen === "4" ? " selected" : ""}>4</option>
          <option value="5"${q.defLen === "5" ? " selected" : ""}>5</option>
        </select>
      </div>
      <div class="q-hits" id="q-hits-${i}"></div></div>`);
  }
  const done = q.done;
  const doneBtn = def ? (done
    ? `<span class="q-complete">✓ COMPLETE</span><button type="button" class="mini undo-btn" data-q-action="undo" title="Mark this quest as not finished">UNDO</button>`
    : `<button type="button" class="mini done-btn" data-q-action="done" title="Mark this quest as finished and add its reward">✓ DONE</button>`) : "";
  if (done) extra.push(i === 0 ? rewardHtml(q) : minorRewardHtml());
  const alts = i === 0 && state.run.level && state.run.level.majors.some((m) => m[0] === q.kind) ? state.run.level.majors.filter((m) => m[0] !== q.kind) : [];
  if (alts.length && !done && !isHidden("quest_order")) extra.push(`<div class="tiny muted">Depends on how much the map holds. Not what you see in game?${alts.map((m) => ` <button type="button" class="linkish" data-q-alt="${m[0]}">Use ${escapeHtml(questLabel(m))}</button>`).join("")}</div>`);
  const select = `<select class="text-input select" data-q="kind" aria-label="${SLOT_NAMES[i]}">${kindOptions(ids, q.kind)}</select>`;
  const guide = `<button type="button" class="q-help" data-q-guide title="All quests and their targets" aria-label="All quests and their targets">?</button>`;
  if (!def) return `<div class="qslot qs-${i} empty" data-slot="${i}"><span class="qflag qt-${i}">${SLOT_TAGS[i]}</span>${select}${i ? "" : guide}</div>`;
  const open = state.questOpen === i, ask = questAsks(i);
  const reward = !done && q.stat ? `<span class="q-reward">+${minorReward(q.stat)} ${q.stat === "health" ? "HP" : escapeHtml(prettyName(q.stat))}</span>` : "";
  return `<div class="qslot qs-${i}${done ? " done" : ""}${open ? " open" : ""}" data-slot="${i}">
    <button type="button" class="q-name" data-q-open aria-expanded="${open}" title="${open ? "Close the details" : "Details, or pick another quest"}"><span class="qflag qt-${i}">${SLOT_TAGS[i]}</span><b>${escapeHtml(questTitle(def, q))}</b>${ask && !open ? `<span class="q-ask">${ask}</span>` : ""}<span class="q-caret" aria-hidden="true">${open ? "▴" : "▾"}</span></button>
    <div class="q-line">${reward}<span class="q-count small bold muted" id="q-count-${i}"></span>${doneBtn}</div>
  </div>${open ? `<div class="q-details qs-${i}" data-slot="${i}">
    <div class="row nowrap gap-sm">${select}${guide}</div>
    ${extra.join("")}
    <div class="small muted">${escapeHtml(def.desc)}${BOARD_QUESTS[q.kind] ? " Counted from your buildings below." : def.board ? " Not decided by words, so no words are flagged." : ""}</div>
  </div>` : ""}`;
}

function minorRewardHtml() {
  return `<div class="reward-box"><div class="bold small">Which reward did it give?</div>
    <div class="row wrap gap-sm">${MINOR_STATS.map((k) => `<button type="button" class="mini" data-q-minor="${k}">${escapeHtml(boostText(k, minorReward(k)))}</button>`).join("")}
    <button type="button" class="mini ghost" data-q-minor="">SKIP</button></div></div>`;
}

const SCOPE_TEXT = { T: "all towers", H: "all harvesters", B: "all buildings" };
function rewardHtml(q) {
  if (q.reward) {
    return `<div class="reward-done tiny bold">Reward: ${q.reward === "mod" ? "third mod slot on one building" : "global upgrade added (listed above)"}
      <button type="button" class="linkish" data-q-action="reward-reset">change</button></div>`;
  }
  const first = GLOBAL_BUFFS[0];
  return `<div class="reward-box">
    <div class="bold small">Which reward did you take?</div>
    <div class="tiny muted">Pick the global upgrade card you took. It's added to every matching word below.</div>
    <select class="text-input select" id="boost-type" aria-label="Global upgrade">
      ${GLOBAL_BUFFS.map(([k, , v, sc]) => `<option value="${k}">${escapeHtml(boostText(k, v))} (${SCOPE_TEXT[sc]})</option>`).join("")}
    </select>
    <div class="row nowrap gap-sm">
      <input class="text-input boost-val" id="boost-val" type="number" step="0.25" min="0" value="${first[2]}" title="Value shown on the card" aria-label="Upgrade value">
      <button type="button" class="mini" data-q-action="add-boost">ADD UPGRADE</button>
    </div>
    <button type="button" class="mini ghost self-start" data-q-action="mod-slot">TOOK THE 3RD MOD SLOT INSTEAD</button>
  </div>`;
}

// Quests pop-up. Each entry is a quest kind, with an example word where one helps.
const QUEST_GUIDE = [
  [0, "Use a letter", "The game picks one letter. Use it this many times.", [["UseLetterRare"], ["UseLetterHigh"], ["UseLetterMid"], ["UseLetterCommon"]]],
  [0, "Make words of one length", "Make this many words.", [["WordsExactly3"], ["WordsExactly4"], ["WordsExactly5"], ["WordsExactly6"], ["WordsExactly7"], ["Words7Plus"], ["Words8Plus"], ["Word12Plus"]]],
  [0, "Other word quests", "", [["CursedWordsMade"], ["RackClears"], ["ThreeClassBuildings"]]],
  [0, "On the map", "Not about single words, so nothing is tagged.", [["HoldWood"], ["HoldOre"], ["HoldCrystal"], ["MineNodes"], ["BuildingsDestroyed"], ["MetaWord8Plus"]]],
  [1, "Find a word that fits", "", [["Word8Plus", "elephant"], ["Word15Score", "quartz"], ["YOnlyVowel", "rhythm"], ["OneConsonant6", "sequoia"], ["QuadLetterWord", "senseless"], ["TripleLetterWords", "banana"], ["TwoPairWords", "balloon"], ["BeginEndSame", "treat"], ["Palindromes", "level"]]],
  [1, "Make one given word", "", [["SpecificWord", "sandwich"], ["DefinitionWord"]]],
  [1, "On the map", "Counted from the buildings and mods you add under Words made.", [["AllBuildings2Mods"], ["ControlThreeSame"]]],
];
const QUEST_SHORT = {
  UseLetterRare: "Rare", UseLetterHigh: "High", UseLetterMid: "Mid", UseLetterCommon: "Common",
  WordsExactly3: "3 letters", WordsExactly4: "4 letters", WordsExactly5: "5 letters", WordsExactly6: "6 letters", WordsExactly7: "7 letters",
  Words7Plus: "7+ letters", Words8Plus: "8+ letters", Word12Plus: "12+ letters",
  CursedWordsMade: "Cursed words", RackClears: "Rack clears", ThreeClassBuildings: "Triple-class building",
  HoldWood: "Hold wood", HoldOre: "Hold ore", HoldCrystal: "Hold crystal", MineNodes: "Mine out nodes", BuildingsDestroyed: "Buildings destroyed", MetaWord8Plus: "8+ letter meta word",
  Word8Plus: "8+ letter word", Word15Score: "14+ point word", YOnlyVowel: "Y as the only vowel", OneConsonant6: "Vowel-heavy word", QuadLetterWord: "Quadruple letter",
  TripleLetterWords: "Triple-letter words", TwoPairWords: "Double-pair words", BeginEndSame: "Bookended words", Palindromes: "Palindromes",
  SpecificWord: "Make '…'", DefinitionWord: "Mystery word", AllBuildings2Mods: "Fully modded", ControlThreeSame: "3 of a kind",
};
const QUEST_HOW = {
  RackClears: "Use every letter on your rack.", ThreeClassBuildings: "Control a building with 3+ secret classes.",
  HoldWood: "Have this much at one time.", HoldOre: "Have this much at one time.", HoldCrystal: "Have this much at one time.",
  Word15Score: "Tile points add up to 14 or more. Upgrades don't count.", SpecificWord: "One of 24 eight-letter words.", DefinitionWord: "Match the definition the game shows. 4 or 5 letters.",
  YOnlyVowel: "Uses a Y and no A, E, I, O, or U.", OneConsonant6: "6+ letters, at most two consonants. Y counts as a vowel.", TripleLetterWords: "The same letter 3 or more times.",
  QuadLetterWord: "The same letter 4 or more times.", TwoPairWords: "Two different letters, twice each.", BeginEndSame: "Start and end with the same letter.", Palindromes: "Read the same backwards.",
  Word8Plus: "Any word of 8 letters or more.", BuildingsDestroyed: "By the enemy. Deleting them doesn't count.", MineNodes: "Mine resource nodes down to 0.", MetaWord8Plus: "Spelled by your buildings.",
};
function renderQuestGuide() {
  const slotOf = (kind) => state.quests.findIndex((q) => q.kind === kind);
  const item = ([kind, example]) => {
    const def = QUEST_KINDS[kind], slot = slotOf(kind), q = slot < 0 ? null : state.quests[slot];
    const compact = /^Words?(Exactly|\d+Plus)/.test(kind) && def.major;
    const how = def.pool ? `<span class="qg-tiles">${def.pool.split("").map((ch) => `<i>${ch}</i>`).join("")}</span>` : compact ? "" : `<span class="qg-how">${escapeHtml(QUEST_HOW[kind] || def.desc)}</span>`;
    const hide = spoiled("quest_table", kind, slot >= 0);
    return `<li class="qg-item${slot < 0 ? "" : " mine"}${hide ? ` spoiler"${spoilAttrs("quest_table", kind)}` : '"'}><b class="qg-n">${fmtInt((q && q.target) || def.target)}${def.target < 1000 ? "<small>×</small>" : ""}</b><span class="qg-text"><b>${escapeHtml(QUEST_SHORT[kind])}${slot < 0 ? "" : ` <span class="qflag qt-${slot}">${SLOT_TAGS[slot]}</span>`}${example ? ` <span class="qg-eg">${example.toUpperCase()}</span>` : ""}</b>${how}</span></li>`;
  };
  for (const major of [0, 1]) {
    $(`quest-guide-${major}`).innerHTML = QUEST_GUIDE.filter((g) => g[0] === major).map(([, name, note, items]) =>
      `<section class="qg-group"><h4>${name}</h4>${note ? `<p class="tiny muted">${note}</p>` : ""}<ul class="${/length/.test(name) ? "qg-list small-items" : "qg-list"}">${items.map(item).join("")}</ul></section>`).join("");
  }
}

function renderQuests() {
  const el = $("quest-slots");
  el.className = "quest-slots n3";
  el.innerHTML = [0, 1, 2].map(questSlotHtml).join("");
  renderQuestNext();
  renderLevelPanel();
  state.quests.forEach((q, i) => { if (q.kind === "DefinitionWord") updateMysteryHits(i, false); });
  renderQuestCounts();
}

/** With words of several quests picked: any of them, or all of them. */
function toggleQuestFilter(i) {
  if (state.questFilter.has(i)) state.questFilter.delete(i); else state.questFilter.add(i);
  savePrefs();
  runSearch(true);
}
/** The MAJOR / Q1 / Q2 flags beside Results: how many words count for each quest, and a click keeps just those. */
function renderQuestFilter() {
  const quests = activeWordQuests(), active = new Set(quests.map(([i]) => i)), mode = $("btn-qf-mode"), box = $("quest-flags");
  const had = box.contains(document.activeElement) ? document.activeElement.dataset.qf : null;
  box.innerHTML = quests.map(([i, q, def]) => {
    const n = state.questCounts[i] || 0, on = state.questFilter.has(i);
    return `<button type="button" class="qf-flag qf-${i}${on ? " on" : ""}" data-qf="${i}" aria-pressed="${on}" title="${escapeHtml(`${SLOT_NAMES[i]}: ${questTitle(def, q)}. ${on ? "Click to show all words again" : "Click to show only these words"}`)}"${n || on ? "" : " disabled"}><span class="qflag qt-${i}">${SLOT_TAGS[i]}</span>${fmtInt(n)}</button>`;
  }).join("");
  if (had) { const b = box.querySelector(`[data-qf="${had}"]`); if (b) b.focus({ preventScroll: true }); }
  mode.hidden = [...state.questFilter].filter((i) => active.has(i)).length < 2;
  mode.textContent = state.questAll ? "ALL PICKED QUESTS" : "ANY PICKED QUEST";
  mode.title = state.questAll ? "Words that count for every picked quest. Click for any of them." : "Words that count for any picked quest. Click for words that count for all of them.";
}

function renderQuestCounts() {
  renderQuestFilter();
  state.quests.forEach((q, i) => {
    const el = $(`q-count-${i}`);
    if (!el) return;
    const def = QUEST_KINDS[q.kind];
    const n = state.questCounts[i];
    const board = def && BOARD_QUESTS[q.kind] && state.run.made.length ? BOARD_QUESTS[q.kind]() : null, need = def && (q.target || def.target), on = state.questFilter.has(i);
    el.innerHTML = (board === null ? "" : `<span class="${board >= need ? "pos" : ""}">${board} / ${need}</span>`)
      + (def && !def.board && n !== null && !q.done ? `<button type="button" class="pill toggle qf qf-${i}${on ? " on" : ""}" data-qf="${i}" aria-pressed="${on}" title="${on ? "Show all words again" : "Only show the words for this quest"}"${n || on ? "" : " disabled"}>SHOW ${fmtInt(n)}</button>` : "");
  });
}

// Recompute the definition-search hits for a mystery slot and redraw its list.
async function updateMysteryHits(i, rerun = true) {
  const q = state.quests[i];
  const box = $(`q-hits-${i}`);
  const query = (q.defQuery || "").trim();
  if (q.kind !== "DefinitionWord" || !query) {
    state.mysteryHits[i] = null;
    if (box) box.innerHTML = q.pick ? pickedHtml(q) : "";
    if (rerun) runSearch(true);
    return;
  }
  if (!MYSTERY_DEFS) {
    if (box) box.innerHTML = `<span class="tiny muted">Loading definitions…</span>`;
    rerun = true;
    try { await loadMysteryDefs(); } catch (e) {
      if (box) box.innerHTML = `<span class="tiny neg">Could not load definitions (${escapeHtml(e.message)}).</span>`;
      return;
    }
    if ((state.quests[i].defQuery || "").trim() !== query) return; // superseded
  }
  const res = searchDefinitions(query, q.defLen);
  state.mysteryHits[i] = new Set(res.map((r) => r[0]));
  if (box) box.innerHTML = hitsHtml(q, res);
  if (rerun) runSearch(true);
}

function pickedHtml(q) {
  const def = MYSTERY_DEFS && MYSTERY_DEFS[q.pick];
  return `<button type="button" class="qhit on" data-q-pick="${q.pick}" title="Click to unlock"><b>${q.pick.toUpperCase()}</b>${def ? ` <span class="muted">${escapeHtml(def)}</span>` : ""}</button>`;
}

function hitsHtml(q, res) {
  if (q.pick) return pickedHtml(q);
  if (!res.length) return `<span class="tiny muted">No definition matches. Try fewer or different words.</span>`;
  const partial = res[0][2] < 1;
  const shown = res.slice(0, 8);
  const can = state.baseWords || new Set();
  return `<div class="tiny muted">${partial ? "No exact match; closest:" : `${fmtInt(res.length)} ${res.length === 1 ? "match" : "matches"}`}${res.length > shown.length ? ` (showing ${shown.length})` : ""}. Click one to lock it in.</div>
    ${shown.map(([w, d]) => `<button type="button" class="qhit" data-q-pick="${w}"><b>${w.toUpperCase()}</b>${can.has(w) ? ` <span class="pos">✓ makeable</span>` : ""} <span class="muted">${escapeHtml(d.length > 110 ? d.slice(0, 107) + "…" : d)}</span></button>`).join("")}`;
}

let defSearchTimer = 0;
function bindQuestEvents() {
  const root = $("quest-slots");
  root.addEventListener("change", (e) => {
    const field = e.target.dataset.q;
    const slotEl = e.target.closest("[data-slot]");
    if (!field || !slotEl) return;
    const i = +slotEl.dataset.slot;
    const q = state.quests[i];
    if (field === "kind") {
      state.quests[i] = questFromLevel(e.target.value);
      state.mysteryHits[i] = null;
      openIfAsked(i);
    } else if (field !== "defQuery") {
      q[field] = e.target.value;
      if (field === "defLen") q.pick = "";
    }
    saveQuests();
    if (field === "defLen") { updateMysteryHits(i); return; }
    if (field !== "defQuery") { renderQuests(); runSearch(true); }
  });
  root.addEventListener("input", (e) => {
    if (e.target.dataset.q !== "defQuery") return;
    const i = +e.target.closest("[data-slot]").dataset.slot;
    state.quests[i].defQuery = e.target.value;
    state.quests[i].pick = "";
    saveQuests();
    clearTimeout(defSearchTimer);
    defSearchTimer = setTimeout(() => updateMysteryHits(i), 200);
  });
  root.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.target.dataset.q === "defQuery") e.preventDefault();
  });
  root.addEventListener("click", (e) => {
    const slotEl = e.target.closest("[data-slot]");
    if (!slotEl) return;
    const i = +slotEl.dataset.slot;
    if (e.target.closest("[data-q-guide]")) { renderQuestGuide(); $("dlg-quests").showModal(); return; }
    if (e.target.closest("[data-q-open]")) {
      state.questOpen = state.questOpen === i ? -1 : i;
      renderQuests();
      const name = root.querySelector(`[data-slot="${i}"] [data-q-open]`);
      if (name) name.focus({ preventScroll: true });
      return;
    }
    const flag = e.target.closest("[data-qf]");
    if (flag) return toggleQuestFilter(i);
    const pick = e.target.closest("[data-q-pick]");
    if (pick) {
      const q = state.quests[i];
      q.pick = q.pick === pick.dataset.qPick ? "" : pick.dataset.qPick;
      saveQuests();
      updateMysteryHits(i);
      return;
    }
    const alt = e.target.closest("[data-q-alt]");
    if (alt) {
      state.quests[0] = questFromLevel(alt.dataset.qAlt);
      saveQuests();
      renderQuests();
      runSearch(false);
      return;
    }
    const minor = e.target.closest("[data-q-minor]");
    if (minor) { claimMinor(i, minor.dataset.qMinor); return; }
    const act = e.target.closest("[data-q-action]");
    if (!act) return;
    const q0 = state.quests[i];
    switch (act.dataset.qAction) {
      case "done":
        if (i > 0 && q0.stat) { claimMinor(i, q0.stat); return; }
        q0.done = true;
        q0.reward = "";
        if (i === 0) state.run.claimed++;
        saveRun();
        break;
      case "undo":
        q0.done = false;
        q0.reward = "";
        if (i === 0) state.run.claimed = Math.max(0, state.run.claimed - 1);
        saveRun();
        break;
      case "mod-slot": q0.reward = "mod"; if (boardBuildings().length) toast("Click the building below, then 3RD SLOT"); break;
      case "reward-reset": q0.reward = ""; break;
      case "add-boost": {
        const key = $("boost-type").value;
        const value = parseFloat($("boost-val").value);
        if (!GLOBAL_BUFF_BY_KEY[key] || !(value > 0)) { toast("Enter the upgrade's value from the card.", "err"); return; }
        state.boosts.push({ key, value });
        saveBoosts();
        q0.reward = "global";
        toast(`Added ${boostText(key, value)}`, "ok");
        break;
      }
      default: return;
    }
    openIfAsked(i);
    saveQuests();
    bonusesChanged();
  });
  root.addEventListener("change", (e) => {
    if (e.target.id !== "boost-type") return;
    const b = GLOBAL_BUFF_BY_KEY[e.target.value];
    if (b) $("boost-val").value = b[2];
  });
  $("quest-flags").addEventListener("click", (e) => { const b = e.target.closest("[data-qf]"); if (b) toggleQuestFilter(+b.dataset.qf); });
  $("btn-qf-mode").addEventListener("click", () => { state.questAll = !state.questAll; savePrefs(); runSearch(true); });
  $("btn-quest-reset").addEventListener("click", () => startLevel(null));
  $("chk-nl-warn").addEventListener("change", (e) => { state.skipLevelWarning = !e.target.checked; savePrefs(); });
}

// ---------------------------------------------------------------------------
// Event wiring
// ---------------------------------------------------------------------------
function bindEvents() {
  bindQuestEvents();
  bindExtras();
  bindBoard();
  $("search-form").addEventListener("submit", (e) => { e.preventDefault(); applyForm(); });
  $("btn-reset").addEventListener("click", resetAll);
  $("advanced").open = prefs.advanced === true;
  $("advanced").addEventListener("toggle", savePrefs);

  $("inp-letters").addEventListener("input", () => { updateLetterCount(); updatePending(); if (spell) renderBoard(); });
  for (const id of ["inp-contains", "inp-starts", "inp-ends"]) $(id).addEventListener("input", updatePending);
  for (const id of ["sel-length-min", "sel-length-max"]) $(id).addEventListener("change", () => {
    [state.applied.minLen, state.applied.maxLen] = lengthRange();
    updatePending();
    runSearch(true);
  });
  $("btn-effect-mode").addEventListener("click", () => {
    state.effectAny = !state.effectAny;
    state.applied.effectAny = state.effectAny;
    syncControls(); savePrefs(); updatePending(); runSearch(true);
  });
  $("effect-buttons").addEventListener("click", (e) => {
    const b = e.target.closest("[data-effect]");
    if (!b) return;
    const v = b.dataset.effect;
    if (state.effects.has(v)) state.effects.delete(v); else { state.effects.add(v); state.kinds.add("HARVESTER"); }
    savePrefs();
    syncControls();
    state.applied.effect = formSnapshot().effect;
    state.applied.effectAny = state.effectAny;
    updatePending();
    runSearch(true);
  });
  $("btn-in-order").addEventListener("click", () => { state.form.inOrder = !state.form.inOrder; syncControls(); updatePending(); });
  $("btn-exact").addEventListener("click", () => { state.form.exact = !state.form.exact; syncControls(); updatePending(); });

  $("kind-buttons").addEventListener("click", (e) => {
    const b = e.target.closest("[data-kind]");
    if (!b) return;
    const k = b.dataset.kind;
    if (!state.kinds.delete(k)) state.kinds.add(k);
    else if (k === "MOD") state.modOp = ""; // a type that's off has no filters
    else if (k === "HARVESTER") { state.effects.clear(); state.applied.effect = ""; }
    syncControls(); savePrefs(); updatePending(); runSearch(true);
  });
  $("op-buttons").addEventListener("click", (e) => {
    const b = e.target.closest("[data-op]");
    if (!b) return;
    state.modOp = state.modOp === b.dataset.op ? "" : b.dataset.op;
    if (state.modOp) state.kinds.add("MOD");
    syncControls(); savePrefs(); updatePending(); runSearch(true);
  });
  $("sel-sort").addEventListener("change", (e) => {
    state.sortMode = SORT_MODES.includes(e.target.value) ? e.target.value : "value";
    syncControls(); savePrefs(); runSearch(true);
  });
  $("sel-order").addEventListener("change", (e) => { state.descending = e.target.value === "desc"; savePrefs(); runSearch(true); });
  $("btn-group").addEventListener("click", () => { state.groupByLength = !state.groupByLength; syncControls(); savePrefs(); runSearch(true); });
  $("btn-collapse").addEventListener("click", toggleAllGroups);
  $("btn-two").addEventListener("click", () => {
    state.includeTwo = !state.includeTwo;
    syncControls(); savePrefs(); fillLengthOptions(); updatePending(); runSearch(true);
  });
  $("btn-clever").addEventListener("click", () => { state.clever = !state.clever; syncControls(); runSearch(true); });
  $("btn-favorites").addEventListener("click", () => { state.favoritesOnly = !state.favoritesOnly; syncControls(); runSearch(true); });
  $("btn-hide-used").addEventListener("click", () => {
    state.hideUsed = !state.hideUsed;
    if (state.hideUsed) state.usedOnly = false;
    syncControls(); runSearch(true);
  });
  $("btn-used-only").addEventListener("click", () => {
    state.usedOnly = !state.usedOnly;
    if (state.usedOnly) state.hideUsed = false;
    syncControls(); runSearch(true);
  });

  $("stat-filters").addEventListener("click", (e) => {
    const b = e.target.closest("[data-stat]");
    if (b) toggleStatFilter(b.dataset.stat);
  });

  const results = $("results");
  results.addEventListener("click", (e) => {
    const action = e.target.closest("[data-action]");
    if (action) {
      const a = action.dataset.action;
      const owner = action.closest("[data-word]");
      if (a === "def") return; // plain link
      e.preventDefault();
      e.stopPropagation();
      if (a === "fav" && owner) return toggleFavorite(owner.dataset.word);
      if (a === "use" && owner) return useWord(owner.dataset.word);
      if (a === "sem-fold") {
        const sem = action.closest(".sem"), ui = semUi(sem.dataset.sem);
        ui.shown = !ui.shown;
        return fillSemanticSection(sem);
      }
      if (a === "sem-stat") {
        const sem = action.closest(".sem"), ui = semUi(sem.dataset.sem), k = action.dataset.stat;
        if (!ui.stats.delete(k)) ui.stats.add(k);
        ui.limit = SEMANTIC_PAGE_SIZE;
        return fillSemanticSection(sem);
      }
      if (a === "sem-more") {
        const sem = action.closest(".sem");
        semUi(sem.dataset.sem).limit = Infinity;
        return fillSemanticSection(sem);
      }
      if (a === "more") { state.visibleLimit += PAGE_SIZE; return rerenderKeepScroll(); }
      if (a === "all") { state.visibleLimit = state.matches.length + 1; return rerenderKeepScroll(); }
      if (a === "groups-more") return groupsMore(false);
      if (a === "groups-all") return groupsMore(true);
      if (a === "group-more") return groupMore(action.dataset.group);
      return;
    }
    const gt = e.target.closest("[data-group-toggle]");
    if (gt) return toggleGroup(gt.dataset.groupToggle);
    if (e.target.closest(".details, .combo-details")) return; // allow selecting text in details
    const unit = e.target.closest(".unit");
    if (unit) return toggleUnit(unit);
    const combo = e.target.closest(".combo");
    if (combo) toggleCombo(combo);
  });
  results.addEventListener("keydown", (e) => {
    if ((e.key === "Enter" || e.key === " ") && (e.target.classList.contains("unit") || e.target.classList.contains("combo"))) {
      e.preventDefault();
      if (e.target.classList.contains("unit")) toggleUnit(e.target); else toggleCombo(e.target);
    }
  });
  results.addEventListener("change", (e) => {
    const t = e.target;
    if (!t.classList.contains("sem-sort-by") && !t.classList.contains("sem-order")) return;
    const sem = t.closest(".sem"), ui = semUi(sem.dataset.sem);
    if (t.classList.contains("sem-sort-by")) ui.sort = SEM_SORTS.some(([v]) => v === t.value) ? t.value : "bonus";
    else ui.desc = t.value === "desc";
    ui.limit = SEMANTIC_PAGE_SIZE;
    fillSemanticSection(sem);
  });
  results.addEventListener("input", (e) => {
    if (!e.target.classList.contains("sem-filter")) return;
    const sem = e.target.closest(".sem");
    const ui = semUi(sem.dataset.sem);
    ui.filter = e.target.value;
    ui.limit = SEMANTIC_PAGE_SIZE;
    fillSemanticSection(sem);
  });

  $("btn-settings").addEventListener("click", () => { syncControls(); $("chk-nl-warn").checked = !state.skipLevelWarning; $("dlg-settings").showModal(); });
  $("btn-help").addEventListener("click", () => $("dlg-help").showModal());
  for (const d of document.querySelectorAll("dialog")) {
    d.addEventListener("click", (e) => { if (e.target === d) d.close(); });
  }
  bindUpgradesDialog();
  bindFileInputs();
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------
async function boot() {
  fillResourceOptions();
  fillLengthOptions();
  bindEvents();
  syncControls();
  try {
    const [wordsRes, blRes, upgRes] = await Promise.all([
      fetch("data/words.json"), fetch("data/blacklist.txt"), fetch("data/upgrades.json"),
    ]);
    if (!wordsRes.ok) throw new Error(`HTTP ${wordsRes.status} while loading data/words.json`);
    $("loading-detail").textContent = "Preparing words…";
    const data = await wordsRes.json();
    if (blRes.ok) DB.blacklist = parseWordList(await blRes.text());
    else setStatus("status-blacklist", "not loaded", "err");
    try {
      if (!upgRes.ok) throw new Error(`HTTP ${upgRes.status}`);
      DB.upgrades = new UpgradeCatalog(await upgRes.json());
    } catch (err) {
      setStatus("status-upgrades", "not loaded", "err");
      console.warn("Could not load letter upgrades:", err);
    }
    await new Promise((r) => setTimeout(r, 0));
    DB.base = data.units.map((row) => new UnitRecord(unpackRow(row, data.names)));
    DB.extra = data.cursed.map((row) => new UnitRecord(unpackRow(row, data.names)));
    DB.refresh();
    applyLetterUpgrades(false);
    if (settleLetters()) saveRun();
  } catch (err) {
    const box = $("loading");
    box.classList.add("error");
    box.innerHTML = `<div><div class="bold">Could not load the word list.</div><div class="small">${escapeHtml(err.message)}. Close the program and open it again. If that doesn't help, download it again.</div></div>`;
    return;
  }
  fillLengthOptions();
  renderQuests();
  $("loading").hidden = true;
  $("controls").hidden = false;
  $("quest-panel").hidden = false;
  $("results-panel").hidden = false;
  // Pick up the letters from last time.
  try { $("inp-letters").value = localStorage.getItem(LETTERS_KEY) ?? $("inp-letters").value; } catch { /* ignore */ }
  updateLetterCount();
  state.applied = formSnapshot();
  runSearch(true);
  if (state.run.made.length) refreshSemantic();
  $("inp-letters").focus({ preventScroll: true });
}

boot();
