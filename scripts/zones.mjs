import { M, t, esc, get } from "./common.mjs";

export const defaultZones = () => get("zoneNames").length ? get("zoneNames") : [t("ZoneClose"), t("ZoneNear"), t("ZoneFar")];

/* Settings window: how many zones, and what each is called. */
export class ZoneConfig extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: "cally-zones", tag: "form", window: { title: "CALLY.Zones" }, position: { width: 360 },
    form: {
      closeOnSubmit: true,
      handler: async function (event, form) {
        const names = [...form.querySelectorAll("[data-zone-name]")].map((input, i) => input.value.trim() || `${t("Zone")} ${i + 1}`);
        await game.settings.set(M, "zoneNames", names);
      }
    }
  };

  async _renderHTML() {
    const names = this.names ?? defaultZones();
    const root = document.createElement("div");
    root.innerHTML = `<label>${esc(t("ZoneCount"))} <input type="number" data-zone-count min="2" max="8" value="${names.length}"></label>
      ${names.map((name, i) => `<label>${esc(t("Zone"))} ${i + 1} <input type="text" data-zone-name value="${esc(name)}"></label>`).join("")}
      <button type="submit">${esc(t("Save"))}</button>`;
    root.querySelector("[data-zone-count]").addEventListener("change", event => {
      const count = Math.min(8, Math.max(2, Number(event.target.value) || 3));
      const typed = [...root.querySelectorAll("[data-zone-name]")].map(input => input.value);
      this.names = Array.from({ length: count }, (_, i) => typed[i] ?? `${t("Zone")} ${i + 1}`);
      this.render();
    });
    return root;
  }

  _replaceHTML(result, content) { content.replaceChildren(result); }
}
