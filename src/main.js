import './style.css';
import './asset-panel.css';
import './material-panel.css';
import './trigger-panel.css';
import './light-panel.css';
import './settings-panel.css';
import './menu/menu.css';
import { Game } from './game/Game.js';
import { initSettingsUi } from './ui/SettingsMenu.js';
import { createMainMenu } from './menu/MainMenu.js';

const gameRoot = document.querySelector('#game');
const status = document.querySelector('#status');
const startMessage = document.querySelector('#start-message');
initSettingsUi();
const mainMenu = createMainMenu();

async function start() {
  try {
    const game = new Game(gameRoot, {
      onReady: () => { status.textContent = 'WORLD ONLINE  •  CLICK TO PLAY'; },
      onLock: () => {
        startMessage.classList.add('hidden');
        document.body.classList.add('playing');
        status.textContent = 'WASD MOVE  •  SHIFT SPRINT  •  E INTERACT  •  ESC PAUSE';
      },
      onUnlock: () => {
        if (document.body.classList.contains('editing-world')) return;
        startMessage.classList.remove('hidden');
        document.body.classList.remove('playing');
        status.textContent = 'PAUSED  •  CLICK TO RESUME';
      },
    });
    await game.init();
    mainMenu.bindEditor(document.querySelector('#world-editor'));
    game.start();
    // A timer, not rAF: a backgrounded tab would otherwise keep the boot
    // loader up forever after a refresh.
    window.setTimeout(() => document.querySelector('#boot-loader')?.classList.add('is-ready'), 30);
    window.addEventListener('beforeunload', () => game.dispose(), { once: true });
  } catch (error) {
    console.error(error);
    status.textContent = 'FAILED TO INITIALIZE — CHECK THE CONSOLE';
    const loader = document.querySelector('#boot-loader');
    if (loader) {
      loader.querySelector('strong').textContent = 'Could not load the world';
      loader.querySelector('p').textContent = 'Check the browser console, then refresh to try again.';
      loader.querySelector('.boot-track')?.remove();
    }
  }
}

start();
