// Menus: title screen, pause menu, three save slots, options (quality, mouse, key bindings).
// Saves and settings live in this browser's localStorage; every access is guarded, so a private window just has no saves.

// ───────────────────────── key bindings ─────────────────────────
export const ACTIONS = [
  ['forward', 'Forward / nose down', ['KeyW', 'ArrowUp']], ['back', 'Back / brake / nose up', ['KeyS', 'ArrowDown']],
  ['left', 'Left / steer / roll left', ['KeyA', 'ArrowLeft']], ['right', 'Right / steer / roll right', ['KeyD', 'ArrowRight']],
  ['run', 'Run', ['ShiftLeft', 'ShiftRight']], ['jump', 'Jump / climb / handbrake', ['Space']],
  ['interact', 'Doors and people', ['KeyE']], ['vehicle', 'Get in / out', ['KeyF']],
  ['kick', 'Kick (also right-click)', ['KeyR']], ['fists', 'Fists', ['Digit1']], ['launcher', 'Rocket launcher', ['Digit2']],
  ['bat', 'Bat', ['Digit3']], ['pistol', 'Pistol', ['Digit4']], ['shotgun', 'Shotgun', ['Digit5']], ['smg', 'SMG', ['Digit6']], ['rifle', 'Rifle', ['Digit7']],
  ['throttleUp', 'Plane: throttle up', ['ShiftLeft', 'ShiftRight']], ['throttleDown', 'Plane: throttle down', ['ControlLeft', 'KeyC']],
  ['rudderLeft', 'Plane: rudder left', ['KeyQ']], ['rudderRight', 'Plane: rudder right', ['KeyE']],
  ['flaps', 'Plane: flaps (cycles)', ['KeyG']], ['assist', 'Plane: assist (off / level / full)', ['KeyU']], ['orbit', 'Plane: jump to orbit and back (look at the planet)', ['KeyO']], ['tether', 'Space suit: release or reattach the tether', ['KeyX']], ['callShip', 'Space suit: call your starship to you', ['KeyB']], ['view', 'Cockpit view', ['KeyV']], ['horn', 'Horn', ['KeyH']],
  ['map', 'Map', ['KeyM']], ['zoomMap', 'Minimap zoom (cycles)', ['KeyZ']], ['journal', 'Journal', ['KeyJ']], ['dropJob', 'Drop job (in journal)', ['KeyX']],
  ['skipHour', 'Skip an hour', ['KeyT']], ['perf', 'Performance stats', ['KeyP', 'F3']],
];
const DEFAULTS = Object.fromEntries(ACTIONS.map(([id, , keys]) => [id, keys.slice()]));
export const bind = structuredClone(DEFAULTS);
export const settings = { quality: null, sens: 1 };
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } },
};
{ const b = store.get('combo.keys'); if (b) for (const id in bind) if (Array.isArray(b[id])) bind[id] = b[id].slice(0, 2); if (bind.assist && bind.assist[0] === 'KeyY') bind.assist = ['KeyU']; const s = store.get('combo.settings'); if (s) Object.assign(settings, s); }
const saveSettings = () => { store.set('combo.keys', bind); store.set('combo.settings', settings); };
const ARROW = { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→' };
export const keyName = c => !c ? '—' : ARROW[c] || (c.startsWith('Key') ? c.slice(3) : c.startsWith('Digit') ? c.slice(5) : c.replace('Control', 'Ctrl').replace(/(Left|Right)$/, m => m === 'Left' ? ' L' : ' R'));
export const keyOf = id => keyName(bind[id]?.[0]);

// ───────────────────────── save slots ─────────────────────────
export const SLOTS = 3;
export const readSlot = n => store.get('combo.save.' + n);
export const writeSlot = (n, data) => store.set('combo.save.' + n, data);
export function latestSlot() { let best = -1, t = 0; for (let n = 1; n <= SLOTS; n++) { const s = readSlot(n); if (s && s.when > t) { t = s.when; best = n; } } return best; }
const ago = ms => { const m = Math.round((Date.now() - ms) / 60000); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : new Date(ms).toLocaleDateString(); };
const hms = s => s < 3600 ? `${Math.floor(s / 60)}:${String(Math.floor(s) % 60).padStart(2, '0')}` : `${Math.floor(s / 3600)}h ${String(Math.floor(s / 60) % 60).padStart(2, '0')}m`;      // m:ss under an hour, then 1h 05m

// ───────────────────────── screens ─────────────────────────
let root = null, hooks = null, screen = null, back = null, capture = null;
const h = (tag, attrs = {}, ...kids) => { const e = document.createElement(tag); for (const k in attrs) k.startsWith('on') ? e.addEventListener(k.slice(2), attrs[k]) : e.setAttribute(k, attrs[k]); for (const c of kids) e.append(c); return e; };
const btn = (label, fn, cls = '') => h('button', { class: cls, onclick: fn }, label);

export function initMenu(cb) {
  hooks = cb;
  root = document.getElementById('menu');
  addEventListener('keydown', e => {
    if (capture) {                     // waiting for a key to bind
      e.preventDefault(); e.stopImmediatePropagation();
      if (e.code !== 'Escape') { const [id, slot] = capture; if (e.code === 'Backspace' && slot === 1) bind[id][1] = undefined; else bind[id][slot] = e.code; bind[id] = bind[id].filter(Boolean); saveSettings(); }
      capture = null; options(options._from); return;
    }
    if (root.classList.contains('hidden')) return;
    if (e.code === 'Escape' && back) { e.preventDefault(); e.stopImmediatePropagation(); back(); }
  }, true);
}
function show(build, onBack = null, transparent = false) {
  root.classList.remove('hidden'); root.classList.toggle('see', transparent);
  root.replaceChildren(h('div', { class: 'card' }, ...build()));
  back = onBack;
}
export function hideMenu() { root.classList.add('hidden'); screen = null; back = null; }
export const menuOpen = () => !root.classList.contains('hidden');

export function title(note = '') {
  screen = 'title';
  const last = latestSlot();
  show(() => [
    h('h1', { class: 'logo' }, 'DefinitelyNot', h('span', {}, 'GTA')),
    h('p', { class: 'sub' }, 'Two islands, twelve towns. Every door opens, every building falls.'),
    ...(note ? [h('p', { class: 'note' }, note)] : []),
    h('div', { class: 'col' },
      ...(last > 0 ? [btn('Continue', () => hooks.load(last), 'big')] : []),
      btn('New Game', () => hooks.newGame(), last > 0 ? '' : 'big'),
      btn('Load Game', () => slots('load', title)),
      btn('Options', () => options(title)),
      btn('Quit Game', () => hooks.quit())),
    h('p', { class: 'foot' }, hooks.info()),
  ], null, true);
}
export function pauseMenu() {
  screen = 'pause';
  show(() => [
    h('h2', {}, 'Paused'),
    h('div', { class: 'col' },
      btn('Resume', () => hooks.resume(), 'big'),
      btn('Save Game', () => slots('save', pauseMenu)),
      btn('Load Game', () => slots('load', pauseMenu)),
      btn('Options', () => options(pauseMenu)),
      btn('Quit to Title', () => confirmBox('Quit to the title screen? Anything since your last save is lost.', () => hooks.toTitle(), pauseMenu))),
    h('p', { class: 'foot' }, hooks.info()),
  ], () => hooks.resume());
}
function confirmBox(text, yes, no) {
  show(() => [h('p', {}, text), h('div', { class: 'row' }, btn('Yes', yes, 'big'), btn('Cancel', no))], no);
}
function slots(mode, from) {
  screen = 'slots';
  const rows = [];
  for (let n = 1; n <= SLOTS; n++) {
    const s = readSlot(n);
    const label = s ? h('div', { class: 'slot' }, h('b', {}, `Slot ${n} · ${s.meta.place}`), h('span', {}, `${s.meta.story} · $${s.meta.money} · played ${hms(s.meta.play)} · ${ago(s.when)}`))
      : h('div', { class: 'slot' }, h('b', {}, `Slot ${n}`), h('span', {}, 'Empty'));
    const act = mode === 'save'
      ? () => (s ? confirmBox(`Overwrite slot ${n}?`, () => doSave(n, from), () => slots(mode, from)) : doSave(n, from))
      : s ? () => hooks.load(n) : null;
    const b = h('button', { class: 'slotbtn' + (act ? '' : ' off') }, label);
    if (act) b.onclick = act;
    const row = h('div', { class: 'slotrow' }, b);
    if (s) row.append(btn('Delete', () => confirmBox(`Delete slot ${n}?`, () => { try { localStorage.removeItem('combo.save.' + n); } catch {} slots(mode, from); }, () => slots(mode, from)), 'small'));
    rows.push(row);
  }
  show(() => [h('h2', {}, mode === 'save' ? 'Save Game' : 'Load Game'), ...rows, h('div', { class: 'row' }, btn('Back', from))], from);
}
function doSave(n, from) {
  const ok = writeSlot(n, hooks.snapshot());
  hooks.toast(ok ? `Saved to slot ${n}` : 'Could not save: this browser is blocking storage', ok ? 'good' : 'bad');
  from === pauseMenu ? hooks.resume() : from();
}
function options(from = back === null ? title : pauseMenu) {
  screen = 'options';
  const prev = from;
  const q = settings.quality ?? hooks.getQuality();
  const rows = ACTIONS.map(([id, label]) => h('div', { class: 'bind' }, h('span', {}, label),
    ...[0, 1].map(slot => btn(capture && capture[0] === id && capture[1] === slot ? 'press a key…' : keyName(bind[id][slot]), () => { capture = [id, slot]; options(prev); }, 'key'))));
  const sens = h('input', { type: 'range', min: '0.3', max: '2.5', step: '0.05', value: String(settings.sens) });
  sens.oninput = () => { settings.sens = +sens.value; saveSettings(); };
  show(() => [
    h('h2', {}, 'Options'),
    h('div', { class: 'row' }, 'Quality:', ...['Low', 'Medium', 'High'].map((l, i) => btn(l, () => { settings.quality = i; saveSettings(); hooks.setQuality(i); options(prev); }, q === i ? 'on' : ''))),
    h('div', { class: 'row' }, 'Mouse sensitivity:', sens),
    h('h3', {}, 'Controls'), h('p', { class: 'hint' }, 'Click a key, then press the new one. Esc cancels; Backspace clears the second key. Click always fires.'),
    h('div', { class: 'binds' }, ...rows),
    h('div', { class: 'row' }, btn('Reset to defaults', () => { for (const id in DEFAULTS) bind[id] = DEFAULTS[id].slice(); saveSettings(); options(prev); }), btn('Back', () => prev())),
  ], () => prev());
  options._from = prev;
}
