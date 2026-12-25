/* Handouts: images and journals prepared per scene, hidden until the GM reveals them. */
import { M, t, esc, theatre, setTheatre, picker } from "./common.mjs";

const list = scene => theatre(scene).handouts ?? [];
const save = (scene, handouts) => setTheatre(scene, { handouts });

export async function addHandout(scene, { uuid = "", src = "", name }) {
  await save(scene, [...list(scene), { id: foundry.utils.randomID(), uuid, src, name, revealed: false }]);
}

export async function dropHandout(scene, data) {
  const doc = await fromUuid(data.uuid);
  if (doc) await addHandout(scene, { uuid: doc.uuid, name: doc.name });
}

export function pickHandoutImage(scene) {
  new (picker())({ type: "image", callback: src => addHandout(scene, { src, name: decodeURIComponent(src.split("/").pop()).replace(/\.\w+$/, "") }) }).render(true);
}

/* Shows the content directly, so no journal permissions have to change. */
export async function openHandout(scene, id) {
  const handout = list(scene).find(h => h.id === id);
  if (!handout) return;
  const image = src => new foundry.applications.apps.ImagePopout({ src, window: { title: handout.name } }).render({ force: true });
  if (handout.src) return image(handout.src);
  const doc = await fromUuid(handout.uuid);
  if (!doc) return ui.notifications.warn(t("HandoutMissing"));
  const pages = doc.documentName === "JournalEntryPage" ? [doc] : doc.pages.contents.sort((a, b) => a.sort - b.sort);
  if (pages.length === 1 && pages[0].type === "image") return image(pages[0].src);
  const TE = foundry.applications.ux.TextEditor.implementation;
  let html = "";
  for (const page of pages) {
    if (pages.length > 1) html += `<h2>${esc(page.name)}</h2>`;
    if (page.type === "image") html += `<img src="${esc(page.src)}" alt="${esc(page.name)}">`;
    else if (page.type === "text") html += await TE.enrichHTML(page.text.content ?? "", { relativeTo: page, secrets: false });
  }
  await new foundry.applications.api.DialogV2({
    window: { title: handout.name, resizable: true }, position: { width: 560 },
    content: `<div class="cally-handout">${html}</div>`, buttons: [{ action: "close", label: "CALLY.Close" }]
  }).render({ force: true });
}

export function handoutsHtml(scene) {
  const button = (action, id, icon, label) => `<button type="button" data-do="${action}" data-id="${esc(id)}" aria-label="${esc(t(label))}" data-tooltip="${esc(t(label))}"><i class="fa-solid ${icon}"></i></button>`;
  const items = list(scene).map(h => `<li class="${h.revealed ? "revealed" : ""}"><span>${esc(h.name)}</span>
    ${button("handoutView", h.id, "fa-magnifying-glass", "View")}${button("handoutReveal", h.id, h.revealed ? "fa-eye" : "fa-eye-slash", h.revealed ? "Hide" : "Reveal")}${button("handoutRemove", h.id, "fa-xmark", "Delete")}</li>`).join("");
  return `<details data-key="handouts"><summary>${esc(t("Handouts"))}</summary><p class="hint">${esc(t("HandoutHint"))}</p><ul class="cally-list">${items}</ul>
    <button type="button" data-do="handoutImage"><i class="fa-solid fa-image"></i> ${esc(t("AddImage"))}</button></details>`;
}

export async function handoutAction(action, id, scene) {
  if (action === "handoutImage") return pickHandoutImage(scene);
  if (action === "handoutView") return openHandout(scene, id);
  if (action === "handoutRemove") return save(scene, list(scene).filter(h => h.id !== id));
  if (action === "handoutReveal") return save(scene, list(scene).map(h => h.id === id ? { ...h, revealed: !h.revealed } : h));
}

/* Players: open a handout the moment it is revealed. */
const seen = new Map();
const revealed = scene => new Set(list(scene).filter(h => h.revealed).map(h => h.id));
export function watchHandouts() {
  for (const scene of game.scenes) seen.set(scene.id, revealed(scene));
  Hooks.on("updateScene", scene => {
    const now = revealed(scene), before = seen.get(scene.id) ?? new Set();
    seen.set(scene.id, now);
    if (game.user.isGM || scene.id !== canvas?.scene?.id) return;
    for (const id of now) if (!before.has(id)) openHandout(scene, id);
  });
}
