import './style.css';
import './asset-panel.css';
import './material-panel.css';
import { Game } from './game/Game.js';

const gameRoot = document.querySelector('#game');
const status = document.querySelector('#status');
const startMessage = document.querySelector('#start-message');

async function start() {
  try {
    const game = new Game(gameRoot, {
      onReady: () => { status.textContent = 'WORLD ONLINE  •  CLICK TO PLAY'; },
      onLock: () => {
        startMessage.classList.add('hidden');
        document.body.classList.add('playing');
        status.textContent = 'WASD MOVE  •  SPACE JUMP  •  ESC PAUSE';
      },
      onUnlock: () => {
        if (document.body.classList.contains('editing-world')) return;
        startMessage.classList.remove('hidden');
        document.body.classList.remove('playing');
        status.textContent = 'PAUSED  •  CLICK TO RESUME';
      },
    });
    await game.init();
    game.start();
    window.addEventListener('beforeunload', () => game.dispose(), { once: true });
  } catch (error) {
    console.error(error);
    status.textContent = 'FAILED TO INITIALIZE — CHECK THE CONSOLE';
  }
}

start();
