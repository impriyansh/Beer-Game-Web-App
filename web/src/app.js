import { Game, BOTS, ROLE_NAMES } from './engine.js';
import { lineChart } from './chart.js';

const $ = (sel) => document.querySelector(sel);
const COLORS = ROLE_NAMES.map((_, i) => `var(--series-${i + 1})`);
const DEMAND_COLOR = 'var(--text-secondary)';

const setupForm = $('#setup-form');
const demandType = $('#demand-type');
const botSelect = $('#bot-select');
const orderForm = $('#order-form');
const orderInput = $('#order-input');
const reveal = $('#reveal');

let game = null;
let charts = null;

// This file connects the game to the web page: the form, the buttons and the charts.

// ---------------------------------------------------------------------------
// Setting up a game

for (const [key, bot] of Object.entries(BOTS)) {
  botSelect.add(new Option(bot.label, key, key === 'sterman', key === 'sterman'));
}

// Only show the boxes that matter for the demand pattern you picked.
function syncDemandFields() {
  for (const label of setupForm.querySelectorAll('[data-demand]')) {
    label.hidden = !label.dataset.demand.split(' ').includes(demandType.value);
  }
}
demandType.addEventListener('change', syncDemandFields);
syncDemandFields();

// Read everything from the form and turn it into game settings.
function readConfig() {
  const f = new FormData(setupForm);
  const n = (k) => Number(f.get(k));
  const type = f.get('demandType');
  const demand = { type, base: n('base') };
  if (type === 'step') Object.assign(demand, { stepTo: n('stepTo'), stepWeek: n('stepWeek') });
  if (type === 'random') Object.assign(demand, { min: n('min'), max: n('max') });
  if (type === 'seasonal') Object.assign(demand, { amplitude: n('amplitude'), period: n('period') });
  // Start the game with trucks and orders that match normal demand.
  const initialFlow = type === 'random' ? Math.round((n('min') + n('max')) / 2) : n('base');
  return {
    config: {
      weeks: n('weeks'),
      initialInventory: n('initialInventory'),
      initialFlow,
      orderDelay: n('orderDelay'),
      shippingDelay: n('shippingDelay'),
      productionDelay: n('productionDelay'),
      holdingCost: n('holdingCost'),
      backlogCost: n('backlogCost'),
      seed: n('seed'),
      demand,
    },
    role: n('role'),
    bot: f.get('bot'),
  };
}

function start(allBots) {
  if (!setupForm.reportValidity()) return;
  const { config, role, bot } = readConfig();
  game = new Game(config, { playerRole: allBots ? null : role, bot });
  $('#setup').hidden = true;
  $('#game').hidden = false;
  $('#results').hidden = true;
  orderForm.hidden = false;
  reveal.checked = allBots;
  $('#charts').replaceChildren();
  charts = {
    orders: lineChart($('#charts'), { title: 'Orders placed', yLabel: 'cases per week' }),
    inventory: lineChart($('#charts'), { title: 'Net inventory', yLabel: 'stock minus backlog' }),
    cost: lineChart($('#charts'), { title: 'Cost so far', yLabel: 'running total' }),
  };
  if (allBots) {
    orderForm.hidden = true;
    animateBots();
  } else {
    const supplier = role === 3 ? 'your brewery' : ROLE_NAMES[role + 1];
    $('#supplier-name').textContent = supplier;
    game.startWeek();
    render();
    orderInput.focus();
  }
}

setupForm.addEventListener('submit', (e) => {
  e.preventDefault();
  start(false);
});
$('#watch-bots').addEventListener('click', () => start(true));
$('#restart').addEventListener('click', () => {
  game = null;
  $('#game').hidden = true;
  $('#setup').hidden = false;
});
reveal.addEventListener('change', () => game && render());

// ---------------------------------------------------------------------------
// Playing

orderForm.addEventListener('submit', (e) => {
  e.preventDefault();
  if (!game || game.phase !== 'deciding') return;
  const qty = Number(orderInput.value);
  if (!Number.isFinite(qty) || qty < 0) return;
  game.finishWeek(qty);
  orderInput.value = '';
  if (!game.isOver) game.startWeek();
  render();
  orderInput.focus();
});

$('#finish-bots').addEventListener('click', () => {
  if (!game || game.isOver) return;
  // This week has already begun, so let a bot place this week's order first.
  if (game.phase === 'deciding') {
    const seat = game.playerRole;
    game.playerRole = null;
    game.finishWeek();
    game.playerRole = seat;
  }
  game.autoplay();
  render();
});

// Plays one week at a time with a short pause, so you can watch it happen.
function animateBots() {
  const tick = () => {
    if (!game || game.playerRole != null) return;
    game.playWeek();
    render();
    if (!game.isOver) setTimeout(tick, 120);
  };
  render();
  tick();
}

// ---------------------------------------------------------------------------
// Showing the numbers on the page

// Which players you're allowed to see right now. Normally just you, but
// everyone once the game ends or if you tick "Show the whole chain".
function visibleRoles() {
  if (reveal.checked || game.isOver || game.playerRole == null) return [0, 1, 2, 3];
  return [game.playerRole];
}

function render() {
  const g = game;
  const over = g.isOver;
  const shownWeek = over ? g.week : g.phase === 'deciding' ? g.week + 1 : g.week;
  $('#week-label').textContent = over ? `Game over after ${g.week} weeks` : `Week ${shownWeek} of ${g.cfg.weeks}`;
  renderChain();
  renderPrompt();
  renderCharts();
  renderBullwhip();
  renderTable();
  if (over) renderResults();
}

function renderChain() {
  const g = game;
  const show = new Set(visibleRoles());
  const items = [];
  const demandNow = g.phase === 'deciding' ? g.demand[g.week] : g.demand[g.week - 1];
  const showDemand = show.has(0);
  items.push(`<li class="node customer"><h3>Customer</h3>
    <p class="big">${showDemand && demandNow != null ? demandNow : '?'}</p><p class="sub">cases wanted</p></li>`);
  g.roles.forEach((r, i) => {
    const you = i === g.playerRole;
    const v = r.view();
    const seen = show.has(i);
    const val = (x) => (seen && x != null ? x : '?');
    items.push(`<li class="node${you ? ' you' : ''}" style="--c:${COLORS[i]}">
      <h3>${r.name}${you ? ' <span class="badge">You</span>' : ''}</h3>
      <dl>
        <dt>In stock</dt><dd>${val(v.inventory)}</dd>
        <dt>Backlog</dt><dd>${val(v.backlog)}</dd>
        <dt>On order</dt><dd>${val(v.onOrder)}</dd>
        <dt>Cost</dt><dd>${seen ? v.cost.toFixed(1) : '?'}</dd>
      </dl></li>`);
  });
  $('#chain').innerHTML = items.join('');
}

function renderPrompt() {
  const g = game;
  if (g.playerRole == null || g.isOver || g.phase !== 'deciding') {
    orderForm.hidden = g.playerRole == null || g.isOver;
    return;
  }
  const v = g.roles[g.playerRole].view();
  const from = g.playerRole === 0 ? 'customers' : ROLE_NAMES[g.playerRole - 1];
  const supplier = g.playerRole === 3 ? 'the brewery' : ROLE_NAMES[g.playerRole + 1];
  $('#order-prompt').innerHTML =
    `<b>${v.received}</b> cases arrived from ${supplier}. ` +
    `<b>${v.incomingOrder}</b> cases were ordered by ${from} and you shipped <b>${v.shipped}</b>. ` +
    `You now have <b>${v.inventory}</b> in stock, owe <b>${v.backlog}</b>, and have <b>${v.onOrder}</b> on the way. ` +
    `How many cases do you order?`;
}

function renderCharts() {
  const g = game;
  const roles = visibleRoles();
  const seriesFor = (key) =>
    roles.map((i) => ({ name: ROLE_NAMES[i], color: COLORS[i], values: g.roles[i].history[key] }));
  const orders = seriesFor('order');
  if (roles.includes(0)) {
    orders.unshift({ name: 'Customer', color: DEMAND_COLOR, dashed: true, values: g.demand.slice(0, g.week) });
  } else {
    const i = roles[0];
    orders.push({ name: 'Orders you got', color: DEMAND_COLOR, dashed: true, values: g.roles[i].history.incomingOrder });
  }
  const net = roles.map((i) => ({
    name: ROLE_NAMES[i],
    color: COLORS[i],
    values: g.roles[i].history.inventory.map((inv, w) => inv - g.roles[i].history.backlog[w]),
  }));
  charts.orders.update({ weeks: g.cfg.weeks, series: orders });
  charts.inventory.update({ weeks: g.cfg.weeks, series: net });
  charts.cost.update({ weeks: g.cfg.weeks, series: seriesFor('totalCost') });
}

function renderBullwhip() {
  const g = game;
  // These numbers use customer demand, which only the retailer gets to see.
  // So we keep them hidden until the game ends, unless you've ticked "Show the whole chain".
  const open = reveal.checked || g.isOver || g.playerRole == null;
  const show = new Set(open ? [0, 1, 2, 3] : []);
  const bw = g.bullwhip();
  const tiles = g.roles.map((r, i) => {
    const v = show.has(i) && bw[i] != null ? bw[i].toFixed(1) + '×' : '–';
    return `<div class="tile" style="--c:${COLORS[i]}"><span class="label">${r.name}</span><span class="value">${v}</span></div>`;
  });
  $('#bullwhip').innerHTML =
    `<h3>Bullwhip ratio <small>how much each player's orders jumped around compared with customer demand. Above 1 means the swings grew.</small></h3>` +
    tiles.join('');
}

function renderTable() {
  const g = game;
  const roles = visibleRoles();
  const head = ['Week', ...(roles.includes(0) ? ['Customer'] : [])];
  for (const i of roles) head.push(`${ROLE_NAMES[i]} order`, `${ROLE_NAMES[i]} stock`, `${ROLE_NAMES[i]} backlog`, `${ROLE_NAMES[i]} cost`);
  const rows = [];
  for (let w = 0; w < g.week; w++) {
    const cells = [w + 1, ...(roles.includes(0) ? [g.demand[w]] : [])];
    for (const i of roles) {
      const h = g.roles[i].history;
      cells.push(h.order[w], h.inventory[w], h.backlog[w], h.cost[w].toFixed(1));
    }
    rows.push(`<tr>${cells.map((c) => `<td>${c}</td>`).join('')}</tr>`);
  }
  $('#table-wrap').innerHTML =
    `<table><thead><tr>${head.map((h) => `<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table>`;
}

function renderResults() {
  const g = game;
  const box = $('#results');
  box.hidden = false;
  orderForm.hidden = true;
  const bw = g.bullwhip();
  const worst = bw.reduce((a, b, i) => (b != null && b > (bw[a] ?? -1) ? i : a), 0);
  const yours =
    g.playerRole == null
      ? ''
      : `<p>Your cost as ${ROLE_NAMES[g.playerRole]}: <b>${g.roles[g.playerRole].cost.toFixed(1)}</b>.</p>`;
  box.innerHTML =
    `<h3>Results</h3>` +
    `<p>Team cost: <b>${g.teamCost.toFixed(1)}</b> over ${g.week} weeks.</p>` +
    yours +
    (bw[worst] != null
      ? `<p>The ${ROLE_NAMES[worst]} saw the biggest swings: its orders varied ${bw[worst].toFixed(1)}× as much as customer demand.</p>`
      : '<p>Customer demand never changed, so there was no bullwhip to measure.</p>') +
    whyItSwung(g) +
    `<p>Try again with the careful bots, or count the beer already on its way before you order more.</p>`;
}

// Explains, using this game's own numbers, how a small change in what customers
// wanted turned into big swings further up the line.
function whyItSwung(g) {
  const played = g.demand.slice(0, g.week);
  const lowDemand = Math.min(...played);
  const highDemand = Math.max(...played);
  if (lowDemand === highDemand) return '';
  const factory = g.roles[g.roles.length - 1];
  const highOrder = Math.max(...factory.history.order);
  const lowOrder = Math.min(...factory.history.order);
  const mostStock = Math.max(...g.roles.map((r) => Math.max(...r.history.inventory)));
  const mostOwed = Math.max(...g.roles.map((r) => Math.max(...r.history.backlog)));
  return (
    `<h4>Why did the orders swing so much?</h4>` +
    `<p>Customers only ever wanted between <b>${lowDemand}</b> and <b>${highDemand}</b> cases a week. ` +
    `But by the time those orders had passed up the line, the factory was brewing anywhere from ` +
    `<b>${lowOrder}</b> to <b>${highOrder}</b> cases a week. That's the bullwhip effect.</p>` +
    `<p>Here's how it happened. When demand changed, stock ran low and players ordered extra to catch up. ` +
    `That beer took weeks to arrive, so it felt like nothing was coming, and they ordered even more.` +
    (mostOwed > 0 ? ` At one point a player owed <b>${mostOwed}</b> cases.` : '') +
    ` Then everything they'd ordered turned up at once` +
    (mostStock > g.cfg.initialInventory ? `, and a player ended up sitting on <b>${mostStock}</b> cases.` : '.') +
    `</p>`
  );
}
