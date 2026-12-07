import { MODULE_ID, TYPES, getShop, saveShop } from "./data.js";
import { request, unitPrice, getFunds, isInfinite } from "./trade.js";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
const TE = () => foundry.applications?.ux?.TextEditor?.implementation ?? TextEditor;
export function pickImage(cb) {
  const FP = foundry.applications?.apps?.FilePicker?.implementation ?? FilePicker;
  new FP({ type: "image", callback: cb }).browse();
}
export const accentOf = shop => (shop.type === "corporate" ? shop.brand : TYPES[shop.type].accent);

export class ShopApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    classes: ["neon-bazaar"],
    window: { title: "Neon Bazaar", resizable: true, icon: "fa-solid fa-sack-dollar" },
    position: { width: 920, height: 680 },
    actions: {
      toggleEdit: ShopApp.toggleEdit, buy: ShopApp.buy, appraise: ShopApp.appraise, haggle: ShopApp.haggle,
      pickImage: ShopApp.pickShopImage, removeItem: ShopApp.removeItem, resetLog: ShopApp.resetLog,
      copyLink: ShopApp.copyLink, sendLink: ShopApp.sendLink
    }
  };
  static PARTS = { main: { template: `modules/${MODULE_ID}/templates/shop.hbs` } };

  static open(shopId) {
    const id = `nb-shop-${shopId}`;
    const existing = foundry.applications.instances.get(id);
    return existing ? existing.render({ force: true }) : new ShopApp({ id, shopId }).render({ force: true });
  }

  constructor(options = {}) {
    super(options);
    this.shopId = options.shopId;
    this.editing = false;
  }

  get title() { return getShop(this.shopId)?.name ?? "Neon Bazaar"; }

  #actors() {
    return game.actors.filter(a => a.isOwner && (game.user.isGM ? a.hasPlayerOwner : true));
  }

  async _prepareContext() {
    const shop = getShop(this.shopId);
    if (!shop) return { missing: true };
    const isGM = game.user.isGM;
    const actors = this.#actors();
    if (!actors.some(a => a.id === this.actorId)) this.actorId = (game.user.character ?? actors[0])?.id;
    const actor = game.actors.get(this.actorId);
    const funds = getFunds(actor);
    const canAppraise = !shop.machine && shop.appraise.enabled;
    const canHaggle = !shop.machine && shop.bargain.enabled;
    const items = Object.values(shop.items).map(i => {
      const k = shop.log[`${this.actorId}:${i.id}`] ?? {};
      const inf = isInfinite(shop, i);
      const price = unitPrice(shop, i, this.actorId);
      const listPrice = unitPrice(shop, i, this.actorId, false);
      return {
        ...i, basePrice: i.price, price, listPrice, haggled: price !== listPrice,
        inf, soldOut: !inf && i.qty < 1,
        appraised: !!k.appraised, showHot: i.hot && (k.appraised || isGM),
        showNote: i.note && (k.appraised || isGM), showTrue: i.trueValue != null && (k.appraised || isGM),
        canAppraise: canAppraise && !k.appraiseTried, canHaggle: canHaggle && !k.haggleTried
      };
    });
    return {
      shop, items, isGM, editing: this.editing && isGM, actor, actors, funds, accent: accentOf(shop),
      actorOptions: Object.fromEntries(actors.map(a => [a.id, a.name])),
      typeIcon: TYPES[shop.type].icon, typeLabel: `NB.Type.${shop.type}`,
      typeChoices: Object.fromEntries(Object.keys(TYPES).map(t => [t, `NB.Type.${t}`])),
      isStreet: shop.type === "street", isCorp: shop.type === "corporate",
      canAppraise, canHaggle,
      skills: ["Trading", "Business", "Streetwise", "Persuasion", "Conversation", "Bribery", "Education",
        "Electronics/Security Tech", "Local Expert", "Perception", "Human Perception"]
    };
  }

  _onRender() {
    const el = this.element;
    el.style.setProperty("--nb-accent", accentOf(getShop(this.shopId) ?? { type: "street" }));
    el.querySelectorAll("[data-field]").forEach(i => i.addEventListener("change", ev => this.#onField(ev)));
    el.querySelector(".nb-actor")?.addEventListener("change", ev => { this.actorId = ev.target.value; this.render(); });
    const dz = el.querySelector(".nb-dropzone.is-editing");
    if (dz) {
      dz.addEventListener("dragover", e => e.preventDefault());
      dz.addEventListener("drop", e => this.#onDrop(e));
    }
  }

  async #onField(ev) {
    const el = ev.target;
    const v = el.type === "checkbox" ? el.checked : el.type === "number" ? (el.value === "" ? null : Number(el.value)) : el.value;
    const shop = getShop(this.shopId);
    foundry.utils.setProperty(shop, el.dataset.field, v);
    if (el.dataset.field === "type") { shop.brand = TYPES[v].accent; if (v === "corporate") shop.bargain.enabled = false; }
    await saveShop(shop);
  }

  async #onDrop(ev) {
    ev.preventDefault();
    const data = TE().getDragEventData(ev);
    if (data?.type !== "Item") return;
    const doc = await fromUuid(data.uuid);
    if (!doc) return;
    const snap = doc.toObject();
    delete snap._id;
    const shop = getShop(this.shopId);
    const id = foundry.utils.randomID();
    shop.items[id] = {
      id, name: doc.name, img: doc.img, data: snap,
      price: Number(doc.system?.price?.market ?? 0), qty: 1, hot: false, note: "", trueValue: null
    };
    await saveShop(shop);
  }

  static toggleEdit() { this.editing = !this.editing; this.render(); }
  static buy(ev, t) { request({ action: "buy", shopId: this.shopId, itemId: t.dataset.item, actorId: this.actorId }); }
  static appraise(ev, t) { request({ action: "appraise", shopId: this.shopId, itemId: t.dataset.item, actorId: this.actorId }); }
  static haggle(ev, t) { request({ action: "haggle", shopId: this.shopId, itemId: t.dataset.item, actorId: this.actorId }); }

  static pickShopImage() {
    pickImage(async path => { const s = getShop(this.shopId); s.img = path; await saveShop(s); });
  }
  static async removeItem(ev, t) {
    const s = getShop(this.shopId);
    delete s.items[t.dataset.item];
    await saveShop(s);
  }
  static async resetLog() {
    const s = getShop(this.shopId);
    s.log = {};
    await saveShop(s);
    ui.notifications.info(game.i18n.localize("NB.ResetDone"));
  }
  static copyLink() {
    const s = getShop(this.shopId);
    game.clipboard.copyPlainText(`@Bazaar[${s.id}]{${s.name}}`);
    ui.notifications.info(game.i18n.localize("NB.LinkCopied"));
  }
  static sendLink() { sendLink(this.shopId); }
}

export async function sendLink(shopId) {
  const shop = getShop(shopId);
  const users = game.users.filter(u => !u.isGM);
  const content = `<div class="nb-send">${users.map(u =>
    `<label><input type="checkbox" name="u" value="${u.id}" checked> ${u.name}</label>`).join("")}</div>`;
  const ids = await foundry.applications.api.DialogV2.prompt({
    window: { title: game.i18n.localize("NB.SendTo") }, content, rejectClose: false,
    ok: { label: game.i18n.localize("NB.SendLink"), callback: (ev, btn) =>
      Array.from(btn.form.querySelectorAll("input[name=u]:checked")).map(e => e.value) }
  });
  if (!ids?.length) return;
  await ChatMessage.create({
    whisper: ids.length === users.length ? [] : ids,
    content: `<div class="nb-chat"><a class="nb-link" data-nb-open="${shop.id}"><i class="fa-solid fa-link"></i> ${shop.name}</a></div>`
  });
}
