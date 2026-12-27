/* Clever Mode exact-cover solver (port of wordfinder/solver.py).
 * Finds combinations of words that use every available letter (and wildcard) exactly.
 * Loaded both as a normal script (fallback) and as a Web Worker. */
"use strict";

const CLEVER_MAX_COMBINATIONS = 5000;
const CLEVER_TIME_LIMIT_MS = 2000;

/**
 * @param {string[]} words candidate words (lowercase)
 * @returns {{combos: number[][], truncated: boolean}} combos hold indexes into `words`
 */
function findExactWordCombinations(words, availableLetters, includeTwo, opts = {}) {
  const maxCombinations = opts.maxCombinations || CLEVER_MAX_COMBINATIONS;
  const deadline = Date.now() + (opts.timeLimitMs || CLEVER_TIME_LIMIT_MS);

  const rack = [...String(availableLetters).toLowerCase()].filter((ch) => (ch >= "a" && ch <= "z") || ch === "?" || ch === "*");
  const rackLength = rack.length;
  const minLen = includeTwo ? 2 : 3;
  if (rackLength < minLen) return { combos: [], truncated: false };

  const rackCounts = new Array(26).fill(0);
  let wildcards = 0;
  for (const ch of rack) {
    if (ch === "?" || ch === "*") wildcards++;
    else rackCounts[ch.charCodeAt(0) - 97]++;
  }
  let rackMask = 0;
  rackCounts.forEach((c, i) => { if (c) rackMask |= 1 << i; });

  // Group candidate words into anagram buckets by exact letter-count signature.
  const order = words.map((_, i) => i).sort((a, b) => (words[a] < words[b] ? -1 : words[a] > words[b] ? 1 : 0));
  const groupsBySig = new Map();
  for (const wi of order) {
    const w = words[wi];
    if (w.length < minLen || w.length > rackLength) continue;
    const counts = new Array(26).fill(0);
    let valid = true, mask = 0;
    for (let i = 0; i < w.length; i++) {
      const o = w.charCodeAt(i) - 97;
      if (o < 0 || o > 25) { valid = false; break; }
      counts[o]++;
      mask |= 1 << o;
    }
    if (!valid || (wildcards === 0 && (mask & ~rackMask))) continue;
    let need = 0;
    for (let i = 0; i < 26 && need <= wildcards; i++) if (counts[i] > rackCounts[i]) need += counts[i] - rackCounts[i];
    if (need > wildcards) continue;
    const sig = counts.join(",");
    if (!groupsBySig.has(sig)) groupsBySig.set(sig, { counts, words: [] });
    groupsBySig.get(sig).words.push(wi);
  }
  if (!groupsBySig.size) return { combos: [], truncated: false };

  const ordered = [...groupsBySig.values()].sort((a, b) => {
    const x = words[a.words[0]], y = words[b.words[0]];
    return x < y ? -1 : x > y ? 1 : 0;
  });
  const groupWords = [], groupSigs = [], groupSparse = [], groupMasks = [], groupLens = [];
  const sigToGroup = new Map();
  const groupsByLen = new Map();
  const groupsByLetter = Array.from({ length: 26 }, () => []);
  const groupsByLetterAndLen = new Map(); // key: idx * 64 + len

  ordered.forEach((g, gi) => {
    const wlen = words[g.words[0]].length;
    const sparse = [];
    let mask = 0;
    g.counts.forEach((c, i) => {
      if (!c) return;
      sparse.push([i, c]);
      mask |= 1 << i;
      groupsByLetter[i].push(gi);
      const k = i * 64 + wlen;
      if (!groupsByLetterAndLen.has(k)) groupsByLetterAndLen.set(k, []);
      groupsByLetterAndLen.get(k).push(gi);
    });
    groupWords.push(g.words);
    groupSigs.push(g.counts);
    groupSparse.push(sparse);
    groupMasks.push(mask);
    groupLens.push(wlen);
    sigToGroup.set(g.counts.join(","), gi);
    if (!groupsByLen.has(wlen)) groupsByLen.set(wlen, []);
    groupsByLen.get(wlen).push(gi);
  });

  const maxGroupLen = Math.max(...groupLens);
  const maxWords = Math.floor(rackLength / minLen);
  const results = [];
  const seenSigCombos = new Set();
  const failedStates = new Set();
  let truncated = false, stopped = false, steps = 0;

  function checkStop() {
    if (stopped) return true;
    steps++;
    if ((steps & 255) === 0 && Date.now() >= deadline) {
      truncated = true;
      stopped = true;
      return true;
    }
    return false;
  }

  // Multisets of size k drawn from `items` (combinations with replacement), in order.
  function multisets(items, k) {
    const out = [];
    const cur = [];
    (function rec(start) {
      if (cur.length === k) { out.push(cur.slice()); return; }
      for (let i = start; i < items.length; i++) { cur.push(items[i]); rec(i); cur.pop(); }
    })(0);
    return out;
  }

  function emitSigCombo(sigCombo) {
    const key = sigCombo.join(",");
    if (seenSigCombos.has(key)) return;
    seenSigCombos.add(key);
    const factors = [];
    for (let idx = 0; idx < sigCombo.length;) {
      const gi = sigCombo[idx];
      let end = idx + 1;
      while (end < sigCombo.length && sigCombo[end] === gi) end++;
      const mult = end - idx;
      factors.push(mult === 1 ? groupWords[gi].map((w) => [w]) : multisets(groupWords[gi], mult));
      idx = end;
    }
    const pick = new Array(factors.length).fill(0);
    for (;;) {
      const combo = [];
      for (let f = 0; f < factors.length; f++) combo.push(...factors[f][pick[f]]);
      combo.sort((a, b) => (words[a] < words[b] ? -1 : words[a] > words[b] ? 1 : 0));
      results.push(combo);
      if (results.length >= maxCombinations) { truncated = true; stopped = true; return; }
      let f = factors.length - 1;
      while (f >= 0 && ++pick[f] >= factors[f].length) { pick[f] = 0; f--; }
      if (f < 0) return;
    }
  }

  function consumeGroup(remaining, remMask, wildLeft, gi) {
    const sparse = groupSparse[gi];
    if (wildLeft === 0) {
      if (groupMasks[gi] & ~remMask) return null;
      for (const [i, need] of sparse) if (need > remaining[i]) return null;
      const updated = remaining.slice();
      let newMask = remMask;
      for (const [i, need] of sparse) {
        updated[i] -= need;
        if (updated[i] === 0) newMask &= ~(1 << i);
      }
      return [updated, newMask, 0];
    }
    let need = 0;
    for (const [i, n] of sparse) {
      if (n > remaining[i]) { need += n - remaining[i]; if (need > wildLeft) return null; }
    }
    const updated = remaining.slice();
    let newMask = remMask;
    for (const [i, n] of sparse) {
      const avail = updated[i];
      if (n < avail) updated[i] = avail - n;
      else if (avail) { updated[i] = 0; newMask &= ~(1 << i); }
    }
    return [updated, newMask, wildLeft - need];
  }

  const sortedPath = (path, gi) => [...path, gi].sort((a, b) => a - b);

  function dfs(remaining, remMask, remLen, wildLeft, wordsLeft, path) {
    if (checkStop() || remLen < wordsLeft * minLen || remLen > wordsLeft * maxGroupLen) return false;

    if (wordsLeft === 1) {
      if (wildLeft === 0) {
        const gi = sigToGroup.get(remaining.join(","));
        if (gi === undefined) return false;
        emitSigCombo(sortedPath(path, gi));
        return true;
      }
      if (remMask === 0) {
        const cands = groupsByLen.get(remLen);
        if (!cands) return false;
        for (const gi of cands) {
          emitSigCombo(sortedPath(path, gi));
          if (stopped || checkStop()) return true;
        }
        return true;
      }
      let pivot = -1, best = Infinity;
      const remPairs = [];
      for (let m = remMask; m;) {
        const bit = m & -m;
        const i = 31 - Math.clz32(bit);
        m ^= bit;
        remPairs.push([i, remaining[i]]);
        const bucket = groupsByLetterAndLen.get(i * 64 + remLen);
        if (!bucket) return false;
        if (bucket.length < best) { best = bucket.length; pivot = i; }
      }
      let foundAny = false;
      for (const gi of groupsByLetterAndLen.get(pivot * 64 + remLen)) {
        if ((groupMasks[gi] & remMask) !== remMask) continue;
        const sig = groupSigs[gi];
        if (remPairs.every(([i, need]) => sig[i] >= need)) {
          foundAny = true;
          emitSigCombo(sortedPath(path, gi));
          if (stopped || checkStop()) return true;
        }
      }
      return foundAny;
    }

    const stateKey = remaining.join(",") + "|" + wildLeft + "|" + wordsLeft;
    if (failedStates.has(stateKey)) return false;

    let candidates;
    if (remMask !== 0) {
      let pivot = -1, best = Infinity;
      for (let m = remMask; m;) {
        const bit = m & -m;
        const i = 31 - Math.clz32(bit);
        m ^= bit;
        const bucket = groupsByLetter[i];
        if (!bucket.length) { failedStates.add(stateKey); return false; }
        if (bucket.length < best) { best = bucket.length; pivot = i; }
      }
      candidates = groupsByLetter[pivot];
    } else {
      candidates = groupWords.map((_, i) => i);
    }

    const maxNext = remLen - (wordsLeft - 1) * minLen;
    const minNext = Math.max(minLen, remLen - (wordsLeft - 1) * maxGroupLen);
    let foundAny = false;
    for (const gi of candidates) {
      const glen = groupLens[gi];
      if (glen < minNext || glen > maxNext) continue;
      const next = consumeGroup(remaining, remMask, wildLeft, gi);
      if (!next) continue;
      if (dfs(next[0], next[1], remLen - glen, next[2], wordsLeft - 1, [...path, gi])) foundAny = true;
      if (stopped) return foundAny;
    }
    if (!foundAny && !stopped) failedStates.add(stateKey);
    return foundAny;
  }

  for (let target = 1; target <= maxWords && !stopped; target++) {
    dfs(rackCounts.slice(), rackMask, rackLength, wildcards, target, []);
  }

  results.sort((a, b) => {
    if (a.length !== b.length) return a.length - b.length;
    for (let i = 0; i < a.length; i++) {
      const x = words[a[i]], y = words[b[i]];
      if (x !== y) return x < y ? -1 : 1;
    }
    return 0;
  });
  return { combos: results, truncated };
}

// Worker entry point.
if (typeof WorkerGlobalScope !== "undefined" && typeof self !== "undefined" && self instanceof WorkerGlobalScope) {
  self.onmessage = (e) => {
    const { id, words, letters, includeTwo } = e.data;
    const { combos, truncated } = findExactWordCombinations(words, letters, includeTwo);
    self.postMessage({ id, combos, truncated });
  };
}
