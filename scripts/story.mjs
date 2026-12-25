/* Fronts, moves, secrets and clues. */
import { M, t, esc, get, theatre, setTheatre } from "./common.mjs";

const { DialogV2 } = foundry.applications.api;
const FIELDS = {
  dw: [["cast", "FrontCast"], ["dangers", "Dangers"], ["portents", "Portents"], ["doom", "Doom"], ["stakes", "Stakes"]],
  aw: [["type", "ThreatType"], ["impulse", "Impulse"], ["portents", "Countdown"], ["moves", "CustomMoves"], ["stakes", "Stakes"]]
};
const btn = (action, id, icon, label) =>
  `<button type="button" data-do="${action}" data-id="${esc(id)}" aria-label="${esc(t(label))}" data-tooltip="${esc(t(label))}"><i class="fa-solid ${icon}"></i></button>`;
const lines = text => String(text ?? "").split("\n").map(s => s.trim()).filter(Boolean);
const save = (key, list) => game.settings.set(M, key, list);
const upsert = (key, item) => {
  const list = get(key);
  return save(key, list.some(x => x.id === item.id) ? list.map(x => x.id === item.id ? item : x) : [...list, item]);
};

const form = (title, content) => DialogV2.prompt({
  window: { title }, position: { width: 440 }, content,
  ok: { callback: (event, button) => Object.fromEntries(new FormData(button.form)) }, rejectClose: false
});
const input = (name, label, value) => `<label>${esc(t(label))}<input type="text" name="${name}" value="${esc(value)}"></label>`;
const area = (name, label, value) => `<label>${esc(t(label))}<textarea name="${name}" rows="3">${esc(value)}</textarea></label>`;

async function editFront(style, front = {}) {
  const fields = FIELDS[style].map(([key, label]) => key === "portents"
    ? area(key, label, (front.portents ?? []).join("\n")) : area(key, label, front[key] ?? "")).join("");
  const data = await form(t(style === "dw" ? "Front" : "Threat"), `<div class="cally-form">${input("name", "Name", front.name ?? "")}${fields}</div>`);
  if (!data?.name?.trim()) return;
  await upsert("fronts", { done: 0, ...front, ...data, style, portents: lines(data.portents), id: front.id ?? foundry.utils.randomID() });
}

async function editMove(move = {}) {
  const who = ["player", "gm"].map(v => `<option value="${v}" ${move.who === v ? "selected" : ""}>${esc(t(v === "gm" ? "GmMove" : "PlayerMove"))}</option>`).join("");
  const data = await form(t("Move"), `<div class="cally-form">${input("name", "Name", move.name ?? "")}
    <label>${esc(t("MoveFor"))}<select name="who">${who}</select></label>${area("text", "MoveText", move.text ?? "")}${input("formula", "Formula", move.formula ?? "")}</div>`);
  if (data?.name?.trim()) await upsert("moves", { ...data, id: move.id ?? foundry.utils.randomID() });
}

export async function useMove(id) {
  const move = get("moves").find(m => m.id === id);
  if (!move) return;
  const actor = game.user.character ?? canvas?.tokens?.controlled[0]?.actor;
  const speaker = ChatMessage.getSpeaker({ actor });
  const content = `<h3>${esc(move.name)}</h3><p>${esc(move.text).replaceAll("\n", "<br>")}</p>`;
  if (!move.formula?.trim()) return ChatMessage.create({ speaker, content });
  if (!Roll.validate(move.formula)) return ui.notifications.warn(t("BadFormula"));
  await new Roll(move.formula, actor?.getRollData() ?? {}).toMessage({ speaker, flavor: content, flags: { [M]: { labelled: true } } });
}

export async function openPlayerMoves() {
  const moves = get("moves").filter(m => m.who === "player");
  const choice = await DialogV2.wait({
    window: { title: t("Moves") }, position: { width: 360 }, content: "",
    buttons: moves.map(m => ({ action: m.id, label: esc(m.name) })), rejectClose: false
  });
  if (choice) await useMove(choice);
}

export async function addSecret(scene, kind, text) {
  await setTheatre(scene, { secrets: [...(theatre(scene).secrets ?? []), { id: foundry.utils.randomID(), kind, text, revealed: false }] });
}

export function storyHtml(data) {
  const secrets = (data.secrets ?? []).map(s => `<li class="${s.revealed ? "revealed" : ""}"><span><strong>${esc(t(s.kind === "clue" ? "Clue" : "Secret"))}:</strong> ${esc(s.text)}</span>
    ${btn("secretReveal", s.id, s.revealed ? "fa-eye" : "fa-eye-slash", s.revealed ? "Hide" : "Reveal")}${btn("secretRemove", s.id, "fa-xmark", "Delete")}</li>`).join("");
  const fronts = get("fronts").map(f => {
    const info = FIELDS[f.style].filter(([key]) => key !== "portents" && f[key]).map(([key, label]) => `<p><strong>${esc(t(label))}:</strong> ${esc(f[key])}</p>`).join("");
    const steps = f.portents.map((p, i) => `<label class="check"><input type="checkbox" data-front="${esc(f.id)}" data-step="${i}" ${i < f.done ? "checked" : ""}> ${esc(p)}</label>`).join("");
    return `<details data-key="${esc(f.id)}"><summary>${esc(f.name)} (${Math.min(f.done, f.portents.length)}/${f.portents.length})</summary>${info}${steps}
      <div class="cally-row">${btn("frontEdit", f.id, "fa-pen", "Edit")}${btn("frontRemove", f.id, "fa-trash", "Delete")}</div></details>`;
  }).join("");
  const moves = get("moves").map(m => `<details data-key="${esc(m.id)}"><summary>${esc(m.name)} · ${esc(t(m.who === "gm" ? "GmMove" : "PlayerMove"))}</summary><p>${esc(m.text)}</p>
      <div class="cally-row">${btn("moveUse", m.id, "fa-dice", "PostMove")}${btn("moveEdit", m.id, "fa-pen", "Edit")}${btn("moveRemove", m.id, "fa-trash", "Delete")}</div></details>`).join("");
  const add = (action, label) => `<button type="button" data-do="${action}"><i class="fa-solid fa-plus"></i> ${esc(t(label))}</button>`;
  return `${data.enabled ? `<details data-key="secrets"><summary>${esc(t("SecretsClues"))}</summary><ul class="cally-list">${secrets}</ul></details>` : ""}
    <details data-key="fronts"><summary>${esc(t("Fronts"))}</summary>${fronts}${add("frontDW", "Front")}${add("frontAW", "Threat")}</details>
    <details data-key="moves"><summary>${esc(t("Moves"))}</summary>${moves}${add("moveAdd", "Move")}</details>`;
}

export async function storyAction(action, id, scene) {
  if (action === "frontDW") return editFront("dw");
  if (action === "frontAW") return editFront("aw");
  if (action === "moveAdd") return editMove();
  if (action === "moveUse") return useMove(id);
  if (action === "moveEdit") return editMove(get("moves").find(m => m.id === id));
  if (action === "frontEdit") {
    const front = get("fronts").find(f => f.id === id);
    return editFront(front.style, front);
  }
  if (action === "frontRemove" || action === "moveRemove") {
    const key = action === "frontRemove" ? "fronts" : "moves";
    const yes = await DialogV2.confirm({ window: { title: t("Delete") }, content: `<p>${esc(t("DeleteConfirm"))}</p>`, rejectClose: false });
    if (yes) await save(key, get(key).filter(x => x.id !== id));
    return;
  }
  const secrets = theatre(scene).secrets ?? [];
  if (action === "secretRemove") return setTheatre(scene, { secrets: secrets.filter(s => s.id !== id) });
  if (action === "secretReveal") {
    const found = secrets.find(s => s.id === id);
    await setTheatre(scene, { secrets: secrets.map(s => s.id === id ? { ...s, revealed: !s.revealed } : s) });
    if (!found.revealed) await ChatMessage.create({ content: `<p><strong>${esc(t(found.kind === "clue" ? "Clue" : "Secret"))}:</strong> ${esc(found.text)}</p>` });
  }
}

export const setFrontStep = (id, done) => save("fronts", get("fronts").map(f => f.id === id ? { ...f, done } : f));
