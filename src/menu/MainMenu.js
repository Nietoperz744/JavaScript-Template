import { settings, onSettingsChange } from '../settings/settings.js';
import { MenuScene } from './MenuScene.js';
import { STILL_SIZE } from './menuConfig.js';

/** Title shown by the menu (kept in one place so the logo and credits agree). */
export const GAME_TITLE = ['DEAD', 'STOCK'];

/** Wait before building the live shot, so it never competes with world loading. */
const LIVE_SCENE_DELAY_MS = 900;
/** How long a hidden menu keeps its GPU resources (a quick return to the menu stays instant). */
const DISPOSE_DELAY_MS = 20000;

const ACTIONS = [
  { id: 'play', label: 'Play', primary: true },
  { id: 'edit', label: 'Edit map' },
  { id: 'new-map', label: 'New map' },
  { id: 'settings', label: 'Settings' },
  { id: 'credits', label: 'Credits' },
];

/**
 * The game's main menu: title, buttons and the cinematic monster shot behind
 * them. The world editor still owns the actual mode switching (its own
 * `.world-menu` buttons), so every action here simply delegates to it, and the
 * menu is visible exactly while `#world-editor` carries `menu-open`.
 *
 * Rendering is lazy and cheap: a pre-rendered still is the first paint and the
 * fallback; the live WebGL shot is built after boot (never on `low` graphics),
 * paused whenever the menu is hidden, and disposed after a while.
 */
export class MainMenu {
  constructor() {
    this.scene = null;
    this.sceneLoading = null;
    this.visible = false;
    this.editorRoot = null;
    this.disposeTimer = 0;
    this.startTimer = 0;
    this.build();
    document.body.classList.add('has-main-menu');
    onSettingsChange((key) => { if (key === 'graphicsQuality') this.rebuildScene(); });
    window.__renderMenuStill = (options) => this.renderStill(options);
  }

  build() {
    const root = document.createElement('div');
    root.id = 'main-menu';
    root.className = 'main-menu';
    root.dataset.state = 'hidden';
    root.innerHTML = `
      <div class="mm-stage" aria-hidden="true">
        <div class="mm-still"></div>
        <div class="mm-live"></div>
        <div class="mm-shade"></div>
        <div class="mm-bar mm-bar-top"></div>
        <div class="mm-bar mm-bar-bottom"></div>
      </div>
      <main class="mm-panel">
        <p class="mm-kicker">Aisle 13 &middot; After hours</p>
        <h1 class="mm-title" aria-label="${GAME_TITLE.join(' ')}">
          <span class="mm-title-a" aria-hidden="true">${GAME_TITLE[0]}</span>
          <span class="mm-title-b" aria-hidden="true">${GAME_TITLE[1]}</span>
        </h1>
        <p class="mm-tagline">Don&rsquo;t stop running.</p>
        <nav class="mm-actions" aria-label="Main menu">
          ${ACTIONS.map((action) => `
            <button type="button" class="mm-action${action.primary ? ' is-primary' : ''}" data-mm-action="${action.id}"${action.id === 'settings' ? ' data-open-settings' : ''}>
              <span>${action.label}</span>
            </button>`).join('')}
        </nav>
        <p class="mm-hint">Arrow keys to choose &middot; Enter to confirm</p>
      </main>
      <section class="mm-credits" role="dialog" aria-label="Credits" hidden>
        <div class="mm-credits-card">
          <h2>Credits</h2>
          <p>${GAME_TITLE.join(' ')} is a browser horror prototype built with Three.js and Rapier physics.</p>
          <p>The monster, warehouse props and world are authored in the built-in world editor.</p>
          <button type="button" class="mm-action" data-mm-action="close-credits"><span>Back</span></button>
        </div>
      </section>`;
    document.body.appendChild(root);
    this.root = root;
    this.liveHost = root.querySelector('.mm-live');
    this.credits = root.querySelector('.mm-credits');
    this.actions = [...root.querySelectorAll('.mm-actions .mm-action')];

    root.addEventListener('click', (event) => {
      const button = event.target.closest('[data-mm-action]');
      if (button) this.handleAction(button.dataset.mmAction);
    });
    root.addEventListener('keydown', (event) => this.handleKey(event));
    // The in-world start card has its own "Main menu" button.
    document.addEventListener('click', (event) => {
      if (!event.target.closest?.('[data-mm-menu]')) return;
      if (document.pointerLockElement) document.exitPointerLock();
      this.editorRoot?.querySelector('[data-action="menu"]')?.click();
    });
    this.loadStill();
  }

  /** Fades the pre-rendered still in once it has decoded (it is also the boot loader backdrop). */
  loadStill() {
    const image = new Image();
    image.onload = () => this.root.classList.add('has-still');
    image.src = new URL('assets/menu/menu-bg.jpg', document.baseURI).href;
  }

  /** Starts following the editor: the menu is shown while its root has `menu-open`. */
  bindEditor(editorRoot) {
    this.editorRoot = editorRoot;
    if (!editorRoot) return;
    new MutationObserver(() => this.sync()).observe(editorRoot, { attributes: true, attributeFilter: ['class'] });
    this.sync();
  }

  sync() {
    const open = Boolean(this.editorRoot?.classList.contains('menu-open'));
    if (open) this.show();
    else this.hide();
  }

  show() {
    if (this.visible) return;
    this.visible = true;
    window.clearTimeout(this.disposeTimer);
    this.root.dataset.state = 'visible';
    this.root.classList.remove('is-busy');
    this.closeCredits();
    this.scheduleScene();
    this.scene?.start();
    if (!document.body.classList.contains('settings-open')) this.actions[0]?.focus({ preventScroll: true });
  }

  hide() {
    if (!this.visible) return;
    this.visible = false;
    this.root.dataset.state = 'hidden';
    window.clearTimeout(this.startTimer);
    this.scene?.stop();
    window.clearTimeout(this.disposeTimer);
    this.disposeTimer = window.setTimeout(() => this.disposeScene(), DISPOSE_DELAY_MS);
  }

  /** Delegates a mode switch to the world editor's own menu button. */
  delegate(action) {
    const target = this.editorRoot?.querySelector(`.world-menu [data-action="${action}"]`);
    if (!target) return;
    this.root.classList.add('is-busy');
    target.click();
  }

  handleAction(id) {
    if (this.root.classList.contains('is-busy') && ['play', 'edit', 'new-map'].includes(id)) return;
    if (id === 'play' || id === 'edit' || id === 'new-map') this.delegate(id);
    else if (id === 'credits') this.openCredits();
    else if (id === 'close-credits') this.closeCredits();
  }

  openCredits() {
    this.credits.hidden = false;
    this.root.classList.add('credits-open');
    this.credits.querySelector('button')?.focus({ preventScroll: true });
  }

  closeCredits() {
    if (this.credits.hidden) return;
    this.credits.hidden = true;
    this.root.classList.remove('credits-open');
    this.actions[this.actions.length - 1]?.focus({ preventScroll: true });
  }

  handleKey(event) {
    if (event.key === 'Escape' && !this.credits.hidden) {
      event.preventDefault();
      this.closeCredits();
      return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key) || !this.credits.hidden) return;
    event.preventDefault();
    const index = this.actions.indexOf(document.activeElement);
    const last = this.actions.length - 1;
    let next = index;
    if (event.key === 'ArrowDown') next = index < last ? index + 1 : 0;
    else if (event.key === 'ArrowUp') next = index > 0 ? index - 1 : last;
    else next = event.key === 'Home' ? 0 : last;
    this.actions[next].focus({ preventScroll: true });
  }

  /* ---------------------------- live scene ---------------------------- */

  /** `low` graphics (or no WebGL) keeps the still image only. */
  sceneQuality() {
    const quality = settings.get('graphicsQuality');
    return quality === 'low' ? null : quality;
  }

  scheduleScene() {
    if (this.scene || this.sceneLoading || !this.sceneQuality()) return;
    window.clearTimeout(this.startTimer);
    this.startTimer = window.setTimeout(() => this.createScene(), LIVE_SCENE_DELAY_MS);
  }

  async createScene() {
    const quality = this.sceneQuality();
    if (!quality || this.scene || this.sceneLoading || !this.visible) return;
    const scene = new MenuScene(this.liveHost);
    this.sceneLoading = scene.init({ quality }).then(() => {
      this.sceneLoading = null;
      if (this.visible) {
        this.scene = scene;
        scene.start();
        this.root.classList.add('has-live');
      } else {
        scene.dispose();
      }
    }).catch((error) => {
      console.warn('[Menu] The live menu shot could not start; using the still image.', error);
      scene.dispose();
      this.sceneLoading = null;
      this.root.classList.remove('has-live');
    });
    window.addEventListener('resize', this.onResize ??= () => this.scene?.resize());
  }

  disposeScene() {
    this.scene?.dispose();
    this.scene = null;
    this.root.classList.remove('has-live');
    if (this.onResize) window.removeEventListener('resize', this.onResize);
    this.onResize = null;
  }

  rebuildScene() {
    this.disposeScene();
    if (this.visible) this.scheduleScene();
  }

  /**
   * Renders the shot at a fixed moment and resolution and returns it as a data URL
   * (`window.__renderMenuStill()`); used to bake `public/assets/menu/menu-bg*.jpg`.
   * @param {{ width?: number, height?: number, type?: 'image/png'|'image/jpeg', quality?: number, time?: number }} [options]
   */
  async renderStill({ width = STILL_SIZE.width, height = STILL_SIZE.height, type = 'image/png', quality = 0.92, time } = {}) {
    let scene = this.scene;
    let temporary = null;
    if (!scene) {
      temporary = document.createElement('div');
      temporary.style.cssText = 'position:fixed;left:-99999px;top:0;width:640px;height:360px;';
      document.body.appendChild(temporary);
      scene = new MenuScene(temporary);
      await scene.init({ quality: 'high' });
    }
    const blob = await scene.renderStill({ width, height, type, quality, time });
    if (temporary) {
      scene.dispose();
      temporary.remove();
    }
    return await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.readAsDataURL(blob);
    });
  }
}

/** Creates the menu once; call `bindEditor()` when the world editor exists. */
export function createMainMenu() {
  return new MainMenu();
}
