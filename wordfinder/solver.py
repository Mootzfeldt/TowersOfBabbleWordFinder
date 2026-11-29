"""Clever Mode exact-cover word combination solver."""

import threading
import time
from itertools import combinations_with_replacement, product
from typing import Dict, List, Optional, Set, Tuple

from .database import UnitRecord

CLEVER_MAX_COMBINATIONS = 5000
CLEVER_TIME_LIMIT_SECONDS = 2.0


def find_exact_word_combinations(
    records: List[UnitRecord],
    available_letters: str,
    include_two_letter_words: bool,
    *,
    max_combinations: int = CLEVER_MAX_COMBINATIONS,
    time_limit_seconds: float = CLEVER_TIME_LIMIT_SECONDS,
    cancel_event: Optional[threading.Event] = None,
) -> Tuple[List[Tuple[UnitRecord, ...]], bool]:
    """Find word combinations that use every available letter (and wildcard) exactly."""
    if cancel_event is not None and cancel_event.is_set():
        return [], False

    rack = [ch.lower() for ch in available_letters if ("a" <= ch.lower() <= "z") or ch in ("?", "*")]
    rack_length = len(rack)
    min_word_length = 2 if include_two_letter_words else 3
    if rack_length < min_word_length:
        return [], False

    rack_counts = [0] * 26
    wildcards = 0
    for ch in rack:
        if ch in ("?", "*"):
            wildcards += 1
        else:
            rack_counts[ord(ch) - 97] += 1

    rack_mask = sum(1 << i for i, c in enumerate(rack_counts) if c)
    not_rack_mask = ~rack_mask

    # Group candidate words into anagram buckets by exact letter-count signature.
    groups_by_sig: Dict[Tuple[int, ...], List[UnitRecord]] = {}
    for rec in sorted(records, key=lambda item: item.word):
        if rec.length < min_word_length or rec.length > rack_length:
            continue
        if wildcards == 0 and (rec.mask & not_rack_mask):
            continue
        counts = [0] * 26
        valid = True
        for ch in rec.word:
            if not ("a" <= ch <= "z"):
                valid = False
                break
            counts[ord(ch) - 97] += 1
        if not valid:
            continue
        wildcards_needed = 0
        for i in range(26):
            if counts[i] > rack_counts[i]:
                wildcards_needed += counts[i] - rack_counts[i]
                if wildcards_needed > wildcards:
                    break
        if wildcards_needed <= wildcards:
            groups_by_sig.setdefault(tuple(counts), []).append(rec)

    if not groups_by_sig:
        return [], False

    ordered_sigs = sorted(groups_by_sig, key=lambda sig: groups_by_sig[sig][0].word)
    group_words: List[Tuple[UnitRecord, ...]] = []
    group_sigs: List[Tuple[int, ...]] = []
    group_sparse: List[Tuple[Tuple[int, int], ...]] = []
    group_masks: List[int] = []
    group_lens: List[int] = []
    sig_to_group: Dict[Tuple[int, ...], int] = {}
    groups_by_len: Dict[int, List[int]] = {}
    groups_by_letter: List[List[int]] = [[] for _ in range(26)]
    groups_by_letter_and_len: Dict[Tuple[int, int], List[int]] = {}

    for gi, sig in enumerate(ordered_sigs):
        words = tuple(groups_by_sig[sig])
        wlen = words[0].length
        sparse = tuple((i, c) for i, c in enumerate(sig) if c)
        mask = 0
        for i, _ in sparse:
            mask |= 1 << i
            groups_by_letter[i].append(gi)
            groups_by_letter_and_len.setdefault((i, wlen), []).append(gi)
        group_words.append(words)
        group_sigs.append(sig)
        group_sparse.append(sparse)
        group_masks.append(mask)
        group_lens.append(wlen)
        sig_to_group[sig] = gi
        groups_by_len.setdefault(wlen, []).append(gi)

    max_group_len = max(group_lens)
    max_words = rack_length // min_word_length
    deadline = time.monotonic() + time_limit_seconds

    results: List[Tuple[UnitRecord, ...]] = []
    seen_sig_combos: Set[Tuple[int, ...]] = set()
    failed_states: Set[Tuple[Tuple[int, ...], int, int]] = set()
    truncated = False
    stopped = False
    steps = 0

    def check_stop() -> bool:
        nonlocal steps, stopped, truncated
        if stopped:
            return True
        steps += 1
        if (steps & 255) == 0:
            if cancel_event is not None and cancel_event.is_set():
                stopped = True
                return True
            if time.monotonic() >= deadline:
                truncated = True
                stopped = True
                return True
        return False

    def emit_sig_combo(sig_combo: Tuple[int, ...]) -> None:
        nonlocal truncated, stopped
        if sig_combo in seen_sig_combos:
            return
        seen_sig_combos.add(sig_combo)

        factors: List[Tuple[Tuple[UnitRecord, ...], ...]] = []
        idx, n_sig = 0, len(sig_combo)
        while idx < n_sig:
            gi = sig_combo[idx]
            end = idx + 1
            while end < n_sig and sig_combo[end] == gi:
                end += 1
            mult = end - idx
            factors.append(
                tuple((w,) for w in group_words[gi])
                if mult == 1
                else tuple(combinations_with_replacement(group_words[gi], mult))
            )
            idx = end

        for chunks in product(*factors):
            results.append(tuple(sorted((r for chunk in chunks for r in chunk), key=lambda item: item.word)))
            if len(results) >= max_combinations:
                truncated = True
                stopped = True
                return

    def consume_group(remaining: Tuple[int, ...], rem_mask: int, wildcards_left: int, gi: int) -> Optional[Tuple[Tuple[int, ...], int, int]]:
        if wildcards_left == 0:
            if group_masks[gi] & ~rem_mask:
                return None
            for idx, need in group_sparse[gi]:
                if need > remaining[idx]:
                    return None
            updated = list(remaining)
            new_mask = rem_mask
            for idx, need in group_sparse[gi]:
                left = updated[idx] - need
                updated[idx] = left
                if left == 0:
                    new_mask &= ~(1 << idx)
            return tuple(updated), new_mask, 0

        wildcards_needed = 0
        for idx, need in group_sparse[gi]:
            avail = remaining[idx]
            if need > avail:
                wildcards_needed += need - avail
                if wildcards_needed > wildcards_left:
                    return None
        updated = list(remaining)
        new_mask = rem_mask
        for idx, need in group_sparse[gi]:
            avail = updated[idx]
            if need < avail:
                updated[idx] = avail - need
            elif avail:
                updated[idx] = 0
                new_mask &= ~(1 << idx)
        return tuple(updated), new_mask, wildcards_left - wildcards_needed

    def dfs(remaining: Tuple[int, ...], rem_mask: int, rem_len: int, wildcards_left: int, words_left: int, path: Tuple[int, ...]) -> bool:
        if check_stop() or rem_len < words_left * min_word_length or rem_len > words_left * max_group_len:
            return False

        if words_left == 1:
            if wildcards_left == 0:
                gi = sig_to_group.get(remaining)
                if gi is None:
                    return False
                emit_sig_combo(tuple(sorted(path + (gi,))))
                return True
            if rem_mask == 0:
                cands = groups_by_len.get(rem_len)
                if not cands:
                    return False
                for gi in cands:
                    emit_sig_combo(tuple(sorted(path + (gi,))))
                    if stopped or check_stop():
                        return True
                return True

            pivot, best_count = -1, 1 << 30
            rem_pairs: List[Tuple[int, int]] = []
            m = rem_mask
            while m:
                bit = m & -m
                idx = bit.bit_length() - 1
                m ^= bit
                rem_pairs.append((idx, remaining[idx]))
                bucket = groups_by_letter_and_len.get((idx, rem_len))
                if not bucket:
                    return False
                if len(bucket) < best_count:
                    best_count, pivot = len(bucket), idx

            found_any = False
            for gi in groups_by_letter_and_len[(pivot, rem_len)]:
                if (group_masks[gi] & rem_mask) != rem_mask:
                    continue
                sig = group_sigs[gi]
                if all(sig[idx] >= need for idx, need in rem_pairs):
                    found_any = True
                    emit_sig_combo(tuple(sorted(path + (gi,))))
                    if stopped or check_stop():
                        return True
            return found_any

        state_key = (remaining, wildcards_left, words_left)
        if state_key in failed_states:
            return False

        if rem_mask != 0:
            pivot, best_count = -1, 1 << 30
            m = rem_mask
            while m:
                bit = m & -m
                idx = bit.bit_length() - 1
                m ^= bit
                bucket = groups_by_letter[idx]
                if not bucket:
                    failed_states.add(state_key)
                    return False
                if len(bucket) < best_count:
                    best_count, pivot = len(bucket), idx
            candidate_groups = groups_by_letter[pivot]
        else:
            candidate_groups = range(len(group_words))

        max_next_len = rem_len - (words_left - 1) * min_word_length
        min_next_len = max(min_word_length, rem_len - (words_left - 1) * max_group_len)
        found_any = False
        for gi in candidate_groups:
            glen = group_lens[gi]
            if glen < min_next_len or glen > max_next_len:
                continue
            next_state = consume_group(remaining, rem_mask, wildcards_left, gi)
            if next_state is None:
                continue
            next_rem, next_mask, next_wild = next_state
            if dfs(next_rem, next_mask, rem_len - glen, next_wild, words_left - 1, path + (gi,)):
                found_any = True
            if stopped:
                return found_any

        if not found_any and not stopped:
            failed_states.add(state_key)
        return found_any

    initial_remaining = tuple(rack_counts)
    for target_words in range(1, max_words + 1):
        if stopped:
            break
        dfs(initial_remaining, rack_mask, rack_length, wildcards, target_words, ())

    results.sort(key=lambda combo: (len(combo), tuple(rec.word for rec in combo)))
    return results, truncated
