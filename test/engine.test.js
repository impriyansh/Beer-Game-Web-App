import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game, Role, makeDemand, variance, DEFAULT_CONFIG, ROLE_NAMES } from '../web/src/engine.js';

const steady = { demand: { type: 'constant', base: 4 } };

test('with steady demand and simple bots, nothing changes', () => {
  const g = new Game(steady, { playerRole: null, bot: 'passthrough' });
  g.autoplay();
  for (const r of g.roles) {
    assert.deepEqual(new Set(r.history.inventory), new Set([12]), r.name);
    assert.deepEqual(new Set(r.history.backlog), new Set([0]), r.name);
    assert.deepEqual(new Set(r.history.order), new Set([4]), r.name);
  }
  assert.equal(g.teamCost, 4 * 36 * 12 * 0.5);
});

test('beer and orders take exactly as long as the settings say', () => {
  const cfg = { ...steady, orderDelay: 2, shippingDelay: 3, productionDelay: 1, weeks: 12 };
  const g = new Game(cfg, { playerRole: 0, bot: 'passthrough' });
  // The retailer orders 10 once in week 1, then goes back to 4.
  g.playWeek(10);
  for (let w = 2; w <= 12; w++) g.playWeek(4);
  const ws = g.roles[1].history.incomingOrder;
  assert.equal(ws.indexOf(10) + 1, 1 + 2, 'the wholesaler gets the order 2 weeks later');
  const rec = g.roles[0].history.received;
  // The wholesaler sends those 10 in week 3, and they take 3 weeks to reach the retailer.
  assert.equal(rec.indexOf(10) + 1, 3 + 3);
});

test('running out builds up what you owe, and it gets paid back later', () => {
  const r = new Role('X', 0, DEFAULT_CONFIG);
  r.inventory = 5;
  assert.equal(r.fulfil(8), 5);
  assert.equal(r.backlog, 3);
  r.inventory = 10;
  assert.equal(r.fulfil(4), 7);
  assert.equal(r.backlog, 0);
  assert.equal(r.inventory, 3);
});

test('costs use the prices from the settings', () => {
  const g = new Game({ ...steady, holdingCost: 2, backlogCost: 5, weeks: 1 }, { playerRole: null, bot: 'passthrough' });
  g.autoplay();
  assert.equal(g.roles[0].cost, 12 * 2);
});

test('one jump in demand causes the bullwhip with human-like bots', () => {
  const g = new Game({}, { playerRole: null, bot: 'sterman' });
  g.autoplay();
  const bw = g.bullwhip();
  assert.ok(bw.every((x) => x > 1), `ratios ${bw}`);
  assert.ok(bw[3] > bw[0], 'swings get bigger further up the line');
});

test('careful bots swing less and cost less than human-like bots', () => {
  const run = (bot) => {
    const g = new Game({}, { playerRole: null, bot });
    g.autoplay();
    return { bw: g.bullwhip()[3], cost: g.teamCost };
  };
  const human = run('sterman');
  const good = run('basestock');
  assert.ok(good.bw < human.bw, `${good.bw} < ${human.bw}`);
  assert.ok(good.cost < human.cost, `${good.cost} < ${human.cost}`);
});

test('each demand pattern works', () => {
  assert.deepEqual(makeDemand({ type: 'step', base: 4, stepTo: 8, stepWeek: 3 }, 4), [4, 4, 8, 8]);
  const a = makeDemand({ type: 'random', min: 2, max: 6 }, 50, 7);
  assert.deepEqual(a, makeDemand({ type: 'random', min: 2, max: 6 }, 50, 7), 'the same seed gives the same demand');
  assert.ok(a.every((d) => d >= 2 && d <= 6));
  const s = makeDemand({ type: 'seasonal', base: 10, amplitude: 4, period: 8 }, 8);
  assert.equal(Math.max(...s), 14);
  assert.throws(() => makeDemand({ type: 'nope' }, 1));
});

test('the person has to enter a real order and can\'t skip ahead', () => {
  const g = new Game(steady, { playerRole: 2 });
  assert.throws(() => g.finishWeek(4));
  const v = g.startWeek();
  assert.equal(v.name, ROLE_NAMES[2]);
  assert.throws(() => g.startWeek());
  assert.throws(() => g.finishWeek('abc'));
  assert.equal(g.roles[0].history.order.length, 0, 'a bad order changes nothing');
  g.finishWeek(-3);
  assert.equal(g.roles[2].history.order[0], 0, 'an order below zero becomes zero');
});

test('measuring how spread out numbers are', () => {
  assert.equal(variance([4, 4, 4]), 0);
  assert.equal(variance([1, 3]), 2);
});
