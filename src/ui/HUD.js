export function createHud() {
  // HUD markup is currently authored in index.html.
  // Keep this module as the home for future in-game UI systems.
  return {
    setStatus(message) {
      const status = document.querySelector('#status');
      if (status) status.textContent = message;
    },
  };
}
