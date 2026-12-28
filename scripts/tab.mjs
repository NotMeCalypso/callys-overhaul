import { M, SILHOUETTE, t, esc, get, theatre, setTheatre, picker, matchFile } from "./common.mjs";
import { render, currentScene, sceneBackground, addToCast, view, zonesOf, setState, partyActors, awayParty, restoreCharacter } from "./stage.mjs";
import { defaultZones } from "./zones.mjs";
import { handoutsHtml, handoutAction } from "./handouts.mjs";
import { sheetsHtml, sheetAction } from "./sheets.mjs";
import { openLibrary } from "./library.mjs";
import { sceneWithBackdrop, setBackdrop, thumbnail } from "./backdrop.mjs";
import { openImporter } from "./tables.mjs";
import { openPdf } from "./pdf-viewer.mjs";
import { openWeb } from "./web.mjs";
import { sessionHtml, sessionAction } from "./session.mjs";
import { requestRoll } from "./rolls.mjs";
import { storyHtml, storyAction, addSecret, setFrontStep } from "./story.mjs";

export async function createPlace(name, activate = false, src) {
  const backdrop = src ?? await matchFile(get("backdropFolder"), name);
  const scene = await Scene.create({
    name, navigation: true, ...await sceneWithBackdrop(backdrop),
    flags: { [M]: { theatre: { enabled: true, backdrop: backdrop ?? "", useSceneBackground: !!backdrop, tags: [], cast: [] } } }
  });
  if (backdrop) await thumbnail(scene);
  if (activate) await scene.activate();
  return scene;
}

const TEXT_PATHS = ["system.description.value", "system.description", "system.details.biography.value", "system.biography.value", "system.biography"];

export function actorType() {
  const types = Actor.TYPES.filter(type => type !== "base");
  const chosen = get("actorType");
  if (types.includes(chosen)) return chosen;
  if (chosen) ui.notifications.warn(t("TypeMissing"));
  return types[0] ?? "base";
}

/* Each step is named, so a failure says where it happened. */
async function attempt(step, name, action) {
  try { return await action(); }
  catch (err) {
    console.error(`${M} | quick capture failed at "${step}"`, err);
    ui.notifications.error(`${t("CreateFailed", { name })} [${step}] ${err.message}`, { permanent: true, escape: true });
    return null;
  }
}

export async function createNpc(name, text) {
  // Actor portraits must be still images, unlike backdrops
  const img = await matchFile(get("portraitFolder"), `${name} ${text}`, /\.(png|jpe?g|webp|avif|gif|svg)$/i) ?? SILHOUETTE;
  const type = actorType();
  const content = text ? `<p>${esc(text)}</p>` : "";
  const data = { name, type, img, prototypeToken: { texture: { src: img } } };

  // Write the description as part of creation when the type has a field for it
  let path;
  if (content) await attempt("fields", name, () => {
    const blank = new Actor.implementation({ name, type }).toObject();
    path = TEXT_PATHS.find(p => typeof foundry.utils.getProperty(blank, p) === "string");
    if (path) foundry.utils.setProperty(data, path, content);
  });

  const actor = await attempt(`create ${type}`, name, () => Actor.create(data));
  if (!actor) return false;
  if (content && !path) await attempt("journal", name, () => JournalEntry.create({ name, pages: [{ name, type: "text", text: { content } }] }));
  if (theatre(currentScene()).enabled) await attempt("cast", name, () => addToCast(actor));
  return true;
}

async function addTracker(type, name, number) {
  const scene = currentScene();
  const given = Number.parseInt(number, 10);
  const max = Math.min(12, Math.max(2, given || 6));
  const tracker = { id: foundry.utils.randomID(), type, name, max, value: type === "clock" ? 0 : Math.max(0, given || 0), hidden: false };
  await setTheatre(scene, { trackers: [...(theatre(scene).trackers ?? []), tracker] });
}

async function capture(line) {
  const match = line.match(/^\s*(npc|pnj|place|lugar|local|clock|rel[oó]gio|counter|contador|complication|complica[cç][aã]o|clue|pista|secret|segredo)\s*:\s*([^,]+?)\s*(?:,\s*(.*))?$/i);
  if (!match) { ui.notifications.warn(t("CaptureHelp")); return false; }
  const [, kind, name, text = ""] = match;
  try {
    const is = pattern => new RegExp(`^(${pattern})$`, "i").test(kind);
    if (is("npc|pnj")) { if (!await createNpc(name, text)) return false; }
    else if (is("place|lugar|local")) await createPlace(name);
    else {
      const scene = currentScene();
      if (!theatre(scene).enabled) { ui.notifications.warn(t("NeedTheatre")); return false; }
      if (is("clock|rel[oó]gio")) await addTracker("clock", name, text);
      else if (is("counter|contador")) await addTracker("counter", name, text);
      else if (is("clue|pista")) await addSecret(scene, "clue", [name, text].filter(Boolean).join(", "));
      else if (is("secret|segredo")) await addSecret(scene, "secret", [name, text].filter(Boolean).join(", "));
      else await setTheatre(scene, { tags: [...(theatre(scene).tags ?? []), [name, text].filter(Boolean).join(", ")] });
    }
  } catch (err) {
    console.error(`${M} | quick capture failed`, err);
    ui.notifications.error(t("CreateFailed", { name }));
    return false;
  }
  ui.notifications.info(t("Created", { name }));
  return true;
}

function controls() {
  const scene = currentScene();
  const data = theatre(scene);
  const body = document.createElement("div");
  body.className = "cally-controls";
  const option = (value, label, chosen) => `<option value="${esc(value)}" ${value === chosen ? "selected" : ""}>${esc(label)}</option>`;
  body.innerHTML = `
    <input type="text" name="capture" placeholder="${esc(t("CapturePlaceholder"))}" aria-label="${esc(t("Capture"))}">
    <button type="button" data-do="library"><i class="fa-solid fa-images"></i> ${esc(t("Library"))}</button>
    <button type="button" data-do="web"><i class="fa-solid fa-diagram-project"></i> ${esc(t("SceneWeb"))}</button>
    <button type="button" data-do="pdf"><i class="fa-solid fa-file-pdf"></i> ${esc(t("PdfReader"))}</button>
    <button type="button" data-do="table"><i class="fa-solid fa-table-list"></i> ${esc(t("ImportTable"))}</button>
    <button type="button" data-do="new"><i class="fa-solid fa-plus"></i> ${esc(t("NewScene"))}</button>
    ${!scene ? "" : `<label class="check"><input type="checkbox" name="enabled" ${data.enabled ? "checked" : ""}> ${esc(t("TheatreScene"))}</label>`}
    ${!data.enabled ? "" : `
    <label class="check"><input type="checkbox" name="useSceneBackground" ${data.useSceneBackground ? "checked" : ""}> ${esc(t("UseBackground"))}</label>
    ${data.useSceneBackground && !sceneBackground(scene) ? `<p class="hint">${esc(t("NoBackground"))}</p>` : ""}
    <button type="button" data-do="backdrop"><i class="fa-solid fa-image"></i> ${esc(t("Backdrop"))}</button>
    <label>${esc(t("Tags"))}<input type="text" name="tags" value="${esc((data.tags ?? []).join(", "))}"></label>
    <label>${esc(t("Style"))}<select name="style">${[["", t("Default")], ["novel", t("Novel")], ["cards", t("Cards")], ["free", t("Free")], ["zones", t("Zones")]].map(([v, l]) => option(v, l, data.style ?? "")).join("")}</select></label>
    <label>${esc(t("ZoneList"))}<input type="text" name="zones" value="${esc((data.zones ?? []).join(", "))}" placeholder="${esc(defaultZones().join(", "))}"></label>
    <button type="button" data-do="clearActed"><i class="fa-solid fa-eraser"></i> ${esc(t("ClearActed"))}</button>
    <label>${esc(t("Ambience"))}<select name="playlist">${option("", "—", scene.playlist?.id ?? "")}${game.playlists.map(p => option(p.id, p.name, scene.playlist?.id ?? "")).join("")}</select></label>
    ${scene.active ? "" : `<button type="button" data-do="activate"><i class="fa-solid fa-play"></i> ${esc(t("Activate"))}</button>`}
    ${awayParty(scene).map(a => `<button type="button" data-do="restore" data-id="${a.id}"><i class="fa-solid fa-user-plus"></i> ${esc(t("BringBack", { name: a.name }))}</button>`).join("")}
    <p class="hint">${esc(t("DropHint"))}</p>`}
    <button type="button" data-do="grid" aria-pressed="${view.forceGrid}"><i class="fa-solid fa-border-all"></i> ${esc(t(view.forceGrid ? "BackToTheatre" : "ShowCanvas"))}</button>`;
  body.insertAdjacentHTML("beforeend", `<button type="button" data-do="askRoll"><i class="fa-solid fa-dice"></i> ${esc(t("AskRoll"))}</button>`
    + (data.enabled ? handoutsHtml(scene) : "") + sheetsHtml() + storyHtml(data) + sessionHtml());
  return body;
}

/* Floating cheat sheet shown while the quick capture box has focus. */
const HELP = [["npc: ", "HelpNpc"], ["place: ", "HelpPlace"], ["clock: ", "HelpClock"], ["counter: ", "HelpCounter"],
  ["complication: ", "HelpComplication"], ["clue: ", "HelpClue"], ["secret: ", "HelpSecret"]];

function showHelp(field) {
  hideHelp();
  const pane = document.createElement("div");
  pane.id = "cally-help";
  pane.innerHTML = HELP.map(([prefix, key]) => `<button type="button" data-prefix="${game.i18n.lang === "pt-BR" ? `${t(key).split(":")[0]}: ` : prefix}"><code>${esc(t(key))}</code></button>`).join("");
  document.body.append(pane);
  const box = field.getBoundingClientRect();
  const left = box.left - pane.offsetWidth - 10;
  pane.style.left = `${left > 0 ? left : box.right + 10}px`;
  pane.style.top = `${Math.max(8, Math.min(box.top, window.innerHeight - pane.offsetHeight - 8))}px`;
  pane.addEventListener("mousedown", event => event.preventDefault()); // keep the box focused
  pane.addEventListener("click", event => {
    const prefix = event.target.closest("[data-prefix]")?.dataset.prefix;
    if (prefix) field.value = prefix + field.value.replace(/^\s*[^:]*:\s*/, "");
  });
}

const hideHelp = () => document.getElementById("cally-help")?.remove();

const { AbstractSidebarTab } = foundry.applications.sidebar;

export class CallyTab extends AbstractSidebarTab {
  static tabName = "cally";

  static DEFAULT_OPTIONS = { classes: ["cally-tab"], window: { title: "CALLY.Panel" } };

  async _renderHTML() { return controls(); }

  _replaceHTML(result, content) {
    // Redraw without losing open sections, scroll position or what is being typed
    for (const open of content.querySelectorAll("details[open]")) result.querySelector(`details[data-key="${open.dataset.key}"]`)?.setAttribute("open", "");
    const scroll = content.querySelector(".cally-controls")?.scrollTop ?? 0;
    const active = content.contains(document.activeElement) && document.activeElement.matches("input[type=text]") ? document.activeElement : null;
    const typed = active && { name: active.name, value: active.value };
    content.replaceChildren(result);
    result.scrollTop = scroll;
    if (typed) {
      const field = result.querySelector(`[name="${typed.name}"]`);
      if (field) { field.value = typed.value; field.focus(); }
    }
  }

  _onActivate() {
    super._onActivate?.();
    this.render();
  }

  async _onFirstRender(context, options) {
    await super._onFirstRender(context, options);
    this.element.addEventListener("focusin", ({ target }) => { if (target.name === "capture") showHelp(target); });
    this.element.addEventListener("focusout", ({ target }) => { if (target.name === "capture") hideHelp(); });
    this.element.addEventListener("keydown", async event => {
    const input = event.target;
    if (event.key !== "Enter" || input.name !== "capture") return;
    event.preventDefault();
    const line = input.value;
    input.value = "";
    if (!await capture(line)) input.value = line;
  });
  this.element.addEventListener("change", async ({ target }) => {
    const scene = currentScene();
    if (target.dataset.front) await setFrontStep(target.dataset.front, Number(target.dataset.step) + (target.checked ? 1 : 0));
    else if (target.name === "enabled") await setTheatre(scene, { enabled: target.checked });
    else if (target.name === "useSceneBackground") await setTheatre(scene, { useSceneBackground: target.checked });
    else if (target.name === "tags") await setTheatre(scene, { tags: target.value.split(",").map(s => s.trim()).filter(Boolean) });
    else if (target.name === "zones") await setTheatre(scene, { zones: target.value.split(",").map(s => s.trim()).filter(Boolean) });
    else if (target.name === "style") await setTheatre(scene, { style: target.value });
    else if (target.name === "playlist") await scene.update({ playlist: target.value || null, playlistSound: null });
    else return;
    target.blur();
    refreshTab();
  });
  this.element.addEventListener("click", async event => {
    const { do: action, id } = event.target.closest("[data-do]")?.dataset ?? {};
    if (!action) return;
    const scene = currentScene();
    if (action === "activate") await scene.activate();
    else if (action === "grid") toggleGrid();
    else if (action === "library") openLibrary();
    else if (action === "web") openWeb();
    else if (action === "pdf") openPdf();
    else if (action === "table") openImporter();
    else if (action.startsWith("session")) await sessionAction(action);
    else if (action === "restore") await restoreCharacter(scene, game.actors.get(id));
    else if (action === "askRoll") await requestRoll();
    else if (action.startsWith("sheet")) await sheetAction(action, id);
    else if (action.startsWith("handout")) await handoutAction(action, id, scene);
    else if (action === "clearActed") {
      await setTheatre(scene, { cast: (theatre(scene).cast ?? []).map(c => ({ ...c, acted: false })) });
      for (const actor of partyActors()) await setState(scene, actor, { acted: false });
    }
    else if (action === "backdrop") new (picker())({ type: "imagevideo", current: theatre(scene).backdrop, callback: path => setBackdrop(scene, path) }).render(true);
    else if (action === "new") {
      const name = await foundry.applications.api.DialogV2.prompt({
        window: { title: t("NewScene") },
        content: `<input type="text" name="name" aria-label="${esc(t("Name"))}" autofocus>`,
        ok: { callback: (e, button) => button.form.elements.name.value.trim() },
        rejectClose: false
      });
      if (name) await createPlace(name);
    }
    else await storyAction(action, id, scene);
  });
  }
}

export function refreshTab() {
  if (!game.user.isGM) return;
  for (const app of [ui.cally, ui.cally?.popout]) if (app?.rendered) app.render();
}

export function toggleGrid() {
  view.forceGrid = !view.forceGrid;
  render();
  refreshTab();
}
