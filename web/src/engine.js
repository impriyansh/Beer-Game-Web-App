// This file runs the game itself. It has no buttons or charts in it.
//
// There are four players in a line:
//   customer -> Retailer -> Wholesaler -> Distributor -> Factory -> brewing
// Orders go up the line and take a little while to arrive.
// Beer comes down the line and also takes a while to arrive.
// The factory doesn't order from anyone. It brews its own beer, which takes time too.
//
// Because nothing in here touches the web page, the same code runs in the
// browser and in the tests.

export const ROLE_NAMES = ['Retailer', 'Wholesaler', 'Distributor', 'Factory'];

export const DEFAULT_CONFIG = Object.freeze({
  weeks: 36,
  initialInventory: 12,
  // At the start, every truck and every order already on its way holds this many
  // cases. That way nobody is short or swamped in week 1.
  initialFlow: 4,
  orderDelay: 1, // how many weeks an order takes to reach the next player up
  shippingDelay: 2, // how many weeks beer takes to reach the next player down
  productionDelay: 2, // how many weeks the factory takes to brew
  holdingCost: 0.5, // what each case sitting in stock costs you per week
  backlogCost: 1.0, // what each case you owe but haven't sent costs you per week
  demand: { type: 'step', base: 4, stepTo: 8, stepWeek: 5 },
  seed: 42,
});

// ---------------------------------------------------------------------------
// Customer demand

// A simple random number maker. Give it the same starting number (the seed)
// and it gives the same numbers back, so you can replay the exact same game.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Works out how many cases customers want each week.
// You can pick one of these patterns:
//   { type: 'constant', base }                     the same amount every week
//   { type: 'step', base, stepTo, stepWeek }       one jump, like the classic game (4, then 8 from week 5)
//   { type: 'random', min, max }                   any whole number between min and max
//   { type: 'seasonal', base, amplitude, period }  goes up and down in a smooth wave
// Weeks are counted from 1, so stepWeek: 5 means the jump happens in week 5.
export function makeDemand(spec, weeks, seed = 42) {
  const rand = mulberry32(seed);
  const out = [];
  for (let w = 1; w <= weeks; w++) {
    let d;
    switch (spec.type) {
      case 'constant':
        d = spec.base;
        break;
      case 'step':
        d = w >= spec.stepWeek ? spec.stepTo : spec.base;
        break;
      case 'random': {
        const lo = Math.min(spec.min, spec.max);
        const hi = Math.max(spec.min, spec.max);
        d = lo + Math.floor(rand() * (hi - lo + 1));
        break;
      }
      case 'seasonal':
        d = spec.base + spec.amplitude * Math.sin((2 * Math.PI * (w - 1)) / spec.period);
        break;
      default:
        throw new Error(`Unknown demand type: ${spec.type}`);
    }
    out.push(Math.max(0, Math.round(d)));
  }
  return out;
}

// ---------------------------------------------------------------------------
// One player in the line

// Keeps track of everything about one player: what's in stock, what they owe,
// what's on its way to them, what they've spent, and a week-by-week history.
export class Role {
  constructor(name, index, cfg) {
    this.name = name;
    this.index = index;
    this.inventory = cfg.initialInventory;
    this.backlog = 0;
    const inboundDelay = index === ROLE_NAMES.length - 1 ? cfg.productionDelay : cfg.shippingDelay;
    // Beer that's on its way to this player. The first item is what turns up this week.
    this.inbound = Array(inboundDelay).fill(cfg.initialFlow);
    // Orders on their way to this player from the player below. The retailer
    // hears from customers straight away, so its list stays empty.
    this.orderQueue = index === 0 ? [] : Array(cfg.orderDelay).fill(cfg.initialFlow);
    // Everything this player has ordered that hasn't arrived yet.
    this.onOrder =
      this.inbound.length * cfg.initialFlow +
      (index === ROLE_NAMES.length - 1 ? 0 : cfg.orderDelay * cfg.initialFlow);
    this.cost = 0;
    this.history = {
      incomingOrder: [],
      received: [],
      shipped: [],
      order: [],
      inventory: [],
      backlog: [],
      cost: [],
      totalCost: [],
    };
  }

  // What's in stock minus what you still owe. Below zero means you're short.
  get netInventory() {
    return this.inventory - this.backlog;
  }

  receiveShipment() {
    const qty = this.inbound.shift() ?? 0;
    this.inventory += qty;
    this.onOrder -= qty;
    this.lastReceived = qty;
    return qty;
  }

  // Send out as much as you can of this week's order plus anything you still owe.
  // Whatever you can't send gets added to what you owe.
  fulfil(incomingOrder) {
    const owed = incomingOrder + this.backlog;
    const shipped = Math.min(this.inventory, owed);
    this.inventory -= shipped;
    this.backlog = owed - shipped;
    this.lastIncomingOrder = incomingOrder;
    this.lastShipped = shipped;
    return shipped;
  }

  placeOrder(qty) {
    this.onOrder += qty;
    this.lastOrder = qty;
  }

  accrueCost(cfg) {
    const c = this.inventory * cfg.holdingCost + this.backlog * cfg.backlogCost;
    this.cost += c;
    const h = this.history;
    h.incomingOrder.push(this.lastIncomingOrder);
    h.received.push(this.lastReceived);
    h.shipped.push(this.lastShipped);
    h.order.push(this.lastOrder);
    h.inventory.push(this.inventory);
    h.backlog.push(this.backlog);
    h.cost.push(c);
    h.totalCost.push(this.cost);
    return c;
  }

  // The numbers a player in this seat is allowed to see. Nothing about anyone else.
  view() {
    return {
      name: this.name,
      inventory: this.inventory,
      backlog: this.backlog,
      netInventory: this.netInventory,
      incomingOrder: this.lastIncomingOrder,
      received: this.lastReceived,
      shipped: this.lastShipped,
      onOrder: this.onOrder,
      cost: this.cost,
    };
  }
}

// ---------------------------------------------------------------------------
// Bots

// The different ways a bot can decide how much to order. Each one looks at
// its own numbers (plus a little memory of past weeks) and picks a whole number,
// never below zero.
//
// 'sterman' plays like a typical person. John Sterman studied real players in
// 1989 and found they guess demand from recent weeks, try to get their stock
// back to normal, and mostly forget about beer they've already ordered. That
// last habit is what makes orders swing wildly up the line (the bullwhip).
export const BOTS = {
  passthrough: {
    label: 'Simple (orders what it was asked for)',
    decide: (v) => v.incomingOrder,
  },
  sterman: {
    label: 'Like a typical person',
    params: { theta: 0.36, alphaS: 0.26, beta: 0.34 },
    decide: (v, mem, ctx) => anchorAndAdjust(v, mem, ctx, BOTS.sterman.params),
  },
  basestock: {
    label: 'Careful (counts beer already on the way)',
    params: { theta: 0.25, alphaS: 0.5, beta: 1 },
    decide: (v, mem, ctx) => anchorAndAdjust(v, mem, ctx, BOTS.basestock.params),
  },
};

function anchorAndAdjust(v, mem, ctx, { theta, alphaS, beta }) {
  mem.expected = mem.expected ?? ctx.initialFlow;
  // Guess next week's demand: mostly last guess, nudged toward this week's order.
  mem.expected = theta * v.incomingOrder + (1 - theta) * mem.expected;
  const inventoryGap = ctx.targetInventory - v.netInventory;
  // Remember the order this bot places today will cover the last week of the
  // wait. So when things are calm, what's already on the way is one week short
  // of the full wait.
  const supplyGap = mem.expected * (ctx.leadTime - 1) - v.onOrder;
  const order = mem.expected + alphaS * (inventoryGap + beta * supplyGap);
  return Math.max(0, Math.round(order));
}

// ---------------------------------------------------------------------------
// Game

// A whole game. Each week happens in two parts, so a person can look at
// their numbers before they decide:
//   const view = game.startWeek();   // beer arrives, orders come in, beer goes out
//   game.finishWeek(playerOrder);    // everyone orders, then we add up costs
// playerRole is which seat the person sits in (0 to 3), or null if bots play every seat.
export class Game {
  constructor(config = {}, { playerRole = 0, bot = 'sterman' } = {}) {
    this.cfg = { ...DEFAULT_CONFIG, ...config, demand: { ...DEFAULT_CONFIG.demand, ...config.demand } };
    if (!BOTS[bot]) throw new Error(`Unknown bot: ${bot}`);
    this.playerRole = playerRole;
    this.bot = bot;
    this.roles = ROLE_NAMES.map((n, i) => new Role(n, i, this.cfg));
    this.botMemory = this.roles.map(() => ({}));
    this.demand = makeDemand(this.cfg.demand, this.cfg.weeks, this.cfg.seed);
    this.week = 0; // how many weeks are done
    // 'ready' until startWeek, then 'deciding' until finishWeek, then 'ready' again.
    this.phase = 'ready';
  }

  get isOver() {
    return this.week >= this.cfg.weeks;
  }

  leadTime(i) {
    const last = this.roles.length - 1;
    return i === last ? this.cfg.productionDelay : this.cfg.orderDelay + this.cfg.shippingDelay;
  }

  startWeek() {
    if (this.isOver) throw new Error('Game is over');
    if (this.phase !== 'ready') throw new Error('Week already started');
    const roles = this.roles;
    // First, everyone gets their beer and their orders. We do this for all
    // players before anyone ships, so each delay is exactly as long as it should be.
    roles.forEach((r) => r.receiveShipment());
    const incoming = roles.map((r, i) => (i === 0 ? this.demand[this.week] : r.orderQueue.shift() ?? 0));
    // Then everyone sends what they can, and that beer starts its trip down the line.
    roles.forEach((r, i) => {
      const shipped = r.fulfil(incoming[i]);
      if (i > 0) roles[i - 1].inbound.push(shipped);
    });
    this.phase = 'deciding';
    return this.playerRole == null ? null : this.roles[this.playerRole].view();
  }

  finishWeek(playerOrder) {
    if (this.phase !== 'deciding') throw new Error('Call startWeek() first');
    if (this.playerRole != null && !Number.isFinite(Number(playerOrder))) {
      throw new Error('Order must be a number');
    }
    const last = this.roles.length - 1;
    this.roles.forEach((r, i) => {
      let qty;
      if (i === this.playerRole) {
        qty = Math.max(0, Math.round(Number(playerOrder)));
      } else {
        qty = BOTS[this.bot].decide(r.view(), this.botMemory[i], {
          targetInventory: this.cfg.initialInventory,
          initialFlow: this.cfg.initialFlow,
          leadTime: this.leadTime(i),
        });
      }
      r.placeOrder(qty);
      if (i === last) r.inbound.push(qty); // the factory starts brewing it
      else this.roles[i + 1].orderQueue.push(qty);
    });
    this.roles.forEach((r) => r.accrueCost(this.cfg));
    this.week += 1;
    this.phase = 'ready';
  }

  // Plays a whole week in one go.
  playWeek(playerOrder) {
    this.startWeek();
    this.finishWeek(playerOrder);
  }

  // Lets bots play out the rest of the game, including the person's seat.
  autoplay() {
    const seat = this.playerRole;
    this.playerRole = null;
    while (!this.isOver) this.playWeek();
    this.playerRole = seat;
  }

  get teamCost() {
    return this.roles.reduce((s, r) => s + r.cost, 0);
  }

  // For each player: how much their orders jumped around, compared with how
  // much customer demand jumped around. 1 means the same. 5 means five times
  // as much. We return null if customer demand hasn't changed at all yet.
  bullwhip() {
    const demandVar = variance(this.demand.slice(0, this.week));
    return this.roles.map((r) => (demandVar > 0 ? variance(r.history.order) / demandVar : null));
  }
}

// How spread out a list of numbers is. All the same gives 0.
export function variance(xs) {
  if (xs.length < 2) return 0;
  const m = xs.reduce((a, b) => a + b, 0) / xs.length;
  return xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1);
}
