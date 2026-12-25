/* GM-requested rolls and outcome labels (totals, counted successes, or highest die). */
import { M, t, esc, get } from "./common.mjs";

const DEFAULTS = { mode: "none", all: false, target: 5, partial: 7, success: 10, missLabel: "", partialLabel: "", successLabel: "" };
const PRESETS = { total: { partial: 7, success: 10 }, count: { partial: 1, success: 3 }, highest: { partial: 4, success: 6 } };
export const outcomeSettings = () => ({ ...DEFAULTS, ...get("outcomes") });

export function outcomeOf(roll, config = outcomeSettings()) {
  if (config.mode === "none") return null;
  const dice = roll.dice.flatMap(d => d.results.filter(r => r.active !== false).map(r => r.result));
  if (config.mode !== "total" && !dice.length) return null;
  const value = config.mode === "total" ? roll.total
    : config.mode === "count" ? dice.filter(n => n >= config.target).length : Math.max(...dice);
  const tier = value >= config.success ? "success" : value >= config.partial ? "partial" : "miss";
  const label = config[`${tier}Label`] || t({ miss: "Miss", partial: "Partial", success: "Success" }[tier]);
  return { tier, value, label: config.mode === "count" ? `${label} (${value})` : label };
}

export async function rollFor(formula, flavor) {
  if (!Roll.validate(formula)) return ui.notifications.warn(t("BadFormula"));
  const actor = game.user.character ?? canvas?.tokens?.controlled[0]?.actor;
  await new Roll(formula, actor?.getRollData() ?? {}).toMessage(
    { speaker: ChatMessage.getSpeaker({ actor }), flavor, flags: { [M]: { labelled: true } } });
}

export async function requestRoll() {
  const players = game.users.filter(u => !u.isGM && u.active);
  if (!players.length) return ui.notifications.warn(t("NoPlayers"));
  const data = await foundry.applications.api.DialogV2.prompt({
    window: { title: t("AskRoll") }, position: { width: 380 },
    content: `<div class="cally-form"><label>${esc(t("RollFor"))}<input type="text" name="label" autofocus></label>
      <label>${esc(t("Formula"))}<input type="text" name="formula" value="2d6"></label>
      ${players.map(u => `<label class="cally-check"><input type="checkbox" name="user" value="${u.id}" checked> ${esc(u.character?.name ?? u.name)}</label>`).join("")}</div>`,
    ok: { callback: (event, button) => {
      const form = new FormData(button.form);
      return { label: form.get("label").trim(), formula: form.get("formula").trim(), users: form.getAll("user") };
    } }, rejectClose: false
  });
  if (!data?.users.length) return;
  if (!Roll.validate(data.formula)) return ui.notifications.warn(t("BadFormula"));
  data.label ||= t("AskRoll");
  await ChatMessage.create({ content: `<p><strong>${esc(data.label)}</strong> (${esc(data.formula)})</p>`, flags: { [M]: { request: data } } });
}

/* Adds the Roll button to requests and the outcome label to rolls. */
function decorate(message, html) {
  const content = html.querySelector(".message-content");
  if (!content) return;
  const request = message.getFlag(M, "request");
  if (request?.users.includes(game.user.id)) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = t("Roll");
    button.addEventListener("click", () => rollFor(request.formula, esc(request.label)));
    content.append(button);
  }
  if (!message.rolls.length || !(message.getFlag(M, "labelled") || outcomeSettings().all)) return;
  if (!message.isContentVisible) return;
  const outcome = outcomeOf(message.rolls[0]);
  if (outcome) content.insertAdjacentHTML("beforeend", `<div class="cally-outcome ${outcome.tier}">${esc(outcome.label)}</div>`);
}

export function registerRollHooks() {
  Hooks.on("renderChatMessageHTML", decorate);
  // Asked players also get a prompt straight away
  Hooks.on("createChatMessage", async message => {
    const request = message.getFlag(M, "request");
    if (!request?.users.includes(game.user.id)) return;
    const yes = await foundry.applications.api.DialogV2.confirm({
      window: { title: request.label }, content: `<p>${esc(t("RollNow", { formula: request.formula }))}</p>`,
      yes: { label: "CALLY.Roll" }, no: { label: "CALLY.Later" }, rejectClose: false
    });
    if (yes) await rollFor(request.formula, esc(request.label));
  });
}

export class OutcomeConfig extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: "cally-outcomes", tag: "form", window: { title: "CALLY.Outcomes" }, position: { width: 400 },
    form: {
      closeOnSubmit: true,
      handler: async function (event, form) {
        const data = Object.fromEntries(new FormData(form));
        await game.settings.set(M, "outcomes", { ...data, all: !!data.all,
          target: Number(data.target), partial: Number(data.partial), success: Number(data.success) });
      }
    }
  };

  async _renderHTML() {
    const c = this.draft ?? outcomeSettings();
    const root = document.createElement("div");
    root.className = "cally-form";
    const num = (name, label) => `<label>${esc(t(label))}<input type="number" name="${name}" value="${Number(c[name])}"></label>`;
    const text = (name, label) => `<label>${esc(t(label))}<input type="text" name="${name}" value="${esc(c[name])}" placeholder="${esc(t(label))}"></label>`;
    root.innerHTML = `<label>${esc(t("OutcomeMode"))}<select name="mode">${[["none", "ModeNone"], ["total", "ModeTotal"], ["count", "ModeCount"], ["highest", "ModeHighest"]]
        .map(([v, l]) => `<option value="${v}" ${c.mode === v ? "selected" : ""}>${esc(t(l))}</option>`).join("")}</select></label>
      <div ${c.mode === "count" ? "" : "hidden"}>${num("target", "DieTarget")}</div>
      ${num("partial", "PartialFrom")}${num("success", "SuccessFrom")}
      ${text("missLabel", "Miss")}${text("partialLabel", "Partial")}${text("successLabel", "Success")}
      <label class="cally-check"><input type="checkbox" name="all" ${c.all ? "checked" : ""}> ${esc(t("LabelAll"))}</label>
      <button type="submit">${esc(t("Save"))}</button>`;
    root.querySelector('[name="mode"]').addEventListener("change", event => {
      const data = Object.fromEntries(new FormData(this.element));
      this.draft = { ...c, ...data, all: !!data.all, mode: event.target.value, ...PRESETS[event.target.value] };
      this.render();
    });
    return root;
  }

  _replaceHTML(result, content) { content.replaceChildren(result); }
}
