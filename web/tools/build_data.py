"""Build the data files used by the web interface.

Run from the repository root whenever anything in game_data/ changes:

    python web/tools/build_data.py

It writes, into web/data/:
  - words.json       the units from units.json + cursed_words.json, packed into
                     short arrays so the browser downloads ~5x less data
  - blacklist.txt    copied as-is
  - upgrades.json    the letter-upgrade table, minified
  - semantic.bin.gz  the semantic-bonus index (curated pairs, word vectors and
                     precomputed top-N thresholds) as one gzip'd binary file.
                     The browser only downloads it when semantic bonuses are
                     first shown.

data/mystery_defs.json (definitions for the MYSTERY WORD quest, from the game's
definitions.json) is not built here; it is committed as-is.
"""

import base64
import gzip
import json
import struct
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / "game_data"
OUT_DIR = ROOT / "web" / "data"

KINDS = {"TOWER": 0, "HARVESTER": 1, "MODIFIER_ACTION": 2, "MODIFIER_QUALITY": 2}


def num(v):
    if v is None:
        return None
    f = float(v)
    return int(f) if f.is_integer() else round(f, 4)


def pack(u, names, index):
    def nid(name):
        if name not in index:
            index[name] = len(names)
            names.append(name)
        return index[name]

    kind = KINDS.get(str(u.get("kind", "TOWER")).upper(), 0)
    specials = []
    for s in u.get("specials", []):
        specials += [nid(str(s.get("name", ""))), num(s.get("value", 0))]
    deltas = []
    for d in u.get("deltas", []):
        deltas += [nid(str(d.get("stat", ""))), nid(str(d.get("op", ""))), num(d.get("value", 0))]

    row = [str(u["word"]).strip().lower(), kind, int(u.get("scrabble", 0))]
    if kind == 0:
        row += [num(u.get("damage")), num(u.get("range")), num(u.get("attackInterval")),
                num(u.get("health")), num(u.get("armor"))]
    elif kind == 1:
        row += [num(u.get("health")), num(u.get("armor")), num(u.get("harvestAmount")),
                num(u.get("harvestInterval")), u.get("harvestTypes"), num(u.get("harvestRange")),
                [nid(r) for r in u.get("harvestResources", [])]]
    row += [specials, deltas]
    if u.get("isCursed"):
        row.append([nid(e) for e in u.get("curseEffects", [])])
    return row


def load_units(path):
    data = json.loads(path.read_text(encoding="utf-8"))
    units = data.get("units", []) if isinstance(data, dict) else data
    return [u for u in units if isinstance(u, dict) and str(u.get("word", "")).strip()]


def build_words(src=SRC, out_dir=OUT_DIR):
    names, index = [], {}
    base = [pack(u, names, index) for u in load_units(src / "units.json")]
    cursed = [pack(u, names, index) for u in load_units(src / "cursed_words.json")]
    out = out_dir / "words.json"
    out.write_text(json.dumps({"version": 1, "names": names, "units": base, "cursed": cursed},
                              separators=(",", ":")), encoding="utf-8")
    return f"{out.name}: {len(base):,} units + {len(cursed)} cursed, {out.stat().st_size / 1e6:.1f} MB"


def build_upgrades(src=SRC, out_dir=OUT_DIR):
    data = json.loads((src / "upgrades.json").read_text(encoding="utf-8"))
    out = out_dir / "upgrades.json"
    out.write_text(json.dumps(data, separators=(",", ":")), encoding="utf-8")
    return f"{out.name}: {len(data.get('letters', {}))} letters, {out.stat().st_size / 1e3:.0f} KB"


def _unz(section, key):
    return zlib.decompress(base64.b64decode(section[key]))


def build_semantic(src=SRC, out_dir=OUT_DIR):
    """Pack semantic.json as: 'TOBS' u32(json_len) json [pad to 4] host_vecs q_vecs a_vecs [pad] thresholds."""
    data = json.loads((src / "semantic.json").read_text(encoding="utf-8"))
    hosts, mq, ma = data["hosts"], data["mods_q"], data["mods_a"]
    dims = int(data.get("dims", 64))

    host_words = _unz(hosts, "words_b64").decode("utf-8").splitlines()
    q_words = _unz(mq, "words_b64").decode("utf-8").splitlines()
    a_words = _unz(ma, "words_b64").decode("utf-8").splitlines()
    host_vecs, q_vecs, a_vecs = _unz(hosts, "vecs_b64"), _unz(mq, "vecs_b64"), _unz(ma, "vecs_b64")
    assert len(host_vecs) == len(host_words) * dims
    assert len(q_vecs) == len(q_words) * dims and len(a_vecs) == len(a_words) * dims
    thresholds = [_unz(hosts, k) for k in ("t50_q_b64", "t150_q_b64", "t50_a_b64", "t150_a_b64")]
    assert all(len(t) == len(host_words) * 2 for t in thresholds)

    meta = {
        "version": 1,
        "dims": dims,
        "top_n": int(data.get("top_n", 150)),
        "full_n": int(data.get("full_n", 50)),
        "per_mod_max": float(data.get("per_mod_max", 0.5)),
        "min_fraction": float(data.get("min_fraction", 0.6)),
        "host_words": host_words,
        "q_words": q_words,
        "a_words": a_words,
        "pairs": data.get("pairs", {}),
    }
    meta_bytes = json.dumps(meta, separators=(",", ":")).encode("utf-8")

    buf = bytearray(b"TOBS")
    buf += struct.pack("<I", len(meta_bytes))
    buf += meta_bytes
    buf += b"\0" * (-len(buf) % 4)
    buf += host_vecs + q_vecs + a_vecs
    buf += b"\0" * (-len(buf) % 4)
    for t in thresholds:
        buf += t

    out = out_dir / "semantic.bin.gz"
    out.write_bytes(gzip.compress(bytes(buf), compresslevel=9, mtime=0))
    return (f"{out.name}: {len(host_words):,} hosts, {len(q_words) + len(a_words):,} mods, "
            f"{len(meta['pairs']):,} curated pairs, {out.stat().st_size / 1e6:.1f} MB")


def build_all(src=SRC, out_dir=OUT_DIR, log=print):
    """Build every file from the game_data-style folder `src` into `out_dir`. The desktop app also calls this."""
    out_dir.mkdir(parents=True, exist_ok=True)
    log("Wrote " + build_words(src, out_dir))
    (out_dir / "blacklist.txt").write_bytes((src / "blacklist.txt").read_bytes())
    log("Wrote blacklist.txt")
    log("Wrote " + build_upgrades(src, out_dir))
    log("Wrote " + build_semantic(src, out_dir))


def main():
    build_all()


if __name__ == "__main__":
    main()
