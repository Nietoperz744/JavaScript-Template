import { settings, onSettingsChange, resetSettings, SETTINGS_SCHEMA } from '../settings/settings.js';
import { initDisplayEffects } from '../settings/displayEffects.js';

/**
 * SETTINGS MENU
 *
 * A modal overlay (Audio / Controls / Graphics / Gameplay) over the pause
 * screen, the main menu or the editor. It needs no pointer lock, and opening it
 * releases the lock first so the cursor is usable.
 *
 *   openSettings() / closeSettings() / toggleSettings()
 *   initSettingsUi()  - call once at startup: wires every `[data-open-settings]`
 *                       element (start screen, menus) plus the HUD gear button.
 */

const percent = (value) => `${Math.round(value * 100)}%`;
const times = (value) => `${value.toFixed(2)}x`;
const degrees = (value) => `${Math.round(value)}°`;

/** Declarative layout: one entry per setting row, grouped into tabs. */
const TABS = [
  {
    id: 'audio',
    label: 'Audio',
    controls: [
      { key: 'masterVolume', label: 'Master volume', format: percent },
      { key: 'musicVolume', label: 'Music', format: percent },
      { key: 'sfxVolume', label: 'Sound effects', hint: 'Footsteps, doors and placed sound emitters.', format: percent },
    ],
  },
  {
    id: 'controls',
    label: 'Controls',
    controls: [
      { key: 'mouseSensitivity', label: 'Mouse sensitivity', format: times },
      { key: 'invertY', label: 'Invert Y axis', hint: 'Mouse up looks down.' },
    ],
  },
  {
    id: 'graphics',
    label: 'Graphics',
    controls: [
      {
        key: 'graphicsQuality',
        label: 'Quality',
        hint: 'Lower quality renders fewer pixels. Helps on weaker GPUs.',
        labels: { low: 'Low', medium: 'Medium', high: 'High' },
      },
      { key: 'brightness', label: 'Brightness', format: percent },
      { key: 'bloom', label: 'Bloom', hint: 'Glow around bright lights.' },
      { key: 'ssao', label: 'Ambient occlusion', hint: 'Soft contact shadows in corners.' },
      { key: 'filmGrain', label: 'Film grain' },
      { key: 'vignette', label: 'Vignette', hint: 'Darkened screen edges.' },
    ],
  },
  {
    id: 'gameplay',
    label: 'Gameplay',
    controls: [
      { key: 'fov', label: 'Field of view', format: degrees },
      { key: 'showFps', label: 'Show FPS counter' },
    ],
  },
];

const GEAR_ICON = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8"
  stroke-linecap="square" aria-hidden="true"><circle cx="12" cy="12" r="3.2"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M18.7 5.3l-2.1 2.1M7.4 16.6l-2.1 2.1"/></svg>`;

let root = null;
let panels = [];
let tabButtons = [];
let resetButton = null;
let resetTimer = 0;
let returnFocus = null;
let syncFns = [];
let isOpen = false;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** Slider row: range input with a live value label and a filled track. */
function sliderRow(control) {
  const spec = SETTINGS_SCHEMA[control.key];
  const input = el('input', 'sm-slider');
  input.type = 'range';
  input.min = spec.min;
  input.max = spec.max;
  input.step = spec.step;
  input.id = `sm-${control.key}`;
  const output = el('output', 'sm-value');
  output.htmlFor = input.id;
  const sync = () => {
    const value = settings.get(control.key);
    input.value = value;
    input.style.setProperty('--fill', `${((value - spec.min) / (spec.max - spec.min)) * 100}%`);
    output.textContent = control.format(value);
  };
  input.addEventListener('input', () => settings.set(control.key, Number(input.value)));
  return { field: [input, output], sync, forId: input.id };
}

/** Toggle row: a checkbox styled as an ON/OFF switch. */
function toggleRow(control) {
  const input = el('input', 'sm-toggle');
  input.type = 'checkbox';
  input.id = `sm-${control.key}`;
  input.setAttribute('role', 'switch');
  const output = el('output', 'sm-value');
  output.htmlFor = input.id;
  const sync = () => {
    input.checked = settings.get(control.key);
    output.textContent = input.checked ? 'ON' : 'OFF';
  };
  input.addEventListener('change', () => settings.set(control.key, input.checked));
  return { field: [input, output], sync, forId: input.id };
}

/** Dropdown row for enum settings. */
function selectRow(control) {
  const select = el('select', 'sm-select');
  select.id = `sm-${control.key}`;
  for (const option of SETTINGS_SCHEMA[control.key].options) {
    select.append(new Option(control.labels?.[option] ?? option, option));
  }
  const sync = () => { select.value = settings.get(control.key); };
  select.addEventListener('change', () => settings.set(control.key, select.value));
  return { field: [select], sync, forId: select.id };
}

function buildRow(control) {
  const spec = SETTINGS_SCHEMA[control.key];
  const built = spec.type === 'boolean' ? toggleRow(control)
    : spec.type === 'enum' ? selectRow(control)
      : sliderRow(control);
  const row = el('div', 'sm-row');
  const text = el('div', 'sm-label');
  const label = el('label', null, control.label);
  label.htmlFor = built.forId;
  text.append(label);
  if (control.hint) text.append(el('small', null, control.hint));
  const field = el('div', `sm-field sm-field-${spec.type}`);
  field.append(...built.field);
  row.append(text, field);
  syncFns.push(built.sync);
  return row;
}

function selectTab(id) {
  TABS.forEach((tab, index) => {
    const active = tab.id === id;
    tabButtons[index].setAttribute('aria-selected', String(active));
    tabButtons[index].tabIndex = active ? 0 : -1;
    panels[index].hidden = !active;
  });
}

function clearResetConfirm() {
  window.clearTimeout(resetTimer);
  resetButton?.classList.remove('is-confirming');
  if (resetButton) resetButton.textContent = 'Reset to defaults';
}

function onResetClick() {
  if (!resetButton.classList.contains('is-confirming')) {
    resetButton.classList.add('is-confirming');
    resetButton.textContent = 'Click again to confirm';
    resetTimer = window.setTimeout(clearResetConfirm, 3000);
    return;
  }
  clearResetConfirm();
  resetSettings();
}

function onTabKey(event) {
  const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
  if (!step) return;
  const index = tabButtons.indexOf(document.activeElement);
  const next = (index + step + TABS.length) % TABS.length;
  selectTab(TABS[next].id);
  tabButtons[next].focus();
  event.preventDefault();
}

function build() {
  root = el('div', 'sm-backdrop');
  root.hidden = true;

  const dialog = el('div', 'sm-dialog');
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.setAttribute('aria-labelledby', 'sm-title');
  dialog.tabIndex = -1;

  const header = el('header', 'sm-header');
  const heading = el('div');
  heading.append(el('span', 'sm-eyebrow', 'OPTIONS'), el('h2', null, 'Settings'));
  heading.lastChild.id = 'sm-title';
  const closeX = el('button', 'sm-icon-btn', '✕');
  closeX.type = 'button';
  closeX.setAttribute('aria-label', 'Close settings');
  closeX.addEventListener('click', closeSettings);
  header.append(heading, closeX);

  const tablist = el('div', 'sm-tabs');
  tablist.setAttribute('role', 'tablist');
  tablist.addEventListener('keydown', onTabKey);

  const body = el('div', 'sm-body');
  syncFns = [];
  TABS.forEach((tab) => {
    const button = el('button', 'sm-tab', tab.label);
    button.type = 'button';
    button.setAttribute('role', 'tab');
    button.id = `sm-tab-${tab.id}`;
    button.setAttribute('aria-controls', `sm-panel-${tab.id}`);
    button.addEventListener('click', () => selectTab(tab.id));
    const panel = el('div', 'sm-panel');
    panel.setAttribute('role', 'tabpanel');
    panel.id = `sm-panel-${tab.id}`;
    panel.setAttribute('aria-labelledby', button.id);
    panel.append(...tab.controls.map(buildRow));
    tabButtons.push(button);
    panels.push(panel);
    tablist.append(button);
    body.append(panel);
  });

  const footer = el('footer', 'sm-footer');
  resetButton = el('button', 'sm-btn', 'Reset to defaults');
  resetButton.type = 'button';
  resetButton.addEventListener('click', onResetClick);
  const hint = el('span', 'sm-hint', 'ESC TO CLOSE');
  const done = el('button', 'sm-btn sm-btn-primary', 'Close');
  done.type = 'button';
  done.addEventListener('click', closeSettings);
  footer.append(resetButton, hint, done);

  dialog.append(header, tablist, body, footer);
  root.append(dialog);
  document.body.append(root);

  // Clicking the dimmed area closes; a drag that ends there (slider) must not.
  let pressedBackdrop = false;
  root.addEventListener('pointerdown', (event) => { pressedBackdrop = event.target === root; });
  root.addEventListener('click', (event) => {
    if (event.target === root && pressedBackdrop) closeSettings();
  });
  // Keep game/editor shortcuts from reacting to keys typed into the menu.
  root.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeSettings();
    event.stopPropagation();
  });
  // Esc must work even when focus drifted outside the dialog.
  window.addEventListener('keydown', (event) => {
    if (isOpen && event.key === 'Escape') closeSettings();
  }, true);

  onSettingsChange(() => { if (isOpen) syncFns.forEach((sync) => sync()); });
  selectTab(TABS[0].id);
}

/** Opens the settings overlay, releasing pointer lock if the game holds it. */
export function openSettings() {
  if (isOpen) return;
  if (!root) build();
  if (document.pointerLockElement) document.exitPointerLock();
  syncFns.forEach((sync) => sync());
  returnFocus = document.activeElement;
  isOpen = true;
  root.hidden = false;
  document.body.classList.add('settings-open');
  root.firstElementChild.focus({ preventScroll: true });
}

/** Closes the overlay; the player clicks the game view to resume. */
export function closeSettings() {
  if (!isOpen) return;
  isOpen = false;
  clearResetConfirm();
  root.hidden = true;
  document.body.classList.remove('settings-open');
  if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
  returnFocus = null;
}

export function toggleSettings() {
  if (isOpen) closeSettings();
  else openSettings();
}

/** Startup wiring: display effects, the HUD gear button and every `[data-open-settings]` trigger. */
export function initSettingsUi() {
  initDisplayEffects();
  document.addEventListener('click', (event) => {
    if (event.target.closest?.('[data-open-settings]')) {
      event.preventDefault();
      openSettings();
    }
  });
  const hud = document.querySelector('#hud');
  if (hud && !hud.querySelector('.sm-gear')) {
    const gear = el('button', 'sm-gear');
    gear.type = 'button';
    gear.title = 'Settings';
    gear.setAttribute('aria-label', 'Open settings');
    gear.dataset.openSettings = '';
    gear.innerHTML = GEAR_ICON;
    hud.append(gear);
  }
}
