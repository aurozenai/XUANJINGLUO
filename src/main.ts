import './style.css';
import {
  assembleEntries, canonicalCode, channelList, channels, extraordinary, fetchAsset, isExtra,
  locationSummary, sides, standardUrl, type Channels, type Entry, type Point,
} from './data.ts';
import { findEntry, parsePlan, playbackPoints, type PlanRow, type PlanSide } from './plan.ts';
import type { Viewer } from './viewer.ts';

function get<T extends HTMLElement = HTMLElement>(id: string) {
  return document.getElementById(id) as T;
}
function element<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = '') {
  const node = document.createElement(tag);
  node.textContent = text;
  node.className = className;
  return node;
}
function action(text: string, callback: () => void, className = '') {
  const button = element('button', text, className);
  button.type = 'button';
  button.addEventListener('click', callback);
  return button;
}

const atlasTab = get<HTMLButtonElement>('atlas-tab');
const simulationTab = get<HTMLButtonElement>('simulation-tab');
const search = get<HTMLInputElement>('search');
const detail = get('point-detail');
const resultList = get('point-list');
const filters = get('filter-groups');
const sceneMessage = get('scene-message');
const viewButtons = [...document.querySelectorAll<HTMLButtonElement>('[data-view]')];
const planText = get<HTMLTextAreaElement>('plan-text');
const planList = get<HTMLOListElement>('plan-list');
const status = get('simulation-status');
const progress = get('playback-progress');
const confirmation = get<HTMLInputElement>('confirm-plan');
const play = get<HTMLButtonElement>('play');
const step = get<HTMLButtonElement>('step');
const replay = get<HTMLButtonElement>('replay');
const active = new Set<string>();
const filterButtons = new Map<string, HTMLButtonElement>();
let entries: Entry[] = [];
let viewer: Viewer | undefined;
let sceneReady = false;
let selected: { entry: Entry; point: Point } | undefined;
let simulationMode = false;

function matchingEntries() {
  const query = search.value.trim().normalize('NFKC');
  if (query) {
    const code = canonicalCode(query);
    const pronunciation = query.toLowerCase().normalize('NFD').replace(/\p{M}|\s/gu, '');
    return entries.filter(entry => entry.name.includes(query) || entry.code.includes(code) ||
      entry.pinyin.toLowerCase().normalize('NFD').replace(/\p{M}|\s/gu, '').includes(pronunciation));
  }
  if (!active.size) return entries;
  const references = new Set<string>();
  for (const id of active) if (isExtra(id)) {
    references.add(extraordinary[id].anchor);
    extraordinary[id].route.forEach(code => references.add(code));
  }
  return entries.filter(entry => active.has(entry.channel) || references.has(entry.code));
}

function selectPoint(entry: Entry, point = entry.points[0], focus = true) {
  selected = { entry, point };
  viewer?.select(point, focus);
  if (focus) updateViewLabel(entry.code === 'GV28' ? '口腔局部' : '穴位近景');
  renderDetail();
  resultList.querySelector('[aria-current]')?.removeAttribute('aria-current');
  get(`result-${entry.code}`)?.setAttribute('aria-current', 'true');
}

function renderDetail() {
  detail.replaceChildren();
  if (!selected) {
    get('detail-tag').textContent = '经穴';
    if (active.size === 1) {
      const id = [...active][0];
      if (isExtra(id)) {
        detail.append(element('h3', channels.get(id)!.name, 'point-name'),
          element('p', extraordinary[id].summary, 'description'));
        const entry = entries.find(record => record.code === extraordinary[id].anchor);
        if (entry) detail.append(action(`查看八脉交会穴 · ${entry.name}`, () => selectPoint(entry), 'point-shortcut'));
        return;
      }
    }
    detail.append(element('p', '在模型上点选穴位，或使用下方索引查看定位。', 'description'));
    const shortcuts = element('div', '', 'shortcut-row');
    for (const code of ['LI4', 'ST36', 'GV20']) {
      const entry = entries.find(item => item.code === code);
      if (entry) shortcuts.append(action(entry.name, () => selectPoint(entry), 'point-shortcut'));
    }
    detail.append(shortcuts);
    return;
  }
  const { entry, point } = selected;
  const channel = channels.get(entry.channel)!;
  get('detail-tag').textContent = entry.code;
  const metadata = element('p', `${entry.pinyin} · ${sides[point.side]}`, 'point-meta');
  const affiliation = element('p', channel.name, 'affiliation');
  affiliation.style.setProperty('--channel', channel.color);
  detail.append(element('h3', entry.name, 'point-name'), metadata, affiliation,
    element('h4', '体表定位', 'detail-label'), element('p', locationSummary(entry), 'description'));
  if (entry.points.length > 1) {
    const options = element('div', '', 'shortcut-row');
    for (const variant of entry.points) {
      const button = action(sides[variant.side], () => selectPoint(entry, variant), 'point-shortcut');
      button.setAttribute('aria-pressed', String(point.id === variant.id));
      options.append(button);
    }
    detail.append(options);
  }
  const source = element('a', `GB/T 12346-2021 · ${entry.section}`, 'detail-source');
  source.href = `${standardUrl}#page=${entry.page}`;
  source.target = '_blank';
  source.rel = 'noopener';
  detail.append(source);
}

function updateLayers() {
  for (const [id, button] of filterButtons) button.setAttribute('aria-pressed', String(active.has(id)));
  const matches = matchingEntries();
  const codes = active.size || search.value.trim() ? new Set(matches.map(entry => entry.code)) : new Set<string>();
  viewer?.setLayers(active, codes);
  get('result-count').textContent = `${matches.length} 个`;
  resultList.replaceChildren();
  if (!matches.length) resultList.append(element('p', '未找到匹配的穴位。', 'empty'));
  const items = document.createDocumentFragment();
  for (const entry of matches) {
    const button = action('', () => selectPoint(entry), 'point-result');
    button.id = `result-${entry.code}`;
    if (entry.code === selected?.entry.code) button.setAttribute('aria-current', 'true');
    const dot = element('span', '', 'channel-dot');
    dot.style.setProperty('--channel', channels.get(entry.channel)!.color);
    button.append(dot, element('span', entry.name), element('span', entry.code, 'result-code'));
    items.append(button);
  }
  resultList.append(items);
  resultList.scrollTop = 0;
  renderDetail();
}

function buildFilters() {
  for (const group of [
    { name: '十二经脉', items: channelList.slice(0, 12) },
    { name: '奇经八脉', items: channelList.slice(12) },
  ]) {
    const section = element('section', '', 'filter-section');
    section.append(element('h3', group.name));
    const grid = element('div', '', 'channel-grid');
    for (const { id, name, color } of group.items) {
      const button = action('', () => {
        if (!active.delete(id)) active.add(id);
        updateLayers();
      }, 'channel-button');
      const dot = element('span', '', 'channel-dot');
      button.style.setProperty('--channel', color);
      button.append(dot, element('span', group.items.length === 12 ? name.slice(3) : name));
      button.setAttribute('aria-label', name);
      button.setAttribute('aria-pressed', 'false');
      filterButtons.set(id, button);
      grid.append(button);
    }
    section.append(grid);
    filters.append(section);
  }
}

function updateViewLabel(label: string, activeView?: string) {
  get('active-caption').textContent = label;
  for (const button of viewButtons) {
    const isActive = button.dataset.view === activeView;
    button.classList.toggle('active', isActive);
    button.setAttribute('aria-pressed', String(isActive));
  }
}

function setView(view: 'front' | 'back' | 'side') {
  const labels = { front: '正面', back: '背面', side: '侧面' };
  viewer?.setView(view);
  updateViewLabel(labels[view], view);
}
for (const button of viewButtons) {
  button.addEventListener('click', () => setView(button.dataset.view as 'front' | 'back' | 'side'));
}
get('reset-view').addEventListener('click', () => setView('front'));
get('zoom-in').addEventListener('click', () => viewer?.zoom(0.78));
get('zoom-out').addEventListener('click', () => viewer?.zoom(1.28));
search.addEventListener('input', updateLayers);
const listToggle = get<HTMLButtonElement>('list-toggle');
listToggle.addEventListener('click', () => {
  const expanded = listToggle.getAttribute('aria-expanded') === 'true';
  listToggle.setAttribute('aria-expanded', String(!expanded));
  listToggle.textContent = expanded ? '展开' : '收起';
  resultList.classList.toggle('collapsed', expanded);
});
get('clear-filters').addEventListener('click', () => {
  active.clear();
  selected = undefined;
  search.value = '';
  viewer?.select(undefined);
  setView('front');
  updateLayers();
});

let rows: PlanRow[] = [];
let queue: Point[] = [];
let cursor = 0;
let running = false;
let timer: number | undefined;

function updatePlayer() {
  const ready = Boolean(sceneReady && confirmation.checked && rows.length && rows.every(row => row.entry && row.side && !row.note));
  play.disabled = !ready || cursor === queue.length;
  play.textContent = running ? '暂停' : cursor ? '继续' : '播放';
  step.disabled = !ready || running || cursor === queue.length;
  replay.disabled = !ready || cursor === 0;
  planList.querySelectorAll<HTMLElement>('[data-step]').forEach(item => {
    item.classList.toggle('current', Number(item.dataset.step) === currentRowIndex());
  });
}
function pause() {
  if (timer !== undefined) window.clearTimeout(timer);
  timer = undefined;
  running = false;
}
function resetPlayback() {
  pause();
  cursor = 0;
  viewer?.clearNeedles();
  progress.textContent = '';
  updatePlayer();
}
function currentRowIndex() {
  if (!cursor) return -1;
  let played = cursor;
  return rows.findIndex(row => {
    played -= row.side === 'B' ? 2 : 1;
    return played <= 0;
  });
}
function invalidate() {
  confirmation.checked = false;
  queue = [];
  resetPlayback();
}

function renderPlan(focusIndex?: number) {
  planList.replaceChildren();
  const unresolved = rows.filter(row => row.note || !row.entry || !row.side).length;
  status.textContent = unresolved ? `有 ${unresolved} 条待核对。可更正、确认或移除。` : rows.length ? `已识别 ${rows.length} 条，请核对后播放。` : '请添加至少一个穴位。';
  rows.forEach((row, index) => {
    const item = element('li', '', 'plan-item');
    item.tabIndex = -1;
    item.dataset.step = String(index);
    const header = element('div', '', 'plan-item-head');
    header.append(element('strong', row.entry ? `${index + 1}. ${row.entry.name}` : `${index + 1}. 待识别`));
    const move = (offset: number) => {
      const at = index + offset;
      [rows[at], rows[index]] = [rows[index], rows[at]];
      invalidate();
      renderPlan(at);
    };
    const up = action('上移', () => move(-1), 'quiet');
    up.disabled = index === 0;
    const down = action('下移', () => move(1), 'quiet');
    down.disabled = index === rows.length - 1;
    header.append(up, down, action('移除', () => {
      rows.splice(index, 1);
      invalidate();
      renderPlan(Math.min(index, rows.length - 1));
    }, 'quiet'));
    item.append(header, element('p', row.excerpt, 'excerpt'));
    if (row.note) item.append(element('p', row.note, 'review-note'));
    if (row.entry) {
      const label = element('label', '侧别 ', 'side-label');
      const select = element('select');
      const options = row.entry.points[0].side === 'M'
        ? [['M', '正中']] : [['', '请选择'], ['L', '左侧'], ['R', '右侧'], ['B', '双侧']];
      for (const [value, name] of options) {
        const option = element('option', name);
        option.value = value;
        select.append(option);
      }
      select.value = row.side;
      select.setAttribute('aria-label', `${row.entry.name}侧别`);
      select.addEventListener('change', () => {
        row.side = select.value as PlanSide;
        invalidate();
        status.textContent = '侧别已修改，请重新确认。';
      });
      label.append(select);
      item.append(label);
      if (row.note) item.append(action('确认保留', () => {
        row.note = undefined;
        invalidate();
        renderPlan(index);
      }, 'point-shortcut'));
    } else {
      const input = element('input');
      input.placeholder = '输入正确的穴名或编号';
      input.setAttribute('aria-label', '更正未识别的穴位');
      input.setAttribute('list', 'point-options');
      const replace = () => {
        const entry = findEntry(input.value, entries);
        if (!entry) { status.textContent = '未找到该穴位，请使用国标穴名或编号。'; return; }
        row.entry = entry;
        row.side = entry.points[0].side === 'M' ? 'M' : '';
        row.note = undefined;
        invalidate();
        renderPlan(index);
      };
      input.addEventListener('keydown', event => { if (event.key === 'Enter') replace(); });
      item.append(input, action('更正', replace));
    }
    planList.append(item);
  });
  confirmation.disabled = rows.length === 0;
  updatePlayer();
  if (focusIndex !== undefined && focusIndex >= 0) (planList.children[focusIndex] as HTMLElement)?.focus();
}

function parseInput() {
  if (!entries.length) { status.textContent = '穴位资料正在加载，请稍后重试。'; return; }
  if (!planText.value.trim()) { status.textContent = '请先粘贴方案。'; return; }
  rows = parsePlan(planText.value, entries);
  invalidate();
  get('plan-review').hidden = false;
  get('add-row').hidden = false;
  renderPlan();
}
get('parse-plan').addEventListener('click', parseInput);
get('load-example').addEventListener('click', () => {
  planText.value = '演示方案：先标记左侧合谷（LI4），再标记双侧内关，最后标记百会。';
  parseInput();
});
planText.addEventListener('input', () => {
  if (!get('plan-review').hidden) {
    status.textContent = '文本已修改，请重新识别。';
    get('plan-review').hidden = true;
    invalidate();
  }
});
const manual = get<HTMLInputElement>('manual-point');
function addManual() {
  const entry = findEntry(manual.value, entries);
  if (!entry) { status.textContent = '请输入已收录的国标穴名或编号。'; return; }
  rows.push({ entry, excerpt: '手动添加', side: entry.points[0].side === 'M' ? 'M' : '' });
  manual.value = '';
  invalidate();
  renderPlan(rows.length - 1);
}
get('add-point').addEventListener('click', addManual);
manual.addEventListener('keydown', event => { if (event.key === 'Enter') addManual(); });
confirmation.addEventListener('change', () => {
  if (!confirmation.checked) { resetPlayback(); return; }
  if (rows.some(row => row.note || !row.entry || !row.side)) {
    confirmation.checked = false;
    status.textContent = '请先处理待核对条目，并补齐所有侧别。';
    return;
  }
  queue = playbackPoints(rows);
  status.textContent = `已确认 ${queue.length} 个演示步骤。`;
  updatePlayer();
});

function nextPoint() {
  const point = queue[cursor];
  if (!point) return;
  cursor++;
  const entry = entries.find(item => item.code === point.code)!;
  selectPoint(entry, point);
  viewer?.placeNeedle(point);
  progress.textContent = `${cursor} / ${queue.length} · ${sides[point.side]}${entry.name}${cursor === queue.length ? ' · 演示完成' : ''}`;
  if (cursor === queue.length) pause();
  updatePlayer();
}
function advance() {
  nextPoint();
  if (running) timer = window.setTimeout(advance, 1550);
}
play.addEventListener('click', () => {
  if (running) { pause(); updatePlayer(); return; }
  running = true;
  advance();
});
step.addEventListener('click', nextPoint);
replay.addEventListener('click', () => {
  resetPlayback();
  running = true;
  advance();
});

function setMode(simulation: boolean) {
  simulationMode = simulation;
  document.querySelector('.workspace')?.classList.toggle('simulation-mode', simulation);
  get('atlas-panel').hidden = simulation;
  get('simulation-panel').hidden = !simulation;
  atlasTab.classList.toggle('active', !simulation);
  atlasTab.setAttribute('aria-pressed', String(!simulation));
  simulationTab.classList.toggle('active', simulation);
  simulationTab.setAttribute('aria-pressed', String(simulation));
  if (!simulation) {
    resetPlayback();
    renderDetail();
  }
}
atlasTab.addEventListener('click', () => setMode(false));
simulationTab.addEventListener('click', () => setMode(true));

const sources = get<HTMLDialogElement>('sources-dialog');
get('sources-button').addEventListener('click', () => sources.showModal());
get('close-sources').addEventListener('click', () => sources.close());
sources.addEventListener('click', event => { if (event.target === sources) sources.close(); });

function setSceneUnavailable(message: string) {
  sceneMessage.textContent = message;
  sceneMessage.hidden = false;
  document.querySelectorAll<HTMLButtonElement>('.view-tools button, .zoom-tools button').forEach(button => { button.disabled = true; });
}
const viewport = get('viewport');
viewport.addEventListener('atlas-context-lost', () => {
  sceneReady = false;
  resetPlayback();
  setSceneUnavailable('3D 显示暂时中断，仍可查阅穴位。');
});
viewport.addEventListener('atlas-context-restored', () => {
  sceneReady = true;
  sceneMessage.hidden = true;
  document.querySelectorAll<HTMLButtonElement>('.view-tools button, .zoom-tools button').forEach(button => { button.disabled = false; });
  updatePlayer();
});

buildFilters();
renderDetail();
updateViewLabel('正面', 'front');
try {
  const [standard, points] = await Promise.all([
    fetchAsset<Omit<Entry, 'channel' | 'points'>[]>('standard.json'),
    fetchAsset<{ points: Point[] }>('acu361-points.json'),
  ]);
  entries = assembleEntries(standard, points);
  get('point-options').replaceChildren(...entries.map(entry => {
    const option = element('option', entry.code);
    option.value = entry.name;
    return option;
  }));
  updateLayers();
  try {
    const [{ createViewer }, routes] = await Promise.all([
      import('./viewer.ts'), fetchAsset<{ meridians: Channels }>('meridians.json'),
    ]);
    viewer = await createViewer(viewport, entries, routes.meridians, point => {
      const entry = entries.find(item => item.code === point.code);
      if (entry && (!simulationMode || !running)) selectPoint(entry, point);
    });
    sceneReady = true;
    sceneMessage.hidden = true;
    updateLayers();
    if (selected) viewer.select(selected.point);
    updatePlayer();
  } catch (error) {
    console.error(error);
    setSceneUnavailable('设备暂无法显示 3D 模型。穴位索引仍可使用。');
  }
} catch (error) {
  console.error(error);
  setSceneUnavailable('穴位数据加载失败，请刷新重试。');
}
