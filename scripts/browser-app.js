import { MODULE_ID, TYPES, defaultShop, getShops, saveShop, deleteShop } from "./data.js";
import { ShopApp, sendLink, accentOf } from "./shop-app.js";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

export async function placeShop(shopId) {
  const scene = canvas.scene;
  if (!scene) return ui.notifications.warn(game.i18n.localize("NB.NoScene"));
  const shop = getShops()[shopId];
  const g = canvas.grid.size;
  const c = canvas.stage.pivot;
  await scene.createEmbeddedDocuments("Tile", [{
    texture: { src: shop.img || "icons/svg/item-bag.svg" },
    x: Math.round(c.x - g), y: Math.round(c.y - g), width: g * 2, height: g * 2,
    flags: { [MODULE_ID]: { shopId } }
  }]);
  ui.notifications.info(game.i18n.localize("NB.Placed"));
}

export class BrowserApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "nb-browser", classes: ["neon-bazaar", "nb-browser"],
    window: { title: "Neon Bazaar", resizable: true, icon: "fa-solid fa-sack-dollar" },
    position: { width: 560, height: 560 },
    actions: { open: BrowserApp.open, create: BrowserApp.create, remove: BrowserApp.remove, place: BrowserApp.place, send: BrowserApp.send }
  };
  static PARTS = { main: { template: `modules/${MODULE_ID}/templates/browser.hbs` } };

  static show() {
    const ex = foundry.applications.instances.get("nb-browser");
    return ex ? ex.render({ force: true }) : new BrowserApp().render({ force: true });
  }

  async _prepareContext() {
    const isGM = game.user.isGM;
    const shops = Object.values(getShops()).filter(s => isGM || s.published).map(s => ({
      ...s, accent: accentOf(s), icon: TYPES[s.type].icon, label: s.machine ? "NB.Machine" : `NB.Type.${s.type}`,
      count: Object.keys(s.items).length
    }));
    return {
      shops, isGM,
      typeChoices: Object.fromEntries(Object.keys(TYPES).map(t => [t, `NB.Type.${t}`]))
    };
  }

  static open(ev, t) { ShopApp.open(t.dataset.shop); }
  static async create() {
    const type = this.element.querySelector("[name=newType]").value;
    const shop = defaultShop(type);
    await saveShop(shop);
    ShopApp.open(shop.id).then(app => { app.editing = true; app.render(); });
  }
  static async remove(ev, t) {
    const ok = await foundry.applications.api.DialogV2.confirm({
      window: { title: game.i18n.localize("NB.Delete") }, content: `<p>${game.i18n.localize("NB.DeleteConfirm")}</p>`, rejectClose: false
    });
    if (ok) await deleteShop(t.dataset.shop);
  }
  static place(ev, t) { placeShop(t.dataset.shop); }
  static send(ev, t) { sendLink(t.dataset.shop); }
}
