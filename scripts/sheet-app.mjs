/* The sheet window: a page image with fields, typed notes and drawings laid over it. */
import { M, t, esc } from "./common.mjs";
import { templates, saveTemplate, sheetData } from "./sheets.mjs";

const TYPES = { text: [0.25, 0.035], number: [0.08, 0.035], check: [0.035, 0.025], circle: [0.1, 0.035], track: [0.25, 0.03], roll: [0.16, 0.04] };
const COLORS = ["#1d2a6b", "#b3202a", "#1f7a3d", "#111111"];
const route = src => /^(https?:|data:|blob:)/.test(src) ? src : foundry.utils.getRoute(src);
const slug = s => String(s).normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "");
const clamp = v => Math.round(Math.min(1, Math.max(0, v)) * 10000) / 10000;
const images = new Map();

/* PDF pages are drawn once, then shown as ordinary images. */
function pageImage({ src, page }) {
  if (!page) return route(src);
  const key = `${src}#${page}`;
  if (!images.has(key)) images.set(key, (async () => {
    const lib = new URL("../lib/pdfjs/", import.meta.url).href;
    const pdfjs = await import(`${lib}pdf.min.mjs`);
    pdfjs.GlobalWorkerOptions.workerSrc = `${lib}pdf.worker.min.mjs`;
    const doc = await pdfjs.getDocument({ url: route(src), standardFontDataUrl: `${lib}standard_fonts/`, isEvalSupported: false }).promise;
    const sheet = await doc.getPage(Math.min(page, doc.numPages));
    const viewport = sheet.getViewport({ scale: 1600 / sheet.getViewport({ scale: 1 }).width });
    const canvas = Object.assign(document.createElement("canvas"), { width: viewport.width, height: viewport.height });
    await sheet.render({ canvasContext: canvas.getContext("2d"), viewport }).promise;
    return canvas.toDataURL("image/webp", 0.92);
  })().catch(err => { images.delete(key); throw err; }));
  return images.get(key);
}

export class SheetApp extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = { classes: ["cally-sheet-app"], position: { width: 760, height: 860 }, window: { resizable: true, title: "CALLY.Sheets" } };

  constructor({ journal, templateId }, closed) {
    super({ id: `cally-sheet-${journal?.id ?? templateId}` });
    this.journal = journal;
    this.templateId = templateId;
    this.closed = closed;
    this.page = 0;
    this.mode = journal ? "fill" : "layout";
    this.fieldType = "text";
    this.color = COLORS[0];
  }

  get data() { return this.journal ? sheetData(this.journal) : null; }
  get template() {
    return templates().find(x => x.id === (this.data?.templateId ?? this.templateId)) ?? this.data?.snapshot;
  }
  get title() { return this.journal?.name ?? `${this.template?.name ?? ""} · ${t("PlaceFields")}`; }
  get editable() { return !this.journal || this.journal.testUserPermission(game.user, "OWNER"); }

  _onClose(options) { super._onClose(options); this.closed(); }

  /* ---------- drawing the window ---------- */

  async _renderHTML() {
    const template = this.template;
    const root = document.createElement("div");
    root.className = "cally-sheet-root";
    if (!template) { root.textContent = t("HandoutMissing"); return root; }
    this.page = Math.min(this.page, template.pages.length - 1);
    let src = "";
    try { src = await pageImage(template.pages[this.page]); }
    catch (err) { console.error(`${M} | sheet page`, err); ui.notifications.error(`${t("SheetLoadFailed")} ${err.message}`); }
    const data = this.data;
    const tool = (mode, icon, label) => `<button type="button" data-mode="${mode}" aria-pressed="${this.mode === mode}" data-tooltip="${esc(t(label))}" aria-label="${esc(t(label))}"><i class="fa-solid ${icon}"></i></button>`;
    const action = (name, icon, label) => `<button type="button" data-act="${name}" data-tooltip="${esc(t(label))}" aria-label="${esc(t(label))}"><i class="fa-solid ${icon}"></i></button>`;
    let tools = "";
    if (data && this.editable) {
      tools = tool("fill", "fa-hand-pointer", "ModeFill") + tool("type", "fa-i-cursor", "ModeType") + tool("draw", "fa-pen", "ModeDraw") + tool("highlight", "fa-highlighter", "ModeHighlight")
        + (this.mode === "draw" || this.mode === "highlight" ? COLORS.map(c => `<button type="button" class="swatch" data-color="${c}" aria-pressed="${this.color === c}" aria-label="${c}" style="background:${c}"></button>`).join("") + action("undo", "fa-rotate-left", "Undo") : "");
    } else if (!data) {
      tools = `<select data-fieldtype aria-label="${esc(t("FieldType"))}">${Object.keys(TYPES).map(k => `<option value="${k}" ${this.fieldType === k ? "selected" : ""}>${esc(t(`Field_${k}`))}</option>`).join("")}</select>`
        + action("addPage", "fa-file-circle-plus", "AddPage") + `<span class="hint">${esc(t("LayoutHint"))}</span>`;
    }
    const pages = template.pages.length > 1 ? `${action("prev", "fa-chevron-left", "PrevPage")}<span>${this.page + 1}/${template.pages.length}</span>${action("next", "fa-chevron-right", "NextPage")}` : "";
    const actor = data && game.actors.get(data.actorId);
    const link = !data ? "" : game.user.isGM
      ? `<select data-actorlink aria-label="${esc(t("LinkActor"))}"><option value="">${esc(t("LinkActor"))}</option>${game.actors.map(a => `<option value="${a.id}" ${a.id === data.actorId ? "selected" : ""}>${esc(a.name)}</option>`).join("")}</select>`
      : actor ? `<span class="who"><img src="${esc(actor.img)}" alt="">${esc(actor.name)}</span>` : "";

    const fields = Object.entries(template.fields).filter(([, f]) => f.page === this.page).map(([id, f]) => this.#field(id, f, data?.values?.[id])).join("");
    const notes = Object.entries(data?.notes ?? {}).filter(([, n]) => n.page === this.page).map(([id, n]) =>
      `<input type="text" class="note" data-note="${id}" data-key="n${id}" value="${esc(n.text)}" style="left:${n.x * 100}%;top:${n.y * 100}%" size="${Math.max(2, n.text.length + 1)}" ${this.editable ? "" : "disabled"}>`).join("");
    const lines = Object.values(data?.strokes ?? {}).filter(s => s.page === this.page).map(s =>
      `<polyline points="${s.points}" stroke="${s.color}" class="${s.kind}"/>`).join("");
    root.innerHTML = `<div class="bar">${tools}<span class="grow"></span>${pages}${link}</div>
      <div class="scroll"><div class="page mode-${this.mode}"><img src="${src}" alt="${esc(template.name)}" draggable="false">
        ${fields}${notes}<svg viewBox="0 0 1 1" preserveAspectRatio="none">${lines}</svg></div></div>`;
    return root;
  }

  #field(id, f, value) {
    const off = this.editable && this.journal ? "" : "disabled";
    const label = esc(f.label || t(`Field_${f.type}`));
    const key = `data-field="${id}" data-key="f${id}" aria-label="${label}"`;
    let inner;
    if (f.type === "text" || f.type === "number") inner = `<input type="${f.type}" ${key} value="${esc(value ?? "")}" ${off}>`;
    else if (f.type === "check" || f.type === "circle") inner = `<button type="button" ${key} aria-pressed="${!!value}" ${off}>${f.type === "check" && value ? "✔" : ""}</button>`;
    else if (f.type === "track") inner = Array.from({ length: f.count || 6 }, (_, i) =>
      `<button type="button" data-field="${id}" data-box="${i + 1}" data-key="f${id}-${i}" aria-label="${label} ${i + 1}" aria-pressed="${i < (value ?? 0)}" ${off}></button>`).join("");
    else inner = `<button type="button" ${key} ${off}><i class="fa-solid fa-dice"></i> ${label}</button>`;
    const remove = this.journal ? "" : `<button type="button" class="remove" data-remove="${id}" aria-label="${esc(t("Delete"))}">×</button>`;
    return `<div class="field ${f.type}" data-id="${id}" data-tooltip="${this.journal ? "" : label}" style="left:${f.x * 100}%;top:${f.y * 100}%;width:${f.w * 100}%;height:${f.h * 100}%">${inner}${remove}</div>`;
  }

  _replaceHTML(result, content) {
    // Never swap the page out from under a press: the click would be lost
    if (this.pressing && content.childElementCount) { this.stale = true; return; }
    const active = content.contains(document.activeElement) ? document.activeElement : null;
    const key = this.focusKey ?? active?.dataset.key;
    const typed = !this.focusKey && active?.tagName === "INPUT" ? active.value : null;
    this.focusKey = null;
    const scroll = content.querySelector(".scroll")?.scrollTop ?? 0;
    content.replaceChildren(result);
    const area = result.querySelector(".scroll");
    if (area) area.scrollTop = scroll;
    const field = key && result.querySelector(`[data-key="${key}"]`);
    if (field) { if (typed !== null) field.value = typed; field.focus({ preventScroll: true }); }
  }

  /* ---------- input ---------- */

  async _onFirstRender(context, options) {
    await super._onFirstRender(context, options);
    const release = () => setTimeout(() => {
      this.pressing = false;
      if (this.stale) { this.stale = false; this.render(); }
    }, 0);
    this.element.addEventListener("pointerdown", () => {
      this.pressing = true;
      window.addEventListener("pointerup", release, { once: true });
      window.addEventListener("pointercancel", release, { once: true });
    }, true);
    this.element.addEventListener("click", event => this.#click(event));
    this.element.addEventListener("change", event => this.#change(event));
    this.element.addEventListener("focusout", event => this.#blurNote(event));
    this.element.addEventListener("pointerdown", event => this.#press(event));
    this.element.addEventListener("dblclick", event => this.#editField(event.target.closest(".field")?.dataset.id));
  }

  #set(path, value) { return this.saving = this.journal.update({ [`flags.${M}.sheet.${path}`]: value }); }
  async #saveFields(fields) { await saveTemplate({ ...this.template, fields }); this.render(); }

  async #click(event) {
    const target = event.target.closest("button");
    if (!target) return;
    const { mode, color, act, remove, field, box } = target.dataset;
    if (mode) { this.mode = mode; return this.render(); }
    if (color) { this.color = color; return this.render(); }
    if (remove) { const fields = { ...this.template.fields }; delete fields[remove]; return this.#saveFields(fields); }
    if (act === "prev" || act === "next") { this.page = Math.max(0, Math.min(this.template.pages.length - 1, this.page + (act === "next" ? 1 : -1))); return this.render(); }
    if (act === "addPage") return this.#addPage();
    if (act === "undo") {
      const mine = Object.entries(this.data.strokes ?? {}).filter(([, s]) => s.page === this.page).sort((a, b) => b[1].time - a[1].time)[0];
      if (mine) await this.journal.unsetFlag(M, `sheet.strokes.${mine[0]}`);
      return;
    }
    if (!field || !this.journal || this.mode !== "fill") return;
    await this.saving; // a number typed just before rolling must be saved first
    const def = this.template.fields[field];
    const value = this.data.values?.[field];
    if (def.type === "check" || def.type === "circle") return this.#set(`values.${field}`, !value);
    if (def.type === "track") return this.#set(`values.${field}`, Number(box) === value ? Number(box) - 1 : Number(box));
    if (def.type === "roll") return this.#roll(def);
  }

  async #roll(def) {
    const values = {};
    for (const [id, f] of Object.entries(this.template.fields)) if (f.label) values[slug(f.label)] = Number(this.data.values?.[id]) || 0;
    if (!def.formula || !Roll.validate(def.formula)) return ui.notifications.warn(t("BadFormula"));
    const actor = game.actors.get(this.data.actorId);
    await new Roll(def.formula, values).toMessage({ speaker: actor ? ChatMessage.getSpeaker({ actor }) : ChatMessage.getSpeaker(),
      flavor: esc(def.label || this.journal.name), flags: { [M]: { labelled: true } } });
  }

  async #change({ target }) {
    if (target.dataset.fieldtype !== undefined) { this.fieldType = target.value; return; }
    if (target.dataset.actorlink !== undefined) {
      const actor = game.actors.get(target.value);
      if (actor && this.data.user) await actor.update({ [`ownership.${this.data.user}`]: 3 });
      return this.#set("actorId", target.value);
    }
    if (target.dataset.field) return this.#set(`values.${target.dataset.field}`, target.value);
    if (target.dataset.note && target.value.trim()) return this.#set(`notes.${target.dataset.note}.text`, target.value);
  }

  async #blurNote({ target }) {
    const id = target.dataset?.note;
    if (id && !target.value.trim() && this.data.notes?.[id] && target.isConnected) await this.journal.unsetFlag(M, `sheet.notes.${id}`);
  }

  #press(event) {
    const page = event.target.closest(".page");
    if (!page || event.button !== 0 || event.target.closest(".remove")) return;
    const box = page.getBoundingClientRect();
    const at = e => [clamp((e.clientX - box.left) / box.width), clamp((e.clientY - box.top) / box.height)];
    if (this.mode === "layout") return this.#layoutDrag(event, page, at);
    if (!this.journal || !this.editable) return;
    if (this.mode === "type" && !event.target.closest(".note")) {
      event.preventDefault();
      const id = foundry.utils.randomID(), [x, y] = at(event);
      this.focusKey = `n${id}`;
      return this.#set(`notes.${id}`, { page: this.page, x, y: clamp(y - 0.012), text: "" });
    }
    if (this.mode !== "draw" && this.mode !== "highlight") return;
    event.preventDefault();
    const points = [at(event)];
    const line = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
    line.setAttribute("class", this.mode);
    line.setAttribute("stroke", this.color);
    page.querySelector("svg").append(line);
    const move = e => { points.push(at(e)); line.setAttribute("points", points.join(" ")); };
    const up = async () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      if (points.length < 2) return line.remove();
      await this.#set(`strokes.${foundry.utils.randomID()}`, { page: this.page, points: points.join(" "), color: this.color, kind: this.mode, time: Date.now() });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  /* Drag on empty paper to place a field; drag a field to move it. */
  #layoutDrag(event, page, at) {
    event.preventDefault();
    const element = event.target.closest(".field");
    const [x0, y0] = at(event);
    const ghost = element ?? Object.assign(document.createElement("div"), { className: "field ghost" });
    if (!element) page.append(ghost);
    const field = element && this.template.fields[element.dataset.id];
    let rect = field ? { x: field.x, y: field.y, w: field.w, h: field.h } : { x: x0, y: y0, w: 0, h: 0 };
    let moved = false;
    const move = e => {
      const [x, y] = at(e);
      moved ||= Math.hypot(x - x0, y - y0) > 0.005;
      rect = field ? { ...rect, x: clamp(field.x + x - x0), y: clamp(field.y + y - y0) }
        : { x: Math.min(x, x0), y: Math.min(y, y0), w: Math.abs(x - x0), h: Math.abs(y - y0) };
      Object.assign(ghost.style, { left: `${rect.x * 100}%`, top: `${rect.y * 100}%`, width: `${rect.w * 100}%`, height: `${rect.h * 100}%` });
    };
    const up = async () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      const fields = { ...this.template.fields };
      if (field) {
        if (moved) await this.#saveFields({ ...fields, [element.dataset.id]: { ...field, ...rect } });
        return;
      }
      ghost.remove();
      const [w, h] = TYPES[this.fieldType];
      const size = moved && rect.w > 0.01 && rect.h > 0.01 ? rect : { x: x0, y: y0, w, h };
      const id = foundry.utils.randomID();
      await this.#saveFields({ ...fields, [id]: { ...size, type: this.fieldType, page: this.page, label: "", formula: "2d6", count: 6 } });
      if (this.fieldType === "roll") await this.#editField(id);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  async #editField(id) {
    const field = !this.journal && id && this.template.fields[id];
    if (!field) return;
    const input = (name, label, value, type = "text") => `<label>${esc(t(label))}<input type="${type}" name="${name}" value="${esc(value)}"></label>`;
    const data = await foundry.applications.api.DialogV2.prompt({ window: { title: t(`Field_${field.type}`) }, position: { width: 360 },
      content: `<div class="cally-form">${input("label", "FieldLabel", field.label)}${field.type === "roll" ? input("formula", "Formula", field.formula) + `<p class="hint">${esc(t("RollRef"))}</p>` : ""}${field.type === "track" ? input("count", "Boxes", field.count, "number") : ""}</div>`,
      ok: { callback: (e, b) => Object.fromEntries(new FormData(b.form)) }, rejectClose: false });
    if (!data) return;
    const count = Math.min(30, Math.max(1, Number(data.count) || field.count));
    await this.#saveFields({ ...this.template.fields, [id]: { ...field, ...data, count } });
  }

  #addPage() {
    new (foundry.applications.apps.FilePicker.implementation)({ type: "any", callback: async src => {
      let page = null;
      if (/\.pdf$/i.test(src)) page = await foundry.applications.api.DialogV2.prompt({ window: { title: t("AddPage") },
        content: `<input type="number" name="page" value="1" min="1" aria-label="${esc(t("PdfPages"))}">`,
        ok: { callback: (e, b) => Number(b.form.elements.page.value) || 1 }, rejectClose: false });
      else if (!/\.(png|jpe?g|webp|avif|gif|svg)$/i.test(src)) return ui.notifications.warn(t("SheetFileType"));
      if (page === undefined) return;
      await saveTemplate({ ...this.template, pages: [...this.template.pages, { src, page }] });
      this.page = this.template.pages.length - 1;
      this.render();
    } }).render(true);
  }
}
