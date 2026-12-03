"""Level quests: rules mirror the game's Quests class (SticksAndStones.Sim.Quests).

Each level has one major quest and two minor quests. Word quests can be
checked against a word, so the finder flags matching words; board quests
(hold resources, buildings destroyed, ...) are shown only as reminders.
"""

import json
from dataclasses import dataclass, field
from typing import Any, Callable, Dict, List, Optional, Tuple

from .storage import resolve_data_search_roots

MYSTERY_DEFS_FILE = "mystery_defs.json"
QUEST_HIGH_SCORE = 14

# The 24 words the "MAKE '...'" quest can ask for.
QUEST_GOAL_WORDS: List[str] = (
    "elephant sandwich computer mountain treasure dinosaur umbrella hospital building children "
    "birthday keyboard painting vacation daughter shoulder magazine princess tomorrow football "
    "sunshine airplane notebook lighting"
).split()
QUEST_GOAL_SET = frozenset(QUEST_GOAL_WORDS)

SLOT_NAMES = ("MAJOR QUEST", "MINOR QUEST 1", "MINOR QUEST 2")
SLOT_TAGS = ("MAJOR", "Q1", "Q2")
# (flag background, text color) per slot; the same colors are used for the slot
# headers, the word tags and the counts next to AVAILABLE LETTERS.
SLOT_COLORS = (("#FF8E12", "#C25E00"), ("#1565C0", "#1565C0"), ("#2E7D32", "#2E7D32"))


def _max_repeat(word: str) -> int:
    return max((word.count(ch) for ch in set(word)), default=0)


def _pair_count(word: str) -> int:
    return sum(1 for ch in set(word) if word.count(ch) >= 2)


def _consonant_count(word: str) -> int:
    return sum(1 for ch in word if "a" <= ch <= "z" and ch not in "aeiouy")


def _y_only_vowel(word: str) -> bool:
    return "y" in word and not any(v in word for v in "aeiou")


def _palindrome(word: str) -> bool:
    return len(word) > 1 and word == word[::-1]


@dataclass
class QuestSlot:
    kind: str = ""
    letter: str = ""      # UseLetter*: the letter the game picked
    goal: str = ""        # SpecificWord: chosen goal word ("" = any of the 24)
    def_query: str = ""   # DefinitionWord: definition text to search
    def_len: str = ""     # DefinitionWord: "", "4" or "5"
    pick: str = ""        # DefinitionWord: locked-in answer
    done: bool = False    # major quest finished
    reward: str = ""      # "", "global" or "mod"

    def to_json(self) -> Dict[str, Any]:
        return {
            "kind": self.kind, "letter": self.letter, "goal": self.goal, "def_query": self.def_query,
            "def_len": self.def_len, "pick": self.pick, "done": self.done, "reward": self.reward,
        }

    @classmethod
    def from_json(cls, raw: Any, slot: int) -> "QuestSlot":
        if not isinstance(raw, dict):
            return cls()
        q = cls()
        for key in ("kind", "letter", "goal", "def_query", "def_len", "pick", "reward"):
            val = raw.get(key, "")
            setattr(q, key, val if isinstance(val, str) else "")
        q.done = bool(raw.get("done", False))
        ids = MAJOR_KIND_IDS if slot == 0 else MINOR_KIND_IDS
        if q.kind not in ids:
            q.kind = ""
        return q


@dataclass
class QuestKind:
    label: str
    target: int
    desc: str
    major: bool = False
    board: bool = False
    pool: str = ""
    test: Optional[Callable[..., bool]] = None
    title_fn: Optional[Callable[[QuestSlot], str]] = None
    flag_fn: Optional[Callable[[Any, QuestSlot], str]] = None

    def title(self, q: QuestSlot) -> str:
        return self.title_fn(q) if self.title_fn else self.label


def _use_letter(target: int, pool: str, tier: str) -> QuestKind:
    spaced = " ".join(pool)

    def test(rec, q, _ctx) -> bool:
        return bool(q.letter) and q.letter.lower() in rec.word

    def flag(rec, q) -> str:
        n = rec.word.count(q.letter.lower())
        return f"×{n}" if n > 1 else ""

    return QuestKind(
        label=f"USE {target} {tier} LETTERS ({spaced})", target=target, major=True, pool=pool,
        desc=f"Use {target} tiles of the chosen letter in completed words. The game picks the letter from {spaced}.",
        test=test, title_fn=lambda q: f"USE {target} {q.letter + 's' if q.letter else '…'}", flag_fn=flag,
    )


def _words_of(target: int, label: str, desc: str, pred: Callable[[Any], bool]) -> QuestKind:
    return QuestKind(label=f"{target} {label}", target=target, major=True, desc=desc, test=lambda r, q, c: pred(r))


def _board(major: bool, target: int, label: str, desc: str) -> QuestKind:
    return QuestKind(label=label, target=target, major=major, board=True, desc=desc)


def _rack_clear(rec, _q, ctx) -> bool:
    n = ctx.get("rack_len", 0)
    return n > 0 and rec.length == n


def _definition_word(rec, q, ctx) -> bool:
    if q.pick:
        return rec.word == q.pick
    if q.def_len and rec.length != int(q.def_len):
        return False
    hits = ctx.get("mystery_hits", {}).get(ctx.get("slot"))
    if hits is not None:
        return rec.word in hits
    return rec.word in MYSTERY.words


QUEST_KINDS: Dict[str, QuestKind] = {
    # Major quests
    "UseLetterRare": _use_letter(3, "QXJZ", "RARE"),
    "UseLetterHigh": _use_letter(5, "FHVWYK", "HIGH"),
    "UseLetterMid": _use_letter(7, "DGBCMP", "MID"),
    "UseLetterCommon": _use_letter(12, "AEIOULNSTR", "COMMON"),
    "Words7Plus": _words_of(5, "WORDS OF 7+ LETTERS", "Make words of 7 or more letters.", lambda r: r.length >= 7),
    "Words8Plus": _words_of(3, "WORDS OF 8+ LETTERS", "Make words of 8 or more letters.", lambda r: r.length >= 8),
    "WordsExactly3": _words_of(15, "THREE-LETTER WORDS", "Make words of exactly 3 letters.", lambda r: r.length == 3),
    "WordsExactly4": _words_of(12, "FOUR-LETTER WORDS", "Make words of exactly 4 letters.", lambda r: r.length == 4),
    "WordsExactly5": _words_of(10, "FIVE-LETTER WORDS", "Make words of exactly 5 letters.", lambda r: r.length == 5),
    "WordsExactly6": _words_of(7, "SIX-LETTER WORDS", "Make words of exactly 6 letters.", lambda r: r.length == 6),
    "WordsExactly7": _words_of(4, "SEVEN-LETTER WORDS", "Make words of exactly 7 letters.", lambda r: r.length == 7),
    "Word12Plus": QuestKind(label="A 12+ LETTER WORD", target=1, major=True, desc="Make a word of 12 or more letters.", test=lambda r, q, c: r.length >= 12),
    "CursedWordsMade": _words_of(6, "CURSED WORDS", "Make cursed words.", lambda r: r.is_cursed),
    "RackClears": QuestKind(
        label="5 RACK CLEARS", target=5, major=True, test=_rack_clear,
        desc="Use every letter on your rack. Flags words that use all your available letters.",
    ),
    "MetaWord8Plus": _board(True, 1, "AN 8+ LETTER META WORD", "Spell a meta word of 8+ letters with your buildings."),
    "BuildingsDestroyed": _board(True, 13, "13 BUILDINGS DESTROYED", "Have buildings destroyed by the enemy (deleting doesn't count)."),
    "MineNodes": _board(True, 3, "MINE OUT 3 NODES", "Mine resource nodes down to 0."),
    "HoldWood": _board(True, 1250, "HOLD 1250 WOOD", "Have this much wood at one time."),
    "HoldOre": _board(True, 1250, "HOLD 1250 ORE", "Have this much ore at one time."),
    "HoldCrystal": _board(True, 1000, "HOLD 1000 CRYSTAL", "Have this much crystal at one time."),
    "ThreeClassBuildings": _board(True, 1, "1 TRIPLE-CLASS BUILDING", "Control a building with 3+ secret classes."),
    # Minor quests
    "Word8Plus": QuestKind(label="AN 8+ LETTER WORD", target=1, desc="Make a word with 8 or more letters.", test=lambda r, q, c: r.length >= 8),
    "TripleLetterWords": QuestKind(label="2 TRIPLE-LETTER WORDS", target=2, desc="Make 2 words that each contain the same letter 3 or more times.", test=lambda r, q, c: _max_repeat(r.word) >= 3),
    "QuadLetterWord": QuestKind(label="A QUADRUPLE LETTER", target=1, desc="Make a word that contains the same letter 4 or more times.", test=lambda r, q, c: _max_repeat(r.word) >= 4),
    "TwoPairWords": QuestKind(label="2 DOUBLE-PAIR WORDS", target=2, desc="Make 2 words that each contain two different letters twice.", test=lambda r, q, c: _pair_count(r.word) >= 2),
    "Word15Score": QuestKind(
        label="A 14+ POINT WORD", target=1, test=lambda r, q, c: r.scrabble >= QUEST_HIGH_SCORE,
        desc="Make a word worth 14 or more points across its tiles. Uses the fixed letter values; tile upgrades don't change it.",
    ),
    "YOnlyVowel": QuestKind(label="Y AS THE ONLY VOWEL", target=1, desc="Make a word with no A/E/I/O/U that uses a Y.", test=lambda r, q, c: _y_only_vowel(r.word)),
    "OneConsonant6": QuestKind(label="A VOWEL-HEAVY WORD", target=1, desc="Make a word of 6+ letters with at most two consonants (Y counts as a vowel).", test=lambda r, q, c: r.length >= 6 and _consonant_count(r.word) <= 2),
    "BeginEndSame": QuestKind(label="3 BOOKENDED WORDS", target=3, desc="Make 3 words that begin and end with the same letter.", test=lambda r, q, c: r.length > 1 and r.word[0] == r.word[-1]),
    "Palindromes": QuestKind(label="2 PALINDROMES", target=2, desc="Make 2 words that read the same backwards.", test=lambda r, q, c: _palindrome(r.word)),
    "SpecificWord": QuestKind(
        label="MAKE '…' (8-letter goal word)", target=1,
        desc="Make the given 8-letter word. Pick it below, or leave it on any to flag all 24 possible goal words.",
        test=lambda r, q, c: (r.word == q.goal) if q.goal else (r.word in QUEST_GOAL_SET),
        title_fn=lambda q: f"MAKE '{q.goal.upper()}'" if q.goal else "MAKE '…'",
    ),
    "DefinitionWord": QuestKind(
        label="MYSTERY WORD", target=1, test=_definition_word,
        desc="Make the 4–5 letter word whose definition the game shows. Optionally search the definition below.",
    ),
    "AllBuildings2Mods": _board(False, 4, "FULLY MODDED", "Control 4 buildings that each hold 2 modifiers."),
    "ControlThreeSame": _board(False, 3, "3 OF A KIND", "Control 3 copies of the same tower or harvester."),
}
MAJOR_KIND_IDS = [k for k, d in QUEST_KINDS.items() if d.major]
MINOR_KIND_IDS = [k for k, d in QUEST_KINDS.items() if not d.major]


def kind_options(slot: int) -> Dict[str, str]:
    """Dropdown options for a slot: word quests first, then board quests."""
    ids = MAJOR_KIND_IDS if slot == 0 else MINOR_KIND_IDS
    opts = {"": "No quest"}
    for k in ids:
        if not QUEST_KINDS[k].board:
            opts[k] = QUEST_KINDS[k].label
    for k in ids:
        if QUEST_KINDS[k].board:
            opts[k] = f"{QUEST_KINDS[k].label} (board quest)"
    return opts


def active_word_quests(quests: List[QuestSlot]) -> List[Tuple[int, QuestSlot, QuestKind]]:
    """Slots whose quest can be checked against a word right now."""
    out = []
    for i, q in enumerate(quests):
        d = QUEST_KINDS.get(q.kind)
        if d is None or d.board or (i == 0 and q.done):
            continue
        if d.pool and not q.letter:
            continue
        out.append((i, q, d))
    return out


def quest_hits(rec, active, ctx: Dict[str, Any]) -> List[int]:
    hits = []
    for i, q, d in active:
        ctx["slot"] = i
        if d.test(rec, q, ctx):
            hits.append(i)
    return hits


# ---- Major quest reward: global upgrades -------------------------------------
# The game deals 3 cards from BuffType; each card's value is
# max(0.25, round4(34.32 * BuffPerBudget(type) * CrystalTypeScale(type))), from balance.json.
# Scope: T = towers, H = harvesters, B = all buildings.
GLOBAL_BUFFS: List[Tuple[str, str, float, str, str]] = [
    ("damage", "Damage", 23.25, "T", ""),
    ("range", "Range", 5.75, "B", ""),
    ("armor", "Armor", 11.5, "B", ""),
    ("health", "Health", 205.5, "B", ""),
    ("harvest_amount", "Harvest Amount", 6, "H", ""),
    ("harvest_interval", "Harvest Speed", 1.75, "H", "s interval"),
    ("attack_speed", "Attack Speed", 1.5, "T", ""),
    ("splash", "Splash", 2.75, "T", ""),
    ("poison", "Poison", 23.75, "T", ""),
    ("chain", "Chain", 4.75, "T", ""),
    ("multishot", "Multishot", 2.75, "T", ""),
    ("pierce", "Pierce", 3.5, "T", ""),
    ("crit", "Crit", 137.25, "T", "%"),
    ("slow", "Slow", 85.75, "T", ""),
    ("stun", "Stun", 57.25, "T", ""),
    ("knockback", "Knockback", 11.5, "T", ""),
    ("heal_aura", "Heal Aura", 5.5, "B", ""),
    ("slow_aura", "Slow Aura", 6.75, "B", ""),
    ("burn_aura", "Burn Aura", 6.75, "B", ""),
    ("dmg_buff_aura", "Dmg Aura", 4.5, "B", ""),
    ("firerate_buff_aura", "Atk Spd Aura", 4.5, "B", ""),
    ("armor_buff_aura", "Armor Aura", 5.5, "B", ""),
    ("harvest_aura", "Harvest Aura", 6.25, "B", ""),
    ("multi_harvest", "Multi-Harvest", 1.25, "H", ""),
]
GLOBAL_BUFF_BY_KEY = {b[0]: b for b in GLOBAL_BUFFS}
SCOPE_TEXT = {"T": "all towers", "H": "all harvesters", "B": "all buildings"}


def _fmt(v: float) -> str:
    return f"{v:.2f}".rstrip("0").rstrip(".")


def boost_text(key: str, value: float) -> str:
    b = GLOBAL_BUFF_BY_KEY[key]
    if b[4] == "s interval":
        return f"−{_fmt(value)}s Harvest Interval"
    return f"+{_fmt(value)}{'%' if b[4] == '%' else ''} {b[1]}"


def boosts_for(kind: str, boosts: List[Dict[str, Any]]) -> List[Tuple[str, float]]:
    """Totals of the global boosts that apply to a unit of this kind."""
    if not boosts or kind == "MOD":
        return []
    tot: Dict[str, float] = {}
    for b in boosts:
        scope = GLOBAL_BUFF_BY_KEY[b["key"]][3]
        if (scope == "T" and kind != "TOWER") or (scope == "H" and kind != "HARVESTER"):
            continue
        tot[b["key"]] = tot.get(b["key"], 0.0) + b["value"]
    return list(tot.items())


def normalize_boosts(raw: Any) -> List[Dict[str, Any]]:
    if not isinstance(raw, list):
        return []
    out = []
    for b in raw:
        try:
            if isinstance(b, dict) and b.get("key") in GLOBAL_BUFF_BY_KEY:
                out.append({"key": b["key"], "value": float(b["value"])})
        except (TypeError, ValueError):
            continue
    return out


# ---- Mystery word definitions -------------------------------------------------
_DEF_STOP = frozenset("a an the of or and to in on for by with as at is be from that which who its it this".split())


@dataclass
class MysteryDefs:
    defs: Dict[str, str] = field(default_factory=dict)
    loaded: bool = False

    @property
    def words(self):
        return self.defs.keys()

    def load(self) -> None:
        if self.loaded:
            return
        self.loaded = True
        for root in resolve_data_search_roots():
            path = root / MYSTERY_DEFS_FILE
            if path.is_file():
                try:
                    data = json.loads(path.read_text(encoding="utf-8"))
                    if isinstance(data, dict):
                        self.defs = {str(k).lower(): str(v) for k, v in data.items()}
                        return
                except (OSError, UnicodeDecodeError, json.JSONDecodeError) as exc:
                    print(f"Could not load {path}: {exc}")

    def search(self, query: str, length: str = "") -> List[Tuple[str, str, float]]:
        """Rank answers by how many query words their definition contains."""
        import re

        tokens = [t for t in re.findall(r"[a-z0-9']+", query.lower()) if len(t) > 1 and t not in _DEF_STOP]
        if not tokens:
            return []
        q_norm = " ".join(query.lower().split())
        res = []
        for word, d in self.defs.items():
            if length and len(word) != int(length):
                continue
            dl = d.lower()
            n = sum(1 for t in tokens if t in dl)
            if not n:
                continue
            exact = 1 if q_norm in " ".join(dl.split()) else 0
            res.append((word, d, n / len(tokens) + exact))
        res.sort(key=lambda r: (-r[2], r[0]))
        if not res:
            return []
        best = res[0][2]
        cut = 1 if best >= 1 else best
        return [r for r in res if r[2] >= cut][:50]


MYSTERY = MysteryDefs()
