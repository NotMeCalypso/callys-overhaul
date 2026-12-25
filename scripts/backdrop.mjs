/* A backdrop is stored as the scene's real background too, so Foundry shows the path, thumbnail and picture. */
import { M, theatre, setTheatre } from "./common.mjs";

const VIDEO = /\.(webm|mp4|m4v|ogv)(\?.*)?$/i;

function mediaSize(src) {
  return new Promise(resolve => {
    const video = VIDEO.test(src);
    const media = video ? document.createElement("video") : new Image();
    media[video ? "onloadedmetadata" : "onload"] = () => resolve({ width: media.videoWidth || media.naturalWidth || 1920, height: media.videoHeight || media.naturalHeight || 1080 });
    media.onerror = () => resolve({ width: 1920, height: 1080 });
    media.src = src;
  });
}

async function thumbnail(scene) {
  try {
    const { thumb } = await scene.createThumbnail();
    await scene.update({ thumb });
  } catch (err) { console.warn(`${M} | no thumbnail for ${scene.name}`, err); }
}

/* Data for a new scene that shows this picture. */
export async function sceneWithBackdrop(src) {
  if (!src) return {};
  return { ...await mediaSize(src), padding: 0, levels: [{ name: "Backdrop", background: { src } }] };
}

export async function setBackdrop(scene, src) {
  const level = (canvas?.scene === scene ? canvas.level : null) ?? scene.initialLevel;
  if (level) await scene.updateEmbeddedDocuments("Level", [{ _id: level.id, "background.src": src }]);
  else await scene.createEmbeddedDocuments("Level", [{ name: "Backdrop", background: { src } }]);
  await setTheatre(scene, { backdrop: src, useSceneBackground: true });
  await thumbnail(scene);
}

export { thumbnail };

/* Scenes made by earlier versions kept the picture only in module data. */
export async function repairBackdrops() {
  if (!game.users.activeGM?.isSelf) return;
  for (const scene of game.scenes) {
    const data = theatre(scene);
    if (!data.enabled || !data.backdrop || data.useSceneBackground || scene.initialLevel?.background?.src) continue;
    try { await setBackdrop(scene, data.backdrop); }
    catch (err) { console.warn(`${M} | could not repair ${scene.name}`, err); }
  }
}
