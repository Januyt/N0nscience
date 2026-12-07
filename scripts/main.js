import { MODULE_ID, getShops } from "./data.js";
import { SOCKET, handleRequest } from "./trade.js";
import { ShopApp } from "./shop-app.js";
import { BrowserApp, placeShop } from "./browser-app.js";

const refreshApps = () => {
  for (const app of foundry.applications.instances.values())
    if (app instanceof ShopApp || app instanceof BrowserApp) app.render();
};

function openShop(id) {
  const shop = getShops()[id];
  if (!shop || (!game.user.isGM && !shop.published)) return ui.notifications.warn(game.i18n.localize("NB.Missing"));
  ShopApp.open(id);
}

Hooks.once("init", () => {
  game.settings.register(MODULE_ID, "shops", {
    scope: "world", config: false, type: Object, default: {}, onChange: refreshApps
  });
  game.settings.register(MODULE_ID, "enforceFunds", {
    name: "NB.Settings.Funds", hint: "NB.Settings.FundsHint",
    scope: "world", config: true, type: Boolean, default: true
  });

  // Paste @Bazaar[shopId]{Label} into journals or chat to get a clickable link.
  CONFIG.TextEditor.enrichers.push({
    pattern: /@Bazaar\[([^\]]+)\](?:\{([^}]+)\})?/g,
    enricher: match => {
      const a = document.createElement("a");
      a.classList.add("nb-link");
      a.dataset.nbOpen = match[1];
      a.innerHTML = `<i class="fa-solid fa-link"></i> ${match[2] ?? "Shop"}`;
      return a;
    }
  });
});

Hooks.once("ready", () => {
  game.socket.on(SOCKET, req => {
    if (req.action === "notify" || game.user.id === game.users.activeGM?.id) handleRequest(req);
  });
  game.modules.get(MODULE_ID).api = { openBrowser: () => BrowserApp.show(), openShop, placeShop };

  document.body.addEventListener("click", ev => {
    const a = ev.target.closest("[data-nb-open]");
    if (!a) return;
    ev.preventDefault();
    openShop(a.dataset.nbOpen);
  });
});

// Double-click a placed shop tile on the canvas to open it.
Hooks.on("canvasReady", () => {
  const view = canvas.app.view;
  view.addEventListener("dblclick", ev => {
    if (canvas.tiles?.active) return;
    const p = canvas.canvasCoordinatesFromClient({ x: ev.clientX, y: ev.clientY });
    const tile = canvas.scene.tiles.find(t => {
      const id = t.getFlag(MODULE_ID, "shopId");
      return id && (!t.hidden || game.user.isGM) &&
        p.x >= t.x && p.x <= t.x + t.width && p.y >= t.y && p.y <= t.y + t.height;
    });
    if (tile) openShop(tile.getFlag(MODULE_ID, "shopId"));
  });
});

Hooks.on("getSceneControlButtons", controls => {
  const open = () => BrowserApp.show();
  if (Array.isArray(controls)) {
    controls.push({
      name: MODULE_ID, title: "NB.Title", icon: "fa-solid fa-sack-dollar", layer: "tokens", visible: true,
      tools: [{ name: "browse", title: "NB.Browse", icon: "fa-solid fa-shop", button: true, onClick: open }]
    });
  } else {
    controls[MODULE_ID] = {
      name: MODULE_ID, title: "NB.Title", icon: "fa-solid fa-sack-dollar", order: 99, activeTool: "browse",
      tools: { browse: { name: "browse", title: "NB.Browse", icon: "fa-solid fa-shop", order: 1, button: true, onChange: open } }
    };
  }
});
