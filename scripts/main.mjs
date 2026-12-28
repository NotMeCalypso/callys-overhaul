import { M } from "./common.mjs";
import { ZoneConfig } from "./zones.mjs";
import { watchHandouts } from "./handouts.mjs";
import { OutcomeConfig, registerRollHooks } from "./rolls.mjs";
import { registerSheets } from "./sheets.mjs";
import { openLibrary, refreshLibrary, redrawLibrary } from "./library.mjs";
import { registerPaste } from "./props.mjs";
import { repairBackdrops } from "./backdrop.mjs";
import { registerSession } from "./session.mjs";
import { registerWeb } from "./web.mjs";
import { render, flipPortrait } from "./stage.mjs";
import { CallyTab, refreshTab, toggleGrid } from "./tab.mjs";

const refresh = foundry.utils.debounce(() => { render(); refreshTab(); }, 50);

function applyAccessibility() {
  const on = k => game.settings.get(M, k);
  document.body.style.setProperty("--cally-scale", on("textScale"));
  document.body.classList.toggle("cally-contrast", on("highContrast"));
  document.body.classList.toggle("cally-readable", on("readableFont"));
  document.body.classList.toggle("cally-still", on("reducedMotion"));
}

/* On grid scenes, flip the selected tokens, or the hovered one. */
function flipTokens() {
  if (!canvas?.ready || document.body.classList.contains("cally-theatre")) return false;
  const layer = canvas.tokens;
  const tokens = layer.controlled.length ? layer.controlled : layer.hover ? [layer.hover] : [];
  const mine = tokens.filter(token => token.document.isOwner);
  for (const token of mine) token.document.update({ "texture.scaleX": -token.document.texture.scaleX });
  return mine.length > 0;
}

/*
 * GM-only sidebar tab, placed just before Settings. Some systems (Daggerheart, for one) swap in their own
 * sidebar class with its own copy of the tab list, so add to the list of whichever sidebar is in use.
 */
function registerSidebarTab() {
  CONFIG.ui.cally = CallyTab;
  for (const tabs of new Set([foundry.applications.sidebar.Sidebar.TABS, CONFIG.ui.sidebar?.TABS])) {
    if (!tabs || tabs.cally) continue;
    const settings = tabs.settings;
    delete tabs.settings;
    tabs.cally = { tooltip: "CALLY.Panel", icon: "fa-solid fa-masks-theater", gmOnly: true };
    if (settings) tabs.settings = settings;
  }
}

Hooks.once("init", () => {
  registerSidebarTab();
  const register = (key, data, name) => game.settings.register(M, key, {
    scope: "world", config: true, ...(name ? { name: `CALLY.Setting.${name}`, hint: `CALLY.Setting.${name}Hint` } : {}), ...data });
  const changed = () => { applyAccessibility(); refresh(); };
  register("displayStyle", { type: String, default: "novel", choices: { novel: "CALLY.Novel", cards: "CALLY.Cards", free: "CALLY.Free", zones: "CALLY.Zones" }, onChange: refresh }, "Style");
  register("tracking", { type: String, default: "none", choices: { none: "CALLY.TrackNone", spotlight: "CALLY.Spotlight", acted: "CALLY.Acted", both: "CALLY.TrackBoth" }, onChange: refresh }, "Tracking");
  register("zoneNames", { config: false, type: Array, default: [], onChange: refresh });
  register("fronts", { config: false, type: Array, default: [], onChange: refresh });
  register("moves", { config: false, type: Array, default: [], onChange: refresh });
  game.settings.registerMenu(M, "zonesMenu", { name: "CALLY.Zones", hint: "CALLY.ZonesHint", label: "CALLY.ZonesButton",
    icon: "fa-solid fa-layer-group", type: ZoneConfig, restricted: true });
  register("outcomes", { config: false, type: Object, default: {} });
  game.settings.registerMenu(M, "outcomesMenu", { name: "CALLY.Outcomes", hint: "CALLY.OutcomesHint", label: "CALLY.OutcomesButton",
    icon: "fa-solid fa-dice", type: OutcomeConfig, restricted: true });
  registerSheets(refresh);
  registerSession(refresh);
  registerWeb();
  register("libraryFolders", { config: false, type: Array, default: [] });
  game.keybindings.register(M, "library", { name: "CALLY.Library", editable: [{ key: "KeyL", modifiers: ["Shift"] }], restricted: true,
    onDown: () => { openLibrary(); return true; } });
  register("absent", { config: false, type: Array, default: [], onChange: refresh });
  register("pasteFolder", { type: String, default: "", filePicker: "folder" }, "Paste");
  register("portraitFolder", { type: String, default: "", filePicker: "folder" }, "Portraits");
  register("backdropFolder", { type: String, default: "", filePicker: "folder" }, "Backdrops");
  register("summaryFields", { type: String, default: "", onChange: refresh }, "Summary");
  register("textScale", { scope: "client", type: Number, default: 1, range: { min: 0.9, max: 1.8, step: 0.1 }, onChange: changed }, "Scale");
  for (const [key, name] of [["highContrast", "Contrast"], ["readableFont", "Readable"], ["reducedMotion", "Motion"]]) {
    register(key, { scope: "client", type: Boolean, default: false, onChange: changed }, name);
  }

  game.keybindings.register(M, "flip", {
    name: "CALLY.FlipKey", editable: [{ key: "KeyF" }],
    onDown: () => flipPortrait() || flipTokens()
  });

  game.keybindings.register(M, "toggleCanvas", {
    name: "CALLY.ToggleKey", editable: [{ key: "KeyT", modifiers: ["Shift"] }],
    onDown: () => { toggleGrid(); return true; }, restricted: true
  });
});

// Runs after init so every system and module actor type is known
Hooks.once("setup", () => {
  registerSidebarTab();
  const choices = { "": "CALLY.Auto" };
  for (const type of Actor.TYPES) if (type !== "base") choices[type] = CONFIG.Actor.typeLabels?.[type] ?? type;
  game.settings.register(M, "actorType", { scope: "world", config: true, type: String, default: "", choices,
    name: "CALLY.Setting.ActorType", hint: "CALLY.Setting.ActorTypeHint" });
});

registerRollHooks();

/* The 0.6.0 canvas trial is gone: clear the portrait tokens it left behind. */
async function removeTrialTokens() {
  if (!game.users.activeGM?.isSelf) return;
  for (const scene of game.scenes) {
    if (!scene.getFlag(M, "theatre")?.canvas) continue;
    const ids = scene.tokens.filter(d => d.getFlag(M, "portrait")).map(d => d.id);
    if (ids.length) await scene.deleteEmbeddedDocuments("Token", ids);
    await scene.setFlag(M, "theatre", { canvas: false });
  }
}

registerPaste();
Hooks.once("ready", () => { watchHandouts(); removeTrialTokens().then(repairBackdrops); });
Hooks.once("ready", () => { applyAccessibility(); refresh(); });
Hooks.on("canvasReady", () => { refresh(); refreshLibrary(); });
Hooks.on("updateScene", () => redrawLibrary());
Hooks.on("collapseSidebar", () => setTimeout(refresh, 400));
window.addEventListener("resize", refresh);
for (const hook of ["updateScene", "deleteScene", "updateActor", "deleteActor", "updateUser", "createPlaylist", "deletePlaylist", "createLevel", "updateLevel", "deleteLevel"]) {
  Hooks.on(hook, () => { if (game.ready) refresh(); });
}
