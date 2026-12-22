"""Desktop window for the word finder: shows the app in `web/` with pywebview, served from this computer.

Nothing is fetched from the internet. A small local server hands the window the files in `web/`, and
`web/data/` is overlaid with data rebuilt from a linked game folder, when there is one.
"""

import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Dict, Optional

from .game_extractor import STEAM_COMMON_DIR, clean_folder_path, extract_game_files, read_game_dictionary_words, resolve_game_data_dir
from .native_window import TITLEBAR_BG_HEX, init_native_titlebar
from .storage import load_user_data_json, resolve_app_directory, resolve_user_data_path, save_user_data_json

APP_TITLE = "Towers of Babble — Word Finder"
# The window's saved data (favorites, levels, upgrades) belongs to this address, so it stays the same between runs.
PORT = 47791
FONT_LINKS = ("fonts.googleapis.com", "fonts.gstatic.com")


def resolve_web_directory() -> Path:
    base = Path(getattr(sys, "_MEIPASS", resolve_app_directory()))
    return base / "web"


def resolve_state_directory() -> Path:
    """Where the window's own storage and any rebuilt data go: next to the program if it can write there."""
    app_dir = resolve_app_directory()
    if sys.platform == "darwin" and getattr(sys, "frozen", False):
        root = resolve_user_data_path().parent  # outside the .app, where replacing the app would delete it
    else:
        root = app_dir if os.access(str(app_dir), os.W_OK) else Path.home() / ".towers_of_babble_word_finder"
    path = root / "app_data"
    path.mkdir(parents=True, exist_ok=True)
    return path


def load_settings() -> Dict[str, Any]:
    path = resolve_user_data_path()
    if not path.is_file():
        return {"version": 1, "favorites": [], "used_words": [], "game_folder": ""}
    try:
        return load_user_data_json(path)
    except (OSError, UnicodeDecodeError, json.JSONDecodeError, ValueError):
        return {"version": 1, "favorites": [], "used_words": [], "game_folder": ""}


def save_settings(data: Dict[str, Any]) -> None:
    try:
        save_user_data_json(resolve_user_data_path(), data)
    except OSError as exc:
        print(f"Could not save settings: {exc}")


# ---------------------------------------------------------------------------
# Data rebuilt from the game folder
# ---------------------------------------------------------------------------
def _load_build_data(web_dir: Path):
    sys.path.insert(0, str(web_dir / "tools"))
    try:
        import build_data  # noqa: E402  (web/tools/build_data.py)
    finally:
        sys.path.pop(0)
    return build_data


def build_from_game_folder(raw_path: str, out_dir: Path, web_dir: Path) -> Dict[str, Any]:
    """Extract the word, semantic, and upgrade data from the game and build the files the app reads."""
    extracted = extract_game_files(raw_path)
    src = Path(tempfile.mkdtemp(prefix="tob_game_data_"))
    try:
        units = extracted["units_data"]
        (src / "units.json").write_text(json.dumps(units), encoding="utf-8")
        (src / "cursed_words.json").write_text(json.dumps(extracted["cursed_data"] or {"units": []}), encoding="utf-8")
        (src / "blacklist.txt").write_text(extracted["blacklist_text"] or "", encoding="utf-8", newline="")
        sem = extracted["semantic_index"]
        upg = extracted["upgrade_catalog"]
        tmp_out = out_dir.with_name(out_dir.name + "_new")
        shutil.rmtree(tmp_out, ignore_errors=True)
        tmp_out.mkdir(parents=True)
        build = _load_build_data(web_dir)
        print(build.build_words(src, tmp_out))
        (tmp_out / "blacklist.txt").write_bytes((src / "blacklist.txt").read_bytes())
        # Anything the game folder doesn't give (or numpy can't work out) keeps the copy the app came with.
        shipped = web_dir / "data"
        payload = sem.to_json_dict() if sem is not None and sem.loaded else None
        if payload and "t50_q_b64" in payload.get("hosts", {}):
            (src / "semantic.json").write_text(json.dumps(payload), encoding="utf-8")
            print(build.build_semantic(src, tmp_out))
        else:
            shutil.copyfile(shipped / "semantic.bin.gz", tmp_out / "semantic.bin.gz")
        if upg is not None and upg.loaded:
            (src / "upgrades.json").write_text(json.dumps(upg.raw_data), encoding="utf-8")
            print(build.build_upgrades(src, tmp_out))
        else:
            shutil.copyfile(shipped / "upgrades.json", tmp_out / "upgrades.json")
        # Keep level data rebuilt earlier; it comes from a separate, slower step.
        for keep in ("levels.bin.gz", "semantic_bare.bin.gz", "mystery_defs.json"):
            if (out_dir / keep).is_file():
                shutil.copyfile(out_dir / keep, tmp_out / keep)
        shutil.rmtree(out_dir, ignore_errors=True)
        tmp_out.rename(out_dir)
    finally:
        shutil.rmtree(src, ignore_errors=True)
    raw_units = units.get("units") if isinstance(units, dict) else units
    return {"folder": str(extracted["game_root"]), "units": len(raw_units or [])}


def build_levels(game_root: str, out_dir: Path, web_dir: Path) -> bool:
    """Rebuild the level, second semantic, and mystery word data with web/tools/extract (Windows only)."""
    script = web_dir / "tools" / "extract" / "extract_game_data.ps1"
    if sys.platform != "win32" or not script.is_file():
        return False
    out_dir.mkdir(parents=True, exist_ok=True)
    run = subprocess.run(
        ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(script), "-Game", game_root, "-Out", str(out_dir)],
        capture_output=True, text=True, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    )
    print(run.stdout[-2000:], run.stderr[-2000:])
    return run.returncode == 0


# ---------------------------------------------------------------------------
# Local server
# ---------------------------------------------------------------------------
class _Handler(SimpleHTTPRequestHandler):
    overlay: Optional[Path] = None

    def log_message(self, *args) -> None:  # quiet
        pass

    def end_headers(self) -> None:
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def translate_path(self, path: str) -> str:
        local = super().translate_path(path)
        rel = path.split("?", 1)[0].split("#", 1)[0].lstrip("/")
        if self.overlay is not None and rel.startswith("data/"):
            candidate = self.overlay / rel[len("data/"):]
            if candidate.is_file():
                return str(candidate)
        return local

    def do_GET(self) -> None:
        if self.path.split("?", 1)[0] in ("/", "/index.html"):
            # The page loads a web font when it's online; the desktop app stays offline and uses the bundled one.
            html = (Path(self.directory) / "index.html").read_text(encoding="utf-8")
            html = "\n".join(line for line in html.splitlines() if not any(h in line for h in FONT_LINKS))
            body = html.encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        super().do_GET()


class _Server(ThreadingHTTPServer):
    daemon_threads = True
    # On Windows reuse would let a second copy of the app take the same port. Elsewhere it doesn't, and without it
    # the port stays busy for a while after closing, so reopening would change the address and lose the saved data.
    allow_reuse_address = sys.platform != "win32"

    def server_bind(self) -> None:
        if hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()


def start_server(web_dir: Path, overlay: Path) -> ThreadingHTTPServer:
    handler = partial(type("Handler", (_Handler,), {"overlay": overlay}), directory=str(web_dir))
    for port in (PORT, *range(PORT + 1, PORT + 20), 0):
        try:
            server = _Server(("127.0.0.1", port), handler)
            break
        except OSError:
            continue
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server


# ---------------------------------------------------------------------------
# What the page can ask of the desktop app (window.pywebview.api)
# ---------------------------------------------------------------------------
class DesktopApi:
    def __init__(self, web_dir: Path, overlay: Path):
        self._web_dir = web_dir
        self._overlay = overlay
        self._levels_job: Optional[threading.Thread] = None
        self._levels_status = ""

    def info(self) -> Dict[str, Any]:
        settings = load_settings()
        return {
            "gameFolder": settings.get("game_folder", ""),
            "gameData": (self._overlay / "words.json").is_file(),
            "levelData": (self._overlay / "levels.bin.gz").is_file(),
            "levelsStatus": self._levels_status,
        }

    def legacy_user_data(self) -> Dict[str, Any]:
        """Favorites, used words, and the dictionary link saved by earlier versions of the desktop app."""
        s = load_settings()
        return {"favorites": s.get("favorites", []), "used_words": s.get("used_words", []), "dictionary_url": s.get("dictionary_url", "")}

    def game_save_words(self) -> Optional[list]:
        """Every word made in the game, from the save folder, or None when there is no save."""
        folder = load_settings().get("game_folder", "")
        data_dir = None
        if folder:
            resolved = resolve_game_data_dir(folder)
            data_dir = resolved[1] if resolved else None
        words = read_game_dictionary_words(data_dir)
        return sorted(words) if words is not None else None

    def pick_game_folder(self) -> Optional[str]:
        import webview

        start = load_settings().get("game_folder") or STEAM_COMMON_DIR
        picked = webview.windows[0].create_file_dialog(
            webview.FileDialog.FOLDER, directory=start if os.path.isdir(start) else ""
        )
        return clean_folder_path(picked[0]) if picked else None

    def save_export(self, text: str) -> Dict[str, Any]:
        """Ask where to save the exported favorites and used words, then write them there."""
        import webview

        try:
            picked = webview.windows[0].create_file_dialog(webview.FileDialog.SAVE, save_filename="user_data.json")
            if not picked:
                return {"ok": False}
            Path(picked if isinstance(picked, str) else picked[0]).write_text(text, encoding="utf-8")
        except Exception as exc:  # shown to the user
            return {"ok": False, "error": str(exc)}
        return {"ok": True}

    def link_game_folder(self, raw_path: str) -> Dict[str, Any]:
        try:
            result = build_from_game_folder(raw_path, self._overlay, self._web_dir)
        except Exception as exc:  # shown to the user
            return {"ok": False, "error": str(exc)}
        settings = load_settings()
        settings["game_folder"] = result["folder"]
        save_settings(settings)
        self._start_levels(result["folder"])
        return {"ok": True, **result}

    def unlink_game_folder(self) -> Dict[str, Any]:
        shutil.rmtree(self._overlay, ignore_errors=True)
        settings = load_settings()
        settings["game_folder"] = ""
        save_settings(settings)
        return {"ok": True}

    def _start_levels(self, game_root: str) -> None:
        if sys.platform != "win32":
            return  # the level step needs Windows; the levels the app came with stay in use
        if self._levels_job is not None and self._levels_job.is_alive():
            return

        def work() -> None:
            self._levels_status = "running"
            ok = build_levels(game_root, self._overlay, self._web_dir)
            self._levels_status = "done" if ok else "failed"

        self._levels_job = threading.Thread(target=work, daemon=True)
        self._levels_job.start()


def run() -> None:
    import webview

    web_dir = resolve_web_directory()
    state_dir = resolve_state_directory()
    overlay = state_dir / "game_data"
    server = start_server(web_dir, overlay)
    url = f"http://127.0.0.1:{server.server_address[1]}/"
    webview.create_window(
        APP_TITLE, url, js_api=DesktopApi(web_dir, overlay),
        width=1100, height=900, min_size=(400, 600), background_color=TITLEBAR_BG_HEX,
    )
    webview.start(init_native_titlebar, private_mode=False, storage_path=str(state_dir / "window"))
