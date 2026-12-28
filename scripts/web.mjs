/* How theatre scenes connect: flowchart, map and card deck. */
import { M, t, esc, get, theatre, picker } from "./common.mjs";

const scenes = () => game.scenes.contents.filter(s => theatre(s).enabled);
const web = () => ({ links: [], pos: {}, pins: {}, map: "", ...get("web") });
const save = changes => game.settings.set(M, "web", { ...web(), ...changes });
const picture = s => s.thumb || theatre(s).backdrop || "";

export class SceneWeb extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = { id: "cally-web", classes: ["cally-window"], position: { width: 900, height: 660 }, window: { resizable: true, title: "CALLY.SceneWeb" } };
  view = "flow"; linking = false; from = null; chosen = null; query = "";

  async _renderHTML() {
    const list = scenes(), data = web();
    const root = document.createElement("div");
    root.className = "cally-fill";
    const mode = (v, icon, label) => `<button type="button" data-view="${v}" aria-pressed="${this.view === v}"><i class="fa-solid ${icon}"></i> ${esc(t(label))}</button>`;
    const act = (a, icon, label, pressed) => `<button type="button" data-act="${a}" ${pressed === undefined ? "" : `aria-pressed="${pressed}"`}><i class="fa-solid ${icon}"></i> ${esc(t(label))}</button>`;
    const active = game.scenes.active?.id;
    const near = new Set(data.links.filter(([a]) => a === active).map(([, b]) => b));
    const classes = s => [s.id === active && "active", near.has(s.id) && "next", s.id === this.chosen && "chosen", s.id === this.from && "from"].filter(Boolean).join(" ");
    const chosen = list.find(s => s.id === this.chosen);
    let body;
    if (this.view === "deck") {
      const shown = list.filter(s => `${s.name} ${(theatre(s).tags ?? []).join(" ")}`.toLowerCase().includes(this.query.toLowerCase()));
      body = `<div class="deck">${shown.map(s => `<button type="button" class="card ${classes(s)}" data-node="${s.id}">${picture(s) ? `<img src="${esc(picture(s))}" alt="">` : ""}<strong>${esc(s.name)}</strong><small>${esc((theatre(s).tags ?? []).join(", "))}</small></button>`).join("")}</div>`;
    } else {
      const map = this.view === "map";
      const places = map ? data.pins : data.pos;
      const spot = (s, i) => places[s.id] ?? (map ? null : { x: 4 + (i % 5) * 19, y: 6 + Math.floor(i / 5) * 18 });
      const placed = list.map((s, i) => ({ s, at: spot(s, i) })).filter(p => p.at);
      const at = new Map(placed.map(p => [p.s.id, p.at]));
      const lines = data.links.filter(([a, b]) => at.has(a) && at.has(b)).map(([a, b]) => {
        const p = at.get(a), q = at.get(b);
        return `<line x1="${p.x + 6}%" y1="${p.y + 4}%" x2="${q.x + 6}%" y2="${q.y + 4}%"/><circle cx="${p.x + 6 + (q.x - p.x) * .55}%" cy="${p.y + 4 + (q.y - p.y) * .55}%" r="5"/>`;
      }).join("");
      const tray = map ? list.filter(s => !data.pins[s.id]) : [];
      body = `${tray.length ? `<div class="tray">${tray.map(s => `<span class="node" data-node="${s.id}">${esc(s.name)}</span>`).join("")}</div>` : ""}
        <div class="scroll"><div class="board ${map && data.map ? "mapped" : ""}">${map && data.map ? `<img class="map" src="${esc(data.map)}" alt="">` : ""}<svg>${lines}</svg>
        ${placed.map(({ s, at }) => `<button type="button" class="node ${classes(s)}" data-node="${s.id}" style="left:${at.x}%;top:${at.y}%">${esc(s.name)}</button>`).join("")}</div></div>`;
    }
    root.innerHTML = `<div class="bar">${mode("flow", "fa-diagram-project", "Flowchart")}${mode("map", "fa-map", "Map")}${mode("deck", "fa-layer-group", "Deck")}<span class="grow"></span>
      ${this.view === "deck" ? `<input type="search" value="${esc(this.query)}" placeholder="${esc(t("Search"))}" aria-label="${esc(t("Search"))}">${act("draw", "fa-shuffle", "DrawCard")}`
        : act("link", "fa-link", "Link", this.linking) + (this.view === "map" ? act("map", "fa-image", "MapImage") : "")}</div>
      <p class="hint">${esc(!list.length ? t("NoScenes") : this.linking ? t("LinkHint") : t("WebHint"))}</p>${body}
      ${chosen ? `<div class="bar"><strong>${esc(chosen.name)}</strong><span class="grow"></span>${act("view", "fa-eye", "ViewScene")}${act("activate", "fa-play", "Activate")}${this.view === "map" && data.pins[chosen.id] ? act("unpin", "fa-xmark", "Remove") : ""}</div>` : ""}`;
    return root;
  }

  _replaceHTML(result, content) {
    const typing = content.querySelector('input[type="search"]') === document.activeElement;
    content.replaceChildren(result);
    if (typing) { const box = result.querySelector('input[type="search"]'); box.focus(); box.setSelectionRange(box.value.length, box.value.length); }
  }

  async _onFirstRender(context, options) {
    await super._onFirstRender(context, options);
    this.element.addEventListener("input", ({ target }) => { if (target.type === "search") { this.query = target.value; this.render(); } });
    this.element.addEventListener("click", event => this.#click(event));
    this.element.addEventListener("pointerdown", event => this.#drag(event));
  }

  async #click(event) {
    const node = event.target.closest("[data-node]");
    if (node) {
      if (this.moved) return void (this.moved = false);
      return this.#pick(node.dataset.node);
    }
    const target = event.target.closest("button");
    if (!target) return;
    const { view, act } = target.dataset;
    if (view) { this.view = view; this.linking = false; this.from = null; }
    const scene = game.scenes.get(this.chosen);
    if (act === "link") { this.linking = !this.linking; this.from = null; }
    if (act === "view") return scene.view();
    if (act === "activate") await scene.activate();
    if (act === "unpin") { const pins = { ...web().pins }; delete pins[this.chosen]; await save({ pins }); }
    if (act === "draw") { const all = scenes().filter(s => !s.active); this.chosen = all[Math.floor(Math.random() * all.length)]?.id ?? null; this.query = ""; }
    if (act === "map") return new (picker())({ type: "image", callback: async src => { await save({ map: src }); this.render(); } }).render(true);
    this.render();
  }

  /* In link mode the second click joins the two scenes, or separates them. */
  async #pick(id) {
    if (this.linking) {
      if (!this.from) this.from = id;
      else if (this.from !== id) {
        const links = web().links, rest = links.filter(([a, b]) => !(a === this.from && b === id) && !(a === id && b === this.from));
        await save({ links: rest.length < links.length ? rest : [...links, [this.from, id]] });
        this.from = null;
      }
    } else this.chosen = id;
    this.render();
  }

  #drag(event) {
    const node = event.target.closest(".node");
    const board = this.element.querySelector(".board");
    this.moved = false;
    if (!node || !board || this.linking || event.button !== 0) return;
    event.preventDefault();
    let at;
    const move = e => {
      if (!this.moved && Math.hypot(e.clientX - event.clientX, e.clientY - event.clientY) < 5) return;
      this.moved = true;
      const box = board.getBoundingClientRect();
      const clamp = v => Math.round(Math.min(90, Math.max(0, v)) * 10) / 10;
      at = { x: clamp((e.clientX - box.left) / box.width * 100 - 6), y: clamp((e.clientY - box.top) / box.height * 100 - 4) };
      if (node.parentElement !== board) board.append(node);
      Object.assign(node.style, { position: "absolute", left: `${at.x}%`, top: `${at.y}%` });
    };
    const up = async () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      if (!at) return;
      const key = this.view === "map" ? "pins" : "pos";
      await save({ [key]: { ...web()[key], [node.dataset.node]: at } });
      this.render();
      setTimeout(() => this.moved = false, 0);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }
}

let app;
export function openWeb() { (app ??= new SceneWeb()).render({ force: true }); }
export function refreshWeb() { if (app?.rendered) app.render(); }
export function registerWeb() {
  game.settings.register(M, "web", { scope: "world", config: false, type: Object, default: {} });
  for (const hook of ["createScene", "updateScene", "deleteScene"]) Hooks.on(hook, refreshWeb);
}
