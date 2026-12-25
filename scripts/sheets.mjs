/* Freeform sheets: templates made from images or PDFs, and the copies players fill in. */
import { M, t, esc, get, picker } from "./common.mjs";
import { SheetApp } from "./sheet-app.mjs";

const { DialogV2 } = foundry.applications.api;
export const templates = () => get("sheetTemplates") ?? [];
export const saveTemplate = template => game.settings.set(M, "sheetTemplates",
  templates().some(x => x.id === template.id) ? templates().map(x => x.id === template.id ? template : x) : [...templates(), template]);
export const sheetData = journal => journal?.getFlag(M, "sheet");
export const sheetJournals = () => (game.journal?.filter?.(j => !!sheetData(j)) ?? []);
export const mySheets = () => sheetJournals().filter(j => j.testUserPermission(game.user, "OWNER"));
/* Actors linked to a sheet stand on the stage with the party. */
export const linkedActors = () => sheetJournals().map(j => game.actors.get(sheetData(j).actorId)).filter(Boolean);

const open = new Map();
export function openSheet(target) {
  const key = target.journal?.id ?? target.templateId;
  let app = open.get(key);
  if (!app) open.set(key, app = new SheetApp(target, () => open.delete(key)));
  app.render({ force: true });
}
export function refreshSheets() { for (const app of open.values()) if (app.rendered) app.render(); }

export async function chooseSheet() {
  const mine = mySheets();
  if (!mine.length) return ui.notifications.info(t("NoSheets"));
  if (mine.length === 1) return openSheet({ journal: mine[0] });
  const id = await DialogV2.wait({ window: { title: t("Sheets") }, position: { width: 360 }, content: "",
    buttons: mine.map(j => ({ action: j.id, label: esc(j.name) })), rejectClose: false });
  if (id) openSheet({ journal: game.journal.get(id) });
}

function newTemplate() {
  new (picker())({ type: "any", callback: async src => {
    const isPdf = /\.pdf$/i.test(src);
    if (!isPdf && !/\.(png|jpe?g|webp|avif|gif|svg)$/i.test(src)) return ui.notifications.warn(t("SheetFileType"));
    const file = decodeURIComponent(src.split("/").pop()).replace(/\.\w+$/, "");
    const data = await DialogV2.prompt({ window: { title: t("NewSheet") }, position: { width: 360 },
      content: `<div class="cally-form"><label>${esc(t("Name"))}<input type="text" name="name" value="${esc(file)}"></label>
        ${isPdf ? `<label>${esc(t("PdfPages"))}<input type="text" name="pages" value="1" placeholder="1, 2"></label>` : ""}</div>`,
      ok: { callback: (e, b) => Object.fromEntries(new FormData(b.form)) }, rejectClose: false });
    if (!data) return;
    const numbers = isPdf ? String(data.pages).split(",").map(n => parseInt(n, 10)).filter(n => n > 0) : [null];
    const template = { id: foundry.utils.randomID(), name: data.name.trim() || file, pages: (numbers.length ? numbers : [1]).map(page => ({ src, page })), fields: {} };
    await saveTemplate(template);
    openSheet({ templateId: template.id });
  } }).render(true);
}

async function handOut(templateId) {
  const template = templates().find(x => x.id === templateId);
  const players = game.users.filter(u => !u.isGM);
  if (!players.length) return ui.notifications.warn(t("NoPlayers"));
  const chosen = await DialogV2.prompt({ window: { title: t("HandOut") }, position: { width: 360 },
    content: `<div class="cally-form">${players.map(u => `<label class="cally-check"><input type="checkbox" name="user" value="${u.id}" ${u.active ? "checked" : ""}> ${esc(u.name)}</label>`).join("")}</div>`,
    ok: { callback: (e, b) => new FormData(b.form).getAll("user") }, rejectClose: false });
  if (!chosen?.length) return;
  const folder = game.folders.find(f => f.type === "JournalEntry" && f.getFlag(M, "sheets"))
    ?? await Folder.create({ name: t("Sheets"), type: "JournalEntry", flags: { [M]: { sheets: true } } });
  await JournalEntry.create(chosen.map(id => {
    const user = game.users.get(id);
    return { name: `${template.name} – ${user.character?.name ?? user.name}`, folder: folder.id, ownership: { default: 0, [id]: 3 },
      flags: { [M]: { sheet: { templateId, snapshot: template, user: id, actorId: user.character?.id ?? "", values: {}, notes: {}, strokes: {} } } } };
  }));
  ui.notifications.info(t("HandedOut", { count: chosen.length }));
}

const button = (action, id, icon, label) => `<button type="button" data-do="${action}" data-id="${esc(id)}" aria-label="${esc(t(label))}" data-tooltip="${esc(t(label))}"><i class="fa-solid ${icon}"></i></button>`;

export function sheetsHtml() {
  const made = templates().map(x => `<li><span>${esc(x.name)}</span>${button("sheetEdit", x.id, "fa-pen-ruler", "PlaceFields")}${button("sheetHand", x.id, "fa-share", "HandOut")}${button("sheetRemove", x.id, "fa-trash", "Delete")}</li>`).join("");
  const copies = sheetJournals().map(j => `<li><span>${esc(j.name)}</span>${button("sheetOpen", j.id, "fa-up-right-from-square", "View")}${button("sheetDrop", j.id, "fa-xmark", "Delete")}</li>`).join("");
  return `<details data-key="sheets"><summary>${esc(t("Sheets"))}</summary><ul class="cally-list">${made}</ul>
    <button type="button" data-do="sheetNew"><i class="fa-solid fa-plus"></i> ${esc(t("NewSheet"))}</button>
    ${copies ? `<p class="hint">${esc(t("InPlay"))}</p><ul class="cally-list">${copies}</ul>` : ""}</details>`;
}

export async function sheetAction(action, id) {
  if (action === "sheetNew") return newTemplate();
  if (action === "sheetEdit") return openSheet({ templateId: id });
  if (action === "sheetHand") return handOut(id);
  if (action === "sheetOpen") return openSheet({ journal: game.journal.get(id) });
  const yes = await DialogV2.confirm({ window: { title: t("Delete") }, content: `<p>${esc(t("DeleteConfirm"))}</p>`, rejectClose: false });
  if (!yes) return;
  if (action === "sheetRemove") return game.settings.set(M, "sheetTemplates", templates().filter(x => x.id !== id));
  if (action === "sheetDrop") return game.journal.get(id)?.delete();
}

export function registerSheets(refresh) {
  game.settings.register(M, "sheetTemplates", { scope: "world", config: false, type: Array, default: [], onChange: () => { refresh(); refreshSheets(); } });
  game.keybindings.register(M, "mySheet", { name: "CALLY.OpenMySheet", editable: [{ key: "KeyS", modifiers: ["Shift"] }], onDown: () => { chooseSheet(); return true; } });
  for (const hook of ["updateJournalEntry", "deleteJournalEntry", "createJournalEntry"]) {
    Hooks.on(hook, journal => { if (sheetData(journal) || hook === "deleteJournalEntry") { refresh(); refreshSheets(); } });
  }
  // A player's new sheet opens by itself
  Hooks.on("createJournalEntry", journal => { if (sheetData(journal)?.user === game.user.id) openSheet({ journal }); });
}
