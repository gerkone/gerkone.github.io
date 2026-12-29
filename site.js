const root = document.documentElement;

function readStored(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}

function store(key, value) {
  try { localStorage.setItem(key, value); } catch {}
}

const systemTheme = matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
root.dataset.theme = readStored('theme') || systemTheme;

function toggleTheme() {
  root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
  store('theme', root.dataset.theme);
}

async function refreshStars(element) {
  const repo = element.dataset.repo;
  const cached = JSON.parse(readStored('stars:' + repo) || 'null');
  if (cached && Date.now() - cached.time < 864e5) {
    element.textContent = cached.count;
    return;
  }
  const response = await fetch('https://api.github.com/repos/' + repo);
  if (!response.ok) return;
  const count = (await response.json()).stargazers_count;
  element.textContent = count;
  store('stars:' + repo, JSON.stringify({ count, time: Date.now() }));
}

function plotMarkup(run) {
  const last = run.qi.length - 1;
  const x = i => (6 + 278 * i / last).toFixed(1);
  const y = q => (112 - q * 1.05).toFixed(1);
  const trace = values => 'M' + values.map((q, i) => x(i) + ' ' + y(q)).join('L');
  const lines = `<path class="ion" d="${trace(run.qi)}"/><path class="electron" d="${trace(run.qe)}"/>`;
  return `<svg viewBox="0 0 290 128" role="img" aria-label="Ion and electron heat flux over time">
      <clipPath id="elapsed"><rect width="0" height="128"/></clipPath>
      <text class="title" x="6" y="12">heat flux</text>
      <text class="electron" x="284" y="12" text-anchor="end">electrons</text>
      <text class="ion" x="212" y="12" text-anchor="end">ions</text>
      <g class="ghost">${lines}</g><g clip-path="url(#elapsed)">${lines}</g>
      <path class="axis" d="M6 113H284"/><text x="284" y="126" text-anchor="end">time</text>
    </svg>
    <svg viewBox="0 0 290 128" role="img" aria-label="Spectrum of the potential over the binormal wavenumber">
      <text class="title" x="6" y="12">φ spectrum</text>
      <path class="bars"/>
      <path class="axis" d="M6 113H284"/><text x="284" y="126" text-anchor="end">k<tspan font-size="8" dy="2">y</tspan></text>
    </svg>`;
}

async function startRun(figure) {
  const video = figure.querySelector('video');
  const plots = figure.querySelector('.plots');
  const run = await (await fetch(figure.dataset.run)).json();
  plots.innerHTML = plotMarkup(run);
  const elapsed = plots.querySelector('clipPath rect');
  const bars = plots.querySelector('.bars');
  const last = run.qi.length - 1;
  let visible = false;

  function draw(seconds) {
    const position = Math.min(seconds * run.rate, last - 1);
    const i = Math.floor(position);
    const mix = position - i;
    elapsed.setAttribute('width', 6 + 278 * position / last);
    bars.setAttribute('d', run.ky[i].slice(1).map((value, k) => {
      const height = Math.min((value * (1 - mix) + run.ky[i + 1][k + 1] * mix) * .3, 92);
      return `M${12 + k * 12} 112v${-height.toFixed(1)}`;
    }).join(''));
  }

  function tick() {
    if (!visible) return;
    draw(video.currentTime);
    requestAnimationFrame(tick);
  }

  draw(200 / 24);
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  new IntersectionObserver(([entry]) => {
    if (entry.isIntersecting === visible) return;
    visible = entry.isIntersecting;
    if (visible) video.play().then(tick, () => {});
    else video.pause();
  }).observe(video);
}

let inlineSvgSeq = 0;
async function inlineSvg(img) {
  const response = await fetch(img.getAttribute('src'));
  if (!response.ok) return;
  const uid = 's' + (++inlineSvgSeq) + '_';
  const raw = (await response.text())
    .replace(/\bid="([^"]+)"/g, `id="${uid}$1"`)
    .replace(/url\(#([^)]+)\)/g, `url(#${uid}$1)`);
  const doc = new DOMParser().parseFromString(raw, 'image/svg+xml');
  const svg = doc.querySelector('svg');
  if (!svg) return;
  svg.querySelector('style')?.remove();
  svg.setAttribute('class', img.className);
  if (img.hasAttribute('width')) svg.setAttribute('width', img.getAttribute('width'));
  if (img.hasAttribute('height')) svg.setAttribute('height', img.getAttribute('height'));
  svg.setAttribute('aria-hidden', 'true');
  img.replaceWith(svg);
}

function buildTimeline(wrap) {
  const today = new Date();
  const now = today.getFullYear() + (today.getMonth() + (today.getDate() - 1) / 31) / 12;
  const parseYm = (value, isEnd) => {
    if (value === 'now') return now;
    const [y, m = isEnd ? 12 : 1] = value.split('-').map(Number);
    return y + (m - (isEnd ? 0 : 1)) / 12;
  };

  const items = [...wrap.querySelectorAll('li[data-start]')].map(li => ({
    start: parseYm(li.dataset.start, false),
    end: parseYm(li.dataset.end || 'now', true),
    ongoing: (li.dataset.end || 'now') === 'now',
    earlier: Boolean(li.closest('details')),
    color: li.style.getPropertyValue('--c').trim() || 'var(--dim)',
  }));
  if (!items.length) return;

  const lanes = [];
  const tol = 0.1;
  for (const item of items) {
    let lane = lanes.findIndex(list => list.every(o => item.end <= o.start + tol || item.start >= o.end - tol));
    if (lane === -1) { lane = lanes.length; lanes.push([]); }
    lanes[lane].push(item);
    item.lane = lane;
  }
  for (const list of lanes) {
    list.sort((a, b) => a.start - b.start);
    list.forEach((item, i) => {
      const next = list[i + 1];
      item.vEnd = next && next.start < item.end + 0.08 ? Math.min(item.end, next.start - 0.08) : item.end;
    });
  }

  const trimYear = Number(wrap.dataset.trim) || Math.floor(Math.min(...items.filter(i => !i.earlier).map(i => i.start)));
  const minYear = Math.floor(Math.min(...items.map(i => i.start)));
  const maxVal = Math.max(...items.map(i => i.end));
  const topTick = maxVal - Math.floor(maxVal) >= 0.75 ? Math.ceil(maxVal) : Math.floor(maxVal);
  const maxScale = Math.max(topTick, maxVal);
  const f = n => n.toFixed(1);

  const vertWrap = wrap.querySelector('.tl-vert-wrap');
  if (vertWrap) {
    const padTop = 14, pxPerYear = 44;
    const yOf = t => padTop + (maxScale - t) * pxPerYear;
    const xOfLane = l => lanes.length === 1 ? 52 : 44 + l * Math.min(14, 27 / (lanes.length - 1));
    const yTrim = yOf(trimYear);
    const hCollapsed = Math.ceil(yTrim + 24);
    const hExpanded = Math.ceil(yOf(minYear) + 12);
    vertWrap.style.setProperty('--h-collapsed', hCollapsed + 'px');
    vertWrap.style.setProperty('--h-expanded', hExpanded + 'px');

    const vCap = (x, y) => `<rect class="end" x="${f(x - 5)}" y="${f(y - 1.25)}" width="10" height="2.5"/>`;
    const vArrow = (x, y) => `<polygon class="end" points="${f(x)},${f(y - 7)} ${f(x - 5)},${f(y + 1)} ${f(x + 5)},${f(y + 1)}"/>`;
    const gridRecent = [], gridExtra = [], barsMain = [], dots = [], barsExtra = [];

    for (let yr = topTick; yr >= minYear; yr--) {
      const y = yOf(yr);
      const row = `<text x="30" y="${f(y + 4)}">${yr}</text><line x1="36" y1="${f(y)}" x2="76" y2="${f(y)}"/>`;
      (yr >= trimYear ? gridRecent : gridExtra).push(row);
    }
    for (const item of items) {
      const x = xOfLane(item.lane);
      const yTop = yOf(item.vEnd), yBot = yOf(item.start);
      const topMark = item.ongoing ? vArrow(x, yTop) : vCap(x, yTop);
      if (item.earlier) {
        barsExtra.push(`<g style="color:${item.color}"><line class="bar" x1="${f(x)}" y1="${f(yTop)}" x2="${f(x)}" y2="${f(yBot)}"/>${topMark}${vCap(x, yBot)}</g>`);
      } else if (item.start >= trimYear) {
        barsMain.push(`<g style="color:${item.color}"><line class="bar" x1="${f(x)}" y1="${f(yTop)}" x2="${f(x)}" y2="${f(yBot)}"/>${topMark}${vCap(x, yBot)}</g>`);
      } else {
        barsMain.push(`<g style="color:${item.color}"><line class="bar" x1="${f(x)}" y1="${f(yTop)}" x2="${f(x)}" y2="${f(yTrim)}"/>${topMark}</g>`);
        dots.push(`<g style="color:${item.color}">${[6, 12, 18].map(d => `<circle class="end" cx="${f(x)}" cy="${f(yTrim + d)}" r="1.8"/>`).join('')}</g>`);
        barsExtra.push(`<g style="color:${item.color}"><line class="bar" x1="${f(x)}" y1="${f(yTrim - 0.5)}" x2="${f(x)}" y2="${f(yBot)}"/>${vCap(x, yBot)}</g>`);
      }
    }
    vertWrap.innerHTML = `<svg class="tl-vert" width="78" height="${hExpanded}" viewBox="0 0 78 ${hExpanded}" role="img" aria-label="Vertical overlapping experience and education timeline">
      <g class="grid">${gridRecent.join('')}</g>
      <g class="grid tl-extra">${gridExtra.join('')}</g>
      ${barsMain.join('')}
      <g class="tl-dots">${dots.join('')}</g>
      <g class="tl-extra">${barsExtra.join('')}</g>
    </svg>`;
  }

  const horizWrap = wrap.querySelector('.tl-horiz-wrap');
  if (horizWrap) {
    const hCap = (x, y) => `<rect class="end" x="${f(x - 1.25)}" y="${f(y - 5)}" width="2.5" height="10"/>`;
    const hArrow = (x, y) => `<polygon class="end" points="${f(x + 7)},${f(y)} ${f(x - 1)},${f(y - 5)} ${f(x - 1)},${f(y + 5)}"/>`;
    const renderHoriz = (cls, lo, list) => {
      const xLeft = 26, xRight = 342;
      const xOf = t => xLeft + (t - lo) / (maxScale - lo) * (xRight - xLeft);
      const step = maxScale - lo > 6 ? 2 : 1;
      const activeLanes = [...new Set(list.map(i => i.lane))].sort((a, b) => a - b);
      const laneYs = activeLanes.length <= 2 ? [18, 36] : [14, 29, 44];
      const grid = [];
      for (let yr = topTick; yr >= lo; yr -= step) {
        const x = xOf(yr);
        grid.push(`<line x1="${f(x)}" y1="6" x2="${f(x)}" y2="52"/><text x="${f(x)}" y="65">${yr}</text>`);
      }
      const bars = list.map(item => {
        const y = laneYs[activeLanes.indexOf(item.lane)] ?? 44;
        const x2 = xOf(item.vEnd);
        const rightMark = item.ongoing ? hArrow(x2, y) : hCap(x2, y);
        if (item.start < lo) {
          const x1 = xOf(lo);
          const dots = [18, 12, 6].map(d => `<circle class="end" cx="${f(x1 - d)}" cy="${y}" r="1.8"/>`).join('');
          return `<g style="color:${item.color}">${dots}<line class="bar" x1="${f(x1)}" y1="${y}" x2="${f(x2)}" y2="${y}"/>${rightMark}</g>`;
        }
        const x1 = xOf(item.start);
        return `<g style="color:${item.color}"><line class="bar" x1="${f(x1)}" y1="${y}" x2="${f(x2)}" y2="${y}"/>${hCap(x1, y)}${rightMark}</g>`;
      });
      return `<g class="${cls}"><g class="grid">${grid.join('')}</g><line class="axis" x1="${xLeft}" y1="52" x2="${xRight}" y2="52"/>${bars.join('')}</g>`;
    };
    const recentItems = items.filter(i => !i.earlier);
    horizWrap.innerHTML = `<svg class="tl-horiz" viewBox="0 0 360 70" role="img" aria-label="Horizontal overlapping experience and education timeline">
      ${renderHoriz('tl-recent', trimYear, recentItems)}
      ${renderHoriz('tl-all', minYear, items)}
    </svg>`;
  }

  const details = wrap.querySelector('details');
  if (details) details.addEventListener('toggle', () => wrap.classList.toggle('open', details.open));
}

document.addEventListener('DOMContentLoaded', () => {
  document.querySelector('.theme-toggle').addEventListener('click', toggleTheme);
  document.querySelectorAll('img[data-inline-svg]').forEach(img => inlineSvg(img).catch(() => {}));
  document.querySelectorAll('.exp-wrap').forEach(buildTimeline);
  document.querySelectorAll('.run').forEach(figure => startRun(figure).catch(() => {}));
  document.querySelectorAll('[data-repo]').forEach(element => refreshStars(element).catch(() => {}));
});
