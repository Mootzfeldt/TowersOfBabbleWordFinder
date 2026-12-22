"""App directory resolution, user_data.json persistence, and file validators."""

import json
import os
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional, Set

from .config import DEFAULT_DICTIONARY_URL, normalize_dictionary_url

DATA_DIR_NAME = "game_data"


def resolve_app_directory() -> Path:
    if getattr(sys, "frozen", False):
        return Path(sys.executable).resolve().parent
    return Path(__file__).resolve().parent.parent


def resolve_data_directory() -> Path:
    return resolve_app_directory() / DATA_DIR_NAME


def resolve_data_search_roots() -> List[Path]:
    """Search `<app_dir>/game_data`, `<cwd>/game_data` and a macOS .app's bundled game_data first, falling back to app root and cwd."""
    app_dir = resolve_app_directory()
    cwd = Path.cwd()
    data_dirs = [app_dir / DATA_DIR_NAME, cwd / DATA_DIR_NAME]
    bundle_dir = getattr(sys, "_MEIPASS", None)
    if sys.platform == "darwin" and bundle_dir:
        # A macOS .app carries game_data inside its bundle, not next to the executable.
        data_dirs.append(Path(bundle_dir) / DATA_DIR_NAME)
    return list(dict.fromkeys((*data_dirs, app_dir, cwd)))


def resolve_user_data_path() -> Path:
    if sys.platform == "darwin" and getattr(sys, "frozen", False):
        # Keep user data out of the .app bundle, where replacing the app would delete it.
        return Path.home() / "Library" / "Application Support" / "TowersOfBabbleWordFinder" / "user_data.json"
    app_dir = resolve_app_directory()
    return app_dir / "user_data.json" if os.access(str(app_dir), os.W_OK) else Path.home() / "user_data.json"


def resolve_legacy_favorites_path() -> Path:
    candidate = resolve_app_directory() / "favorites.txt"
    return candidate if candidate.is_file() else Path.home() / "favorites.txt"


def resolve_blacklist_path() -> Path:
    for root in resolve_data_search_roots():
        candidate = root / "blacklist.txt"
        if candidate.is_file():
            return candidate
    return resolve_data_directory() / "blacklist.txt"


def parse_word_list(contents: str) -> Set[str]:
    return {line.strip().lower() for line in contents.splitlines() if line.strip()}


def normalize_user_data(data: Any) -> Dict[str, Any]:
    if not isinstance(data, dict):
        raise ValueError("User data must be a JSON object.")
    if "favorites" not in data:
        raise ValueError("User data must include a 'favorites' list.")

    favorites = data["favorites"]
    if not isinstance(favorites, list) or any(not isinstance(w, str) for w in favorites):
        raise ValueError("'favorites' must be a list of words.")

    used_words = data.get("used_words", [])
    if not isinstance(used_words, list) or any(not isinstance(w, str) for w in used_words):
        raise ValueError("'used_words' must be a list of words.")

    normalized = dict(data)
    normalized.setdefault("version", 1)
    normalized["favorites"] = sorted({w.strip().lower() for w in favorites if w.strip()})
    normalized["used_words"] = sorted({w.strip().lower() for w in used_words if w.strip()})
    normalized["dictionary_url"] = normalize_dictionary_url(
        data.get("dictionary_url", DEFAULT_DICTIONARY_URL)
    )
    raw_folder = data.get("game_folder", "")
    normalized["game_folder"] = raw_folder.strip().strip('"').strip("'").strip() if isinstance(raw_folder, str) else ""
    return normalized


def read_saved_game_folder() -> str:
    path = resolve_user_data_path()
    if not path.is_file():
        return ""
    try:
        return load_user_data_json(path).get("game_folder", "")
    except (OSError, UnicodeDecodeError, json.JSONDecodeError, ValueError):
        return ""


def load_user_data_json(path: Path) -> Dict[str, Any]:
    return normalize_user_data(json.loads(path.read_text(encoding="utf-8")))


def save_user_data_json(path: Path, user_data: Dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(user_data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def sync_user_data_used_words(
    dictionary_words: Set[str],
    *,
    game_folder: Optional[str] = None,
) -> Optional[Dict[str, Any]]:
    """
    Replace `used_words` in `user_data.json` with the exact words from the game's dictionary,
    preserving favorites, dictionary_url, and game_folder.
    """
    path = resolve_user_data_path()
    if path.is_file():
        try:
            user_data = load_user_data_json(path)
        except (OSError, UnicodeDecodeError, json.JSONDecodeError, ValueError):
            user_data = {
                "version": 1,
                "favorites": [],
                "used_words": [],
                "dictionary_url": DEFAULT_DICTIONARY_URL,
                "game_folder": "",
            }
    else:
        user_data = {
            "version": 1,
            "favorites": [],
            "used_words": [],
            "dictionary_url": DEFAULT_DICTIONARY_URL,
            "game_folder": "",
        }

    user_data["used_words"] = sorted({w.strip().lower() for w in dictionary_words if w.strip()})
    if game_folder is not None:
        user_data["game_folder"] = game_folder
    try:
        save_user_data_json(path, user_data)
        return user_data
    except OSError as exc:
        print(f"Could not sync used words to {path.name}: {exc}")
        return None


def validate_units_json(data: Any, *, require_cursed: bool = False) -> int:
    raw_units = data.get("units") if isinstance(data, dict) else data
    if not isinstance(raw_units, list):
        raise ValueError("JSON must contain a list of units.")

    count = 0
    has_cursed = False
    for unit in raw_units:
        if not isinstance(unit, dict):
            continue
        word = unit.get("word")
        if isinstance(word, str):
            if not word or (word[0].isspace() and not word.strip()):
                continue
        elif not str(word or "").strip():
            continue
        count += 1
        if require_cursed and not has_cursed and unit.get("isCursed"):
            has_cursed = True

    if count == 0:
        raise ValueError("No word records were found.")
    if require_cursed and not has_cursed:
        raise ValueError("No cursed towers were found.")
    return count
