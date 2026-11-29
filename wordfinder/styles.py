"""CSS theme and lazy embedded font loading."""

import base64
import sys
from pathlib import Path
from typing import Optional

from .storage import resolve_app_directory

_CUSTOM_CSS_BODY = """
  body { background-color: #DDDDDD !important; font-family: "Plus Jakarta Sans", "Outfit", Arial, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif !important; color: #111111; margin: 0; }
  .babble-shell { max-width: 920px; margin: 0 auto; padding: 16px 18px 28px 18px; }
  .babble-panel { background: #F4F4F4; border: 1px solid #B7B7B7; border-radius: 10px; padding: 14px 16px; }
  .babble-pill, .babble-pill-blue, .babble-favorite-btn { border-radius: 9999px !important; font-weight: 700 !important; letter-spacing: 0.02em; box-shadow: none !important; transition: background-color 0.14s ease, border-color 0.14s ease; }
  .babble-pill { border: 2px solid #939393 !important; background: #DCDCDC !important; color: #111111 !important; }
  .babble-pill:hover { background: #CECECE !important; }
  .babble-pill-blue-border { border: 2px solid #6BA3D1 !important; }
  .babble-pill-blue { border: 2px solid #6BA3D1 !important; background: #88C9FE !important; color: #111111 !important; }
  .babble-pill-blue:hover { background: #72BDFB !important; }
  .babble-favorite-btn { border: 2px solid #FF5604 !important; background: #FF5604 !important; color: #FFFFFF !important; }
  .babble-favorite-btn:hover { background: #E64D00 !important; }
  .babble-mini-use { border-radius: 9999px !important; border: 1.5px solid #6BA3D1 !important; background: #88C9FE !important; color: #111111 !important; font-weight: 700 !important; font-size: 11px !important; min-height: 24px !important; padding: 0 11px !important; box-shadow: none !important; }
  .babble-mini-use:hover { background: #72BDFB !important; }
  .babble-input .q-field__control { background: #F4F4F4 !important; border-radius: 7px !important; }
  .babble-file-status { display: inline-flex; min-width: 108px; justify-content: center; border-radius: 5px; padding: 5px 8px; color: #FFFFFF !important; font-weight: 700; white-space: nowrap; }
  .babble-file-upload .q-uploader__subtitle, .babble-file-upload .q-uploader__list, .babble-file-upload .q-uploader .q-linear-progress { display: none !important; }
  .babble-file-upload .q-uploader__header { min-height: 42px !important; }
  .babble-file-upload.babble-file-loaded .q-uploader__header { background: #2E7D32 !important; color: #FFFFFF !important; }
  .babble-file-upload.babble-file-not-loaded .q-uploader__header { background: #B71C1C !important; color: #FFFFFF !important; }
  .babble-uppercase input { text-transform: uppercase !important; font-weight: 700 !important; letter-spacing: 0.06em; }
  .babble-group-bar { background: #F4F4F4; border: 1px solid #B0B0B0; border-radius: 7px; padding: 6px 12px; cursor: pointer; user-select: none; transition: background-color 0.12s ease; }
  .babble-group-bar:hover { background: #C9C9C9; }
  .babble-unit-box, .babble-combo-box, .babble-combo-unit { background: #F4F4F4; border: 1px solid #BDBDBD; border-radius: 8px; padding: 9px 12px; }
  .babble-unit-box, .babble-combo-box { cursor: pointer; transition: background-color 0.12s ease, border-color 0.12s ease; }
  .babble-unit-box:hover, .babble-combo-box:hover { background: #EAEAEA; }
  .babble-unit-box-open, .babble-combo-box-open { background: #F4F4F4 !important; border: 1.5px solid #8A8A8A !important; }
  .babble-unit-box-tower { border: 1px solid #FF5604 !important; }
  .babble-unit-box-mod { border: 1px solid #e858a8 !important; }
  .babble-unit-box-cursed { border: 1px solid #6e13be !important; }
  .babble-unit-box-harvester { border: 1px solid #1E7D32 !important; }
  .babble-unit-box-open.babble-unit-box-tower { border: 1.5px solid #FF5604 !important; }
  .babble-unit-box-open.babble-unit-box-mod { border: 1.5px solid #e858a8 !important; }
  .babble-unit-box-open.babble-unit-box-cursed { border: 1.5px solid #6e13be !important; }
  .babble-unit-box-open.babble-unit-box-harvester { border: 1.5px solid #1E7D32 !important; }
  .babble-pts-tile { background: #F4F4F4; border: 1px solid #B8AD7E; border-radius: 4px; padding: 1px 7px; font-size: 11px; font-weight: 700; color: #111111; line-height: 1.35; box-shadow: 0 1px 0 rgba(0,0,0,0.12); white-space: nowrap; }
  .q-btn.babble-stat-filter { border: 2px solid transparent !important; border-radius: 4px !important; box-shadow: none !important; font-size: 10px !important; font-weight: 700 !important; letter-spacing: 0.02em; min-height: 24px !important; padding: 0 6px !important; }
  .q-btn.babble-stat-filter .babble-stat-filter-count { background: #FFFFFF !important; color: #222222 !important; border-radius: 3px; font-size: 9px; font-weight: 800; line-height: 1.2; margin-right: 4px; padding: 1px 4px; }
  .q-btn.babble-stat-filter .babble-stat-filter-label { white-space: nowrap; }
  .babble-field-lbl { font-size: 11px; font-weight: 700; color: #595959; letter-spacing: 0.04em; text-transform: uppercase; }
  .stat-pos { color: #087007; font-weight: 700; }
  .stat-neg { color: #B83227; font-weight: 700; }
  .stat-neutral { color: #111111; font-weight: 700; }
  .babble-res-dot { width: 18px; height: 18px; border-radius: 9999px; display: inline-flex; align-items: center; justify-content: center; font-size: 10px; font-weight: 700; }
  .babble-sem-list { max-height: 168px; overflow-y: auto; background: #ECECEC; border: 1px solid #C8C8C8; border-radius: 6px; padding: 6px 8px; }
  .babble-sem-chip { display: inline-flex; align-items: center; gap: 4px; background: #F8F8F8; border: 1px solid #C6C6C6; border-radius: 9999px; padding: 1px 8px; font-size: 11px; font-weight: 700; line-height: 1.45; white-space: nowrap; }
  .babble-sem-pct { font-size: 10px; font-weight: 700; color: #5E35B1; }
  ::-webkit-scrollbar { width: 10px; height: 10px; }
  ::-webkit-scrollbar-track { background: #D2D2D2; border-radius: 5px; }
  ::-webkit-scrollbar-thumb { background: #9A9A9A; border-radius: 5px; }
  ::-webkit-scrollbar-thumb:hover { background: #7D7D7D; }
</style>
"""

_CUSTOM_CSS_CACHE: Optional[str] = None


def find_outfit_font() -> Optional[Path]:
    candidates = [resolve_app_directory() / "outfit_font.ttf"]
    if getattr(sys, "frozen", False):
        bundled = getattr(sys, "_MEIPASS", None)
        if bundled:
            candidates.append(Path(bundled) / "outfit_font.ttf")
    candidates.append(Path.cwd() / "outfit_font.ttf")
    return next((c for c in candidates if c.is_file()), None)


def build_font_css() -> str:
    parts = ['@import url("https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@700&display=swap");']
    font_path = find_outfit_font()
    if font_path is not None:
        try:
            encoded = base64.b64encode(font_path.read_bytes()).decode("ascii")
            parts.append(
                '@font-face {font-family: "Outfit"; font-style: normal; font-weight: 700; '
                f'font-display: swap; src: url("data:font/ttf;base64,{encoded}") format("truetype");}}'
            )
        except (OSError, PermissionError):
            pass
    return "\n".join(parts)


def get_custom_css() -> str:
    global _CUSTOM_CSS_CACHE
    if _CUSTOM_CSS_CACHE is None:
        _CUSTOM_CSS_CACHE = "<style>\n" + build_font_css() + _CUSTOM_CSS_BODY
    return _CUSTOM_CSS_CACHE
