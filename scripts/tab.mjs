import { M, SILHOUETTE, t, esc, get, theatre, setTheatre, picker, matchFile } from "./common.mjs";
import { render, currentScene, sceneBackground, addToCast, view, zonesOf, setState, partyActors } from "./stage.mjs";

export async function createPlace(name, activate = false) {
  const backdrop = await matchFile(get("backdropFolder"), name);
  const scene = await Scene.create({
    name, navigation: true,
    flags: { [M]: { theatre: { enabled: true, backdrop: backdrop ?? "", tags: [], cast: [] } } }
  });
  if (activate) await scene.activate();
  return scene;
}

const TEXT_PATHS = ["system.description.value", "system.description", "system.details.biography.value", "system.biography.value", "system.biography"];

function actorType() {
  const types = Actor.TYPES.filter(type => type !== "base");
  const chosen = get("actorType");
  if (types.includes(chosen)) return chosen;
  if (chosen) ui.notifications.warn(t("TypeMissing"));
  return types[0] ?? "base";
}

async function createNpc(name, text) {
  const img = await matchFile(get("portraitFolder"), `${name} ${text}`) ?? SILHOUETTE;
  const actor = await Actor.create({ name, type: actorType(), img, prototypeToken: { texture: { src: img } } });
  if (text) {
    const content = `<p>${esc(text)}</p>`;
    const data = actor.toObject();
    const path = TEXT_PATHS.find(p => typeof foundry.utils.getProperty(data, p) === "string");
    if (path) await actor.update({ [path]: content });
    else await JournalEntry.create({ name, pages: [{ name, type: "text", text: { content } }] });
  }
  if (theatre(currentScene()).enabled) await addToCast(actor);
}

async function addTracker(type, name, number) {
  const scene = currentScene();
  const given = Number.parseInt(number, 10);
  const max = Math.min(12, Math.max(2, given || 6));
  const tracker = { id: foundry.utils.randomID(), type, name, max, value: type === "clock" ? 0 : Math.max(0, given || 0), hidden: false };
  await setTheatre(scene, { trackers: [...(theatre(scene).trackers ?? []), tracker] });
}

async function capture(line) {
  const match = line.match(/^\s*(npc|pnj|place|lugar|local|clock|rel[oó]gio|counter|contador|complication|complica[cç][aã]o)\s*:\s*([^,]+?)\s*(?:,\s*(.*))?$/i);
  if (!match) { ui.notifications.warn(t("CaptureHelp")); return false; }
  const [, kind, name, text = ""] = match;
  try {
    const is = pattern => new RegExp(`^(${pattern})$`, "i").test(kind);
    if (is("npc|pnj")) await createNpc(name, text);
    else if (is("place|lugar|local")) await createPlace(name);
    else {
      const scene = currentScene();
      if (!theatre(scene).enabled) { ui.notifications.warn(t("NeedTheatre")); return false; }
      if (is("clock|rel[oó]gio")) await addTracker("clock", name, text);
      else if (is("counter|contador")) await addTracker("counter", name, text);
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
    <button type="button" data-do="new"><i class="fa-solid fa-plus"></i> ${esc(t("NewScene"))}</button>
    ${!scene ? "" : `<label class="check"><input type="checkbox" name="enabled" ${data.enabled ? "checked" : ""}> ${esc(t("TheatreScene"))}</label>`}
    ${!data.enabled ? "" : `
    <label class="check"><input type="checkbox" name="useSceneBackground" ${data.useSceneBackground ? "checked" : ""}> ${esc(t("UseBackground"))}</label>
    ${data.useSceneBackground && !sceneBackground(scene) ? `<p class="hint">${esc(t("NoBackground"))}</p>` : ""}
    <button type="button" data-do="backdrop"><i class="fa-solid fa-image"></i> ${esc(t("Backdrop"))}</button>
    <label>${esc(t("Tags"))}<input type="text" name="tags" value="${esc((data.tags ?? []).join(", "))}"></label>
    <label>${esc(t("Style"))}<select name="style">${[["", t("Default")], ["novel", t("Novel")], ["cards", t("Cards")], ["free", t("Free")], ["zones", t("Zones")]].map(([v, l]) => option(v, l, data.style ?? "")).join("")}</select></label>
    <label>${esc(t("ZoneList"))}<input type="text" name="zones" value="${esc(zonesOf(data).join(", "))}"></label>
    <button type="button" data-do="clearActed"><i class="fa-solid fa-eraser"></i> ${esc(t("ClearActed"))}</button>
    <p class="hint">${esc(t("CaptureHelp"))}</p>
    <label>${esc(t("Ambience"))}<select name="playlist">${option("", "—", scene.playlist?.id ?? "")}${game.playlists.map(p => option(p.id, p.name, scene.playlist?.id ?? "")).join("")}</select></label>
    ${scene.active ? "" : `<button type="button" data-do="activate"><i class="fa-solid fa-play"></i> ${esc(t("Activate"))}</button>`}
    <p class="hint">${esc(t("DropHint"))}</p>`}
    <button type="button" data-do="grid" aria-pressed="${view.forceGrid}"><i class="fa-solid fa-border-all"></i> ${esc(t(view.forceGrid ? "BackToTheatre" : "ShowCanvas"))}</button>`;
  return body;
}

const { AbstractSidebarTab } = foundry.applications.sidebar;

export class CallyTab extends AbstractSidebarTab {
  static tabName = "cally";

  static DEFAULT_OPTIONS = { classes: ["cally-tab"], window: { title: "CALLY.Panel" } };

  async _renderHTML() { return controls(); }

  _replaceHTML(result, content) {
    // Keep what the GM is typing when the world updates underneath them
    if (content.contains(document.activeElement) && document.activeElement.matches("input[type=text], select")) return;
    content.replaceChildren(result);
  }

  _onActivate() {
    super._onActivate?.();
    this.render();
  }

  async _onFirstRender(context, options) {
    await super._onFirstRender(context, options);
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
    if (target.name === "enabled") await setTheatre(scene, { enabled: target.checked });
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
    const action = event.target.closest("[data-do]")?.dataset.do;
    const scene = currentScene();
    if (action === "activate") await scene.activate();
    else if (action === "grid") toggleGrid();
    else if (action === "clearActed") {
      await setTheatre(scene, { cast: (theatre(scene).cast ?? []).map(c => ({ ...c, acted: false })) });
      for (const actor of partyActors()) await setState(scene, actor, { acted: false });
    }
    else if (action === "backdrop") new (picker())({ type: "imagevideo", current: theatre(scene).backdrop, callback: path => setTheatre(scene, { backdrop: path, useSceneBackground: false }) }).render(true);
    else if (action === "new") {
      const name = await foundry.applications.api.DialogV2.prompt({
        window: { title: t("NewScene") },
        content: `<input type="text" name="name" aria-label="${esc(t("Name"))}" autofocus>`,
        ok: { callback: (e, button) => button.form.elements.name.value.trim() },
        rejectClose: false
      });
      if (name) await createPlace(name);
    }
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
