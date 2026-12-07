export const MODULE_ID = "neon-bazaar";

export const TYPES = {
  street: { icon: "fa-store", accent: "#ff7a2f" },
  online: { icon: "fa-globe", accent: "#3df2ff" },
  corporate: { icon: "fa-building", accent: "#d8dcf0" },
  blackmarket: { icon: "fa-skull", accent: "#ff2a6d" }
};

// Bargain result by margin over the DV (best match wins). Tweak freely.
export const HAGGLE_STEPS = [
  { margin: 10, pct: -0.3 },
  { margin: 5, pct: -0.2 },
  { margin: 0, pct: -0.1 }
];
// Failing by this much or more makes the seller raise the price.
export const SURCHARGE = { margin: -5, pct: 0.1 };

export function defaultShop(type = "street") {
  const dark = type === "blackmarket" || type === "street";
  return {
    id: foundry.utils.randomID(),
    name: game.i18n.localize("NB.NewShop"),
    type, machine: false, owner: "", img: "", greeting: "",
    markup: type === "blackmarket" ? 150 : 100,
    brand: TYPES[type].accent,
    published: false,
    appraise: { enabled: true, skill: dark ? "Streetwise" : "Business", dv: 13 },
    bargain: { enabled: type !== "corporate", skill: "Trading", dv: type === "blackmarket" ? 15 : 13 },
    items: {},
    log: {}
  };
}

export const getShops = () => foundry.utils.deepClone(game.settings.get(MODULE_ID, "shops") ?? {});
export const getShop = id => getShops()[id];

export async function saveShop(shop) {
  const all = getShops();
  all[shop.id] = shop;
  await game.settings.set(MODULE_ID, "shops", all);
}

export async function deleteShop(id) {
  const all = getShops();
  delete all[id];
  await game.settings.set(MODULE_ID, "shops", all);
}
