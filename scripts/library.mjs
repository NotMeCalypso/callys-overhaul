/* Backdrop library: images from folders, world scenes and scene compendiums in one searchable window. */
import { M, t, esc, get, theatre, picker } from "./common.mjs";
import { currentScene } from "./stage.mjs";
import { createPlace } from "./tab.mjs";
import { pasteFolder } from "./props.mjs";
import { setBackdrop } from "./backdrop.mjs";

const MEDIA = /\.(png|jpe?g|webp|avif|gif|svg|webm|mp4|m4v|ogv)(\?.*)?$/i;
const VIDEO = /\.(webm|mp4|m4v|ogv)(\?.*)?$/i;
const PAGE = 60;
const cache = new Map(); // source key -> promise of entries
const fileName = src => decodeURIComponent(src.split("?")[0].split("/").pop()).replace(/\.\w+$/, "");

function folders() {
  const list = [...get("libraryFolders")];
  const main = get("backdropFolder");
  if (main && !list.some(f => f.path === main)) list.unshift({ source: "data", path: main });
  const pasted = pasteFolder();
  if (!list.some(f => f.path === pasted)) list.push({ source: "data", path: pasted });
  return list;
}

/* One entry per level background, so multi-level scenes offer every picture. */
function sceneEntries(scene, origin) {
  const levels = [...(scene.levels?.contents ?? scene.levels ?? [])];
  const found = levels.filter(l => l.background?.src)
    .map(l => ({ src: l.background.src, name: levels.length > 1 ? `${scene.name} – ${l.name}` : scene.name }));
  if (!found.length && scene.background?.src) found.push({ src: scene.background.src, name: scene.name });
  return found.map((e, i) => ({ ...e, origin, thumb: i === 0 ? scene.thumb : null }));
}

async function packEntries(pack) {
  const index = await pack.getIndex({ fields: ["thumb", "background.src", "levels"] });
  const rows = [...index];
  // The index is quick but may not carry level backgrounds; load the scenes themselves if so
  const complete = rows.every(row => sceneEntries(row, "").length);
  const scenes = complete ? rows : await pack.getDocuments();
  return scenes.flatMap(scene => sceneEntries(scene, pack.title));
}

async function folderEntries({ source, path }) {
  const out = [];
  async function walk(dir, depth) {
    const result = await picker().browse(source, dir);
    for (const src of result.files) if (MEDIA.test(src)) out.push({ src, name: fileName(src), origin: path });
    if (depth < 3) for (const sub of result.dirs) await walk(sub, depth + 1);
  }
  await walk(path, 0);
  return out;
}

function sources() {
  return [
    ...folders().map(f => ({ key: `folder:${f.source}:${f.path}`, label: `📁 ${f.path}`, load: () => folderEntries(f) })),
    { key: "world", label: t("WorldScenes"), live: true, load: async () => game.scenes.contents.flatMap(s => sceneEntries(s, t("WorldScenes"))) },
    ...game.packs.filter(p => p.documentName === "Scene" && p.visible !== false)
      .map(p => ({ key: `pack:${p.collection}`, label: `📦 ${p.title}`, load: () => packEntries(p) }))
  ];
}

function entriesOf(source) {
  if (source.live) return source.load();
  if (!cache.has(source.key)) cache.set(source.key, source.load().catch(err => {
    console.warn(`${M} | library source ${source.key}`, err);
    cache.delete(source.key);
    return [];
  }));
  return cache.get(source.key);
}

export class BackdropLibrary extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = { id: "cally-library", classes: ["cally-library"], position: { width: 820, height: 680 }, window: { resizable: true, title: "CALLY.Library" } };

  chosen = "";
  query = "";
  limit = PAGE;
  entries = [];
  loading = false;
  run = 0;

  redraw() { this.#draw(); }

  async _renderHTML() {
    const list = sources();
    if (this.chosen && !list.some(s => s.key === this.chosen)) this.chosen = "";
    const root = document.createElement("div");
    root.className = "cally-lib";
    const tool = (act, icon, label) => `<button type="button" data-act="${act}" data-tooltip="${esc(t(label))}" aria-label="${esc(t(label))}"><i class="fa-solid ${icon}"></i></button>`;
    root.innerHTML = `<div class="bar"><input type="search" value="${esc(this.query)}" placeholder="${esc(t("Search"))}" aria-label="${esc(t("Search"))}">
      <select aria-label="${esc(t("Source"))}"><option value="">${esc(t("AllSources"))}</option>${list.map(s => `<option value="${esc(s.key)}" ${s.key === this.chosen ? "selected" : ""}>${esc(s.label)}</option>`).join("")}</select>
      ${tool("addFolder", "fa-folder-plus", "AddFolder")}${folders().some(f => `folder:${f.source}:${f.path}` === this.chosen && get("libraryFolders").some(x => x.path === f.path)) ? tool("removeFolder", "fa-folder-minus", "RemoveFolder") : ""}${tool("refresh", "fa-arrows-rotate", "Refresh")}</div>
      <p class="status" role="status"></p><div class="grid"></div>`;
    return root;
  }

  _replaceHTML(result, content) { content.replaceChildren(result); this.#load(); }

  async _onFirstRender(context, options) {
    await super._onFirstRender(context, options);
    this.element.addEventListener("input", ({ target }) => {
      if (target.type !== "search") return;
      this.query = target.value;
      this.limit = PAGE;
      this.#draw();
    });
    this.element.addEventListener("change", ({ target }) => {
      if (target.tagName !== "SELECT") return;
      this.chosen = target.value;
      this.limit = PAGE;
      this.render();
    });
    this.element.addEventListener("click", event => this.#click(event));
  }

  /* Results appear source by source, so a large compendium never blocks the rest. */
  async #load() {
    const run = ++this.run;
    this.entries = [];
    this.loading = true;
    this.#draw();
    const seen = new Set();
    for (const source of sources().filter(s => !this.chosen || s.key === this.chosen)) {
      const found = await entriesOf(source);
      if (run !== this.run) return;
      for (const entry of found) if (!seen.has(entry.src)) { seen.add(entry.src); this.entries.push(entry); }
      this.#draw();
    }
    this.loading = false;
    this.#draw();
  }

  #matches() {
    const words = this.query.toLowerCase().split(/\s+/).filter(Boolean);
    return this.entries.filter(e => { const text = `${e.name} ${e.origin} ${e.src}`.toLowerCase(); return words.every(w => text.includes(w)); });
  }

  #draw() {
    const grid = this.element.querySelector(".grid");
    if (!grid) return;
    const found = this.matches = this.#matches();
    const usable = !!theatre(currentScene()).enabled;
    this.element.querySelector(".status").textContent = this.loading ? t("Loading", { count: found.length })
      : found.length ? t("Results", { count: found.length }) : t("NoResults");
    grid.innerHTML = found.slice(0, this.limit).map((e, i) => {
      const preview = e.thumb || (VIDEO.test(e.src) ? "" : e.src);
      return `<figure data-i="${i}">
        <button type="button" data-act="use" ${usable ? "" : "disabled"} aria-label="${esc(`${t("SetBackdrop")}: ${e.name}`)}" data-tooltip="${esc(t(usable ? "SetBackdrop" : "NeedTheatre"))}">
          ${preview ? `<img src="${esc(preview)}" alt="" loading="lazy">` : `<video src="${esc(e.src)}#t=0.5" muted preload="metadata"></video>`}
          ${VIDEO.test(e.src) ? '<i class="fa-solid fa-film badge"></i>' : ""}</button>
        <figcaption><span><strong>${esc(e.name)}</strong><small>${esc(e.origin)}</small></span>
          <button type="button" data-act="new" aria-label="${esc(`${t("NewScene")}: ${e.name}`)}" data-tooltip="${esc(t("NewScene"))}"><i class="fa-solid fa-plus"></i></button></figcaption></figure>`;
    }).join("") + (found.length > this.limit ? `<button type="button" class="more" data-act="more">${esc(t("ShowMore"))}</button>` : "");
  }

  async #click(event) {
    const target = event.target.closest("[data-act]");
    if (!target) return;
    const act = target.dataset.act;
    if (act === "more") { this.limit += PAGE; return this.#draw(); }
    if (act === "refresh") { cache.clear(); return this.render(); }
    if (act === "addFolder") return this.#addFolder();
    if (act === "removeFolder") {
      await game.settings.set(M, "libraryFolders", get("libraryFolders").filter(f => `folder:${f.source}:${f.path}` !== this.chosen));
      this.chosen = "";
      return this.render();
    }
    const entry = this.matches[Number(target.closest("[data-i]").dataset.i)];
    if (act === "new") {
      const scene = await createPlace(entry.name, false, entry.src);
      return ui.notifications.info(t("Created", { name: scene.name }));
    }
    const scene = currentScene();
    if (!theatre(scene).enabled) return ui.notifications.warn(t("NeedTheatre"));
    await setBackdrop(scene, entry.src);
  }

  #addFolder() {
    new (picker())({ type: "folder", callback: async (path, chooser) => {
      const source = chooser?.activeSource ?? "data";
      const list = get("libraryFolders");
      if (!list.some(f => f.path === path && f.source === source)) await game.settings.set(M, "libraryFolders", [...list, { source, path }]);
      this.chosen = `folder:${source}:${path}`;
      this.render();
    } }).render(true);
  }
}

let library;
export function openLibrary() {
  library ??= new BackdropLibrary();
  library.render({ force: true });
}
/* The "set backdrop" buttons depend on which scene is showing. */
export function refreshLibrary() { if (library?.rendered) library.render(); }
export function redrawLibrary() { if (library?.rendered) library.redraw(); }
