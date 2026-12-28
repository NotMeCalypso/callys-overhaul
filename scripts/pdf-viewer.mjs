/* PDF reader: select text, or take the whole page, and turn it into something for the table. */
import { M, t, esc, picker, theatre } from "./common.mjs";
import { loadPdf, renderPage, pageText } from "./pdf.mjs";
import { currentScene } from "./stage.mjs";
import { createNpc, createPlace } from "./tab.mjs";
import { addSecret } from "./story.mjs";
import { addHandout } from "./handouts.mjs";
import { upload } from "./props.mjs";
import { setBackdrop } from "./backdrop.mjs";
import { openImporter } from "./tables.mjs";

export class PdfViewer extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = { id: "cally-pdf", classes: ["cally-window"], position: { width: 780, height: 860 }, window: { resizable: true, title: "CALLY.PdfReader" } };
  src = ""; page = 1; doc = null; selected = ""; run = 0;

  async _renderHTML() {
    const root = document.createElement("div");
    root.className = "cally-fill";
    const tool = (act, icon, label, text = false) => `<button type="button" data-act="${act}" data-tooltip="${esc(t(label))}" aria-label="${esc(t(label))}"><i class="fa-solid ${icon}"></i>${text ? ` ${esc(t(label))}` : ""}</button>`;
    root.innerHTML = `<div class="bar">${tool("open", "fa-folder-open", "OpenPdf", true)}${this.doc ? `${tool("prev", "fa-chevron-left", "PrevPage")}<input type="number" min="1" max="${this.doc.numPages}" value="${this.page}" aria-label="${esc(t("PdfPage"))}"><span>/ ${this.doc.numPages}</span>${tool("next", "fa-chevron-right", "NextPage")}` : ""}</div>
      ${this.doc ? `<div class="bar">${[["npc", "fa-user", "ToActorNpc"], ["place", "fa-map-location-dot", "MakePlace"], ["clue", "fa-magnifying-glass", "Clue"], ["secret", "fa-user-secret", "Secret"],
        ["handout", "fa-scroll", "Handout"], ["backdrop", "fa-image", "ToBackdrop"], ["table", "fa-table-list", "ImportTable"]].map(([a, i, l]) => tool(a, i, l, true)).join("")}</div>
      <p class="hint">${esc(t("PdfHint"))}</p><div class="scroll"><div class="pdfpage"></div></div>` : `<p class="hint">${esc(t("PdfStart"))}</p>`}`;
    return root;
  }

  _replaceHTML(result, content) { content.replaceChildren(result); if (this.doc) this.#draw(); }

  async _onFirstRender(context, options) {
    await super._onFirstRender(context, options);
    // Keep the selection when a button takes focus
    this.element.addEventListener("pointerdown", event => { if (event.target.closest("button")) event.preventDefault(); });
    this.element.addEventListener("click", event => this.#click(event));
    this.element.addEventListener("change", ({ target }) => { if (target.type === "number") this.#go(Number(target.value)); });
  }

  #go(page) { this.page = Math.min(this.doc.numPages, Math.max(1, Math.round(page) || 1)); this.render(); }

  async #draw() {
    const run = ++this.run;
    const holder = this.element.querySelector(".pdfpage");
    const width = Math.max(600, holder.parentElement.clientWidth - 16);
    const { canvas, page, viewport } = await renderPage(this.doc, this.page, width);
    if (run !== this.run) return;
    const layer = Object.assign(document.createElement("div"), { className: "textLayer" });
    holder.style.cssText = `width:${viewport.width}px;height:${viewport.height}px;--scale-factor:${viewport.scale}`;
    holder.replaceChildren(canvas, layer);
    await new this.pdfjs.TextLayer({ textContentSource: page.streamTextContent(), container: layer, viewport }).render();
  }

  #selection() {
    const selection = window.getSelection();
    return selection?.anchorNode && this.element.contains(selection.anchorNode) ? selection.toString().trim() : "";
  }

  async #pageImage() {
    const { canvas } = await renderPage(this.doc, this.page);
    return upload(await new Promise(resolve => canvas.toBlob(resolve, "image/webp", 0.92)), "webp");
  }

  async #click(event) {
    const act = event.target.closest("[data-act]")?.dataset.act;
    if (!act) return;
    if (act === "prev" || act === "next") return this.#go(this.page + (act === "next" ? 1 : -1));
    if (act === "open") return new (picker())({ type: "any", callback: async src => {
      try {
        const { pdfjs, doc } = await loadPdf(src);
        Object.assign(this, { pdfjs, doc, src, page: 1 });
        this.render();
      } catch (err) { ui.notifications.error(`${t("SheetLoadFailed")} ${err.message}`); }
    } }).render(true);

    const text = this.#selection();
    const scene = currentScene();
    const needsTheatre = () => theatre(scene).enabled ? false : (ui.notifications.warn(t("NeedTheatre")), true);
    const [first = "", ...rest] = text.split("\n");
    const name = first.trim().slice(0, 60);
    const fileName = `${decodeURIComponent(this.src.split("/").pop()).replace(/\.\w+$/, "")} p${this.page}`;
    try {
      if (act === "table") return openImporter(text || await pageText(this.doc, this.page));
      if (act === "backdrop") { if (!needsTheatre()) await setBackdrop(scene, await this.#pageImage()); return; }
      if (act === "handout") {
        if (needsTheatre()) return;
        if (!text) await addHandout(scene, { src: await this.#pageImage(), name: fileName });
        else {
          const journal = await JournalEntry.create({ name: name || fileName, pages: [{ name: name || fileName, type: "text", text: { content: `<p>${esc(text).replaceAll("\n", "<br>")}</p>` } }] });
          await addHandout(scene, { uuid: journal.uuid, name: journal.name });
        }
      } else {
        if (!text) return ui.notifications.warn(t("SelectFirst"));
        if (act === "npc") { if (!await createNpc(name, rest.join(" ").trim())) return; }
        else if (act === "place") await createPlace(name);
        else { if (needsTheatre()) return; await addSecret(scene, act, text.replace(/\s+/g, " ")); }
      }
      ui.notifications.info(t("Added"));
    } catch (err) {
      console.error(`${M} | pdf reader`, err);
      ui.notifications.error(err.message);
    }
  }
}

let viewer;
export function openPdf() { (viewer ??= new PdfViewer()).render({ force: true }); }
