import { M, SILHOUETTE, t, esc, get, theatre, setTheatre } from "./common.mjs";
import { defaultZones } from "./zones.mjs";
import { openPlayerMoves } from "./story.mjs";
import { openHandout, dropHandout } from "./handouts.mjs";
import { linkedActors, mySheets, chooseSheet } from "./sheets.mjs";
import { propsHtml, propAction, propDrag, propStep } from "./props.mjs";

let stage, shownScene, shownSrc;
const pending = new Map(); // wheel changes waiting to be saved
export const view = { forceGrid: false };
export const currentScene = () => canvas?.scene ?? game.scenes.active;
export const zonesOf = data => data.zones?.length ? data.zones : defaultZones();
const zoneOf = (state, zones) => Math.min(zones.length - 1, Math.max(0, state.zi ?? zones.indexOf(state.zone)));
const stillMotion = () => get("reducedMotion") || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const slide = (element, dx, dy) => element.animate({ translate: [`${dx}px ${dy}px`, "0px 0px"] }, { duration: 450, easing: "cubic-bezier(.22, .8, .3, 1)" });
export const partyActors = () => [...new Set([...game.users.filter(u => !u.isGM && u.character).map(u => u.character), ...linkedActors()])];

/* Player characters can be taken off one scene, or every scene, and brought back. */
const isAway = (scene, actor) => (theatre(scene).away ?? []).includes(actor.id) || get("absent").includes(actor.id);
export const presentParty = scene => partyActors().filter(a => !isAway(scene, a));
export const awayParty = scene => partyActors().filter(a => isAway(scene, a));

export async function restoreCharacter(scene, actor) {
  await setTheatre(scene, { away: (theatre(scene).away ?? []).filter(id => id !== actor.id) });
  if (get("absent").includes(actor.id)) await game.settings.set(M, "absent", get("absent").filter(id => id !== actor.id));
}

async function removeCharacter(scene, actor) {
  const choice = await foundry.applications.api.DialogV2.wait({
    window: { title: t("Remove") }, position: { width: 360 }, content: `<p>${esc(t("RemovePc", { name: actor.name }))}</p>`,
    buttons: [{ action: "scene", label: "CALLY.ThisScene", default: true }, { action: "all", label: "CALLY.AllScenes" }], rejectClose: false
  });
  if (choice === "scene") await setTheatre(scene, { away: [...new Set([...(theatre(scene).away ?? []), actor.id])] });
  if (choice === "all") await game.settings.set(M, "absent", [...new Set([...get("absent"), actor.id])]);
}

export function sceneBackground(scene) {
  const level = canvas?.scene === scene ? canvas.level : scene?.initialLevel;
  return level?.background?.src ?? "";
}

/* Portrait state: party members keep it on their own actor (so players can change it), NPCs on the scene cast. */
const entryOf = (scene, id) => (theatre(scene).cast ?? []).find(c => c.actorId === id);
export const stateOf = (scene, actor) => partyActors().includes(actor)
  ? actor.getFlag(M, `pos.${scene.id}`) ?? {} : entryOf(scene, actor.id) ?? {};
export const canControl = actor => game.user.isGM || (partyActors().includes(actor) && actor.isOwner);

export async function setState(scene, actor, changes) {
  if (!canControl(actor)) return;
  if (partyActors().includes(actor)) return actor.setFlag(M, `pos.${scene.id}`, changes);
  const cast = theatre(scene).cast ?? [];
  return setTheatre(scene, { cast: cast.map(c => c.actorId === actor.id ? { ...c, ...changes } : c) });
}

const sized = v => Math.round(Math.min(2.5, Math.max(0.5, v)) * 100) / 100;
const spun = v => ((v % 360) + 360) % 360;
const look = s => `--s:${Number(s.scale) || 1};--r:${Number(s.rot) || 0}deg;--f:${s.flip ? -1 : 1}`;

export const button = (action, icon, label, pressed) =>
  `<button type="button" data-do="${action}" aria-label="${esc(t(label))}" data-tooltip="${esc(t(label))}" ${pressed === undefined ? "" : `aria-pressed="${!!pressed}"`}><i class="fa-solid ${icon}"></i></button>`;

const handle = (kind, icon, label) =>
  `<button type="button" class="cally-handle ${kind}" data-handle="${kind}" data-tooltip="${esc(t(label))}" aria-label="${esc(t(label))}"><i class="fa-solid ${icon}"></i></button>`;

/* Arrow keys do the work of the handles for keyboard users. */
function onHandleKey(event) {
  const grip = event.target.closest("[data-handle]");
  const step = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[event.key];
  if (!grip || !step) return;
  event.preventDefault();
  event.stopPropagation();
  const prop = grip.closest("[data-prop]");
  if (prop) return void propStep(prop.dataset.prop, grip.dataset.handle, step);
  const scene = currentScene();
  const actor = game.actors.get(grip.closest("[data-actor]").dataset.actor);
  const s = stateOf(scene, actor);
  setState(scene, actor, grip.dataset.handle === "resize"
    ? { scale: sized((s.scale ?? 1) + step * 0.1) } : { rot: spun((s.rot ?? 0) + step * 15) });
}

/* Drag the corner handle to resize, or the side handle to spin (hold Shift to snap to 15°). */
function dragHandle(event, grip) {
  event.preventDefault();
  const figure = grip.closest("[data-actor]");
  const actor = game.actors.get(figure.dataset.actor);
  if (!actor || !canControl(actor)) return;
  const scene = currentScene();
  const state = stateOf(scene, actor);
  const scale = Number(state.scale) || 1, rot = Number(state.rot) || 0;
  const box = figure.querySelector(".cally-art").getBoundingClientRect();
  const cx = box.left + box.width / 2, cy = box.top + box.height / 2;
  const distance = e => Math.hypot(e.clientX - cx, e.clientY - cy);
  const angle = e => Math.atan2(e.clientY - cy, e.clientX - cx) * 180 / Math.PI;
  const startDistance = Math.max(20, distance(event)), startAngle = angle(event);
  let changes;
  const move = e => {
    if (grip.dataset.handle === "resize") changes = { scale: sized(scale * distance(e) / startDistance) };
    else {
      const turned = rot + angle(e) - startAngle;
      changes = { rot: spun(e.shiftKey ? Math.round(turned / 15) * 15 : Math.round(turned)) };
    }
    if (changes.scale) figure.style.setProperty("--s", changes.scale);
    else figure.style.setProperty("--r", `${changes.rot}deg`);
  };
  const up = async () => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", up);
    if (changes) await setState(scene, actor, changes);
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", up);
}

/* Flip the portrait under the pointer, or else the focused one. */
export function flipPortrait() {
  if (!stage || stage.hidden) return false;
  const prop = stage.querySelector("[data-prop]:hover") ?? document.activeElement?.closest("#cally-stage [data-prop]");
  if (prop && game.user.isGM) { propAction("flip", prop.dataset.prop); return true; }
  const figure = stage.querySelector("[data-actor]:hover") ?? document.activeElement?.closest("#cally-stage [data-actor]");
  const actor = figure && game.actors.get(figure.dataset.actor);
  if (!actor || !canControl(actor)) return false;
  const scene = currentScene();
  setState(scene, actor, { flip: !stateOf(scene, actor).flip });
  return true;
}

function ensureStage() {
  if (stage) return stage;
  stage = document.createElement("section");
  stage.id = "cally-stage";
  stage.innerHTML = `<div class="cally-bg"></div><div class="cally-content"></div><div class="cally-title" aria-hidden="true"></div>`;
  document.body.insertBefore(stage, document.getElementById("interface"));
  stage.addEventListener("dragover", e => e.preventDefault());
  stage.addEventListener("drop", onDrop);
  stage.addEventListener("click", onClick);
  stage.addEventListener("pointerdown", onDragPortrait);
  stage.addEventListener("keydown", onHandleKey);
  stage.addEventListener("wheel", onWheel, { passive: false });
  return stage;
}

export function summary(actor) {
  return get("summaryFields").split(";").slice(0, 3).map(pair => {
    const [label, path] = pair.split("=").map(s => s?.trim());
    const value = path ? foundry.utils.getProperty(actor, path) : undefined;
    return ["string", "number"].includes(typeof value) ? `<span>${esc(label)} ${esc(value)}</span>` : "";
  }).join("");
}

function portrait(actor, scene, { pc, style, index, zones }) {
  const s = stateOf(scene, actor);
  const data = theatre(scene);
  const free = style === "free";
  const mine = canControl(actor);
  const tracking = get("tracking");
  const spot = ["spotlight", "both"].includes(tracking);
  const acted = ["acted", "both"].includes(tracking);
  let tools = "";
  if (mine) {
    tools += button("flip", "fa-left-right", "Flip", s.flip) + button("reset", "fa-arrows-rotate", "Reset")
      + button("notes", "fa-tag", "PortraitTags");
    if (style === "zones") tools += button("zonePrev", "fa-arrow-left", "ZonePrev") + button("zoneNext", "fa-arrow-right", "ZoneNext");
    if (acted) tools += button("acted", "fa-check", "Acted", s.acted);
  }
  if (game.user.isGM) {
    if (spot) tools += button("spot", "fa-star", "Spotlight", data.spotlight === actor.id);
    if (!pc) tools += button("hide", s.hidden ? "fa-eye-slash" : "fa-eye", s.hidden ? "Reveal" : "Hide") + button("remove", "fa-xmark", "Remove");
    else tools += button("remove", "fa-xmark", "Remove");
  }
  const classes = [pc ? "pc" : "npc", s.hidden && "hidden-npc", mine && (free || style === "zones") && "movable",
    spot && data.spotlight === actor.id && "spotlit", acted && s.acted && "acted"].filter(Boolean).join(" ");
  const place = free ? `left:${s.x ?? 5 + (index % 6) * 15}%;top:${s.y ?? (pc ? 55 : 10)}%;` : "";
  const notes = (s.notes ?? []).map(n => `<em>${esc(n)}</em>`).join("");
  return `<figure class="cally-portrait ${classes}" data-actor="${actor.id}" style="${place}${look(s)}">
    <div class="cally-art"><button type="button" class="cally-face" data-do="open" aria-label="${esc(actor.name)}"><img src="${esc(actor.img || SILHOUETTE)}" alt="" draggable="false"></button>
    ${mine ? handle("spin", "fa-rotate", "DragSpin") + handle("resize", "fa-up-right-and-down-left-from-center", "DragResize") : ""}</div>
    <figcaption><strong>${esc(actor.name)}</strong>${pc ? summary(actor) : ""}${notes}</figcaption>
    ${tools ? `<div class="cally-tools">${tools}</div>` : ""}</figure>`;
}

function trackerHtml(tr) {
  const clock = tr.type === "clock";
  const tools = game.user.isGM ? `<span class="cally-track-tools">${button("down", "fa-minus", "Decrease")}${button("up", "fa-plus", "Increase")}${button("trackHide", tr.hidden ? "fa-eye-slash" : "fa-eye", tr.hidden ? "Reveal" : "Hide")}${button("trackRemove", "fa-xmark", "RemoveTracker")}</span>` : "";
  return `<li class="cally-tracker ${tr.hidden ? "hidden-npc" : ""}" data-tracker="${esc(tr.id)}">
    ${clock ? `<span class="cally-clock" aria-hidden="true" style="--fill:${tr.value / tr.max * 360}deg;--seg:${360 / tr.max}deg"></span>` : ""}
    <span>${esc(tr.name)} <strong>${tr.value}${clock ? ` / ${tr.max}` : ""}</strong></span>${tools}</li>`;
}

function background(src) {
  if (src === shownSrc) return;
  shownSrc = src;
  const box = stage.querySelector(".cally-bg");
  const layer = document.createElement(/\.(webm|mp4)$/i.test(src ?? "") ? "video" : "div");
  if (layer.tagName === "VIDEO") Object.assign(layer, { src, muted: true, loop: true, autoplay: !get("reducedMotion"), playsInline: true });
  else if (src) layer.style.backgroundImage = `url("${encodeURI(decodeURI(src))}")`;
  const old = [...box.children];
  box.append(layer);
  setTimeout(() => old.forEach(el => el.remove()), 900);
}

function measure() {
  const side = document.getElementById("sidebar")?.getBoundingClientRect();
  if (side?.width) document.body.style.setProperty("--cally-right", `${Math.max(0, window.innerWidth - side.left)}px`);
}

export function render() {
  const scene = currentScene();
  const data = theatre(scene);
  const active = !!data.enabled && !view.forceGrid;
  document.body.classList.toggle("cally-theatre", active);
  ensureStage().hidden = !active;
  if (!active) { shownScene = undefined; return; }
  measure();
  background(data.useSceneBackground ? sceneBackground(scene) : data.backdrop);

  const style = data.style || get("displayStyle");
  const zones = zonesOf(data);
  const people = [];
  (data.cast ?? []).forEach((entry, index) => {
    const actor = game.actors.get(entry.actorId);
    if (actor && !partyActors().includes(actor) && (game.user.isGM || !entry.hidden)) people.push({ actor, pc: false, index });
  });
  presentParty(scene).forEach((actor, index) => people.push({ actor, pc: true, index }));
  const draw = p => portrait(p.actor, scene, { ...p, style, zones });
  const zoneIndex = p => zoneOf(stateOf(scene, p.actor), zones);
  const cast = style === "free" ? people.map(draw).join("")
    : style === "zones" ? zones.map((zone, i) => `<div class="zone" data-zone="${i}"><h2>${esc(zone)}</h2><div class="row">${people.filter(p => zoneIndex(p) === i).map(draw).join("")}</div></div>`).join("")
    : [false, true].map(pc => `<div class="row">${people.filter(p => p.pc === pc).map(draw).join("")}</div>`).join("");
  const trackers = (data.trackers ?? []).filter(tr => game.user.isGM || !tr.hidden).map(trackerHtml).join("");
  const title = scene.navName || scene.name;

  // Keep keyboard focus on the same control after redrawing
  const focused = stage.contains(document.activeElement) ? document.activeElement : null;
  const key = focused?.closest("[data-actor], [data-tracker], [data-prop]");
  const attr = key && ["actor", "tracker", "prop"].find(a => key.dataset[a]);
  const selector = key && `[data-${attr}="${key.dataset[attr]}"] ${focused.dataset.handle ? `[data-handle="${focused.dataset.handle}"]` : `[data-do="${focused.dataset.do}"]`}`;
  // Remember where everyone stood so they can glide to their new places
  const spots = () => [...stage.querySelectorAll(".cally-content [data-actor]")];
  const before = new Map(scene.id === shownScene ? spots().map(f => [f.dataset.actor, f.getBoundingClientRect()]) : []);
  const clues = (data.secrets ?? []).filter(s => s.revealed).map(s => `<li>${esc(s.text)}</li>`).join("");
  const handouts = (data.handouts ?? []).filter(h => h.revealed)
    .map(h => `<li class="cally-chip"><button type="button" data-do="handout" data-id="${esc(h.id)}"><i class="fa-solid fa-scroll"></i> ${esc(h.name)}</button></li>`).join("");
  const playerMoves = get("moves").some(m => m.who === "player")
    ? `<button type="button" data-do="moves"><i class="fa-solid fa-dice"></i> ${esc(t("Moves"))}</button>` : "";
  const sheets = mySheets().length
    ? `<button type="button" data-do="sheets"><i class="fa-solid fa-file-lines"></i> ${esc(t("Sheets"))}</button>` : "";
  const moves = `<div class="cally-moves">${playerMoves}${sheets}</div>`;
  stage.querySelector(".cally-content").innerHTML = `
    <header><h1>${esc(title)}</h1><ul>${(data.tags ?? []).map(tag => `<li>${esc(tag)}</li>`).join("")}</ul><ul>${trackers}</ul><ul>${clues}</ul><ul>${handouts}</ul></header>
    <div class="cally-cast style-${style}">${cast}</div><div class="cally-props">${propsHtml(scene)}</div>${moves}`;
  if (!stillMotion()) for (const figure of spots()) {
    const old = before.get(figure.dataset.actor);
    if (!old) continue;
    const now = figure.getBoundingClientRect();
    const dx = old.left - now.left, dy = old.bottom - now.bottom;
    if (Math.hypot(dx, dy) > 2) slide(figure, dx, dy);
  }
  if (selector) stage.querySelector(selector)?.focus();

  if (scene.id !== shownScene) {
    shownScene = scene.id;
    const card = stage.querySelector(".cally-title");
    card.textContent = title;
    card.classList.remove("show");
    void card.offsetWidth;
    if (!get("reducedMotion")) card.classList.add("show");
  }
}

export async function addToCast(actor, scene = currentScene()) {
  if (partyActors().includes(actor)) return restoreCharacter(scene, actor);
  const cast = theatre(scene).cast ?? [];
  if (cast.some(c => c.actorId === actor.id)) return;
  await setTheatre(scene, { cast: [...cast, { actorId: actor.id, hidden: false }] });
}

async function onDrop(event) {
  event.preventDefault();
  if (!game.user.isGM) return;
  let data;
  try { data = JSON.parse(event.dataTransfer.getData("text/plain")); } catch { return; }
  if (["JournalEntry", "JournalEntryPage"].includes(data.type)) return dropHandout(currentScene(), data);
  if (data.type !== "Actor") return;
  let actor = await fromUuid(data.uuid);
  if (actor?.pack) actor = await Actor.create(game.actors.fromCompendium(actor));
  if (actor) await addToCast(actor);
}

async function onTracker(scene, id, action) {
  if (!game.user.isGM) return;
  const list = theatre(scene).trackers ?? [];
  const next = action === "trackRemove" ? list.filter(tr => tr.id !== id) : list.map(tr => {
    if (tr.id !== id) return tr;
    if (action === "trackHide") return { ...tr, hidden: !tr.hidden };
    const value = Math.max(0, tr.value + (action === "up" ? 1 : -1));
    return { ...tr, value: tr.type === "clock" ? Math.min(tr.max, value) : value };
  });
  await setTheatre(scene, { trackers: next });
}

async function onClick(event) {
  const target = event.target.closest("[data-do]");
  if (!target) return;
  const scene = currentScene();
  const action = target.dataset.do;
  if (action === "moves") return openPlayerMoves();
  if (action === "sheets") return chooseSheet();
  if (action === "handout") return openHandout(scene, target.dataset.id);
  const tracker = target.closest("[data-tracker]");
  if (tracker) return onTracker(scene, tracker.dataset.tracker, action);
  const prop = target.closest("[data-prop]");
  if (prop) return propAction(action, prop.dataset.prop);
  const figure = target.closest("[data-actor]");
  if (figure.dataset.dragged) return void delete figure.dataset.dragged;
  const actor = game.actors.get(figure.dataset.actor);
  const s = stateOf(scene, actor);
  const set = changes => setState(scene, actor, changes);
  const cast = theatre(scene).cast ?? [];
  switch (action) {
    case "open": if (actor.testUserPermission(game.user, "LIMITED")) actor.sheet.render({ force: true }); return;
    case "flip": return set({ flip: !s.flip });
    case "reset": return set({ scale: 1, rot: 0, flip: false });
    case "acted": return set({ acted: !s.acted });
    case "zonePrev":
    case "zoneNext": {
      const zones = zonesOf(theatre(scene));
      return set({ zi: Math.min(zones.length - 1, Math.max(0, zoneOf(s, zones) + (action === "zoneNext" ? 1 : -1))) });
    }
    case "notes": {
      const value = await foundry.applications.api.DialogV2.prompt({
        window: { title: t("PortraitTags") },
        content: `<input type="text" name="notes" value="${esc((s.notes ?? []).join(", "))}" aria-label="${esc(t("Tags"))}" autofocus>`,
        ok: { callback: (e, b) => b.form.elements.notes.value }, rejectClose: false
      });
      if (typeof value === "string") await set({ notes: value.split(",").map(n => n.trim()).filter(Boolean) });
      return;
    }
    case "spot": return setTheatre(scene, { spotlight: theatre(scene).spotlight === actor.id ? "" : actor.id });
    case "hide": return setTheatre(scene, { cast: cast.map(c => c.actorId === actor.id ? { ...c, hidden: !c.hidden } : c) });
    case "remove": return partyActors().includes(actor) ? removeCharacter(scene, actor) :  setTheatre(scene, { cast: cast.filter(c => c.actorId !== actor.id) });
  }
}

/* Mouse wheel over a portrait resizes it; with Shift it spins. */
function onWheel(event) {
  const figure = event.target.closest(".cally-face")?.closest("[data-actor]");
  const actor = figure && game.actors.get(figure.dataset.actor);
  if (!actor || !canControl(actor)) return;
  event.preventDefault();
  const scene = currentScene();
  const key = `${scene.id}.${actor.id}`;
  const item = pending.get(key) ?? { state: { ...stateOf(scene, actor) } };
  const step = Math.sign(event.deltaY || event.deltaX);
  if (event.shiftKey) item.state.rot = spun((item.state.rot ?? 0) + step * 5);
  else item.state.scale = sized((item.state.scale ?? 1) - step * 0.05);
  figure.style.cssText += `;${look(item.state)}`;
  clearTimeout(item.timer);
  item.timer = setTimeout(() => {
    pending.delete(key);
    setState(scene, actor, { scale: item.state.scale ?? 1, rot: item.state.rot ?? 0 });
  }, 350);
  pending.set(key, item);
}

function onDragPortrait(event) {
  if (event.target.closest("[data-prop]")) return propDrag(event);
  const grip = event.target.closest("[data-handle]");
  if (grip && event.button === 0) return dragHandle(event, grip);
  const figure = event.target.closest(".movable");
  if (!figure || event.button !== 0 || event.target.closest(".cally-tools")) return;
  event.preventDefault();
  const free = !!figure.closest(".style-free");
  const area = figure.parentElement.getBoundingClientRect();
  const box = figure.getBoundingClientRect();
  const dx = event.clientX - box.left, dy = event.clientY - box.top;
  let changes;
  const clamp = v => Math.round(Math.min(92, Math.max(0, v)) * 10) / 10;
  const move = e => {
    const mx = e.clientX - event.clientX, my = e.clientY - event.clientY;
    if (!changes && Math.hypot(mx, my) < 5) return;
    figure.dataset.dragged = "1";
    if (free) {
      changes = { x: clamp((e.clientX - dx - area.left) / area.width * 100), y: clamp((e.clientY - dy - area.top) / area.height * 100) };
      figure.style.left = `${changes.x}%`;
      figure.style.top = `${changes.y}%`;
    } else {
      figure.style.pointerEvents = "none";
      figure.style.translate = `${mx}px ${my}px`;
      const zone = document.elementFromPoint(e.clientX, e.clientY)?.closest("#cally-stage [data-zone]");
      changes = { zi: zone ? Number(zone.dataset.zone) : null, mx, my };
    }
  };
  const up = async () => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    if (!changes) return;
    setTimeout(() => delete figure.dataset.dragged, 0);
    const scene = currentScene();
    const actor = game.actors.get(figure.dataset.actor);
    if (free) return setState(scene, actor, changes);
    figure.style.pointerEvents = "";
    // Stay under the pointer until the redraw, which glides from here; otherwise glide back
    if (changes.zi !== null && changes.zi !== zoneOf(stateOf(scene, actor), zonesOf(theatre(scene)))) return setState(scene, actor, { zi: changes.zi });
    figure.style.translate = "";
    if (!stillMotion()) slide(figure, changes.mx, changes.my);
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
}
