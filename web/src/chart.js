// A small line chart we draw ourselves, so there's nothing extra to download.
// Hover over it to see the numbers for any week.
//
//   const chart = lineChart(container, { title, yLabel });
//   chart.update({ weeks, series: [{ name, values, color, dashed }] });
//
// Colors come from style.css (like 'var(--series-1)'), so light and dark mode
// only need changing in one place.

const NS = 'http://www.w3.org/2000/svg';
const M = { top: 12, right: 96, bottom: 28, left: 44 };
const M_NARROW_RIGHT = 12;

function el(name, attrs = {}, parent) {
  const n = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (parent) parent.appendChild(n);
  return n;
}

// Picks round numbers for the side of the chart, like 0, 5, 10, 15.
function niceTicks(min, max, count = 5) {
  if (min === max) {
    min -= 1;
    max += 1;
  }
  const raw = (max - min) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw);
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  const ticks = [];
  for (let t = lo; t <= hi + step / 2; t += step) ticks.push(Math.round(t * 1e6) / 1e6);
  return ticks;
}

const fmt = (v) => (Number.isInteger(v) ? String(v) : v.toFixed(1));

export function lineChart(container, { title, yLabel = '', height = 240 } = {}) {
  const fig = document.createElement('figure');
  fig.className = 'chart';
  const cap = document.createElement('figcaption');
  cap.textContent = title;
  if (yLabel) {
    const unit = document.createElement('span');
    unit.className = 'unit';
    unit.textContent = ` (${yLabel})`;
    cap.appendChild(unit);
  }
  fig.appendChild(cap);
  const legend = document.createElement('ul');
  legend.className = 'legend';
  fig.appendChild(legend);
  const wrap = document.createElement('div');
  wrap.className = 'chart-plot';
  fig.appendChild(wrap);
  const tip = document.createElement('div');
  tip.className = 'tooltip';
  tip.hidden = true;
  wrap.appendChild(tip);
  container.appendChild(fig);

  const svg = el('svg', { role: 'img', 'aria-label': title, height }, wrap);
  let data = { weeks: 0, series: [] };
  let width = 600;

  function render() {
    width = wrap.clientWidth || 600;
    svg.setAttribute('width', width);
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    svg.replaceChildren();
    legend.replaceChildren();

    const { weeks, series } = data;
    const totalWeeks = Math.max(weeks, 2);
    const all = series.flatMap((s) => s.values).filter((v) => v != null);
    const ticks = niceTicks(Math.min(0, ...all), Math.max(1, ...all));
    const y0 = ticks[0];
    const y1 = ticks[ticks.length - 1];
    const right = width < 520 ? M_NARROW_RIGHT : M.right;
    const pw = width - M.left - right;
    const ph = height - M.top - M.bottom;
    const x = (w) => M.left + ((w - 1) / (totalWeeks - 1)) * pw;
    const y = (v) => M.top + ph - ((v - y0) / (y1 - y0)) * ph;

    // Faint background lines and the numbers along the edges.
    const grid = el('g', { class: 'grid' }, svg);
    for (const t of ticks) {
      el('line', { x1: M.left, x2: M.left + pw, y1: y(t), y2: y(t), class: t === 0 ? 'zero' : '' }, grid);
      el('text', { x: M.left - 6, y: y(t) + 4, 'text-anchor': 'end', class: 'axis' }, grid).textContent = fmt(t);
    }
    const xStep = Math.max(1, Math.ceil(totalWeeks / 8));
    for (let w = 1; w <= totalWeeks; w += xStep) {
      el('text', { x: x(w), y: height - 8, 'text-anchor': 'middle', class: 'axis' }, grid).textContent = w;
    }

    // Draw each line, then put its name at the end. If two names would sit on
    // top of each other, push one down a little.
    const ends = [];
    for (const s of series) {
      const li = document.createElement('li');
      li.innerHTML = `<span class="swatch${s.dashed ? ' dashed' : ''}" style="--c:${s.color}"></span>`;
      li.append(s.name);
      legend.appendChild(li);
      if (!s.values.length) continue;
      const d = s.values.map((v, i) => `${i ? 'L' : 'M'}${x(i + 1).toFixed(1)},${y(v).toFixed(1)}`).join('');
      el('path', { d, class: 'line', stroke: s.color, 'stroke-dasharray': s.dashed ? '4 4' : 'none' }, svg);
      const last = s.values.length - 1;
      ends.push({ s, yy: y(s.values[last]), xx: x(last + 1) });
    }
    // On a phone there's no room for names at the end, and the key above does the job.
    if (width < 520) ends.length = 0;
    ends.sort((a, b) => a.yy - b.yy);
    for (let i = 1; i < ends.length; i++) ends[i].yy = Math.max(ends[i].yy, ends[i - 1].yy + 13);
    for (const e of ends) {
      el('text', { x: e.xx + 6, y: e.yy + 4, class: 'end-label' }, svg).textContent = e.s.name;
    }

    // When you hover, show a line at that week and a box with every number for it.
    const cross = el('line', { y1: M.top, y2: M.top + ph, class: 'crosshair', visibility: 'hidden' }, svg);
    const dots = series.map((s) => el('circle', { r: 4, fill: s.color, class: 'dot', visibility: 'hidden' }, svg));
    const hit = el('rect', { x: M.left, y: M.top, width: pw, height: ph, fill: 'transparent' }, svg);
    const played = Math.max(0, ...series.map((s) => s.values.length));
    const show = (evt) => {
      if (!played) return;
      const rect = svg.getBoundingClientRect();
      const px = evt.clientX - rect.left;
      const w = Math.min(played, Math.max(1, Math.round(((px - M.left) / pw) * (totalWeeks - 1)) + 1));
      cross.setAttribute('x1', x(w));
      cross.setAttribute('x2', x(w));
      cross.setAttribute('visibility', 'visible');
      const rows = series.map((s, i) => {
        const v = s.values[w - 1];
        if (v == null) {
          dots[i].setAttribute('visibility', 'hidden');
          return '';
        }
        dots[i].setAttribute('cx', x(w));
        dots[i].setAttribute('cy', y(v));
        dots[i].setAttribute('visibility', 'visible');
        return `<div><span class="swatch" style="--c:${s.color}"></span>${s.name}<b>${fmt(v)}</b></div>`;
      });
      tip.innerHTML = `<strong>Week ${w}</strong>${rows.join('')}`;
      tip.hidden = false;
      const left = x(w) + 12;
      tip.style.left = `${left + tip.offsetWidth > width ? x(w) - tip.offsetWidth - 12 : left}px`;
      tip.style.top = `${M.top}px`;
    };
    const hide = () => {
      tip.hidden = true;
      cross.setAttribute('visibility', 'hidden');
      dots.forEach((d) => d.setAttribute('visibility', 'hidden'));
    };
    hit.addEventListener('pointermove', show);
    hit.addEventListener('pointerleave', hide);
  }

  new ResizeObserver(() => render()).observe(wrap);

  return {
    update(next) {
      data = next;
      render();
    },
  };
}
