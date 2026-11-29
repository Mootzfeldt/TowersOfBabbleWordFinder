"""Letter upgrade definitions extracted from game files or standalone upgrades.json."""

import json
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from .config import SCRABBLE_POINTS, pretty_name

# Exact tier metadata from SticksAndStones.Sim.LetterBuffs & GameController
DEFAULT_TIERS: Dict[int, Dict[str, Any]] = {
    1: {"name": "Silver", "mult": 1.0, "color": "#C7CFD9", "border": "#8F9AA8", "text": "#111111"},
    2: {"name": "Gold", "mult": 1.6, "color": "#F2C24D", "border": "#B8860B", "text": "#111111"},
    3: {"name": "Diamond", "mult": 2.65, "color": "#8CD9FF", "border": "#2B8CC4", "text": "#111111"},
}

# Exact BuffType -> (letter_key, balance_cost_key, crystal_letter_type_scale, is_harvest)
# Verified from SticksAndStones.Game.GameController (BuffKey, CostKey, CrystalLetterTypeScale, IsHarvestLetterType)
_BUFF_SPECS: List[Tuple[str, str, float, bool]] = [
    ("damage", "damage", 1.35, False),
    ("range", "range", 1.0, False),
    ("armor", "armor", 1.0, False),
    ("hp", "toughness", 1.0, False),
    ("attack_speed", "attack_speed", 1.0, False),
    ("crit", "crit", 1.0, False),
    ("multishot", "multishot", 1.0, False),
    ("splash", "splash", 1.0, False),
    ("chain", "chain", 1.35, False),
    ("pierce", "pierce", 1.0, False),
    ("poison", "poison", 0.9, False),
    ("slow", "slow", 1.0, False),
    ("stun", "stun", 1.0, False),
    ("knockback", "knockback", 1.0, False),
    ("dmg_buff_aura", "dmg_buff_aura", 0.8, False),
    ("firerate_buff_aura", "firerate_buff_aura", 0.8, False),
    ("armor_buff_aura", "armor_buff_aura", 0.8, False),
    ("heal_aura", "heal_aura", 0.8, False),
    ("slow_aura", "slow_aura", 1.0, False),
    ("burn_aura", "burn_aura", 1.0, False),
    ("harvest_amount", "harvest_amount", 0.7, True),
    ("harvest_reduce", "harvest_speed", 1.0, True),
    ("harvest_aura", "harvest_aura", 1.08, True),
    ("multi_harvest", "multi_harvest", 1.35, True),
]

_DEFAULT_BALANCE_COSTS: Dict[str, float] = {
    "damage": 2.0, "range": 6.0, "attack_speed": 22.0, "toughness": 0.167, "armor": 3.0,
    "splash": 12.0, "slow": 0.4, "stun": 0.6, "poison": 1.3, "chain": 10.0,
    "pierce": 10.0, "crit": 0.25, "multishot": 13.0, "knockback": 3.0,
    "heal_aura": 5.0, "dmg_buff_aura": 6.0, "firerate_buff_aura": 6.0,
    "armor_buff_aura": 5.0, "slow_aura": 5.0, "burn_aura": 5.0,
    "harvest_amount": 30.0, "harvest_speed": 50.0, "multi_harvest": 36.0, "harvest_aura": 6.0,
}

_DEFAULT_BUFF_PER_BUDGET: Dict[str, float] = {
    "harvest_amount": 0.25,
    "harvest_speed": 0.05,
}

_DEFAULT_GC_CONSTANTS: Dict[str, float] = {
    "CrystalBudgetBase": 13.0,
    "SilverBudgetMult": 1.5,
    "GoldMult": 1.6,
    "DiamondMult": 2.65,
    "ScoreScalePivot": 3.0,
}


def _crystal_scale(scrabble_val: int, pivot: float = 3.0) -> float:
    """Exact GameController.CrystalScale(char letter)."""
    if scrabble_val == 1:
        mult = 1.6
    elif scrabble_val in (2, 3, 4):
        mult = 1.15
    elif scrabble_val == 5:
        mult = 1.0
    else:
        mult = 0.65
    return (float(scrabble_val) * mult) / float(pivot or 3.0)


def _buff_display_label(key: str) -> str:
    if key == "hp":
        return "HP"
    if key == "harvest_reduce":
        return "Harvest Speed"
    return pretty_name(key)


def build_upgrades_data(
    balance_data: Optional[Dict[str, Any]] = None,
    gc_constants: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Compute the full per-letter, per-upgrade, per-tier table from balance.json and DLL constants."""
    costs = dict(_DEFAULT_BALANCE_COSTS)
    bpb_override = dict(_DEFAULT_BUFF_PER_BUDGET)
    if isinstance(balance_data, dict):
        for entry in balance_data.get("cost") or ():
            if isinstance(entry, dict) and entry.get("stat"):
                try:
                    costs[str(entry["stat"])] = float(entry["value"])
                except (TypeError, ValueError):
                    pass
        for entry in balance_data.get("buffPerBudget") or ():
            if isinstance(entry, dict) and entry.get("stat"):
                try:
                    bpb_override[str(entry["stat"])] = float(entry["value"])
                except (TypeError, ValueError):
                    pass

    consts = dict(_DEFAULT_GC_CONSTANTS)
    if gc_constants:
        for k in consts:
            if k in gc_constants:
                try:
                    consts[k] = float(gc_constants[k])
                except (TypeError, ValueError):
                    pass

    base_budget = consts["CrystalBudgetBase"] * consts["SilverBudgetMult"]
    gold_mult = consts["GoldMult"]
    diamond_mult = consts["DiamondMult"]
    pivot = consts["ScoreScalePivot"] or 3.0

    tiers = {
        "1": {**DEFAULT_TIERS[1], "mult": 1.0},
        "2": {**DEFAULT_TIERS[2], "mult": round(gold_mult, 4)},
        "3": {**DEFAULT_TIERS[3], "mult": round(diamond_mult, 4)},
    }

    buff_types: List[Dict[str, Any]] = []
    for key, _cost_key, _type_scale, is_harvest in _BUFF_SPECS:
        avail_tiers = [2] if is_harvest else [1, 2, 3]
        buff_types.append({
            "key": key,
            "label": _buff_display_label(key),
            "tiers": avail_tiers,
            "is_harvest": is_harvest,
        })

    letters_out: Dict[str, Any] = {}
    for code in range(ord("A"), ord("Z") + 1):
        ch = chr(code)
        sv = SCRABBLE_POINTS.get(ch.lower(), 1)
        scale = _crystal_scale(sv, pivot)
        upg_map: Dict[str, Dict[str, float]] = {}
        for key, cost_key, type_scale, is_harvest in _BUFF_SPECS:
            if cost_key in bpb_override:
                bpb = bpb_override[cost_key]
            else:
                c = costs.get(cost_key, 1.0)
                bpb = 1.0 / c if c > 0 else 1.0
            avail_tiers = (2,) if is_harvest else (1, 2, 3)
            t_vals: Dict[str, float] = {}
            for tier in avail_tiers:
                t_mult = diamond_mult if tier >= 3 else (gold_mult if tier == 2 else 1.0)
                raw = base_budget * scale * bpb * type_scale * t_mult
                t_vals[str(tier)] = max(0.25, round(raw * 4.0) / 4.0)
            upg_map[key] = t_vals
        letters_out[ch] = {
            "scrabble": sv,
            "upgrades": upg_map,
        }

    return {
        "version": 1,
        "tiers": tiers,
        "buff_types": buff_types,
        "letters": letters_out,
    }


class UpgradeCatalog:
    """Lookup table for letter upgrades, tier metadata, and exact per-letter values."""

    def __init__(
        self,
        data: Dict[str, Any],
        *,
        source_path: str = "",
        source_size_bytes: Optional[int] = None,
    ):
        if not isinstance(data, dict) or not isinstance(data.get("letters"), dict) or not data["letters"]:
            raise ValueError("Upgrades JSON is missing 'letters' data.")
        self.raw_data = data
        self.source_path = source_path
        self.source_size_bytes = source_size_bytes

        self.tiers: Dict[int, Dict[str, Any]] = {}
        raw_tiers = data.get("tiers") or {}
        for tid in (1, 2, 3):
            entry = raw_tiers.get(str(tid)) or DEFAULT_TIERS[tid]
            self.tiers[tid] = {
                "name": str(entry.get("name", DEFAULT_TIERS[tid]["name"])),
                "mult": float(entry.get("mult", DEFAULT_TIERS[tid]["mult"])),
                "color": str(entry.get("color", DEFAULT_TIERS[tid]["color"])),
                "border": str(entry.get("border", DEFAULT_TIERS[tid]["border"])),
                "text": str(entry.get("text", DEFAULT_TIERS[tid]["text"])),
            }

        self.buff_types: List[Dict[str, Any]] = []
        self.buff_by_key: Dict[str, Dict[str, Any]] = {}
        for item in data.get("buff_types") or ():
            if not isinstance(item, dict) or not item.get("key"):
                continue
            key = str(item["key"])
            tiers_list = sorted(int(t) for t in (item.get("tiers") or (1, 2, 3)))
            entry = {
                "key": key,
                "label": str(item.get("label") or _buff_display_label(key)),
                "tiers": tiers_list,
                "is_harvest": bool(item.get("is_harvest", False)),
            }
            self.buff_types.append(entry)
            self.buff_by_key[key] = entry

        if not self.buff_types:
            raise ValueError("Upgrades JSON contains no buff types.")

        self.letters: Dict[str, Dict[str, Any]] = {}
        for raw_ch, info in data["letters"].items():
            if not isinstance(raw_ch, str) or len(raw_ch.strip()) != 1 or not isinstance(info, dict):
                continue
            ch = raw_ch.strip().upper()
            raw_upgs = info.get("upgrades") or {}
            parsed_upgs: Dict[str, Dict[int, float]] = {}
            for bkey, tmap in raw_upgs.items():
                if isinstance(tmap, dict):
                    parsed_upgs[str(bkey)] = {int(tk): float(tv) for tk, tv in tmap.items()}
            self.letters[ch] = {
                "scrabble": int(info.get("scrabble", SCRABBLE_POINTS.get(ch.lower(), 1))),
                "upgrades": parsed_upgs,
            }

        if not self.letters:
            raise ValueError("Upgrades JSON contains no letter entries.")

    @property
    def loaded(self) -> bool:
        return bool(self.letters and self.buff_types)

    def get_available_tiers(self, letter: str, buff_key: str) -> List[int]:
        ch = letter.strip().upper()
        tmap = (self.letters.get(ch) or {}).get("upgrades", {}).get(buff_key)
        if tmap:
            return sorted(tmap.keys())
        meta = self.buff_by_key.get(buff_key)
        return list(meta["tiers"]) if meta else [1, 2, 3]

    def get_value(self, letter: str, buff_key: str, tier: int) -> Optional[float]:
        ch = letter.strip().upper()
        tmap = (self.letters.get(ch) or {}).get("upgrades", {}).get(buff_key)
        if not tmap:
            return None
        return tmap.get(int(tier))

    def get_tier_info(self, tier: int) -> Dict[str, Any]:
        return self.tiers.get(int(tier), DEFAULT_TIERS[1])

    def get_buff_label(self, buff_key: str) -> str:
        meta = self.buff_by_key.get(buff_key)
        return meta["label"] if meta else _buff_display_label(buff_key)

    def format_buff_value(self, buff_key: str, value: float) -> str:
        val_txt = str(int(round(value))) if abs(value - round(value)) < 1e-6 else f"{value:.2f}".rstrip("0").rstrip(".")
        if buff_key == "harvest_reduce":
            return f"-{val_txt}s"
        return f"+{val_txt}"

    def resolve_active_upgrades(
        self,
        selections: Dict[str, Tuple[str, int]],
    ) -> Dict[str, Tuple[str, int, float]]:
        """Resolve `{'A': ('damage', 2)}` into `{'a': ('damage', 2, 11.25)}`."""
        resolved: Dict[str, Tuple[str, int, float]] = {}
        for raw_ch, (bkey, tier) in selections.items():
            ch_up = raw_ch.strip().upper()
            val = self.get_value(ch_up, bkey, tier)
            if val is not None and val > 0:
                resolved[ch_up.lower()] = (bkey, int(tier), float(val))
        return resolved

    @classmethod
    def from_json_dict(
        cls,
        data: Any,
        *,
        source_path: str = "",
        source_size_bytes: Optional[int] = None,
    ) -> "UpgradeCatalog":
        return cls(data, source_path=source_path, source_size_bytes=source_size_bytes)

    @classmethod
    def from_game_files(
        cls,
        balance_path: Optional[Path],
        gc_constants: Optional[Dict[str, Any]] = None,
    ) -> "UpgradeCatalog":
        bal_data: Optional[Dict[str, Any]] = None
        src_path = ""
        src_size: Optional[int] = None
        if balance_path is not None and balance_path.is_file():
            raw = balance_path.read_bytes()
            bal_data = json.loads(raw.decode("utf-8"))
            src_path = str(balance_path)
            src_size = len(raw)
        data = build_upgrades_data(balance_data=bal_data, gc_constants=gc_constants)
        return cls(data, source_path=src_path or "extracted", source_size_bytes=src_size)
