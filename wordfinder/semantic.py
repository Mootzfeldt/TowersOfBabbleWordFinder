"""Semantic bonus index extracted from game assets or standalone semantic.json."""

import base64
import hashlib
import json
import struct
import threading
import zlib
from pathlib import Path
from typing import Any, Dict, List, Optional, Set, Tuple

try:
    import numpy as _np
except ImportError:  # pragma: no cover - optional pure-Python fallback
    _np = None

DEFAULT_SEMANTIC_CONSTANTS: Dict[str, Any] = {
    "TopN": 150,
    "FullN": 50,
    "PerModMax": 0.5,
    "MinFraction": 0.6,
}


def _b64_compress(raw: bytes) -> str:
    return base64.b64encode(zlib.compress(raw, level=6)).decode("ascii")


def _b64_decompress(encoded: str) -> bytes:
    return zlib.decompress(base64.b64decode(encoded.encode("ascii")))


def _read_unity_text_asset(asset_bytes: bytes, asset_name: bytes) -> Optional[bytes]:
    """Locate and extract a Unity TextAsset payload by exact name from resources.assets."""
    search_from = 0
    name_len = len(asset_name)
    padded = (name_len + 3) & ~3
    while True:
        pos = asset_bytes.find(asset_name, search_from)
        if pos < 4:
            return None
        if struct.unpack_from("<I", asset_bytes, pos - 4)[0] == name_len:
            data_len_off = pos + padded
            if data_len_off + 4 <= len(asset_bytes):
                data_len = struct.unpack_from("<I", asset_bytes, data_len_off)[0]
                data_start = data_len_off + 4
                if data_len > 0 and data_start + data_len <= len(asset_bytes):
                    return asset_bytes[data_start : data_start + data_len]
        search_from = pos + 1


def _parse_semantic_pairs(raw_text: str) -> Dict[str, Tuple[str, ...]]:
    pairs: Dict[str, Tuple[str, ...]] = {}
    for line in raw_text.splitlines():
        tab = line.find("\t")
        if tab <= 0:
            continue
        host = line[:tab].strip().lower()
        mods = tuple(dict.fromkeys(m.lower() for m in line[tab + 1 :].strip().split() if m))
        if host and mods:
            pairs[host] = mods
    return pairs


def _parse_ssv_vectors(
    vec_raw: bytes,
    raw_kinds_by_word: Dict[str, str],
) -> Tuple[int, List[str], bytes, List[str], bytes, List[str], bytes]:
    """Parse Unity's SSV1/SSV2 semantic_vectors payload into host, Q-mod, and A-mod buffers."""
    if len(vec_raw) < 12 or vec_raw[:3] != b"SSV" or vec_raw[3:4] not in (b"1", b"2"):
        raise ValueError("Unsupported semantic_vectors format.")
    has_flags = vec_raw[3:4] == b"2"
    count, dims = struct.unpack_from("<II", vec_raw, 4)

    host_words: List[str] = []
    host_buf = bytearray()
    q_words: List[str] = []
    q_buf = bytearray()
    a_words: List[str] = []
    a_buf = bytearray()

    pos = 12
    mv = memoryview(vec_raw)
    for _ in range(count):
        wlen = vec_raw[pos]
        pos += 1
        word = vec_raw[pos : pos + wlen].decode("utf-8", errors="replace").lower()
        pos += wlen
        flag = vec_raw[pos] if has_flags else 1
        if has_flags:
            pos += 1
        vec_slice = mv[pos : pos + dims]
        pos += dims

        kind = raw_kinds_by_word.get(word)
        if kind in ("TOWER", "HARVESTER"):
            host_words.append(word)
            host_buf.extend(vec_slice)
        elif kind == "MODIFIER_QUALITY" and (flag & 1):
            q_words.append(word)
            q_buf.extend(vec_slice)
        elif kind == "MODIFIER_ACTION" and (flag & 1):
            a_words.append(word)
            a_buf.extend(vec_slice)

    return dims, host_words, bytes(host_buf), q_words, bytes(q_buf), a_words, bytes(a_buf)


class SemanticIndex:
    """Fast bidirectional lookup of in-game semantic bonuses (Host <-> Mod)."""

    def __init__(
        self,
        *,
        pairs_by_host: Dict[str, Tuple[str, ...]],
        dims: int = 64,
        host_words: Optional[List[str]] = None,
        host_vecs_bytes: bytes = b"",
        q_words: Optional[List[str]] = None,
        q_vecs_bytes: bytes = b"",
        a_words: Optional[List[str]] = None,
        a_vecs_bytes: bytes = b"",
        thresholds: Optional[Tuple[bytes, bytes, bytes, bytes]] = None,
        vectors_sha256: str = "",
        top_n: int = 150,
        full_n: int = 50,
        per_mod_max: float = 0.5,
        min_fraction: float = 0.6,
        source_path: str = "",
        source_size_bytes: Optional[int] = None,
    ):
        self.pairs_by_host: Dict[str, Tuple[str, ...]] = pairs_by_host
        by_mod: Dict[str, List[str]] = {}
        for host, mods in pairs_by_host.items():
            for mod in mods:
                by_mod.setdefault(mod, []).append(host)
        self.pairs_by_mod: Dict[str, Tuple[str, ...]] = {
            m: tuple(dict.fromkeys(hosts)) for m, hosts in by_mod.items()
        }

        self.dims = int(dims)
        self.top_n = int(top_n)
        self.full_n = int(full_n)
        self.per_mod_max = float(per_mod_max)
        self.min_fraction = float(min_fraction)
        self.vectors_sha256 = vectors_sha256
        self.source_path = source_path
        self.source_size_bytes = source_size_bytes

        self.host_words: List[str] = host_words or []
        self.host_index: Dict[str, int] = {w: i for i, w in enumerate(self.host_words)}
        self.q_words: List[str] = q_words or []
        self.q_index: Dict[str, int] = {w: i for i, w in enumerate(self.q_words)}
        self.a_words: List[str] = a_words or []
        self.a_index: Dict[str, int] = {w: i for i, w in enumerate(self.a_words)}

        self._host_bytes = host_vecs_bytes
        self._q_bytes = q_vecs_bytes
        self._a_bytes = a_vecs_bytes

        self._H = None
        self._Q = None
        self._A = None
        if _np is not None and self.dims > 0:
            if self.host_words and len(host_vecs_bytes) == len(self.host_words) * self.dims:
                self._H = _np.frombuffer(host_vecs_bytes, dtype=_np.int8).reshape((len(self.host_words), self.dims))
            if self.q_words and len(q_vecs_bytes) == len(self.q_words) * self.dims:
                self._Q = _np.frombuffer(q_vecs_bytes, dtype=_np.int8).reshape((len(self.q_words), self.dims))
            if self.a_words and len(a_vecs_bytes) == len(self.a_words) * self.dims:
                self._A = _np.frombuffer(a_vecs_bytes, dtype=_np.int8).reshape((len(self.a_words), self.dims))

        self._t50_q = None
        self._t150_q = None
        self._t50_a = None
        self._t150_a = None
        self._thresholds_ready = threading.Event()
        self._thresholds_computing = False
        self._lock = threading.Lock()

        if thresholds is not None and _np is not None and len(self.host_words) > 0:
            t50q_b, t150q_b, t50a_b, t150a_b = thresholds
            expected = len(self.host_words) * 2
            if (
                len(t50q_b) == expected
                and len(t150q_b) == expected
                and len(t50a_b) == expected
                and len(t150a_b) == expected
            ):
                self._t50_q = _np.frombuffer(t50q_b, dtype=_np.int16)
                self._t150_q = _np.frombuffer(t150q_b, dtype=_np.int16)
                self._t50_a = _np.frombuffer(t50a_b, dtype=_np.int16)
                self._t150_a = _np.frombuffer(t150a_b, dtype=_np.int16)
                self._thresholds_ready.set()
        elif not self.host_words or _np is None:
            self._thresholds_ready.set()

        self._host_cache: Dict[str, List[Tuple[str, int]]] = {}
        self._mod_cache: Dict[str, List[Tuple[str, int]]] = {}

    @property
    def loaded(self) -> bool:
        return bool(self.pairs_by_host or self.host_words)

    @property
    def thresholds_ready(self) -> bool:
        return self._thresholds_ready.is_set()

    def ensure_thresholds_in_background(self) -> None:
        """Compute host top-N thresholds off the UI thread when not already precomputed."""
        if self._thresholds_ready.is_set() or _np is None or self._H is None:
            return
        with self._lock:
            if self._thresholds_computing or self._thresholds_ready.is_set():
                return
            self._thresholds_computing = True
        thread = threading.Thread(target=self.compute_thresholds, name="babble-semantic-thresholds", daemon=True)
        thread.start()

    def compute_thresholds(self) -> None:
        """Compute exact Top-FullN and Top-TopN dot-product cutoffs for every host."""
        if self._thresholds_ready.is_set() or _np is None or self._H is None:
            self._thresholds_ready.set()
            return
        try:
            n_hosts = len(self.host_words)
            t50_q = _np.full(n_hosts, 32767, dtype=_np.int16)
            t150_q = _np.full(n_hosts, 32767, dtype=_np.int16)
            t50_a = _np.full(n_hosts, 32767, dtype=_np.int16)
            t150_a = _np.full(n_hosts, 32767, dtype=_np.int16)

            q_f = self._Q.astype(_np.float32).T if self._Q is not None and len(self.q_words) > 0 else None
            a_f = self._A.astype(_np.float32).T if self._A is not None and len(self.a_words) > 0 else None
            k_full_q = min(self.full_n, len(self.q_words)) if q_f is not None else 0
            k_top_q = min(self.top_n, len(self.q_words)) if q_f is not None else 0
            k_full_a = min(self.full_n, len(self.a_words)) if a_f is not None else 0
            k_top_a = min(self.top_n, len(self.a_words)) if a_f is not None else 0

            batch = 4096
            for start in range(0, n_hosts, batch):
                end = min(start + batch, n_hosts)
                hb = self._H[start:end].astype(_np.float32)
                if q_f is not None and k_top_q > 0:
                    sq = hb @ q_f
                    idx_top = sq.shape[1] - k_top_q
                    idx_full = sq.shape[1] - k_full_q
                    part = _np.partition(sq, [idx_top, idx_full], axis=1)
                    t150_q[start:end] = part[:, idx_top].astype(_np.int16)
                    t50_q[start:end] = part[:, idx_full].astype(_np.int16)
                if a_f is not None and k_top_a > 0:
                    sa = hb @ a_f
                    idx_top = sa.shape[1] - k_top_a
                    idx_full = sa.shape[1] - k_full_a
                    part = _np.partition(sa, [idx_top, idx_full], axis=1)
                    t150_a[start:end] = part[:, idx_top].astype(_np.int16)
                    t50_a[start:end] = part[:, idx_full].astype(_np.int16)

            self._t50_q = t50_q
            self._t150_q = t150_q
            self._t50_a = t50_a
            self._t150_a = t150_a
            self._mod_cache.clear()
        finally:
            self._thresholds_computing = False
            self._thresholds_ready.set()

    def _fraction_for_rank(self, rank: int) -> float:
        if rank <= 0 or rank > self.top_n:
            return 0.0
        if rank <= self.full_n:
            return 1.0
        span = max(1, self.top_n - self.full_n)
        t = (rank - self.full_n) / float(span)
        return 1.0 + (self.min_fraction - 1.0) * t

    def _top_mods_for_host_vec(
        self,
        host_idx: int,
        mod_words: List[str],
        mod_mat: Any,
        mod_bytes: bytes,
    ) -> List[Tuple[str, int, int]]:
        """Return [(mod_word, bonus_pct, dot_score), ...] for top_n mods of one category."""
        n_mods = len(mod_words)
        if n_mods == 0:
            return []
        k = min(self.top_n, n_mods)

        if _np is not None and self._H is not None and mod_mat is not None:
            hv = self._H[host_idx].astype(_np.int32)
            dots = mod_mat.astype(_np.int32) @ hv
            if k < n_mods:
                top_idx = _np.argpartition(dots, n_mods - k)[n_mods - k :]
            else:
                top_idx = _np.arange(n_mods)
            # Sort descending by dot product, tie-break alphabetically
            ranked = sorted(((int(dots[i]), mod_words[int(i)]) for i in top_idx), key=lambda x: (-x[0], x[1]))
        else:
            dims = self.dims
            hv_t = struct.unpack_from(f"<{dims}b", self._host_bytes, host_idx * dims)
            scored = []
            for i, mw in enumerate(mod_words):
                mv_t = struct.unpack_from(f"<{dims}b", mod_bytes, i * dims)
                scored.append((sum(a * b for a, b in zip(hv_t, mv_t)), mw))
            scored.sort(key=lambda x: (-x[0], x[1]))
            ranked = scored[:k]

        max_pct = self.per_mod_max * 100.0
        out: List[Tuple[str, int, int]] = []
        for rank, (dot_val, mw) in enumerate(ranked, 1):
            pct = int(round(self._fraction_for_rank(rank) * max_pct))
            out.append((mw, pct, dot_val))
        return out

    def get_bonuses_for_host(
        self,
        word: str,
        blacklisted: Optional[Set[str]] = None,
    ) -> List[Tuple[str, int]]:
        """Return [(mod_word, bonus_pct), ...] for a TOWER or HARVESTER word."""
        w = word.strip().lower()
        if not w:
            return []
        cached = self._host_cache.get(w)
        if cached is None:
            best: Dict[str, Tuple[int, int]] = {}  # mod -> (bonus_pct, tie_score)
            max_pct = int(round(self.per_mod_max * 100.0))

            for mod in self.pairs_by_host.get(w, ()):
                best[mod] = (max_pct, 1 << 30)

            h_idx = self.host_index.get(w)
            if h_idx is not None:
                for mw, pct, dot_val in self._top_mods_for_host_vec(h_idx, self.q_words, self._Q, self._q_bytes):
                    prev = best.get(mw)
                    if prev is None or pct > prev[0] or (pct == prev[0] and dot_val > prev[1]):
                        best[mw] = (pct, dot_val)
                for mw, pct, dot_val in self._top_mods_for_host_vec(h_idx, self.a_words, self._A, self._a_bytes):
                    prev = best.get(mw)
                    if prev is None or pct > prev[0] or (pct == prev[0] and dot_val > prev[1]):
                        best[mw] = (pct, dot_val)

            ordered = sorted(best.items(), key=lambda kv: (-kv[1][0], -kv[1][1], kv[0]))
            cached = [(mw, pct) for mw, (pct, _score) in ordered]
            if len(self._host_cache) > 512:
                self._host_cache.clear()
            self._host_cache[w] = cached

        if blacklisted:
            return [(mw, pct) for mw, pct in cached if mw not in blacklisted]
        return list(cached)

    def get_bonuses_for_mod(
        self,
        word: str,
        blacklisted: Optional[Set[str]] = None,
    ) -> Tuple[List[Tuple[str, int]], bool]:
        """Return ([(host_word, bonus_pct), ...], ready) for a MOD word."""
        w = word.strip().lower()
        if not w:
            return [], True

        ready = self._thresholds_ready.is_set()
        if not ready:
            self.ensure_thresholds_in_background()

        if ready and w in self._mod_cache:
            cached = self._mod_cache[w]
            if blacklisted:
                return [(hw, pct) for hw, pct in cached if hw not in blacklisted], True
            return list(cached), True

        best: Dict[str, Tuple[int, int]] = {}  # host -> (bonus_pct, tie_score)
        max_pct = int(round(self.per_mod_max * 100.0))
        min_pct = int(round(self.per_mod_max * self.min_fraction * 100.0))

        for host in self.pairs_by_mod.get(w, ()):
            best[host] = (max_pct, 1 << 30)

        if ready and _np is not None and self._H is not None:
            mod_vec = None
            t50 = None
            t150 = None
            if (qi := self.q_index.get(w)) is not None and self._Q is not None:
                mod_vec = self._Q[qi].astype(_np.float32)
                t50, t150 = self._t50_q, self._t150_q
            elif (ai := self.a_index.get(w)) is not None and self._A is not None:
                mod_vec = self._A[ai].astype(_np.float32)
                t50, t150 = self._t50_a, self._t150_a

            if mod_vec is not None and t50 is not None and t150 is not None:
                dots = (self._H.astype(_np.float32) @ mod_vec).astype(_np.int32)
                hits = _np.where(dots >= t150)[0]
                host_words = self.host_words
                for idx_np in hits:
                    hi = int(idx_np)
                    d = int(dots[hi])
                    cut50 = int(t50[hi])
                    cut150 = int(t150[hi])
                    if d >= cut50:
                        pct = max_pct
                    else:
                        denom = max(1, cut50 - cut150)
                        frac = (d - cut150) / float(denom)
                        pct = min(max_pct, max(min_pct, int(round(min_pct + (max_pct - min_pct) * frac))))
                    hw = host_words[hi]
                    prev = best.get(hw)
                    if prev is None or pct > prev[0] or (pct == prev[0] and d > prev[1]):
                        best[hw] = (pct, d)

        ordered = sorted(best.items(), key=lambda kv: (-kv[1][0], -kv[1][1], kv[0]))
        result = [(hw, pct) for hw, (pct, _score) in ordered]
        if ready:
            if len(self._mod_cache) > 256:
                self._mod_cache.clear()
            self._mod_cache[w] = result

        if blacklisted:
            result = [(hw, pct) for hw, pct in result if hw not in blacklisted]
        return result, ready

    def to_json_dict(self) -> Dict[str, Any]:
        """Serialize the complete semantic index (pairs + compressed vectors + thresholds) to JSON."""
        if not self._thresholds_ready.is_set():
            self.compute_thresholds()
        payload: Dict[str, Any] = {
            "version": 1,
            "top_n": self.top_n,
            "full_n": self.full_n,
            "per_mod_max": self.per_mod_max,
            "min_fraction": self.min_fraction,
            "dims": self.dims,
            "vectors_sha256": self.vectors_sha256,
            "pairs": {h: list(ms) for h, ms in sorted(self.pairs_by_host.items())},
        }
        if self.host_words and self._host_bytes:
            hosts_obj: Dict[str, Any] = {
                "words_b64": _b64_compress("\n".join(self.host_words).encode("utf-8")),
                "vecs_b64": _b64_compress(self._host_bytes),
            }
            if (
                self._t50_q is not None
                and self._t150_q is not None
                and self._t50_a is not None
                and self._t150_a is not None
            ):
                hosts_obj["t50_q_b64"] = _b64_compress(self._t50_q.tobytes())
                hosts_obj["t150_q_b64"] = _b64_compress(self._t150_q.tobytes())
                hosts_obj["t50_a_b64"] = _b64_compress(self._t50_a.tobytes())
                hosts_obj["t150_a_b64"] = _b64_compress(self._t150_a.tobytes())
            payload["hosts"] = hosts_obj
        if self.q_words and self._q_bytes:
            payload["mods_q"] = {
                "words_b64": _b64_compress("\n".join(self.q_words).encode("utf-8")),
                "vecs_b64": _b64_compress(self._q_bytes),
            }
        if self.a_words and self._a_bytes:
            payload["mods_a"] = {
                "words_b64": _b64_compress("\n".join(self.a_words).encode("utf-8")),
                "vecs_b64": _b64_compress(self._a_bytes),
            }
        return payload

    @classmethod
    def from_json_dict(
        cls,
        data: Any,
        *,
        source_path: str = "",
        source_size_bytes: Optional[int] = None,
    ) -> "SemanticIndex":
        if not isinstance(data, dict):
            raise ValueError("Semantic JSON must be an object.")
        raw_pairs = data.get("pairs")
        if raw_pairs is None and "hosts" not in data:
            raise ValueError("Semantic JSON is missing 'pairs' and 'hosts' data.")

        pairs_by_host: Dict[str, Tuple[str, ...]] = {}
        if isinstance(raw_pairs, dict):
            for h, ms in raw_pairs.items():
                if isinstance(h, str) and isinstance(ms, list):
                    hk = h.strip().lower()
                    vals = tuple(dict.fromkeys(str(m).strip().lower() for m in ms if str(m).strip()))
                    if hk and vals:
                        pairs_by_host[hk] = vals

        host_words: List[str] = []
        host_vecs = b""
        thresholds: Optional[Tuple[bytes, bytes, bytes, bytes]] = None
        hosts_obj = data.get("hosts")
        if isinstance(hosts_obj, dict) and "words_b64" in hosts_obj and "vecs_b64" in hosts_obj:
            host_words = _b64_decompress(hosts_obj["words_b64"]).decode("utf-8").splitlines()
            host_vecs = _b64_decompress(hosts_obj["vecs_b64"])
            if all(k in hosts_obj for k in ("t50_q_b64", "t150_q_b64", "t50_a_b64", "t150_a_b64")):
                thresholds = (
                    _b64_decompress(hosts_obj["t50_q_b64"]),
                    _b64_decompress(hosts_obj["t150_q_b64"]),
                    _b64_decompress(hosts_obj["t50_a_b64"]),
                    _b64_decompress(hosts_obj["t150_a_b64"]),
                )

        q_words: List[str] = []
        q_vecs = b""
        mq = data.get("mods_q")
        if isinstance(mq, dict) and "words_b64" in mq and "vecs_b64" in mq:
            q_words = _b64_decompress(mq["words_b64"]).decode("utf-8").splitlines()
            q_vecs = _b64_decompress(mq["vecs_b64"])

        a_words: List[str] = []
        a_vecs = b""
        ma = data.get("mods_a")
        if isinstance(ma, dict) and "words_b64" in ma and "vecs_b64" in ma:
            a_words = _b64_decompress(ma["words_b64"]).decode("utf-8").splitlines()
            a_vecs = _b64_decompress(ma["vecs_b64"])

        if not pairs_by_host and not host_words:
            raise ValueError("Semantic JSON contains no semantic bonus data.")

        idx = cls(
            pairs_by_host=pairs_by_host,
            dims=int(data.get("dims", 64)),
            host_words=host_words,
            host_vecs_bytes=host_vecs,
            q_words=q_words,
            q_vecs_bytes=q_vecs,
            a_words=a_words,
            a_vecs_bytes=a_vecs,
            thresholds=thresholds,
            vectors_sha256=str(data.get("vectors_sha256", "")),
            top_n=int(data.get("top_n", 150)),
            full_n=int(data.get("full_n", 50)),
            per_mod_max=float(data.get("per_mod_max", 0.5)),
            min_fraction=float(data.get("min_fraction", 0.6)),
            source_path=source_path,
            source_size_bytes=source_size_bytes,
        )
        if not idx.thresholds_ready:
            idx.ensure_thresholds_in_background()
        return idx

    @classmethod
    def from_game_assets(
        cls,
        resources_assets_path: Path,
        raw_kinds_by_word: Dict[str, str],
        *,
        constants: Optional[Dict[str, Any]] = None,
        cached_semantic_json_paths: Optional[List[Path]] = None,
    ) -> Optional["SemanticIndex"]:
        """Extract semantic_pairs and semantic_vectors directly from Unity resources.assets."""
        if not resources_assets_path.is_file():
            return None
        asset_bytes = resources_assets_path.read_bytes()
        pairs_bytes = _read_unity_text_asset(asset_bytes, b"semantic_pairs")
        vec_bytes = _read_unity_text_asset(asset_bytes, b"semantic_vectors")
        if pairs_bytes is None and vec_bytes is None:
            return None

        consts = dict(DEFAULT_SEMANTIC_CONSTANTS)
        if constants:
            for k in consts:
                if k in constants:
                    consts[k] = constants[k]

        pairs_by_host = _parse_semantic_pairs(pairs_bytes.decode("utf-8", errors="replace")) if pairs_bytes else {}
        total_size = (len(pairs_bytes) if pairs_bytes else 0) + (len(vec_bytes) if vec_bytes else 0)

        dims = 64
        host_words: List[str] = []
        host_vecs = b""
        q_words: List[str] = []
        q_vecs = b""
        a_words: List[str] = []
        a_vecs = b""
        vec_hash = ""
        thresholds: Optional[Tuple[bytes, bytes, bytes, bytes]] = None

        if vec_bytes:
            vec_hash = hashlib.sha256(vec_bytes).hexdigest()
            dims, host_words, host_vecs, q_words, q_vecs, a_words, a_vecs = _parse_ssv_vectors(
                vec_bytes, raw_kinds_by_word
            )
            # Reuse precomputed thresholds if a local semantic.json matches this exact vector table.
            for candidate in cached_semantic_json_paths or ():
                if not candidate.is_file():
                    continue
                try:
                    cached = json.loads(candidate.read_bytes())
                    hosts_obj = cached.get("hosts") if isinstance(cached, dict) else None
                    if (
                        isinstance(cached, dict)
                        and cached.get("vectors_sha256") == vec_hash
                        and isinstance(hosts_obj, dict)
                        and all(k in hosts_obj for k in ("t50_q_b64", "t150_q_b64", "t50_a_b64", "t150_a_b64"))
                    ):
                        t50q = _b64_decompress(hosts_obj["t50_q_b64"])
                        if len(t50q) == len(host_words) * 2:
                            thresholds = (
                                t50q,
                                _b64_decompress(hosts_obj["t150_q_b64"]),
                                _b64_decompress(hosts_obj["t50_a_b64"]),
                                _b64_decompress(hosts_obj["t150_a_b64"]),
                            )
                            break
                except (OSError, ValueError, KeyError, zlib.error):
                    continue

        idx = cls(
            pairs_by_host=pairs_by_host,
            dims=dims,
            host_words=host_words,
            host_vecs_bytes=host_vecs,
            q_words=q_words,
            q_vecs_bytes=q_vecs,
            a_words=a_words,
            a_vecs_bytes=a_vecs,
            thresholds=thresholds,
            vectors_sha256=vec_hash,
            top_n=int(consts["TopN"]),
            full_n=int(consts["FullN"]),
            per_mod_max=float(consts["PerModMax"]),
            min_fraction=float(consts["MinFraction"]),
            source_path=str(resources_assets_path),
            source_size_bytes=total_size,
        )
        if not idx.thresholds_ready:
            idx.ensure_thresholds_in_background()
        return idx
