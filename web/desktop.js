"use strict";
// What the program's window (pywebview) adds: link the game folder, and keep used words in step with the game save.
// Without that window `window.pywebview` never appears, so none of this runs.

const DESKTOP_MIGRATED = "tob-word-finder:desktop-migrated";

function whenDesktopReady() {
  return new Promise((resolve) => {
    const check = () => {
      if (window.pywebview && window.pywebview.api && !$("results-panel").hidden) resolve(window.pywebview.api);
      else setTimeout(check, 200);
    };
    window.addEventListener("pywebviewready", check);
    check();
  });
}

/** Favorites and used words saved by earlier versions, brought over once. */
async function migrateDesktopData(api) {
  if (localStorage.getItem(DESKTOP_MIGRATED)) return;
  const old = await api.legacy_user_data();
  let n = 0;
  for (const w of old.favorites || []) if (!state.favorites.has(w)) { state.favorites.add(w); n++; }
  if (n) saveFavorites();
  if (old.dictionary_url) { state.dictionaryUrl = normalizeDictionaryUrl(old.dictionary_url); saveJson(STORE.dictionary, state.dictionaryUrl); }
  localStorage.setItem(DESKTOP_MIGRATED, "1");
  if (n) toast(`Brought over ${fmtInt(n)} favorites from the earlier version`, "ok");
}

/** Used words are every word you've made in the game, read from your save each time the app opens. */
async function syncUsedFromSave(api, quiet) {
  const words = await api.game_save_words();
  if (!words) { if (!quiet) toast("No game save was found on this computer", "err"); return; }
  const next = new Set(words), same = next.size === state.usedWords.size && words.every((w) => state.usedWords.has(w));
  if (same) { if (!quiet) toast("Used words already match your game save", "ok"); return; }
  state.usedWords = next;
  saveUsed();
  syncControls();
  runSearch(false);
  toast(`Used words updated from your game save (${fmtInt(next.size)} words)`, "ok");
}

let levelsPoll = 0;
async function renderDesktopSettings(api) {
  const info = await api.info(), box = $("desktop-settings");
  const busy = info.levelsStatus === "running";
  box.innerHTML = `<h3>Game folder</h3>
    <p class="small muted">${info.gameFolder
      ? `Linked to <code>${escapeHtml(info.gameFolder)}</code>. Words, semantic bonuses, and letter upgrades come from it${info.levelData ? ", and so do levels" : ""}.`
      : "Not linked, so the app uses the data it came with. Link the game folder to read the data straight from the game, so it stays current when the game updates."}</p>
    ${busy ? `<p class="small bold">Reading the levels from the game. This takes a few minutes; the app keeps working meanwhile.</p>` : ""}
    ${info.levelsStatus === "failed" ? `<p class="small bold" style="color:#b71c1c">Couldn't read the levels from the game, so the app keeps the ones it came with.</p>` : ""}
    <div class="row wrap gap-sm">
      <button type="button" class="pill pill-blue" data-desk="link">${info.gameFolder ? "CHANGE FOLDER" : "LINK GAME FOLDER"}</button>
      ${info.gameFolder ? `<button type="button" class="pill" data-desk="relink"${busy ? " disabled" : ""}>READ AGAIN</button><button type="button" class="pill danger" data-desk="unlink">UNLINK</button>` : ""}
      <button type="button" class="pill" data-desk="save">SYNC USED WORDS FROM SAVE</button>
    </div>`;
  clearTimeout(levelsPoll);
  if (busy) levelsPoll = setTimeout(async () => {
    const now = await api.info();
    if (now.levelsStatus === "done") toast("Levels read from the game. Reopen the app to use them.", "ok");
    renderDesktopSettings(api);
  }, 5000);
}

async function linkGameFolder(api, folder) {
  if (!folder) return;
  const box = $("desktop-settings");
  box.querySelectorAll("button").forEach((b) => { b.disabled = true; });
  box.insertAdjacentHTML("beforeend", `<p class="small bold">Reading the game files…</p>`);
  const res = await api.link_game_folder(folder);
  if (!res.ok) { toast(`Couldn't read the game folder: ${res.error}`, "err"); return renderDesktopSettings(api); }
  toast(`Read ${fmtInt(res.units)} words from the game. Restarting…`, "ok");
  setTimeout(() => location.reload(), 1200);
}

async function initDesktop() {
  const api = await whenDesktopReady();
  document.documentElement.classList.add("desktop-app");
  const settings = $("dlg-settings").querySelector("h3");
  settings.insertAdjacentHTML("beforebegin", `<div id="desktop-settings"></div>`);
  $("desktop-settings").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-desk]");
    if (!b) return;
    const what = b.dataset.desk;
    if (what === "link") linkGameFolder(api, await api.pick_game_folder());
    else if (what === "relink") linkGameFolder(api, (await api.info()).gameFolder);
    else if (what === "save") syncUsedFromSave(api, false);
    else if (what === "unlink" && confirm("Unlink the game folder and go back to the data the app came with?")) {
      await api.unlink_game_folder();
      location.reload();
    }
  });
  $("btn-settings").addEventListener("click", () => renderDesktopSettings(api));
  await migrateDesktopData(api);
  await syncUsedFromSave(api, true);
}

if (typeof window !== "undefined") initDesktop();
