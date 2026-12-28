/* Pasted images and clips: upload as WebP or WebM, show on the stage with a name plate, convert later. */
import { M, t, esc, get, theatre, setTheatre, picker } from "./common.mjs";
import { currentScene, button } from "./stage.mjs";
import { createPlace, actorType } from "./tab.mjs";
import { setBackdrop } from "./backdrop.mjs";
import { addToCast } from "./stage.mjs";

const { DialogV2 } = foundry.applications.api;
const VIDEO = /\.webm(\?.*)?$/i;
const list = scene => theatre(scene).props ?? [];
const save = (scene, props) => setTheatre(scene, { props });
const patch = (id, changes, scene = currentScene()) => save(scene, list(scene).map(p => p.id === id ? { ...p, ...changes } : p));
const sized = v => Math.round(Math.min(4, Math.max(0.3, v)) * 100) / 100;
const pointer = { x: null, y: null };

export const pasteFolder = () => get("pasteFolder") || `worlds/${game.world.id}/pasted`;

export async function upload(blob, extension) {
  const folder = pasteFolder();
  let built = "";
  for (const part of folder.split("/")) {
    built = built ? `${built}/${part}` : part;
    try { await picker().createDirectory("data", built); } catch (err) { /* already there */ }
  }
  const file = new File([blob], `pasted-${Date.now()}.${extension}`, { type: blob.type });
  const result = await picker().upload("data", folder, file, {}, { notify: false });
  if (!result?.path) throw new Error(t("UploadFailed"));
  return result.path;
}

const toBlob = canvas => new Promise(resolve => canvas.toBlob(resolve, "image/webp", 0.92));

async function toWebp(file) {
  const bitmap = await createImageBitmap(file);
  const canvas = Object.assign(document.createElement("canvas"), { width: bitmap.width, height: bitmap.height });
  canvas.getContext("2d").drawImage(bitmap, 0, 0);
  return toBlob(canvas);
}

/* Records whatever the draw function paints, in real time. */
async function record(width, height, play) {
  const canvas = Object.assign(document.createElement("canvas"), { width, height });
  const context = canvas.getContext("2d");
  const recorder = new MediaRecorder(canvas.captureStream(30), { mimeType: "video/webm" });
  const chunks = [];
  recorder.ondataavailable = e => chunks.push(e.data);
  const done = new Promise(resolve => recorder.onstop = resolve);
  recorder.start();
  try { await play(context); } finally { recorder.stop(); }
  await done;
  return new Blob(chunks, { type: "video/webm" });
}

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

/* Returns the blob and extension to upload for one clipboard file. */
async function convert(file) {
  if (file.type === "video/webm") return [file, "webm"];
  if (file.type.startsWith("video/")) {
    const video = Object.assign(document.createElement("video"), { src: URL.createObjectURL(file), muted: true, playsInline: true });
    await new Promise((resolve, reject) => { video.onloadeddata = resolve; video.onerror = () => reject(new Error(t("CannotRead"))); });
    const blob = await record(video.videoWidth, video.videoHeight, async context => {
      await video.play();
      while (!video.ended) { context.drawImage(video, 0, 0); await wait(33); }
    });
    URL.revokeObjectURL(video.src);
    return [blob, "webm"];
  }
  if (file.type === "image/gif" && window.ImageDecoder) {
    const decoder = new ImageDecoder({ data: await file.arrayBuffer(), type: file.type });
    await decoder.tracks.ready;
    await decoder.completed;
    const frames = decoder.tracks.selectedTrack.frameCount;
    if (frames > 1) {
      const first = (await decoder.decode({ frameIndex: 0 })).image;
      const blob = await record(first.displayWidth, first.displayHeight, async context => {
        for (let i = 0; i < frames; i++) {
          const { image } = await decoder.decode({ frameIndex: i });
          context.clearRect(0, 0, context.canvas.width, context.canvas.height);
          context.drawImage(image, 0, 0);
          await wait((image.duration ?? 100000) / 1000);
          image.close();
        }
      });
      return [blob, "webm"];
    }
  }
  return [await toWebp(file), "webp"];
}

export async function addPasted(files) {
  const scene = currentScene();
  const area = document.querySelector("#cally-stage .cally-content")?.getBoundingClientRect();
  const at = (value, start, size, fallback) => value === null || !size ? fallback : Math.round(Math.min(85, Math.max(0, (value - start) / size * 100)) * 10) / 10;
  for (const file of files) {
    try {
      ui.notifications.info(t("Pasting"));
      const src = await upload(...await convert(file));
      const props = list(scene);
      await save(scene, [...props, { id: foundry.utils.randomID(), src, name: `${t("Pasted")} ${props.length + 1}`,
        x: at(pointer.x, area?.left, area?.width, 35), y: at(pointer.y, area?.top, area?.height, 30), scale: 1, rot: 0, flip: false, hidden: false }]);
    } catch (err) {
      console.error(`${M} | paste failed`, err);
      ui.notifications.error(`${t("PasteFailed")} ${err.message}`, { permanent: true });
    }
  }
}

export function registerPaste() {
  window.addEventListener("pointermove", e => { pointer.x = e.clientX; pointer.y = e.clientY; }, { passive: true });
  // Capture phase, so theatre scenes get the paste before Foundry's canvas does
  window.addEventListener("paste", event => {
    if (!game.ready || !game.user.isGM || !document.body.classList.contains("cally-theatre")) return;
    if (event.target.closest?.("input, textarea, [contenteditable], prose-mirror")) return;
    const files = [...(event.clipboardData?.files ?? [])].filter(f => /^(image|video)\//.test(f.type));
    if (!files.length) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    addPasted(files);
  }, true);
}

export function propsHtml(scene) {
  const gm = game.user.isGM;
  const handle = (kind, icon, label) => `<button type="button" class="cally-handle ${kind}" data-handle="${kind}" aria-label="${esc(t(label))}" data-tooltip="${esc(t(label))}"><i class="fa-solid ${icon}"></i></button>`;
  return list(scene).filter(p => gm || !p.hidden).map(p => {
    const media = VIDEO.test(p.src) ? `<video src="${esc(p.src)}" autoplay loop muted playsinline></video>` : `<img src="${esc(p.src)}" alt="${esc(p.name)}" draggable="false">`;
    const tools = gm ? `<div class="cally-tools">${button("flip", "fa-left-right", "Flip", p.flip)}${button("rename", "fa-pen", "Rename")}${button("turn", "fa-shapes", "TurnInto")}${button("hide", p.hidden ? "fa-eye-slash" : "fa-eye", p.hidden ? "Reveal" : "Hide")}${button("remove", "fa-xmark", "Remove")}</div>` : "";
    return `<figure class="cally-portrait cally-prop ${p.hidden ? "hidden-npc" : ""} ${gm ? "movable" : ""}" data-prop="${esc(p.id)}"
      style="left:${Number(p.x)}%;top:${Number(p.y)}%;--s:${Number(p.scale)};--r:${Number(p.rot)}deg;--f:${p.flip ? -1 : 1}">
      <div class="cally-art">${media}${gm ? handle("spin", "fa-rotate", "DragSpin") + handle("resize", "fa-up-right-and-down-left-from-center", "DragResize") : ""}</div>
      <figcaption><strong>${esc(p.name)}</strong></figcaption>${tools}</figure>`;
  }).join("");
}

/* Still picture for documents that cannot use a video as their image. */
async function poster(src) {
  if (!VIDEO.test(src)) return src;
  const video = Object.assign(document.createElement("video"), { src, muted: true, crossOrigin: "anonymous" });
  await new Promise((resolve, reject) => { video.onloadeddata = resolve; video.onerror = () => reject(new Error(t("CannotRead"))); });
  const canvas = Object.assign(document.createElement("canvas"), { width: video.videoWidth, height: video.videoHeight });
  canvas.getContext("2d").drawImage(video, 0, 0);
  return upload(await toBlob(canvas), "webp");
}

async function turnInto(scene, prop) {
  const choice = await DialogV2.wait({ window: { title: t("TurnInto") }, position: { width: 420 }, content: `<p>${esc(prop.name)}</p>`,
    buttons: [{ action: "actor", label: "CALLY.ToActor" }, { action: "item", label: "CALLY.ToItem" }, { action: "scene", label: "CALLY.NewScene" }, { action: "backdrop", label: "CALLY.ToBackdrop" }], rejectClose: false });
  const without = () => save(scene, list(scene).filter(p => p.id !== prop.id));
  if (choice === "actor") {
    const img = await poster(prop.src);
    const actor = await Actor.create({ name: prop.name, type: actorType(), img, prototypeToken: { texture: { src: prop.src } } });
    await without();
    await addToCast(actor, scene);
  } else if (choice === "item") {
    const types = Item.TYPES.filter(type => type !== "base");
    const type = await DialogV2.prompt({ window: { title: t("ToItem") },
      content: `<select name="type" aria-label="${esc(t("ToItem"))}">${types.map(x => `<option value="${esc(x)}">${esc(game.i18n.localize(CONFIG.Item.typeLabels?.[x] ?? x))}</option>`).join("")}</select>`,
      ok: { callback: (e, b) => b.form.elements.type.value }, rejectClose: false });
    if (!type) return;
    await Item.create({ name: prop.name, type, img: await poster(prop.src) });
    ui.notifications.info(t("Created", { name: prop.name }));
  } else if (choice === "scene") {
    await createPlace(prop.name, false, prop.src);
    ui.notifications.info(t("Created", { name: prop.name }));
  } else if (choice === "backdrop") {
    await setBackdrop(scene, prop.src);
    await without();
  }
}

export async function propAction(action, id) {
  if (!game.user.isGM) return;
  const scene = currentScene();
  const prop = list(scene).find(p => p.id === id);
  if (!prop) return;
  if (action === "flip") return patch(id, { flip: !prop.flip }, scene);
  if (action === "hide") return patch(id, { hidden: !prop.hidden }, scene);
  if (action === "remove") return save(scene, list(scene).filter(p => p.id !== id)); // the uploaded file is kept
  if (action === "turn") return turnInto(scene, prop).catch(err => ui.notifications.error(err.message));
  if (action === "rename") {
    const name = await DialogV2.prompt({ window: { title: t("Rename") }, content: `<input type="text" name="name" value="${esc(prop.name)}" aria-label="${esc(t("Name"))}" autofocus>`,
      ok: { callback: (e, b) => b.form.elements.name.value.trim() }, rejectClose: false });
    if (name) await patch(id, { name }, scene);
  }
}

export function propStep(id, kind, step) {
  const prop = list(currentScene()).find(p => p.id === id);
  if (!prop || !game.user.isGM) return;
  return patch(id, kind === "resize" ? { scale: sized(prop.scale + step * 0.1) } : { rot: (prop.rot + step * 15 + 360) % 360 });
}

/* Drag to move; drag the handles to resize or spin. */
export function propDrag(event) {
  const figure = event.target.closest("[data-prop]");
  const grip = event.target.closest("[data-handle]");
  if (!game.user.isGM || event.button !== 0 || event.target.closest(".cally-tools")) return;
  event.preventDefault();
  const scene = currentScene();
  const prop = list(scene).find(p => p.id === figure.dataset.prop);
  const area = figure.parentElement.getBoundingClientRect();
  const box = figure.querySelector(".cally-art").getBoundingClientRect();
  const cx = box.left + box.width / 2, cy = box.top + box.height / 2;
  const distance = e => Math.hypot(e.clientX - cx, e.clientY - cy);
  const angle = e => Math.atan2(e.clientY - cy, e.clientX - cx) * 180 / Math.PI;
  const start = { distance: Math.max(20, distance(event)), angle: angle(event) };
  const clamp = v => Math.round(Math.min(92, Math.max(0, v)) * 10) / 10;
  let changes;
  const move = e => {
    if (!changes && Math.hypot(e.clientX - event.clientX, e.clientY - event.clientY) < 4) return;
    if (grip?.dataset.handle === "resize") changes = { scale: sized(prop.scale * distance(e) / start.distance) };
    else if (grip) {
      let turned = prop.rot + angle(e) - start.angle;
      if (e.shiftKey) turned = Math.round(turned / 15) * 15;
      changes = { rot: (Math.round(turned) + 360) % 360 };
    } else changes = { x: clamp(prop.x + (e.clientX - event.clientX) / area.width * 100), y: clamp(prop.y + (e.clientY - event.clientY) / area.height * 100) };
    if (changes.scale) figure.style.setProperty("--s", changes.scale);
    else if (changes.rot !== undefined) figure.style.setProperty("--r", `${changes.rot}deg`);
    else Object.assign(figure.style, { left: `${changes.x}%`, top: `${changes.y}%` });
  };
  const up = async () => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", up);
    if (changes) await patch(prop.id, changes, scene);
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", up);
}
