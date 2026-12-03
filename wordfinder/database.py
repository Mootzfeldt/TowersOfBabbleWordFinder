"""Unit data model, fast search/sort engine, and background database loader."""

import json
import re
import threading
from typing import Any, Dict, List, Optional, Set, Tuple

from .config import (
    CHAR_BITS,
    HARVESTER_DEFAULTS,
    KIND_LOOKUP,
    SCRABBLE_POINTS,
    STAT_FILTER_BITS,
    TOWER_DEFAULTS,
    compute_word_difficulty,
    compute_word_value,
    fmt_num,
    normalize_kind,
    pretty_name,
)
from .game_extractor import extract_game_files
from .semantic import SemanticIndex
from .storage import (
    parse_word_list,
    read_saved_game_folder,
    resolve_blacklist_path,
    resolve_data_search_roots,
    sync_user_data_used_words,
)
from .upgrades import UpgradeCatalog


def affix_matcher(raw: str, anchor: str):
    """Build a word predicate for a Starts/Ends/Contains pattern.

    ``anchor`` is "start", "end" or "any". ``*`` matches any run of letters
    (repeated stars collapse to one) and ``?`` matches exactly one letter.
    Returns None when the pattern is empty.
    """
    pat = "".join(ch for ch in str(raw).lower() if ("a" <= ch <= "z") or ch in "*?")
    core = re.sub(r"\*+", "*", pat)
    if anchor != "end":
        core = core.rstrip("*")
    if anchor != "start":
        core = core.lstrip("*")
    if not core:
        return None
    if "*" not in core and "?" not in core:
        if anchor == "start":
            return lambda w: w.startswith(core)
        if anchor == "end":
            return lambda w: w.endswith(core)
        return lambda w: core in w
    body = core.replace("*", ".*").replace("?", ".")
    if anchor == "start":
        rx = re.compile("^" + body)
    elif anchor == "end":
        rx = re.compile(body + "$")
    else:
        rx = re.compile(body)
    return lambda w: rx.search(w) is not None

_BIT_DAMAGE = STAT_FILTER_BITS["damage"]
_BIT_DPS = STAT_FILTER_BITS["dps"]
_BIT_ATTACK_SPEED = STAT_FILTER_BITS["attack_speed"]
_BIT_TOUGHNESS = STAT_FILTER_BITS["toughness"]
_BIT_ARMOR = STAT_FILTER_BITS["armor"]
_BIT_RANGE = STAT_FILTER_BITS["range"]
_BIT_HARVEST_AMOUNT = STAT_FILTER_BITS["harvest_amount"]
_BIT_HARVEST_SPEED = STAT_FILTER_BITS["harvest_speed"]
_BIT_CURSE = STAT_FILTER_BITS["curse"]

_TOWER_DEFAULT_DPS = TOWER_DEFAULTS["dps"]
_TOWER_DMG_POS = TOWER_DEFAULTS["damage"] + 0.01
_TOWER_DPS_POS = _TOWER_DEFAULT_DPS + 0.01
_TOWER_SPD_POS = TOWER_DEFAULTS["attackSpeed"] + 0.01
_TOWER_HP_TAG = TOWER_DEFAULTS["health"] + 0.1
_TOWER_HP_POS = TOWER_DEFAULTS["health"] + 0.01
_TOWER_ARM_POS = TOWER_DEFAULTS["armor"] + 0.01
_TOWER_RNG_POS = TOWER_DEFAULTS["range"] + 0.01
_HARV_HP_TAG = HARVESTER_DEFAULTS["health"] + 0.1
_HARV_HP_POS = HARVESTER_DEFAULTS["health"] + 0.01
_HARV_RNG_POS = HARVESTER_DEFAULTS["harvestRange"] + 0.01
_HARV_AMT_POS = HARVESTER_DEFAULTS["harvestAmount"] + 0.01
_HARV_INT_TAG = HARVESTER_DEFAULTS["harvestInterval"] - 0.01
_HARV_SPD_POS = (1.0 / HARVESTER_DEFAULTS["harvestInterval"]) + 0.01


class UnitRecord:
    """Pre-indexed representation of a single Towers of Babble unit."""

    __slots__ = (
        "word", "word_upper", "length", "mask", "kind", "scrabble", "word_value", "difficulty",
        "damage", "range", "attack_interval", "attack_speed", "attacks_per_second", "dps",
        "health", "armor", "is_cursed", "curse_effects",
        "harvest_amount", "harvest_interval", "harvest_speed", "harvest_rate",
        "harvest_types", "harvest_range", "harvest_resources",
        "specials", "deltas", "effect_tags", "_preview_stats", "_positive_stat_mask",
        "_base_snapshot", "_has_letter_upgrade",
    )

    def __init__(self, u: Dict[str, Any]):
        get = u.get
        raw_word = get("word", "")
        w = raw_word.strip().lower() if type(raw_word) is str else str(raw_word).strip().lower()
        self.word = w
        self.word_upper = w.upper()
        self.length = len(w)

        mask = 0
        char_bits = CHAR_BITS
        for ch in w:
            bit = char_bits.get(ch)
            if bit is not None:
                mask |= bit
        self.mask = mask

        raw_kind = get("kind", "TOWER")
        kind = KIND_LOOKUP.get(raw_kind) if type(raw_kind) is str else None
        self.kind: str = kind if kind is not None else normalize_kind(raw_kind)
        kind = self.kind

        raw_scrabble = get("scrabble", 0)
        sc = raw_scrabble if type(raw_scrabble) is int else int(raw_scrabble)
        if sc <= 0 and w:
            sc = sum(SCRABBLE_POINTS.get(ch, 0) for ch in w)
        self.scrabble: int = sc
        self.word_value: float = compute_word_value(sc, self.length)

        is_cursed = bool(get("isCursed", False))
        self.is_cursed: bool = is_cursed
        self.difficulty: Optional[str] = compute_word_difficulty(self.word_value, kind, self.length, is_cursed)
        raw_curse = get("curseEffects") if is_cursed else None
        curse_effects: Tuple[str, ...] = tuple([str(e) for e in raw_curse]) if raw_curse else ()
        self.curse_effects = curse_effects

        raw_specials = get("specials")
        specials: Tuple[Tuple[str, float], ...] = (
            tuple([(str(s.get("name", "")), float(s.get("value", 0.0))) for s in raw_specials])
            if raw_specials else ()
        )
        raw_deltas = get("deltas")
        deltas: Tuple[Tuple[str, str, float], ...] = (
            tuple([(str(d.get("stat", "")), str(d.get("op", "")), float(d.get("value", 0.0))) for d in raw_deltas])
            if raw_deltas else ()
        )

        damage = rng = attack_interval = attack_speed = attacks_per_second = dps = None
        health = armor = harvest_amount = harvest_interval = harvest_speed = harvest_rate = harvest_range = None
        harvest_types: Optional[int] = None
        harvest_resources: Tuple[str, ...] = ()

        tags: Set[str] = set()
        pos_mask = 0
        base_covered_mask = _BIT_CURSE

        if is_cursed:
            tags.add("curse")
            if curse_effects:
                tags.update(curse_effects)
            pos_mask |= _BIT_CURSE

        if kind == "TOWER":
            if (v := get("damage")) is not None:
                damage = float(v)
                base_covered_mask |= _BIT_DAMAGE
                if damage > _TOWER_DMG_POS:
                    tags.add("damage")
                    pos_mask |= _BIT_DAMAGE
            if (v := get("range")) is not None:
                rng = float(v)
                base_covered_mask |= _BIT_RANGE
                if rng > _TOWER_RNG_POS:
                    tags.add("range")
                    pos_mask |= _BIT_RANGE
            if (v := get("attackInterval")) is not None:
                attack_interval = float(v)
                if attack_interval > 0:
                    attack_speed = 1.0 / attack_interval + 1.0
                    attacks_per_second = ((attack_speed if attack_speed > 0.01 else 0.01) / 2.0) ** 0.78
                    base_covered_mask |= _BIT_ATTACK_SPEED
                    if attack_speed > _TOWER_SPD_POS:
                        tags.add("attack_speed")
                        pos_mask |= _BIT_ATTACK_SPEED
            if (v := get("health")) is not None:
                health = float(v)
                base_covered_mask |= _BIT_TOUGHNESS
                if health > _TOWER_HP_POS:
                    pos_mask |= _BIT_TOUGHNESS
                    if health > _TOWER_HP_TAG:
                        tags.add("toughness")
            raw_armor = get("armor")
            armor = float(raw_armor) if raw_armor is not None else 0.0
            base_covered_mask |= _BIT_ARMOR
            if armor > _TOWER_ARM_POS:
                tags.add("armor")
                pos_mask |= _BIT_ARMOR

            if damage is not None and attacks_per_second is not None:
                crit_stat = 0.0
                for sp_name, val in specials:
                    if sp_name == "crit":
                        crit_stat = val
                        break
                dps = damage * attacks_per_second * (1.1 + 0.007 * crit_stat)
                base_covered_mask |= _BIT_DPS
                if dps > _TOWER_DPS_POS:
                    pos_mask |= _BIT_DPS

        elif kind == "HARVESTER":
            if (v := get("health")) is not None:
                health = float(v)
                base_covered_mask |= _BIT_TOUGHNESS
                if health > _HARV_HP_POS:
                    pos_mask |= _BIT_TOUGHNESS
                    if health > _HARV_HP_TAG:
                        tags.add("toughness")
            if (v := get("armor")) is not None:
                armor = float(v)
                base_covered_mask |= _BIT_ARMOR
                if armor > 0.01:
                    tags.add("armor")
                    pos_mask |= _BIT_ARMOR
            if (v := get("harvestAmount")) is not None:
                harvest_amount = float(v)
                base_covered_mask |= _BIT_HARVEST_AMOUNT
                if harvest_amount > _HARV_AMT_POS:
                    tags.add("harvest_amount")
                    pos_mask |= _BIT_HARVEST_AMOUNT
            if (v := get("harvestInterval")) is not None:
                harvest_interval = float(v)
                if harvest_interval > 0:
                    harvest_speed = 1.0 / harvest_interval
                    if harvest_amount is not None:
                        harvest_rate = harvest_amount / harvest_interval
                    base_covered_mask |= _BIT_HARVEST_SPEED
                    if harvest_speed > _HARV_SPD_POS:
                        pos_mask |= _BIT_HARVEST_SPEED
                if harvest_interval < _HARV_INT_TAG:
                    tags.add("harvest_speed")
            if (v := get("harvestTypes")) is not None:
                harvest_types = int(v)
            if (v := get("harvestRange")) is not None:
                harvest_range = float(v)
                base_covered_mask |= _BIT_RANGE
                if harvest_range > _HARV_RNG_POS:
                    tags.add("range")
                    pos_mask |= _BIT_RANGE
            if (raw_res := get("harvestResources")):
                harvest_resources = tuple(raw_res)
                for res in harvest_resources:
                    tags.add(f"res:{res}")

        if deltas or specials:
            seen_mask = base_covered_mask
            filter_bits = STAT_FILTER_BITS
            for stat, op, value in deltas:
                tags.add(stat)
                bit = filter_bits.get(stat)
                if bit is not None and not (seen_mask & bit):
                    seen_mask |= bit
                    change = value - 1.0 if (op == "mult" or op.lower() == "mult") else value
                    if change > 0.01:
                        pos_mask |= bit
            for name, value in specials:
                tags.add(name)
                bit = filter_bits.get(name)
                if bit is not None and not (seen_mask & bit):
                    seen_mask |= bit
                    if value > 0.01:
                        pos_mask |= bit

        self.damage = damage
        self.range = rng
        self.attack_interval = attack_interval
        self.attack_speed = attack_speed
        self.attacks_per_second = attacks_per_second
        self.dps = dps
        self.health = health
        self.armor = armor
        self.harvest_amount = harvest_amount
        self.harvest_interval = harvest_interval
        self.harvest_speed = harvest_speed
        self.harvest_rate = harvest_rate
        self.harvest_types = harvest_types
        self.harvest_range = harvest_range
        self.harvest_resources = harvest_resources
        self.specials = specials
        self.deltas = deltas
        self.effect_tags = frozenset(tags)
        self._preview_stats: Optional[List[Tuple[str, str, str]]] = None
        self._positive_stat_mask = pos_mask
        self._base_snapshot: Optional[Tuple[Any, ...]] = None
        self._has_letter_upgrade: bool = False

    def reset_letter_upgrades(self) -> None:
        """Restore base unit stats if letter upgrades were previously applied."""
        snap = self._base_snapshot
        if snap is None:
            self._has_letter_upgrade = False
            return
        (
            self.damage, self.range, self.attack_speed, self.attacks_per_second, self.dps,
            self.health, self.armor, self.harvest_amount, self.harvest_interval,
            self.harvest_speed, self.harvest_rate, self.harvest_range,
            self.specials, self.deltas, self.effect_tags, self._positive_stat_mask,
        ) = snap
        self._preview_stats = None
        self._has_letter_upgrade = False

    def apply_letter_upgrades(self, active_upgrades: Dict[str, Tuple[str, int, float]]) -> None:
        """Apply in-game letter upgrade bonuses (including duplicate letters) to this unit's stats."""
        if self._base_snapshot is None:
            self._base_snapshot = (
                self.damage, self.range, self.attack_speed, self.attacks_per_second, self.dps,
                self.health, self.armor, self.harvest_amount, self.harvest_interval,
                self.harvest_speed, self.harvest_rate, self.harvest_range,
                self.specials, self.deltas, self.effect_tags, self._positive_stat_mask,
            )

        (
            damage, rng, attack_speed, attacks_per_second, dps,
            health, armor, harvest_amount, harvest_interval,
            harvest_speed, harvest_rate, harvest_range,
            base_specials, base_deltas, base_tags, base_pos_mask,
        ) = self._base_snapshot

        lb_dmg = lb_rng = lb_arm = lb_hp = lb_spd = lb_hamt = lb_hred = 0.0
        lb_specials: Dict[str, float] = {}
        w = self.word
        for ch, (bkey, _tier, val) in active_upgrades.items():
            cnt = w.count(ch)
            if cnt <= 0:
                continue
            total = val * cnt
            if bkey == "damage":
                lb_dmg += total
            elif bkey == "range":
                lb_rng += total
            elif bkey == "armor":
                lb_arm += total
            elif bkey == "hp":
                lb_hp += total
            elif bkey == "attack_speed":
                lb_spd += total
            elif bkey == "harvest_amount":
                lb_hamt += total
            elif bkey == "harvest_reduce":
                lb_hred += total
            else:
                lb_specials[bkey] = lb_specials.get(bkey, 0.0) + total

        tags = set(base_tags)
        pos_mask = base_pos_mask
        specials = base_specials
        deltas = base_deltas
        filter_bits = STAT_FILTER_BITS

        if self.kind == "TOWER":
            if lb_dmg:
                damage = (damage if damage is not None else TOWER_DEFAULTS["damage"]) + lb_dmg
                if damage > _TOWER_DMG_POS:
                    tags.add("damage")
                    pos_mask |= _BIT_DAMAGE
            if lb_rng:
                rng = (rng if rng is not None else TOWER_DEFAULTS["range"]) + lb_rng
                if rng > _TOWER_RNG_POS:
                    tags.add("range")
                    pos_mask |= _BIT_RANGE
            if lb_spd:
                attack_speed = (attack_speed if attack_speed is not None else TOWER_DEFAULTS["attackSpeed"]) + lb_spd
                attacks_per_second = ((attack_speed if attack_speed > 0.01 else 0.01) / 2.0) ** 0.78
                if attack_speed > _TOWER_SPD_POS:
                    tags.add("attack_speed")
                    pos_mask |= _BIT_ATTACK_SPEED
            if lb_hp:
                health = (health if health is not None else TOWER_DEFAULTS["health"]) + lb_hp
                if health > _TOWER_HP_POS:
                    pos_mask |= _BIT_TOUGHNESS
                    if health > _TOWER_HP_TAG:
                        tags.add("toughness")
            if lb_arm:
                armor = (armor if armor is not None else TOWER_DEFAULTS["armor"]) + lb_arm
                if armor > _TOWER_ARM_POS:
                    tags.add("armor")
                    pos_mask |= _BIT_ARMOR
            if lb_specials:
                sp_map: Dict[str, float] = dict(base_specials)
                for sp_name, sp_val in lb_specials.items():
                    sp_map[sp_name] = sp_map.get(sp_name, 0.0) + sp_val
                    tags.add(sp_name)
                    bit = filter_bits.get(sp_name)
                    if bit is not None and sp_map[sp_name] > 0.01:
                        pos_mask |= bit
                specials = tuple(sp_map.items())
            if damage is not None and attacks_per_second is not None:
                crit_stat = 0.0
                for sp_name, val in specials:
                    if sp_name == "crit":
                        crit_stat = val
                        break
                dps = damage * attacks_per_second * (1.1 + 0.007 * crit_stat)
                if dps > _TOWER_DPS_POS:
                    pos_mask |= _BIT_DPS

        elif self.kind == "HARVESTER":
            if lb_hp:
                health = (health if health is not None else HARVESTER_DEFAULTS["health"]) + lb_hp
                if health > _HARV_HP_POS:
                    pos_mask |= _BIT_TOUGHNESS
                    if health > _HARV_HP_TAG:
                        tags.add("toughness")
            if lb_arm:
                armor = (armor if armor is not None else 0.0) + lb_arm
                if armor > 0.01:
                    tags.add("armor")
                    pos_mask |= _BIT_ARMOR
            if lb_rng:
                harvest_range = (harvest_range if harvest_range is not None else HARVESTER_DEFAULTS["harvestRange"]) + lb_rng
                if harvest_range > _HARV_RNG_POS:
                    tags.add("range")
                    pos_mask |= _BIT_RANGE
            if lb_hamt:
                harvest_amount = (harvest_amount if harvest_amount is not None else HARVESTER_DEFAULTS["harvestAmount"]) + lb_hamt
                if harvest_amount > _HARV_AMT_POS:
                    tags.add("harvest_amount")
                    pos_mask |= _BIT_HARVEST_AMOUNT
            if lb_hred:
                base_int = harvest_interval if harvest_interval is not None else HARVESTER_DEFAULTS["harvestInterval"]
                harvest_interval = max(0.3, base_int - lb_hred)
                harvest_speed = 1.0 / harvest_interval
                if harvest_speed > _HARV_SPD_POS:
                    pos_mask |= _BIT_HARVEST_SPEED
                if harvest_interval < _HARV_INT_TAG:
                    tags.add("harvest_speed")
            if (lb_hamt or lb_hred) and harvest_amount is not None and harvest_interval is not None and harvest_interval > 0:
                harvest_rate = harvest_amount / harvest_interval
            if lb_specials:
                sp_map = dict(base_specials)
                for sp_name, sp_val in lb_specials.items():
                    sp_map[sp_name] = sp_map.get(sp_name, 0.0) + sp_val
                    tags.add(sp_name)
                    bit = filter_bits.get(sp_name)
                    if bit is not None and sp_map[sp_name] > 0.01:
                        pos_mask |= bit
                specials = tuple(sp_map.items())

        else:  # MOD
            add_entries: List[Tuple[str, str, float]] = []
            if lb_dmg:
                add_entries.append(("damage", "add", lb_dmg))
            if lb_rng:
                add_entries.append(("range", "add", lb_rng))
            if lb_arm:
                add_entries.append(("armor", "add", lb_arm))
            if lb_hp:
                add_entries.append(("toughness", "add", lb_hp))
            if lb_spd:
                add_entries.append(("attack_speed", "add", lb_spd))
            if lb_hamt:
                add_entries.append(("harvest_amount", "add", lb_hamt))
            if lb_hred:
                add_entries.append(("harvest_reduce", "reduce", lb_hred))
            for sp_name, sp_val in lb_specials.items():
                add_entries.append((sp_name, "add", sp_val))

            if add_entries:
                merged: List[List[Any]] = [[s, o, v] for s, o, v in base_deltas]
                for stat, op, val in add_entries:
                    found = False
                    for row in merged:
                        if row[0] == stat and row[1].lower() in ("add", "grant", "reduce") and (row[1].lower() == "reduce") == (op == "reduce"):
                            row[2] += val
                            found = True
                            break
                    if not found:
                        merged.append([stat, op, val])
                    tags.add(stat)
                    bit = filter_bits.get("harvest_speed" if stat == "harvest_reduce" else stat)
                    if bit is not None and val > 0.01:
                        pos_mask |= bit
                deltas = tuple((str(r[0]), str(r[1]), float(r[2])) for r in merged)

        self.damage = damage
        self.range = rng
        self.attack_speed = attack_speed
        self.attacks_per_second = attacks_per_second
        self.dps = dps
        self.health = health
        self.armor = armor
        self.harvest_amount = harvest_amount
        self.harvest_interval = harvest_interval
        self.harvest_speed = harvest_speed
        self.harvest_rate = harvest_rate
        self.harvest_range = harvest_range
        self.specials = specials
        self.deltas = deltas
        self.effect_tags = frozenset(tags)
        self._positive_stat_mask = pos_mask
        self._preview_stats = None
        self._has_letter_upgrade = True

    def _special_val(self, name: str) -> Optional[float]:
        return next((val for sp_name, val in self.specials if sp_name == name), None)

    def _delta_val(self, stat_name: str) -> Optional[float]:
        return next((val for stat, _, val in self.deltas if stat == stat_name), None)

    def _base_stat_change(self, stat_key: str) -> Optional[float]:
        if self.kind == "TOWER":
            if stat_key == "damage" and self.damage is not None:
                return self.damage - TOWER_DEFAULTS["damage"]
            if stat_key == "dps" and self.dps is not None:
                return self.dps - _TOWER_DEFAULT_DPS
            if stat_key == "attack_speed" and self.attack_speed is not None:
                return self.attack_speed - TOWER_DEFAULTS["attackSpeed"]
            if stat_key in ("toughness", "health") and self.health is not None:
                return self.health - TOWER_DEFAULTS["health"]
            if stat_key == "armor" and self.armor is not None:
                return self.armor - TOWER_DEFAULTS["armor"]
            if stat_key == "range" and self.range is not None:
                return self.range - TOWER_DEFAULTS["range"]
        elif self.kind == "HARVESTER":
            if stat_key in ("toughness", "health") and self.health is not None:
                return self.health - HARVESTER_DEFAULTS["health"]
            if stat_key == "armor" and self.armor is not None:
                return self.armor
            if stat_key == "range" and self.harvest_range is not None:
                return self.harvest_range - HARVESTER_DEFAULTS["harvestRange"]
            if stat_key == "harvest_amount" and self.harvest_amount is not None:
                return self.harvest_amount - HARVESTER_DEFAULTS["harvestAmount"]
            if stat_key == "harvest_speed" and self.harvest_speed is not None:
                return self.harvest_speed - (1.0 / HARVESTER_DEFAULTS["harvestInterval"])
        return None

    def get_positive_stat_change(self, stat_key: str) -> Optional[float]:
        """Return a positive stat improvement for the filter chips, if present."""
        if stat_key == "curse":
            return 1.0 if self.is_cursed else None
        base_change = self._base_stat_change(stat_key)
        if base_change is not None:
            return base_change if base_change > 0.01 else None
        for stat, op, value in self.deltas:
            if stat == stat_key or (stat_key == "harvest_speed" and stat == "harvest_reduce"):
                change = value - 1.0 if op.lower() == "mult" else value
                return change if change > 0.01 else None
        sp = self._special_val(stat_key)
        return sp if (sp is not None and sp > 0.01) else None

    def get_stat_value(self, stat_key: str) -> Optional[float]:
        """Return the numeric value for stat/effect sorting or preview, or None."""
        if stat_key == "damage":
            return self.damage if self.damage is not None else self._delta_val("damage")
        if stat_key == "dps":
            return self.dps
        if stat_key == "attack_speed":
            return self.attack_speed if self.attack_speed is not None else self._delta_val("attack_speed")
        if stat_key in ("toughness", "health"):
            return self.health if self.health is not None else self._delta_val("toughness")
        if stat_key == "armor":
            if self.armor is not None and (self.armor > 0 or self.kind == "TOWER"):
                return self.armor
            return self._delta_val("armor")
        if stat_key == "range":
            if self.range is not None:
                return self.range
            return self.harvest_range if self.harvest_range is not None else self._delta_val("range")
        if stat_key == "harvest_amount":
            return self.harvest_amount if self.harvest_amount is not None else self._delta_val("harvest_amount")
        if stat_key == "harvest_speed":
            if self.harvest_speed is not None:
                return self.harvest_speed
            d_spd = self._delta_val("harvest_speed")
            return d_spd if d_spd is not None else self._delta_val("harvest_reduce")
        if stat_key == "harvest_rate":
            return self.harvest_rate
        if stat_key == "harvest_types":
            return float(self.harvest_types) if self.harvest_types is not None else None
        sp = self._special_val(stat_key)
        return sp if sp is not None else self._delta_val(stat_key)

    def get_preview_stats(self, priority_stat_key: Optional[str] = None) -> List[Tuple[str, str, str]]:
        """Return up to 3 preview stats as (val_text, label_text, tone)."""
        if self._preview_stats is None:
            self._preview_stats = self._compute_default_preview()
        if priority_stat_key and priority_stat_key not in ("points", "value", "alphabetical"):
            val = self.get_stat_value(priority_stat_key)
            if val is not None:
                item = self._format_priority_stat(priority_stat_key, val)
                if item:
                    return ([item] + [x for x in self._preview_stats if x[1] != item[1]])[:3]
        return self._preview_stats[:3]

    def _format_priority_stat(self, stat_key: str, val: float) -> Tuple[str, str, str]:
        prefix = "+" if self.kind == "MOD" else ""
        if stat_key == "damage":
            tone = "pos" if (self.kind == "MOD" or val > 5.01) else ("neg" if val < 4.99 else "neutral")
            return (f"{prefix}{fmt_num(val, 1)}", "Damage", tone)
        if stat_key == "dps":
            tone = "pos" if val > _TOWER_DPS_POS else ("neg" if val < _TOWER_DEFAULT_DPS - 0.01 else "neutral")
            return (fmt_num(val, 1), "DPS", tone)
        if stat_key == "attack_speed":
            if self.kind == "TOWER":
                delta = val - TOWER_DEFAULTS["attackSpeed"]
                tone = "pos" if delta > 0.01 else ("neg" if delta < -0.01 else "neutral")
                return (f"+{fmt_num(delta, 2)}" if delta > 0 else fmt_num(delta, 2), "Attack Speed", tone)
            return (f"+{fmt_num(val, 2)}", "Attack Speed", "pos")
        if stat_key in ("toughness", "health"):
            if self.kind == "MOD":
                return (f"+{fmt_num(val, 1)}", "HP", "pos")
            dflt = 100.0 if self.kind == "TOWER" else 120.0
            tone = "pos" if val > dflt + 0.1 else ("neg" if val < dflt - 0.1 else "neutral")
            return (fmt_num(val, 0), "HP", tone)
        if stat_key == "armor":
            tone = "pos" if (self.kind == "MOD" or val > 1.01) else ("neg" if self.kind == "TOWER" and val < 0.99 else "neutral")
            return (f"{prefix}{fmt_num(val, 1)}", "Armor", tone)
        if stat_key == "range":
            if self.kind == "MOD":
                return (f"+{fmt_num(val, 2)}", "Range", "pos")
            dflt = 4.0 if self.kind == "TOWER" else 3.0
            tone = "pos" if val > dflt + 0.01 else ("neg" if val < dflt - 0.01 else "neutral")
            return (fmt_num(val, 1), "Range", tone)
        if stat_key == "harvest_amount":
            tone = "pos" if (self.kind == "MOD" or val > 2.01) else ("neg" if val < 1.99 else "neutral")
            return (f"{prefix}{fmt_num(val, 1)}", "Harvest Amount", tone)
        if stat_key == "harvest_speed":
            if self.kind == "HARVESTER":
                base = 1.0 / 3.2
                tone = "pos" if val > base + 0.01 else ("neg" if val < base - 0.01 else "neutral")
                return (f"{fmt_num(val, 2)}/s", "Harvest Speed", tone)
            if self._delta_val("harvest_speed") is None and self._delta_val("harvest_reduce") is not None:
                return (f"-{fmt_num(val, 2)}s", "Harvest Interval", "pos")
            return (f"+{fmt_num(val, 2)}", "Harvest Speed", "pos")
        if stat_key == "harvest_rate":
            base = 2.0 / 3.2
            tone = "pos" if val > base + 0.01 else ("neg" if val < base - 0.01 else "neutral")
            return (f"{fmt_num(val, 2)}/s", "Harvest Rate", tone)
        if stat_key == "harvest_types":
            return (fmt_num(val, 0), "Resource Types", "pos" if val > 1 else "neutral")
        return (f"+{fmt_num(val, 2)}", pretty_name(stat_key), "pos")

    def _compute_default_preview(self) -> List[Tuple[str, str, str]]:
        items: List[Tuple[str, str, str]] = []
        if self.kind == "TOWER":
            items.extend((f"+{fmt_num(val, 2)}", pretty_name(name), "pos") for name, val in self.specials)
            pos_checks = [
                (self.damage, TOWER_DEFAULTS["damage"], 0.01, lambda v: fmt_num(v, 1), "Damage"),
                (self.attack_speed, TOWER_DEFAULTS["attackSpeed"], 0.01, lambda v: f"+{fmt_num(v - TOWER_DEFAULTS['attackSpeed'], 2)}", "Attack Speed"),
                (self.range, TOWER_DEFAULTS["range"], 0.01, lambda v: fmt_num(v, 1), "Range"),
                (self.health, TOWER_DEFAULTS["health"], 0.1, lambda v: fmt_num(v, 0), "HP"),
                (self.armor, TOWER_DEFAULTS["armor"], 0.01, lambda v: fmt_num(v, 1), "Armor"),
            ]
            for val, dflt, eps, fmt, lbl in pos_checks:
                if val is not None and val > dflt + eps:
                    items.append((fmt(val), lbl, "pos"))
            neg_checks = [
                (self.damage, TOWER_DEFAULTS["damage"], 0.01, lambda v: fmt_num(v, 1), "Damage"),
                (self.attack_speed, TOWER_DEFAULTS["attackSpeed"], 0.01, lambda v: fmt_num(v - TOWER_DEFAULTS["attackSpeed"], 2), "Attack Speed"),
                (self.range, TOWER_DEFAULTS["range"], 0.01, lambda v: fmt_num(v, 1), "Range"),
                (self.health, TOWER_DEFAULTS["health"], 0.1, lambda v: fmt_num(v, 0), "HP"),
                (self.armor, TOWER_DEFAULTS["armor"], 0.01, lambda _v: "0", "Armor"),
            ]
            for val, dflt, eps, fmt, lbl in neg_checks:
                if val is not None and val < dflt - eps:
                    items.append((fmt(val), lbl, "neg"))
            return items[:3]

        if self.kind == "HARVESTER":
            if self.harvest_resources:
                items.append(("/".join(r.title() for r in self.harvest_resources), "", "pos" if len(self.harvest_resources) > 1 else "neutral"))
            items.extend((f"+{fmt_num(val, 2)}", pretty_name(name), "pos") for name, val in self.specials)
            if self.harvest_amount is not None and self.harvest_interval is not None:
                boosted = self.harvest_amount > HARVESTER_DEFAULTS["harvestAmount"] + 0.01 or self.harvest_interval < HARVESTER_DEFAULTS["harvestInterval"] - 0.01
                reduced = self.harvest_amount < HARVESTER_DEFAULTS["harvestAmount"] - 0.01 or self.harvest_interval > HARVESTER_DEFAULTS["harvestInterval"] + 0.01
                if boosted or reduced:
                    items.append((f"{fmt_num(self.harvest_amount, 1)}/{fmt_num(self.harvest_interval, 2)}s", "Harvest", "pos" if boosted else "neg"))
            if len(items) < 3 and self.harvest_range is not None and abs(self.harvest_range - 3.0) > 0.01:
                items.append((fmt_num(self.harvest_range, 1), "Range", "pos" if self.harvest_range > 3.0 else "neg"))
            if len(items) < 3 and self.health is not None and abs(self.health - 120.0) > 0.1:
                items.append((fmt_num(self.health, 0), "HP", "pos" if self.health > 120.0 else "neg"))
            if len(items) < 3 and self.armor is not None and self.armor > 0.01:
                items.append((fmt_num(self.armor, 1), "Armor", "pos"))
            return items[:3]

        if not self.deltas:
            return [("—", "No effects", "neutral")]
        return [
            (
                f"×{fmt_num(val, 3)}" if op == "mult" else (f"-{fmt_num(val, 2)}s" if op == "reduce" else f"+{fmt_num(val, 2)}"),
                pretty_name(stat),
                "pos",
            )
            for stat, op, val in self.deltas[:3]
        ]


class UnitDatabase:
    """Loads, indexes, filters, and sorts Towers of Babble units."""

    def __init__(self):
        self.units: List[UnitRecord] = []
        self.by_word: Dict[str, UnitRecord] = {}
        self.available_tags: Set[str] = set()
        self.revision: int = 0
        self._base_records: List[UnitRecord] = []
        self._extra_records: List[UnitRecord] = []
        self.blacklist_path = resolve_blacklist_path()
        self.blacklisted_words: Set[str] = set()
        self.blacklist_size_bytes: Optional[int] = None
        self.blacklist_loaded = False
        self._blacklist_checked = False
        self.source_path: str = ""
        self.source_size_bytes: Optional[int] = None
        self.extra_source_path: str = ""
        self.extra_source_size_bytes: Optional[int] = None
        self.semantic_index: Optional[SemanticIndex] = None
        self.semantic_source_path: str = ""
        self.semantic_source_size_bytes: Optional[int] = None
        self.upgrade_catalog: Optional[UpgradeCatalog] = None
        self.upgrades_source_path: str = ""
        self.upgrades_source_size_bytes: Optional[int] = None
        self.active_letter_upgrades: Dict[str, Tuple[str, int, float]] = {}
        self.linked_game_folder: str = ""
        self.last_synced_dictionary_words: Optional[Set[str]] = None
        self.max_len: int = 15

    def ensure_blacklist_loaded(self) -> None:
        if self._blacklist_checked:
            return
        self._blacklist_checked = True
        try:
            if self.blacklist_path.is_file():
                contents = self.blacklist_path.read_bytes()
                self.blacklisted_words = parse_word_list(contents.decode("utf-8"))
                self.blacklist_size_bytes = len(contents)
                self.blacklist_loaded = True
        except (OSError, UnicodeDecodeError) as exc:
            print(f"Could not load {self.blacklist_path.name}: {exc}")

    @staticmethod
    def _parse_records(data: Any) -> List[UnitRecord]:
        raw_units = data.get("units", []) if isinstance(data, dict) else data
        unit_record = UnitRecord
        records: List[UnitRecord] = []
        append = records.append
        for u in raw_units:
            if (type(u) is dict or isinstance(u, dict)) and "word" in u:
                rec = unit_record(u)
                if rec.word:
                    append(rec)
        return records

    def load_data(self, data: Any, source_label: str = "", source_size_bytes: Optional[int] = None, *, refresh: bool = True) -> int:
        self.ensure_blacklist_loaded()
        self._base_records = self._parse_records(data)
        self.source_path = source_label
        self.source_size_bytes = source_size_bytes
        if refresh:
            self._refresh_records()
            return len(self.units)
        return len(self._base_records)

    def load_extra_data(self, data: Any, source_label: str = "", source_size_bytes: Optional[int] = None, *, refresh: bool = True) -> int:
        self.ensure_blacklist_loaded()
        self._extra_records = self._parse_records(data)
        self.extra_source_path = source_label
        self.extra_source_size_bytes = source_size_bytes
        if not refresh:
            return len(self._extra_records)
        self._refresh_records()
        base_ids = {id(r) for r in self._base_records}
        return sum(1 for r in self.units if id(r) not in base_ids)

    def load_blacklist_data(self, contents: str, source_size_bytes: Optional[int] = None, *, refresh: bool = True) -> int:
        self._blacklist_checked = True
        self.blacklisted_words = parse_word_list(contents)
        self.blacklist_size_bytes = source_size_bytes if source_size_bytes is not None else len(contents.encode("utf-8"))
        self.blacklist_loaded = True
        if refresh:
            self._refresh_records()
        return len(self.units)

    def load_semantic_data(
        self,
        data: Any,
        source_label: str = "",
        source_size_bytes: Optional[int] = None,
    ) -> SemanticIndex:
        idx = SemanticIndex.from_json_dict(
            data,
            source_path=source_label,
            source_size_bytes=source_size_bytes,
        )
        self.semantic_index = idx
        self.semantic_source_path = source_label
        self.semantic_source_size_bytes = source_size_bytes
        return idx

    def load_upgrades_data(
        self,
        data: Any,
        source_label: str = "",
        source_size_bytes: Optional[int] = None,
    ) -> UpgradeCatalog:
        cat = UpgradeCatalog.from_json_dict(
            data,
            source_path=source_label,
            source_size_bytes=source_size_bytes,
        )
        self.upgrade_catalog = cat
        self.upgrades_source_path = source_label
        self.upgrades_source_size_bytes = source_size_bytes
        return cat

    def apply_letter_upgrades(self, active_upgrades: Dict[str, Tuple[str, int, float]]) -> None:
        """Apply active letter upgrades to all matching unit records and bump revision."""
        clean = {
            ch.lower(): (str(bkey), int(tier), float(val))
            for ch, (bkey, tier, val) in active_upgrades.items()
            if ch and "a" <= ch.lower() <= "z" and val > 0
        }
        self.active_letter_upgrades = clean
        upg_mask = 0
        for ch in clean:
            upg_mask |= 1 << (ord(ch) - 97)

        for rec in self.units:
            if upg_mask and (rec.mask & upg_mask):
                rec.apply_letter_upgrades(clean)
            elif rec._has_letter_upgrade:
                rec.reset_letter_upgrades()

        self.revision += 1

    def get_semantic_bonuses(self, rec: UnitRecord) -> Tuple[List[Tuple[str, int]], bool]:
        """Return ([(partner_word, bonus_pct), ...], ready) for a unit record."""
        idx = self.semantic_index
        if idx is None or not idx.loaded:
            return [], True
        if rec.kind == "MOD":
            return idx.get_bonuses_for_mod(rec.word, self.blacklisted_words)
        return idx.get_bonuses_for_host(rec.word, self.blacklisted_words), True

    def load_from_game_folder(self, raw_path: str) -> str:
        """Extract and load units, blacklist, cursed towers, semantic bonuses, upgrades, and player dictionary."""
        extracted = extract_game_files(raw_path)
        self.linked_game_folder = str(extracted["game_root"])

        if extracted["blacklist_text"] is not None:
            self.blacklist_path = extracted["blacklist_path"]
            self.load_blacklist_data(
                extracted["blacklist_text"],
                source_size_bytes=extracted["blacklist_size"],
                refresh=False,
            )
        else:
            self._blacklist_checked = True
            self.blacklisted_words = set()
            self.blacklist_size_bytes = None
            self.blacklist_loaded = False

        self.load_data(
            extracted["units_data"],
            source_label=str(extracted["units_path"]),
            source_size_bytes=extracted["units_size"],
            refresh=False,
        )

        if extracted["cursed_data"] is not None and extracted["cursed_data"]["units"]:
            self.load_extra_data(
                extracted["cursed_data"],
                source_label=str(extracted["cursed_path"]),
                source_size_bytes=extracted["cursed_size"],
                refresh=False,
            )
        else:
            self._extra_records = []
            self.extra_source_path = ""
            self.extra_source_size_bytes = None

        sem = extracted.get("semantic_index")
        if sem is not None and sem.loaded:
            self.semantic_index = sem
            self.semantic_source_path = sem.source_path
            self.semantic_source_size_bytes = sem.source_size_bytes
        else:
            self.semantic_index = None
            self.semantic_source_path = ""
            self.semantic_source_size_bytes = None

        upg = extracted.get("upgrade_catalog")
        if upg is not None and upg.loaded:
            self.upgrade_catalog = upg
            self.upgrades_source_path = upg.source_path
            self.upgrades_source_size_bytes = upg.source_size_bytes
        else:
            self.upgrade_catalog = None
            self.upgrades_source_path = ""
            self.upgrades_source_size_bytes = None

        dict_words = extracted.get("dictionary_words")
        self.last_synced_dictionary_words = dict_words
        if dict_words is not None:
            sync_user_data_used_words(dict_words, game_folder=self.linked_game_folder)

        self._refresh_records()
        return self.linked_game_folder

    def _refresh_records(self) -> None:
        self.ensure_blacklist_loaded()
        records: List[UnitRecord] = []
        by_word: Dict[str, UnitRecord] = {}
        append = records.append
        tags: Set[str] = set()
        tags_update = tags.update
        max_len = 2
        blacklisted = self.blacklisted_words

        # Extra records (e.g. cursed towers) take precedence over matching base units.
        extra_by_word: Dict[str, UnitRecord] = {}
        if self._extra_records:
            for rec in self._extra_records:
                w = rec.word
                if w in extra_by_word or w in blacklisted:
                    continue
                extra_by_word[w] = rec

        for rec in self._base_records:
            w = rec.word
            if w in blacklisted or w in extra_by_word or w in by_word:
                continue
            append(rec)
            by_word[w] = rec
            tags_update(rec.effect_tags)
            if rec.length > max_len:
                max_len = rec.length

        for w, rec in extra_by_word.items():
            append(rec)
            by_word[w] = rec
            tags_update(rec.effect_tags)
            if rec.length > max_len:
                max_len = rec.length

        self.units = records
        self.by_word = by_word
        if self.active_letter_upgrades:
            upg_mask = 0
            for ch in self.active_letter_upgrades:
                upg_mask |= 1 << (ord(ch) - 97)
            for rec in records:
                if rec.mask & upg_mask:
                    rec.apply_letter_upgrades(self.active_letter_upgrades)
                    tags_update(rec.effect_tags)
                elif rec._has_letter_upgrade:
                    rec.reset_letter_upgrades()
        self.available_tags = tags
        self.max_len = max_len
        self.revision += 1

    def search(
        self,
        available_letters: str = "",
        starts_with: str = "",
        ends_with: str = "",
        contains: str = "",
        in_order: bool = False,
        exact_amount: bool = False,
        length_filter: Optional[int] = None,
        kind_filters: Optional[Set[str]] = None,
        effect_filter: str = "",
        min_length: Optional[int] = None,
        max_length: Optional[int] = None,
        effect_filters: Optional[List[str]] = None,
        effect_any: bool = False,
        favorites_only: bool = False,
        favorites: Optional[Set[str]] = None,
        used_only: bool = False,
        hide_used: bool = False,
        used_words: Optional[Set[str]] = None,
        sort_by: str = "points",
        descending: bool = True,
        group_by_length: bool = False,
        include_two_letter_words: bool = False,
        sort_results: bool = True,
    ) -> List[UnitRecord]:
        avail_clean = "".join(ch for ch in available_letters.lower() if ("a" <= ch <= "z") or ch in ("?", "*"))
        starts_match = affix_matcher(starts_with, "start")
        ends_match = affix_matcher(ends_with, "end")
        cont_raw = "".join(ch for ch in contains.lower() if ("a" <= ch <= "z") or ch in "*?")
        cont = "".join(ch for ch in cont_raw if "a" <= ch <= "z")
        # IN ORDER: Contains is an unanchored pattern (letters, ? and * gaps).
        cont_order = affix_matcher(cont_raw, "any") if in_order else None
        # Unordered: each ? adds one letter to the word length; without * the
        # length is exact, with * it is a minimum.
        cont_q = cont_raw.count("?")
        cont_star = "*" in cont_raw
        cont_len = len(cont) + cont_q if (not in_order and (cont_q or cont_star)) else 0

        effects = [e for e in (effect_filters or []) if e]
        if effect_filter and effect_filter not in effects:
            effects.append(effect_filter)

        use_rack = bool(avail_clean)
        wildcards = avail_clean.count("?") + avail_clean.count("*")
        rack_letters = [ch for ch in avail_clean if "a" <= ch <= "z"]
        rack_len = len(rack_letters) + wildcards
        rack_counts: Dict[str, int] = {}
        rack_mask = 0
        for ch in rack_letters:
            rack_counts[ch] = rack_counts.get(ch, 0) + 1
            rack_mask |= 1 << (ord(ch) - 97)
        not_rack_mask = ~rack_mask

        cont_counts: Dict[str, int] = {}
        for ch in cont:
            cont_counts[ch] = cont_counts.get(ch, 0) + 1

        fav_set = favorites or set()
        used_set = used_words or set()
        results: List[UnitRecord] = []

        for rec in self.units:
            if not include_two_letter_words and rec.length == 2:
                continue
            if favorites_only and rec.word not in fav_set:
                continue
            if used_only and rec.word not in used_set:
                continue
            if hide_used and rec.word in used_set:
                continue
            if kind_filters is not None and rec.kind not in kind_filters:
                continue
            if length_filter is not None and rec.length != length_filter:
                continue
            if min_length is not None and rec.length < min_length:
                continue
            if max_length is not None and rec.length > max_length:
                continue
            if cont_len and (rec.length < cont_len if cont_star else rec.length != cont_len):
                continue

            if use_rack:
                if rec.length > rack_len:
                    continue
                w = rec.word
                if wildcards == 0:
                    if (rec.mask & not_rack_mask) or any(w.count(ch) > rack_counts[ch] for ch in set(w)):
                        continue
                else:
                    needed = 0
                    for ch in set(w):
                        diff = w.count(ch) - rack_counts.get(ch, 0)
                        if diff > 0:
                            needed += diff
                            if needed > wildcards:
                                break
                    if needed > wildcards:
                        continue

            if effects:
                if rec.kind != "HARVESTER":
                    continue
                tags = rec.effect_tags
                if effect_any:
                    if not any(e in tags for e in effects):
                        continue
                elif not all(e in tags for e in effects):
                    continue

            w = rec.word
            if (starts_match and not starts_match(w)) or (ends_match and not ends_match(w)):
                continue
            if cont_order and not cont_order(w):
                continue
            if cont:
                if exact_amount and any(w.count(ch) != cnt for ch, cnt in cont_counts.items()):
                    continue
                if not exact_amount and not in_order and any(w.count(ch) < cnt for ch, cnt in cont_counts.items()):
                    continue

            results.append(rec)

        if sort_results:
            self._sort_results(results, sort_by=sort_by, descending=descending, group_by_length=group_by_length)
        return results

    def _sort_results(self, results: List[UnitRecord], sort_by: str, descending: bool, group_by_length: bool) -> None:
        if sort_by == "length":
            if descending:
                results.sort(key=lambda r: (-r.length, -r.word_value, r.word))
            else:
                results.sort(key=lambda r: (r.length, -r.word_value, r.word))
            return

        if sort_by == "alphabetical":
            if group_by_length:
                if descending:
                    results.sort(key=lambda r: (-r.length, r.word))
                else:
                    results.sort(key=lambda r: r.word, reverse=True)
                    results.sort(key=lambda r: r.length)
            else:
                results.sort(key=lambda r: r.word, reverse=(not descending))
            return

        if sort_by in ("points", "value"):
            if group_by_length:
                results.sort(key=(lambda r: (-r.length, -r.word_value, r.word)) if descending else (lambda r: (r.length, r.word_value, r.word)))
            else:
                results.sort(key=(lambda r: (-r.word_value, -r.length, r.word)) if descending else (lambda r: (r.word_value, r.length, r.word)))
            return

        val_sign = -1 if descending else 1
        len_sign = -1 if descending else 1
        extractors = {
            "damage": lambda r: r.damage if r.damage is not None else r._delta_val("damage"),
            "dps": lambda r: r.dps,
            "attack_speed": lambda r: r.attack_speed if r.attack_speed is not None else r._delta_val("attack_speed"),
            "toughness": lambda r: r.health if r.health is not None else r._delta_val("toughness"),
            "health": lambda r: r.health if r.health is not None else r._delta_val("toughness"),
            "armor": lambda r: r.armor if (r.armor is not None and (r.armor > 0 or r.kind == "TOWER")) else r._delta_val("armor"),
            "range": lambda r: r.range if r.range is not None else (r.harvest_range if r.harvest_range is not None else r._delta_val("range")),
            "harvest_amount": lambda r: r.harvest_amount if r.harvest_amount is not None else r._delta_val("harvest_amount"),
            "harvest_speed": lambda r: (
                r.harvest_speed
                if r.harvest_speed is not None
                else (d if (d := r._delta_val("harvest_speed")) is not None else r._delta_val("harvest_reduce"))
            ),
            "harvest_rate": lambda r: r.harvest_rate,
            "harvest_types": lambda r: float(r.harvest_types) if r.harvest_types is not None else None,
        }
        get_val = extractors.get(sort_by) or (lambda r: sp if (sp := r._special_val(sort_by)) is not None else r._delta_val(sort_by))

        if group_by_length:
            def grouped_stat_key(r: UnitRecord):
                v = get_val(r)
                return (len_sign * r.length, 1, 0.0, -r.word_value, r.word) if v is None else (len_sign * r.length, 0, val_sign * v, -r.word_value, r.word)
            results.sort(key=grouped_stat_key)
        else:
            def stat_key(r: UnitRecord):
                v = get_val(r)
                return (1, 0.0, -r.word_value, r.word) if v is None else (0, val_sign * v, -r.word_value, r.word)
            results.sort(key=stat_key)


GLOBAL_DB = UnitDatabase()
DB_LOAD_EVENT = threading.Event()
_DB_AUTOLOAD_STARTED = False


def is_autoload_started() -> bool:
    return _DB_AUTOLOAD_STARTED


def autoload_database(*, use_linked_game_folder: bool = True) -> Optional[str]:
    try:
        if use_linked_game_folder:
            saved_folder = read_saved_game_folder()
            if saved_folder:
                try:
                    linked = GLOBAL_DB.load_from_game_folder(saved_folder)
                    return f"game folder ({linked})"
                except (OSError, UnicodeDecodeError, json.JSONDecodeError, KeyError, TypeError, ValueError) as exc:
                    print(f"Could not load from linked game folder '{saved_folder}': {exc}")

        GLOBAL_DB.linked_game_folder = ""
        GLOBAL_DB.last_synced_dictionary_words = None
        GLOBAL_DB.semantic_index = None
        GLOBAL_DB.semantic_source_path = ""
        GLOBAL_DB.semantic_source_size_bytes = None
        GLOBAL_DB.upgrade_catalog = None
        GLOBAL_DB.upgrades_source_path = ""
        GLOBAL_DB.upgrades_source_size_bytes = None
        GLOBAL_DB.blacklist_path = resolve_blacklist_path()
        GLOBAL_DB._blacklist_checked = False
        GLOBAL_DB.blacklisted_words = set()
        GLOBAL_DB.blacklist_size_bytes = None
        GLOBAL_DB.blacklist_loaded = False
        GLOBAL_DB.ensure_blacklist_loaded()
        roots = resolve_data_search_roots()
        loaded_paths: List[str] = []

        for path in (r / n for r in roots for n in ("units.json", "units_2.json")):
            if not path.is_file():
                continue
            try:
                raw_bytes = path.read_bytes()
                data = json.loads(raw_bytes)
                raw_units = data.get("units") if isinstance(data, dict) else data
                if not isinstance(raw_units, list):
                    raise ValueError("JSON must contain a list of units.")
                if GLOBAL_DB.load_data(data, source_label=str(path), source_size_bytes=len(raw_bytes), refresh=False) == 0:
                    raise ValueError("No word records were found.")
                loaded_paths.append(str(path))
                break
            except (OSError, UnicodeDecodeError, json.JSONDecodeError, KeyError, TypeError, ValueError) as exc:
                print(f"Could not load {path.name}: {exc}")

        for path in (r / "cursed_words.json" for r in roots):
            if not path.is_file():
                continue
            try:
                raw_bytes = path.read_bytes()
                data = json.loads(raw_bytes)
                raw_units = data.get("units") if isinstance(data, dict) else data
                if not isinstance(raw_units, list):
                    raise ValueError("JSON must contain a list of units.")
                count = GLOBAL_DB.load_extra_data(data, source_label=str(path), source_size_bytes=len(raw_bytes), refresh=False)
                if count == 0 or not any(rec.is_cursed for rec in GLOBAL_DB._extra_records):
                    GLOBAL_DB._extra_records = []
                    GLOBAL_DB.extra_source_path = ""
                    GLOBAL_DB.extra_source_size_bytes = None
                    raise ValueError("No cursed towers were found.")
                loaded_paths.append(str(path))
                break
            except (OSError, UnicodeDecodeError, json.JSONDecodeError, KeyError, TypeError, ValueError) as exc:
                print(f"Could not load {path.name}: {exc}")

        for path in (r / "semantic.json" for r in roots):
            if not path.is_file():
                continue
            try:
                raw_bytes = path.read_bytes()
                data = json.loads(raw_bytes)
                GLOBAL_DB.load_semantic_data(data, source_label=str(path), source_size_bytes=len(raw_bytes))
                loaded_paths.append(str(path))
                break
            except (OSError, UnicodeDecodeError, json.JSONDecodeError, KeyError, TypeError, ValueError) as exc:
                print(f"Could not load {path.name}: {exc}")

        for path in (r / "upgrades.json" for r in roots):
            if not path.is_file():
                continue
            try:
                raw_bytes = path.read_bytes()
                data = json.loads(raw_bytes)
                GLOBAL_DB.load_upgrades_data(data, source_label=str(path), source_size_bytes=len(raw_bytes))
                loaded_paths.append(str(path))
                break
            except (OSError, UnicodeDecodeError, json.JSONDecodeError, KeyError, TypeError, ValueError) as exc:
                print(f"Could not load {path.name}: {exc}")

        if loaded_paths:
            GLOBAL_DB._refresh_records()
        return " + ".join(loaded_paths) if loaded_paths else None
    finally:
        DB_LOAD_EVENT.set()


def start_autoload_in_background() -> threading.Thread:
    global _DB_AUTOLOAD_STARTED
    _DB_AUTOLOAD_STARTED = True
    DB_LOAD_EVENT.clear()

    def _loader() -> None:
        loaded = autoload_database()
        if loaded:
            print(f"Loaded {len(GLOBAL_DB.units):,} units from {loaded}")
        else:
            print("No units.json found automatically — use the settings menu to load files.")

    thread = threading.Thread(target=_loader, name="babble-db-autoload", daemon=True)
    thread.start()
    return thread
