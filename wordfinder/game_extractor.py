"""Direct extraction of units, blacklist, cursed towers, semantic bonuses, and player dictionary from game files."""

import json
import os
import re
import struct
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional, Set, Tuple

from .config import SCRABBLE_POINTS
from .semantic import SemanticIndex
from .storage import resolve_data_search_roots
from .upgrades import UpgradeCatalog

# Default Steam games folder, and where StreamingAssets sits inside the game's install folder.
if sys.platform == "darwin":
    STEAM_COMMON_DIR = str(Path.home() / "Library" / "Application Support" / "Steam" / "steamapps" / "common")
    STREAMING_ASSETS_SUBDIR = "TowersOfBabble.app/Contents/Resources/Data/StreamingAssets"
else:
    STEAM_COMMON_DIR = r"C:\Program Files (x86)\Steam\steamapps\common"
    STREAMING_ASSETS_SUBDIR = r"TowersOfBabble_Data\StreamingAssets"

# Fallback defaults matching SticksAndStones.Data.CursedWords if Assembly-CSharp.dll is unavailable.
_DEFAULT_CURSE_CONSTANTS: Dict[str, Any] = {
    "ScrabbleLengthCoef": 1.05,
    "LengthExp": 1.0,
    "AnchorWord": "sus",
    "AnchorValue": 35.0,
    "CurseExp": 0.66,
    "CurseBonusScale": 1.3,
}

_DEFAULT_CURSE_EFFECTS: List[str] = [
    "base_range",
    "base_health",
    "no_healing",
    "one_mod_slot",
    "no_nearby_buildings",
    "no_nearby_resources",
]

_ENUM_EFFECT_RENAMES: Dict[str, str] = {
    "BaseRange1": "base_range",
    "BaseHp1": "base_health",
    "NoHealing": "no_healing",
    "OneModSlot": "one_mod_slot",
    "NoNearbyBuildings": "no_nearby_buildings",
    "NoNearbyResources": "no_nearby_resources",
}


def clean_folder_path(raw_path: Any) -> str:
    if not isinstance(raw_path, str):
        return ""
    return raw_path.strip().strip('"').strip("'").strip()


def resolve_game_data_dir(raw_path: str) -> Optional[Tuple[Path, Path]]:
    """
    Resolve a user-supplied path to `(game_root, TowersOfBabble_Data)`.
    Accepts the game root, `TowersOfBabble_Data`, or `StreamingAssets`.
    On macOS the data folder is `TowersOfBabble.app/Contents/Resources/Data`, and the .app itself is also accepted.
    """
    cleaned = clean_folder_path(raw_path)
    if not cleaned:
        return None
    p = Path(cleaned)
    if not p.exists():
        return None
    if p.is_file():
        p = p.parent

    # Case 1: Game root (contains TowersOfBabble_Data/StreamingAssets/units.json)
    data_dir = p / "TowersOfBabble_Data"
    if (data_dir / "StreamingAssets" / "units.json").is_file():
        return p.resolve(), data_dir.resolve()

    # Case 2: TowersOfBabble_Data directly
    if (p / "StreamingAssets" / "units.json").is_file():
        root = p.parent if p.name.lower() == "towersofbabble_data" else p
        return root.resolve(), p.resolve()

    # Case 3: StreamingAssets directly
    if p.name.lower() == "streamingassets" and (p / "units.json").is_file():
        data_dir = p.parent
        root = data_dir.parent if data_dir.name.lower() == "towersofbabble_data" else data_dir
        return root.resolve(), data_dir.resolve()

    # Case 4 (macOS): game root or TowersOfBabble.app (data lives in TowersOfBabble.app/Contents/Resources/Data)
    for app_bundle in (p / "TowersOfBabble.app", p):
        data_dir = app_bundle / "Contents" / "Resources" / "Data"
        if (data_dir / "StreamingAssets" / "units.json").is_file():
            return app_bundle.parent.resolve(), data_dir.resolve()

    return None


def _pascal_to_snake(name: str) -> str:
    s1 = re.sub(r"(.)([A-Z][a-z]+)", r"\1_\2", name)
    return re.sub(r"([a-z0-9])([A-Z])", r"\1_\2", s1).lower()


def read_dotnet_constants(dll_path: Path, target_types: Set[str]) -> Dict[str, Dict[str, Any]]:
    """Read literal const/enum fields for `target_types` directly from a .NET assembly."""
    if not dll_path.is_file():
        return {}
    try:
        data = dll_path.read_bytes()
        pe_off = struct.unpack_from("<I", data, 0x3C)[0]
        if data[pe_off : pe_off + 4] != b"PE\x00\x00":
            return {}

        num_sections = struct.unpack_from("<H", data, pe_off + 6)[0]
        opt_size = struct.unpack_from("<H", data, pe_off + 20)[0]
        opt_off = pe_off + 24
        magic = struct.unpack_from("<H", data, opt_off)[0]
        dd_off = opt_off + (96 if magic == 0x10B else 112)
        cli_rva = struct.unpack_from("<I", data, dd_off + 14 * 8)[0]
        if cli_rva == 0:
            return {}

        sec_off = opt_off + opt_size
        sections = []
        for i in range(num_sections):
            vsize, vaddr, rsize, roff = struct.unpack_from("<IIII", data, sec_off + i * 40 + 8)
            sections.append((vaddr, max(vsize, rsize), roff))

        def rva_to_off(rva: int) -> int:
            for va, sz, ro in sections:
                if va <= rva < va + sz:
                    return ro + (rva - va)
            raise ValueError(f"RVA {rva:#x} out of range")

        md_off = rva_to_off(struct.unpack_from("<I", data, rva_to_off(cli_rva) + 8)[0])
        ver_len = struct.unpack_from("<I", data, md_off + 12)[0]
        streams_off = md_off + 16 + ver_len + 2
        num_streams = struct.unpack_from("<H", data, streams_off)[0]
        pos = streams_off + 2
        streams: Dict[str, int] = {}
        for _ in range(num_streams):
            s_off, _s_size = struct.unpack_from("<II", data, pos)
            pos += 8
            end = data.index(b"\x00", pos)
            streams[data[pos:end].decode("ascii")] = md_off + s_off
            pos = (end + 4) & ~3

        str_base, blob_base, tilde_base = streams["#Strings"], streams["#Blob"], streams["#~"]

        def read_str(idx: int) -> str:
            end = data.index(b"\x00", str_base + idx)
            return data[str_base + idx : end].decode("utf-8", errors="replace")

        def read_blob(idx: int) -> bytes:
            p = blob_base + idx
            b0 = data[p]
            if (b0 & 0x80) == 0:
                return data[p + 1 : p + 1 + b0]
            if (b0 & 0xC0) == 0x80:
                ln = ((b0 & 0x3F) << 8) | data[p + 1]
                return data[p + 2 : p + 2 + ln]
            ln = ((b0 & 0x1F) << 24) | (data[p + 1] << 16) | (data[p + 2] << 8) | data[p + 3]
            return data[p + 4 : p + 4 + ln]

        heap_sizes = data[tilde_base + 6]
        str_sz = 4 if (heap_sizes & 1) else 2
        guid_sz = 4 if (heap_sizes & 2) else 2
        blob_sz = 4 if (heap_sizes & 4) else 2
        valid_mask = struct.unpack_from("<Q", data, tilde_base + 8)[0]
        p = tilde_base + 24
        rows: Dict[int, int] = {}
        for tid in range(64):
            if valid_mask & (1 << tid):
                rows[tid] = struct.unpack_from("<I", data, p)[0]
                p += 4

        def idx_sz(tid: int) -> int:
            return 4 if rows.get(tid, 0) >= 0x10000 else 2

        def coded_sz(tids: Tuple[int, ...], bits: int) -> int:
            return 4 if max((rows.get(t, 0) for t in tids), default=0) >= (1 << (16 - bits)) else 2

        row_sizes = {
            0: 2 + str_sz + guid_sz * 3,
            1: coded_sz((0, 0x1A, 0x23, 1), 2) + str_sz * 2,
            2: 4 + str_sz * 2 + coded_sz((2, 1, 0x1B), 2) + idx_sz(4) + idx_sz(6),
            3: idx_sz(4),
            4: 2 + str_sz + blob_sz,
            5: idx_sz(6),
            6: 4 + 2 + 2 + str_sz + blob_sz + idx_sz(8),
            7: idx_sz(8),
            8: 2 + 2 + str_sz,
            9: idx_sz(2) + coded_sz((2, 1, 0x1B), 2),
            10: coded_sz((2, 1, 0x1A, 6, 0x1B), 3) + str_sz + blob_sz,
            11: 2 + coded_sz((4, 8, 0x17), 2) + blob_sz,
        }
        table_offsets: Dict[int, int] = {}
        for tid in range(12):
            if tid in rows:
                table_offsets[tid] = p
                p += rows[tid] * row_sizes[tid]

        def read_int(off: int, sz: int) -> int:
            return struct.unpack_from("<I" if sz == 4 else "<H", data, off)[0]

        td_off, td_rsz, td_n = table_offsets[2], row_sizes[2], rows[2]
        td_fld_off = 4 + str_sz * 2 + coded_sz((2, 1, 0x1B), 2)
        td_fld_sz = idx_sz(4)
        field_to_type: Dict[int, str] = {}
        for rid in range(1, td_n + 1):
            ro = td_off + (rid - 1) * td_rsz
            name = read_str(read_int(ro + 4, str_sz))
            ns_idx = read_int(ro + 4 + str_sz, str_sz)
            full = f"{read_str(ns_idx)}.{name}" if ns_idx else name
            if full in target_types:
                f_start = read_int(ro + td_fld_off, td_fld_sz)
                f_end = read_int(ro + td_rsz + td_fld_off, td_fld_sz) if rid < td_n else rows[4] + 1
                for frid in range(f_start, f_end):
                    field_to_type[frid] = full

        f_off, f_rsz = table_offsets[4], row_sizes[4]
        field_names = {frid: read_str(read_int(f_off + (frid - 1) * f_rsz + 2, str_sz)) for frid in field_to_type}

        c_off, c_rsz = table_offsets[11], row_sizes[11]
        c_par_sz = coded_sz((4, 8, 0x17), 2)
        out: Dict[str, Dict[str, Any]] = {t: {} for t in target_types}
        for rid in range(1, rows.get(11, 0) + 1):
            ro = c_off + (rid - 1) * c_rsz
            parent = read_int(ro + 2, c_par_sz)
            if (parent & 3) != 0:
                continue
            frid = parent >> 2
            if frid not in field_to_type:
                continue
            ctype = data[ro]
            blob = read_blob(read_int(ro + 2 + c_par_sz, blob_sz))
            if ctype == 0x0C:
                val: Any = struct.unpack("<f", blob)[0]
            elif ctype == 0x0D:
                val = struct.unpack("<d", blob)[0]
            elif ctype == 0x08:
                val = struct.unpack("<i", blob)[0]
            elif ctype == 0x0E:
                val = blob.decode("utf-16le")
            else:
                continue
            out[field_to_type[frid]][field_names[frid]] = val
        return out
    except (OSError, KeyError, IndexError, ValueError, struct.error, UnicodeDecodeError):
        return {}


def build_cursed_units_from_text(
    cursed_words_text: str,
    assembly_dll_path: Optional[Path] = None,
) -> Dict[str, List[Dict[str, Any]]]:
    """Generate full cursed tower unit records from `cursed_words.txt` and game DLL constants."""
    consts = dict(_DEFAULT_CURSE_CONSTANTS)
    curse_effects = list(_DEFAULT_CURSE_EFFECTS)

    if assembly_dll_path is not None:
        extracted = read_dotnet_constants(
            assembly_dll_path,
            {"SticksAndStones.Data.CursedWords", "SticksAndStones.Data.CurseEffect"},
        )
        cw_consts = extracted.get("SticksAndStones.Data.CursedWords") or {}
        for k in _DEFAULT_CURSE_CONSTANTS:
            if k in cw_consts:
                consts[k] = cw_consts[k]

        effect_enum = extracted.get("SticksAndStones.Data.CurseEffect") or {}
        if effect_enum:
            ordered = [
                name
                for name, _val in sorted(effect_enum.items(), key=lambda kv: kv[1])
                if name.lower() != "unrolled"
            ]
            if ordered:
                curse_effects = [_ENUM_EFFECT_RENAMES.get(name, _pascal_to_snake(name)) for name in ordered]

    coef = float(consts["ScrabbleLengthCoef"])
    length_exp = float(consts["LengthExp"])
    anchor_word = str(consts["AnchorWord"]).strip().lower() or "sus"
    anchor_value = float(consts["AnchorValue"])
    curse_exp = float(consts["CurseExp"])
    bonus_scale = float(consts["CurseBonusScale"])

    def scrabble_sum(w: str) -> int:
        return sum(SCRABBLE_POINTS.get(ch, 0) for ch in w)

    def budget_of(w: str) -> float:
        return coef * scrabble_sum(w) * (max(1, len(w)) ** length_exp)

    anchor_budget = budget_of(anchor_word) or 1.0
    base_curse = anchor_value * bonus_scale

    units: List[Dict[str, Any]] = []
    seen: Set[str] = set()
    for raw_line in cursed_words_text.splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#"):
            continue
        word = line.lower()
        if word in seen:
            continue
        seen.add(word)

        sc = scrabble_sum(word)
        bud = budget_of(word)
        raw_curse = base_curse * (max(0.01, bud / anchor_budget) ** curse_exp)
        curse_val = max(5, int(round(raw_curse / 5.0) * 5))
        units.append({
            "word": word,
            "kind": "TOWER",
            "budget": round(bud, 4),
            "scrabble": sc,
            "damage": 5,
            "range": 4,
            "attackInterval": 1,
            "health": 100,
            "armor": 1,
            "targeting": "nearest",
            "specials": [{"name": "curse", "value": curse_val}],
            "isCursed": True,
            "curseEffects": list(curse_effects),
        })

    return {"units": units}


def resolve_game_save_dirs(game_data_dir: Optional[Path] = None) -> List[Path]:
    """Return candidate Unity persistentDataPath directories for Towers of Babble."""
    company = "EHG"
    product = "TowersOfBabble"
    if game_data_dir is not None:
        app_info = game_data_dir / "app.info"
        if app_info.is_file():
            try:
                lines = [ln.strip() for ln in app_info.read_text(encoding="utf-8", errors="replace").splitlines() if ln.strip()]
                if len(lines) >= 2:
                    company, product = lines[0], lines[1]
            except OSError:
                pass

    candidates: List[Path] = []
    if os.name == "nt":
        local_low = Path.home() / "AppData" / "LocalLow"
        candidates.append(local_low / company / product)
        # Legacy pre-rename save folder checked by SticksAndStones.Meta.SaveFile.ImportOldInstallFiles
        candidates.append(local_low / "DefaultCompany" / "sticks-and-stones-unity")
    elif os.uname().sysname == "Darwin":  # pragma: no cover
        base = Path.home() / "Library" / "Application Support"
        candidates.append(base / company / product)
        candidates.append(base / "DefaultCompany" / "sticks-and-stones-unity")
    else:  # pragma: no cover
        base = Path.home() / ".config" / "unity3d"
        candidates.append(base / company / product)
        candidates.append(base / "DefaultCompany" / "sticks-and-stones-unity")
    return list(dict.fromkeys(candidates))


def read_game_dictionary_words(game_data_dir: Optional[Path] = None) -> Optional[Set[str]]:
    """
    Read the player's in-game discovered word dictionary (`known_words.txt` + `save.json`'s `sns_unlocked_v1`).
    Returns `None` if no save files are found or readable, otherwise the exact set of lowercase words.
    """
    for save_dir in resolve_game_save_dirs(game_data_dir):
        known_path = save_dir / "known_words.txt"
        save_path = save_dir / "save.json"
        try:
            has_known = known_path.is_file()
            has_save = save_path.is_file()
        except OSError:
            continue
        if not has_known and not has_save:
            continue

        words: Set[str] = set()
        readable = False
        if has_known:
            try:
                for line in known_path.read_text(encoding="utf-8", errors="replace").splitlines():
                    w = line.strip().lower()
                    if w:
                        words.add(w)
                readable = True
            except OSError:
                pass
        if has_save:
            try:
                blob = json.loads(save_path.read_text(encoding="utf-8", errors="replace"))
                if isinstance(blob, dict):
                    keys = blob.get("keys")
                    values = blob.get("values")
                    if isinstance(keys, list) and isinstance(values, list):
                        for k, v in zip(keys, values):
                            if k == "sns_unlocked_v1" and isinstance(v, str):
                                for part in v.split(","):
                                    w = part.strip().lower()
                                    if w:
                                        words.add(w)
                                break
                    readable = True
            except (OSError, json.JSONDecodeError, ValueError):
                pass
        if readable:
            return words
    return None


def extract_game_files(raw_path: str) -> Dict[str, Any]:
    """Load `units.json`, `blacklist.txt`, cursed towers, semantic bonuses, and player dictionary from a game folder."""
    resolved = resolve_game_data_dir(raw_path)
    if resolved is None:
        raise ValueError(
            f"Could not find {os.path.join(STREAMING_ASSETS_SUBDIR, 'units.json')} in that folder."
        )
    game_root, game_data_dir = resolved
    streaming = game_data_dir / "StreamingAssets"
    managed_dll = game_data_dir / "Managed" / "Assembly-CSharp.dll"

    units_path = streaming / "units.json"
    units_bytes = units_path.read_bytes()
    units_data = json.loads(units_bytes)
    raw_units = units_data.get("units") if isinstance(units_data, dict) else units_data
    if not isinstance(raw_units, list) or not raw_units:
        raise ValueError("Game units.json contains no unit records.")

    blacklist_path = streaming / "blacklist.txt"
    blacklist_text: Optional[str] = None
    blacklist_size: Optional[int] = None
    if blacklist_path.is_file():
        bl_bytes = blacklist_path.read_bytes()
        blacklist_text = bl_bytes.decode("utf-8")
        blacklist_size = len(bl_bytes)

    dll_file = managed_dll if managed_dll.is_file() else None

    cursed_path = streaming / "cursed_words.txt"
    cursed_data: Optional[Dict[str, List[Dict[str, Any]]]] = None
    cursed_size: Optional[int] = None
    if cursed_path.is_file():
        cw_bytes = cursed_path.read_bytes()
        cursed_data = build_cursed_units_from_text(
            cw_bytes.decode("utf-8"),
            assembly_dll_path=dll_file,
        )
        cursed_size = len(cw_bytes)

    semantic_index: Optional[SemanticIndex] = None
    resources_assets = game_data_dir / "resources.assets"
    if resources_assets.is_file():
        raw_kinds: Dict[str, str] = {}
        for u in raw_units:
            if isinstance(u, dict) and isinstance(u.get("word"), str):
                w = u["word"].strip().lower()
                if w:
                    raw_kinds[w] = str(u.get("kind", "TOWER")).upper()
        if cursed_data:
            for u in cursed_data.get("units", []):
                w = str(u.get("word", "")).strip().lower()
                if w:
                    raw_kinds[w] = "TOWER"

        sem_consts = (
            read_dotnet_constants(dll_file, {"SticksAndStones.Sim.SemanticBuffs"}).get("SticksAndStones.Sim.SemanticBuffs")
            if dll_file is not None
            else None
        )
        cached_paths = [root / "semantic.json" for root in resolve_data_search_roots()]
        try:
            semantic_index = SemanticIndex.from_game_assets(
                resources_assets,
                raw_kinds,
                constants=sem_consts,
                cached_semantic_json_paths=cached_paths,
            )
        except (OSError, ValueError, struct.error) as exc:
            print(f"Could not extract semantic data from {resources_assets}: {exc}")

    dictionary_words = read_game_dictionary_words(game_data_dir)

    balance_path = streaming / "balance.json"
    gc_consts = (
        read_dotnet_constants(dll_file, {"SticksAndStones.Game.GameController"}).get("SticksAndStones.Game.GameController")
        if dll_file is not None
        else None
    )
    upgrade_catalog: Optional[UpgradeCatalog] = None
    if balance_path.is_file() or gc_consts:
        try:
            upgrade_catalog = UpgradeCatalog.from_game_files(
                balance_path if balance_path.is_file() else None,
                gc_constants=gc_consts,
            )
        except (OSError, UnicodeDecodeError, json.JSONDecodeError, ValueError) as exc:
            print(f"Could not extract letter upgrades from {balance_path}: {exc}")

    return {
        "game_root": game_root,
        "game_data_dir": game_data_dir,
        "units_data": units_data,
        "units_path": units_path,
        "units_size": len(units_bytes),
        "blacklist_text": blacklist_text,
        "blacklist_path": blacklist_path if blacklist_text is not None else None,
        "blacklist_size": blacklist_size,
        "cursed_data": cursed_data,
        "cursed_path": cursed_path if cursed_data is not None else None,
        "cursed_size": cursed_size,
        "semantic_index": semantic_index,
        "upgrade_catalog": upgrade_catalog,
        "dictionary_words": dictionary_words,
    }
