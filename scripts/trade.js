import { MODULE_ID, getShop, saveShop, HAGGLE_STEPS, SURCHARGE } from "./data.js";

export const SOCKET = `module.${MODULE_ID}`;
const T = (k, d) => (d ? game.i18n.format(k, d) : game.i18n.localize(k));

export const isInfinite = (shop, item) => shop.type === "corporate" || item.qty == null;

export function unitPrice(shop, item, actorId, withHaggle = true) {
  let p = (Number(item.price) || 0) * ((Number(shop.markup) || 0) / 100);
  const k = shop.log?.[`${actorId}:${item.id}`];
  if (withHaggle && k?.haggle != null) p *= 1 + k.haggle;
  return Math.max(0, Math.round(p));
}

// Reads Eurobucks from the Cyberpunk RED sheet. Returns null if the path is not found.
export function getFunds(actor) {
  const v = actor?.system?.wealth?.value;
  return v == null ? null : Number(v);
}

function skillBonus(actor, name) {
  const sk = actor.items.find(i => i.type === "skill" && i.name.toLowerCase() === String(name).toLowerCase());
  if (!sk) return { base: 0, found: false };
  const stat = actor.system?.stats?.[sk.system?.stat]?.value ?? 0;
  return { base: Number(sk.system?.level ?? 0) + Number(stat), found: true };
}

// STAT + skill + 1d10, with the RED critical rule (10 adds a d10, 1 subtracts one).
async function check(actor, skill, dv) {
  const { base } = skillBonus(actor, skill);
  const first = await new Roll("1d10").evaluate();
  const rolls = [first];
  let extra = 0;
  if (first.total === 10 || first.total === 1) {
    const r = await new Roll("1d10").evaluate();
    rolls.push(r);
    extra = first.total === 10 ? r.total : -r.total;
  }
  const total = base + first.total + extra;
  return { total, margin: total - dv, rolls, base, die: first.total, extra };
}

async function post(actor, skill, res, text) {
  const dice = res.extra ? `${res.die} ${res.extra > 0 ? "+" : "−"} ${Math.abs(res.extra)}` : `${res.die}`;
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    rolls: res.rolls,
    sound: CONFIG.sounds.dice,
    content: `<div class="nb-chat"><strong>${skill}</strong>: ${res.base} + d10 (${dice}) = <strong>${res.total}</strong><br>${actor.name} ${text}</div>`
  });
}

function notify(userId, msg, type = "warn") {
  if (userId === game.user.id) ui.notifications[type](msg);
  else game.socket.emit(SOCKET, { action: "notify", userId, msg, type });
}

// Player-side entry point. The GM client resolves the trade.
export function request(req) {
  req.userId = game.user.id;
  if (game.user.isGM) return handleRequest(req);
  if (!game.users.activeGM) return ui.notifications.warn(T("NB.NoGM"));
  game.socket.emit(SOCKET, req);
}

export async function handleRequest(req) {
  if (req.action === "notify") {
    if (req.userId === game.user.id) ui.notifications[req.type ?? "info"](req.msg);
    return;
  }
  if (!game.user.isGM) return;
  const user = game.users.get(req.userId);
  const shop = getShop(req.shopId);
  const actor = game.actors.get(req.actorId);
  if (!user || !shop || !actor) return;
  const tell = (msg, type = "warn") => notify(req.userId, msg, type);
  if (!user.isGM && (!shop.published || !actor.testUserPermission(user, "OWNER"))) return tell(T("NB.Denied"));
  const item = shop.items[req.itemId];
  if (!item) return tell(T("NB.Gone"));
  const log = (shop.log[`${actor.id}:${item.id}`] ??= {});
  const inf = isInfinite(shop, item);

  if (req.action === "appraise") {
    if (shop.machine || !shop.appraise.enabled) return;
    if (log.appraiseTried) return tell(T("NB.AlreadyTried"));
    const res = await check(actor, shop.appraise.skill, shop.appraise.dv);
    log.appraiseTried = true;
    log.appraised = res.margin >= 0;
    await post(actor, shop.appraise.skill, res, T(log.appraised ? "NB.AppraiseOk" : "NB.AppraiseFail"));
    await saveShop(shop);
  }

  if (req.action === "haggle") {
    if (shop.machine || !shop.bargain.enabled) return;
    if (log.haggleTried) return tell(T("NB.AlreadyTried"));
    const res = await check(actor, shop.bargain.skill, shop.bargain.dv);
    const step = HAGGLE_STEPS.find(s => res.margin >= s.margin);
    const pct = step ? step.pct : (res.margin <= SURCHARGE.margin ? SURCHARGE.pct : 0);
    log.haggleTried = true;
    log.haggle = pct || null;
    const text = pct < 0 ? T("NB.HaggleOk", { pct: Math.round(-pct * 100) })
      : pct > 0 ? T("NB.HaggleBad", { pct: Math.round(pct * 100) }) : T("NB.HaggleNone");
    await post(actor, shop.bargain.skill, res, text);
    await saveShop(shop);
  }

  if (req.action === "buy") {
    if (!inf && item.qty < 1) return tell(T("NB.Gone"));
    const price = unitPrice(shop, item, actor.id);
    const funds = getFunds(actor);
    if (funds != null && game.settings.get(MODULE_ID, "enforceFunds") && funds < price) return tell(T("NB.NoFunds"));
    if (funds != null) await actor.update({ "system.wealth.value": funds - price });
    else tell(T("NB.FundsUnknown"), "info");
    const data = foundry.utils.deepClone(item.data);
    delete data._id;
    data.name = item.name;
    await actor.createEmbeddedDocuments("Item", [data]);
    if (!inf) item.qty -= 1;
    await saveShop(shop);
    await ChatMessage.create({
      speaker: ChatMessage.getSpeaker({ actor }),
      content: `<div class="nb-chat">${actor.name} ${T("NB.Bought", { item: item.name, shop: shop.name, price })}</div>`
    });
  }
}
