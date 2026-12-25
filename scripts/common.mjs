export const M = "callys-overhaul";
export const SILHOUETTE = "icons/svg/mystery-man.svg";
export const t = (k, d) => d ? game.i18n.format(`CALLY.${k}`, d) : game.i18n.localize(`CALLY.${k}`);
export const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
export const get = k => game.settings.get(M, k);
export const theatre = scene => scene?.getFlag(M, "theatre") ?? {};
export const setTheatre = (scene, data) => scene.update(Object.fromEntries(
  Object.entries(data).map(([k, v]) => [`flags.${M}.theatre.${k}`, v])));
export const picker = () => foundry.applications.apps.FilePicker.implementation;

const words = s => String(s).normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 2);

/** Best filename match for the text inside a folder (up to two levels of subfolders), or null. */
export async function matchFile(folder, text, pattern = /\.(png|jpe?g|webp|avif|gif|svg|webm|mp4)$/i) {
  if (!folder) return null;
  const want = new Set(words(text));
  let best = null, score = 0;
  async function walk(path, depth) {
    const result = await picker().browse("data", path);
    for (const file of result.files) {
      if (!pattern.test(file)) continue;
      const n = words(decodeURIComponent(file.split("/").pop()).replace(/\.\w+$/, "")).filter(w => want.has(w)).length;
      if (n > score) [best, score] = [file, n];
    }
    if (depth < 2) for (const dir of result.dirs) await walk(dir, depth + 1);
  }
  try { await walk(folder, 0); }
  catch (err) { console.warn(`${M} | could not read folder`, err); }
  return best;
}
