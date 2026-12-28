/* What was invented this session: new NPCs and places, kept until saved or cleared. */
import { M, t, esc, get } from "./common.mjs";

const list = () => get("sessionLog") ?? [];
let queue = Promise.resolve();
const add = entry => { queue = queue.then(() => game.settings.set(M, "sessionLog", [...list(), entry])).catch(err => console.warn(`${M} | session list`, err)); };

export function registerSession(refresh) {
  game.settings.register(M, "sessionLog", { scope: "world", config: false, type: Array, default: [], onChange: refresh });
  for (const [hook, kind] of [["createActor", "npc"], ["createScene", "place"]]) {
    Hooks.on(hook, (doc, options, userId) => {
      if (userId === game.user.id && game.user.isGM && !doc.pack) add({ kind, uuid: doc.uuid, name: doc.name });
    });
  }
}

const rows = kind => list().filter(e => e.kind === kind).map(e => `<li><span>${esc(fromUuidSync(e.uuid)?.name ?? e.name)}</span></li>`).join("");
const button = (action, icon, label) => `<button type="button" data-do="${action}"><i class="fa-solid ${icon}"></i> ${esc(t(label))}</button>`;

export function sessionHtml() {
  const count = list().length;
  return `<details data-key="session"><summary>${esc(t("ThisSession"))} (${count})</summary>
    ${count ? `<p class="hint">${esc(t("NewNpcs"))}</p><ul class="cally-list">${rows("npc")}</ul><p class="hint">${esc(t("NewPlaces"))}</p><ul class="cally-list">${rows("place")}</ul>
    ${button("sessionSave", "fa-book", "SaveJournal")}${button("sessionClear", "fa-eraser", "Clear")}` : `<p class="hint">${esc(t("NothingNew"))}</p>`}</details>`;
}

export async function sessionAction(action) {
  if (action === "sessionSave") {
    const links = kind => list().filter(e => e.kind === kind).map(e => `<li>@UUID[${e.uuid}]{${esc(e.name)}}</li>`).join("") || "<li>—</li>";
    const name = `${t("ThisSession")} ${new Date().toLocaleDateString()}`;
    const journal = await JournalEntry.create({ name, pages: [{ name, type: "text", text: { content: `<h2>${esc(t("NewNpcs"))}</h2><ul>${links("npc")}</ul><h2>${esc(t("NewPlaces"))}</h2><ul>${links("place")}</ul>` } }] });
    await game.settings.set(M, "sessionLog", []);
    journal.sheet.render({ force: true });
  } else {
    const yes = await foundry.applications.api.DialogV2.confirm({ window: { title: t("Clear") }, content: `<p>${esc(t("ClearConfirm"))}</p>`, rejectClose: false });
    if (yes) await game.settings.set(M, "sessionLog", []);
  }
}
