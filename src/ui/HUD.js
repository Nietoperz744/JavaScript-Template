export function createHud() {
  // HUD markup is currently authored in index.html.
  // Keep this module as the home for future in-game UI systems.
  return {
    setStatus(message) {
      const status = document.querySelector('#status');
      if (status) status.textContent = message;
    },
    /** Keys held this run, listed in the bottom-left corner as icon + name. */
    setKeys(names = []) {
      const list = document.querySelector('#hud-keys');
      if (!list) return;
      list.replaceChildren(...names.map((name) => {
        const row = document.createElement('div');
        row.className = 'hud-key';
        const icon = document.createElement('span');
        icon.className = 'hud-key-icon';
        icon.textContent = '⚿';
        const label = document.createElement('span');
        label.textContent = name;
        row.append(icon, label);
        return row;
      }));
      list.hidden = names.length === 0;
    },
    /** Simple full-screen death card shown for a moment after being caught. */
    setDeath(visible) {
      const screen = document.querySelector('#death-screen');
      if (screen) screen.hidden = !visible;
    },
  };
}
