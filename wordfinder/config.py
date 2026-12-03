"""Theme constants, canonical stat metadata, and pure formatting/URL helpers."""

from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import quote_plus

KIND_META: Dict[str, Dict[str, str]] = {
    "TOWER": {"display": "tower", "color": "#FF5604", "button_color": "#C84300"},
    "MOD": {"display": "mod", "color": "#e858a8", "button_color": "#BE2F7F"},
    "HARVESTER": {"display": "harvester", "color": "#1E7D32", "button_color": "#1B702D"},
    "CURSED": {"display": "cursed", "color": "#6e13be", "button_color": "#6e13be"},
}

RESOURCE_COLORS: Dict[str, Tuple[str, str, str]] = {
    "ore": ("O", "#303030", "#AAAAAA"),
    "crystal": ("C", "#1565C0", "#BBDEFB"),
    "wood": ("W", "#2E7D32", "#C8E6C9"),
}

TOWER_DEFAULTS: Dict[str, float] = {
    "damage": 5.0,
    "range": 4.0,
    "attackInterval": 1.0,
    "attackSpeed": 2.0,
    "health": 100.0,
    "armor": 1.0,
    "dps": 5.5,
}

HARVESTER_DEFAULTS: Dict[str, float] = {
    "health": 120.0,
    "armor": 0.0,
    "harvestAmount": 2.0,
    "harvestInterval": 3.2,
    "harvestTypes": 1,
    "harvestRange": 3.0,
}

RESOURCE_FILTER_OPTIONS: Dict[str, str] = {
    "": "No filter",
    "res:ore": "Ore",
    "res:wood": "Wood",
    "res:crystal": "Crystal",
}

DISPLAY_NAMES: Dict[str, str] = {
    "curse": "Curse", "damage": "Damage", "dps": "DPS",
    "dmg_buff_aura": "Damage Aura", "attack_speed": "Attack Speed",
    "firerate_buff_aura": "Atk Spd Aura", "toughness": "HP", "health": "HP",
    "heal_aura": "Heal Aura", "armor": "Armor", "armor_buff_aura": "Armor Aura",
    "crit": "Crit", "range": "Range", "burn": "Burn", "burn_aura": "Burn Aura",
    "poison": "Poison", "slow": "Slow", "slow_aura": "Slow Aura",
    "knockback": "Knockback", "stun": "Stun", "multishot": "Multi Shot",
    "pierce": "Pierce", "armor_shred": "Shred", "splash": "Splash", "chain": "Chain",
    "res:ore": "Resource Ore", "res:crystal": "Resource Crystal", "res:wood": "Resource Wood",
    "harvest_amount": "Harvest Amount", "harvest_speed": "Harvest Speed",
    "harvest_reduce": "Harvest Interval",
    "harvest_rate": "Harvest Rate", "harvest_types": "Resource Types",
    "multi_harvest": "Multi Harvest", "harvest_aura": "Harvest Aura",
    "base_range": "This tower has base range 1.", "base_health": "This tower has base health 1.",
    "no_healing": "This tower cannot benefit from any healing.", "one_mod_slot": "This tower can hold only 1 modifier.",
    "no_nearby_buildings": "Cannot be placed within range of friendly buildings.",
    "no_nearby_resources": "Cannot be placed within range of resource nodes.",
}

STAT_FILTERS: List[Tuple[str, str, str, str]] = [
    ("toughness", "HEALTH", "#2A732E", "#FFFFFF"),
    ("armor", "ARMOR", "#835C4F", "#FFFFFF"),
    ("damage", "DAMAGE", "#C22727", "#FFFFFF"),
    ("attack_speed", "ATTACK SPEED", "#9C2ACC", "#FFFFFF"),
    ("range", "RANGE", "#1564BE", "#FFFFFF"),
    ("multishot", "MULTISHOT", "#A44B07", "#FFFFFF"),
    ("splash", "SPLASH", "#155FD2", "#FFFFFF"),
    ("chain", "CHAIN", "#7D6100", "#FFFFFF"),
    ("pierce", "PIERCE", "#C21862", "#FFFFFF"),
    ("crit", "CRIT", "#AC4500", "#FFFFFF"),
    ("poison", "POISON", "#237429", "#FFFFFF"),
    ("slow", "SLOW", "#1564BE", "#FFFFFF"),
    ("stun", "STUN", "#676900", "#FFFFFF"),
    ("knockback", "KNOCKBACK", "#BF1871", "#FFFFFF"),
    ("armor_shred", "SHRED", "#A84800", "#FFFFFF"),
    ("dmg_buff_aura", "DAMAGE AURA", "#C51F1F", "#FFFFFF"),
    ("firerate_buff_aura", "ATTACK SPEED AURA", "#962AD7", "#FFFFFF"),
    ("armor_buff_aura", "ARMOR AURA", "#835C50", "#FFFFFF"),
    ("heal_aura", "HEAL AURA", "#2C732F", "#FFFFFF"),
    ("slow_aura", "SLOW AURA", "#155FD2", "#FFFFFF"),
    ("burn_aura", "BURN AURA", "#C22727", "#FFFFFF"),
    ("harvest_amount", "HARVEST AMOUNT", "#457024", "#FFFFFF"),
    ("harvest_speed", "HARVEST SPEED", "#4E6E2F", "#FFFFFF"),
    ("multi_harvest", "MULTI HARVEST", "#2A732E", "#FFFFFF"),
    ("harvest_aura", "HARVEST AURA", "#237429", "#FFFFFF"),
    ("curse", "CURSE", "#962AD7", "#FFFFFF"),
    ("dps", "DPS", "#B71C1C", "#FFFFFF"),
]

STAT_FILTER_TOOLTIPS: Dict[str, str] = {
    "dps": "Not a stat found in the game — an approximation based on Damage, Attack Speed, and Crit.",
}

# Stats that keep their filter bit (used for sorting) but get no chip above the
# results. DPS is offered as a SORT BY option instead.
HIDDEN_STAT_FILTERS = frozenset({"dps"})

SORT_MODE_OPTIONS: Dict[str, str] = {
    "value": "Value",
    "alphabetical": "Alphabetical",
    "length": "Length",
    "dps": "DPS",
}

FIELD_HELP: Dict[str, str] = {
    "contains": (
        "Letters the word must include. Wildcards:\n"
        "?  = exactly one letter (e.g., ??? = three letters)\n"
        "*  = any number of letters, or none (** is the same as *)\n\n"
        "Q??A = 4-letter words with a Q and an A\n"
        "Q*A = words of any length with a Q and an A\n"
        "Q??A* = 4 or more letters, with a Q and an A\n\n"
        "IN ORDER:\n"
        "Q??A = Q, then exactly two letters, then A\n"
        "Q*A = Q, then an A anywhere after it\n\n"
        "EXACT AMOUNT:\n"
        "Q??A = one Q, one A, and exactly two other letters\n"
        "Q*A = one Q, one A, and optionally other letters\n"
        "Q??A* = one Q, one A, and at least two other letters"
    ),
    "starts": (
        "The start of the word. Wildcards:\n"
        "?  = exactly one letter\n"
        "*  = any number of letters, or none\n\n"
        "Q??A = the first 4 letters are Q, any two letters, then A\n"
        "Q*A = starts with Q, with an A anywhere after it"
    ),
    "ends": (
        "The end of the word. Wildcards:\n"
        "?  = exactly one letter\n"
        "*  = any number of letters, or none\n\n"
        "Q??A = the last 4 letters are Q, any two letters, then A\n"
        "Q*A = ends in A, with a Q anywhere before it"
    ),
}

STAT_FILTER_BITS: Dict[str, int] = {
    stat_key: 1 << index for index, (stat_key, _, _, _) in enumerate(STAT_FILTERS)
}

CHAR_BITS: Dict[str, int] = {chr(97 + i): 1 << i for i in range(26)}
KIND_LOOKUP: Dict[str, str] = {
    "TOWER": "TOWER",
    "HARVESTER": "HARVESTER",
    "MOD": "MOD",
    "MODIFIER_QUALITY": "MOD",
    "MODIFIER_ACTION": "MOD",
}

DEFAULT_DICTIONARY_URL = "https://onelook.com/?w="

WORD_VALUE_LENGTH_WEIGHT = 1.5

SCRABBLE_POINTS: Dict[str, int] = {
    "a": 1, "b": 3, "c": 3, "d": 2, "e": 1, "f": 4, "g": 2, "h": 4, "i": 1,
    "j": 8, "k": 5, "l": 1, "m": 3, "n": 1, "o": 1, "p": 3, "q": 10, "r": 1,
    "s": 1, "t": 1, "u": 1, "v": 4, "w": 4, "x": 8, "y": 4, "z": 10,
}

# Exact thresholds from SticksAndStones.Meta.LevelMods.DifficultyOf & PlayerRank.TierName
DIFFICULTY_THRESHOLDS: Tuple[Tuple[float, str], ...] = (
    (13.0, "Normal"),
    (17.0, "Intermediate"),
    (21.0, "Advanced"),
    (26.0, "Hard"),
    (31.0, "Very Hard"),
    (36.0, "Nightmare"),
    (42.0, "Abyssal"),
)
DIFFICULTY_TOP_TIER = "Void"

DIFFICULTY_COLORS: Dict[str, str] = {
    "Normal": "#2E7D32",
    "Intermediate": "#1565C0",
    "Advanced": "#00838F",
    "Hard": "#E65100",
    "Very Hard": "#C62828",
    "Nightmare": "#8E24AA",
    "Abyssal": "#4A148C",
    "Void": "#1A1A1A",
}


def compute_word_value(scrabble: int, length: int) -> float:
    """Exact in-game Word Value formula: Scrabble(word) + 1.5 * len(word)."""
    return float(scrabble) + WORD_VALUE_LENGTH_WEIGHT * float(length)


def compute_word_difficulty(word_value: float, kind: str, length: int, is_cursed: bool) -> Optional[str]:
    """Return the in-game difficulty tier for eligible towers/harvesters, else None."""
    if is_cursed or length < 3 or kind not in ("TOWER", "HARVESTER"):
        return None
    for cutoff, label in DIFFICULTY_THRESHOLDS:
        if word_value < cutoff:
            return label
    return DIFFICULTY_TOP_TIER


def lighten_stat_filter_color(color: str, amount: float = 0.82) -> str:
    channels = (int(color[i : i + 2], 16) for i in (1, 3, 5))
    return "#" + "".join(f"{round(c + (255 - c) * amount):02X}" for c in channels)


def normalize_kind(raw_kind: Any) -> str:
    """Unify MODIFIER_QUALITY / MODIFIER_ACTION into 'MOD'."""
    k = str(raw_kind or "TOWER").upper()
    if k.startswith("MODIFIER") or k == "MOD":
        return "MOD"
    return "HARVESTER" if k == "HARVESTER" else "TOWER"


def pretty_name(key: str) -> str:
    return DISPLAY_NAMES.get(key) or key.replace("_", " ").title()


def fmt_num(val: Optional[float], decimals: int = 2) -> str:
    if val is None:
        return "—"
    if abs(val - round(val)) < 1e-6:
        return str(int(round(val)))
    return f"{val:.{decimals}f}".rstrip("0").rstrip(".")


def crit_chance_from_stat(stat: float) -> float:
    return 0.1 + 0.4 * min(1.0, max(0.0, stat / 1000.0))


def crit_multiplier_from_stat(stat: float) -> float:
    chance = crit_chance_from_stat(stat)
    return 1.0 + (0.1 + 7.0 * stat / 1000.0) / chance


def format_crit_summary(stat: float) -> str:
    return f"{fmt_num(crit_chance_from_stat(stat) * 100, 0)}% x{fmt_num(crit_multiplier_from_stat(stat), 1)}"


def consume_word_letters(available_letters: str, word: str) -> Tuple[str, int]:
    """Remove letters spelling `word` from `available_letters` (exact first, then ?/*)."""
    chars = [ch.upper() for ch in available_letters if ("a" <= ch.lower() <= "z") or ch in ("?", "*")]
    if not chars:
        return "", 0
    consumed = 0
    for needed in word.upper():
        if not ("A" <= needed <= "Z"):
            continue
        for token in (needed, "?", "*"):
            if token in chars:
                chars.remove(token)
                consumed += 1
                break
    return "".join(chars), consumed


def normalize_dictionary_url(raw_url: Any) -> str:
    if not isinstance(raw_url, str):
        return DEFAULT_DICTIONARY_URL
    cleaned = raw_url.strip().replace('"', "").replace("'", "")
    if not cleaned:
        return DEFAULT_DICTIONARY_URL
    lower = cleaned.lower()
    if lower.startswith(("http://", "https://")):
        return cleaned
    if "://" in cleaned or lower.startswith("javascript:"):
        return DEFAULT_DICTIONARY_URL
    return f"https://{cleaned}"


def build_definition_url(base_url: str, word: str) -> str:
    cleaned = normalize_dictionary_url(base_url)
    encoded = quote_plus(word)
    return cleaned.replace("{word}", encoded) if "{word}" in cleaned else f"{cleaned}{encoded}"


def format_file_size(size_bytes: int) -> str:
    size = float(size_bytes)
    for unit in ("B", "KB", "MB", "GB"):
        if size < 1024 or unit == "GB":
            return f"{size:.0f} {unit}" if unit == "B" else f"{size:.1f} {unit}"
        size /= 1024
    return f"{size:.1f} GB"
