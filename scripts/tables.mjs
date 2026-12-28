/* RollTable importer with a preview you can correct. */
import { M, t, esc } from "./common.mjs";
import { loadPdf, pageText } from "./pdf.mjs";
import { splitCsv, fromCells, fromText, fromPreview, toLines, formulaFor, readXlsx } from "./parse.mjs";

export class TableImporter extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = { id: "cally-tables", classes: ["cally-window"], position: { width: 560, height: 640 }, window: { resizable: true, title: "CALLY.ImportTable" } };
  draft = { name: "", formula: "", rows: "", page: 1 };

  async _renderHTML() {
    const d = this.draft;
    const root = document.createElement("div");
    root.className = "cally-form cally-fill";
    root.innerHTML = `<label>${esc(t("TableFile"))}<input type="file" accept=".md,.txt,.csv,.tsv,.xlsx,.pdf"></label>
      <label>${esc(t("PdfPage"))}<input type="number" name="page" min="1" value="${d.page}"></label>
      <label>${esc(t("Name"))}<input type="text" name="name" value="${esc(d.name)}"></label>
      <label>${esc(t("Formula"))}<input type="text" name="formula" value="${esc(d.formula)}"></label>
      <label class="grow">${esc(t("Preview"))}<textarea name="rows" placeholder="1-2 | …">${esc(d.rows)}</textarea></label>
      <button type="button" data-act="create">${esc(t("CreateTable"))}</button>`;
    return root;
  }

  _replaceHTML(result, content) { content.replaceChildren(result); }

  async _onFirstRender(context, options) {
    await super._onFirstRender(context, options);
    this.element.addEventListener("input", ({ target }) => { if (target.name) this.draft[target.name] = target.value; });
    this.element.addEventListener("change", ({ target }) => {
      if (target.type === "file") this.file = target.files[0];
      if (this.file && (target.type === "file" || target.name === "page")) this.#read();
    });
    this.element.addEventListener("paste", event => {
      // Text pasted into an empty preview is parsed straight away
      if (event.target.name !== "rows" || event.target.value.trim()) return;
      event.preventDefault();
      this.load(event.clipboardData.getData("text/plain"));
    });
    this.element.addEventListener("click", ({ target }) => { if (target.closest('[data-act="create"]')) this.#create(); });
  }

  /* Fill the preview from parsed rows or raw text. */
  load(source, name) {
    const rows = typeof source === "string" ? fromText(source) : source;
    this.draft = { ...this.draft, name: name ?? this.draft.name, rows: toLines(rows), formula: formulaFor(fromPreview(toLines(rows))) };
    this.render({ force: true });
  }

  async #read() {
    const file = this.file, extension = file.name.split(".").pop().toLowerCase();
    try {
      let rows;
      if (extension === "xlsx") rows = fromCells(await readXlsx(await file.arrayBuffer()));
      else if (extension === "csv" || extension === "tsv") {
        const text = await file.text(), first = text.split("\n")[0];
        rows = fromCells(splitCsv(text, extension === "tsv" ? "\t" : first.includes(";") && !first.includes(",") ? ";" : ","));
      } else if (extension === "pdf") {
        const { doc } = await loadPdf(new Uint8Array(await file.arrayBuffer()));
        const text = await pageText(doc, Math.min(doc.numPages, Math.max(1, Number(this.draft.page) || 1)));
        if (!text.trim()) return ui.notifications.warn(t("NoPdfText"));
        rows = fromText(text);
      } else rows = fromText(await file.text());
      this.load(rows, file.name.replace(/\.\w+$/, ""));
    } catch (err) {
      console.error(`${M} | table import`, err);
      ui.notifications.error(`${t("ImportFailed")} ${err.message}`);
    }
  }

  async #create() {
    const rows = fromPreview(this.draft.rows);
    if (!rows.length) return ui.notifications.warn(t("NoRows"));
    const formula = this.draft.formula.trim() || formulaFor(rows);
    if (!Roll.validate(formula)) return ui.notifications.warn(t("BadFormula"));
    const table = await RollTable.create({ name: this.draft.name.trim() || t("ImportTable"), formula,
      results: rows.map(r => ({ type: "text", name: r.text.slice(0, 80), description: esc(r.text), range: r.range, weight: r.range[1] - r.range[0] + 1 })) });
    ui.notifications.info(t("Created", { name: table.name }));
    this.close();
  }
}

export function openImporter(text) {
  const app = new TableImporter();
  if (text) app.load(text); else app.render({ force: true });
}
