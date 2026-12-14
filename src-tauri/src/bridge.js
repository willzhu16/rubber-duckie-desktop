(() => {
  const send = (action, value = null) => window.__TAURI_INTERNALS__.invoke('pet_action', { action, value })
    .catch(() => {
      const error = document.getElementById('error');
      if (error) error.textContent = 'Duckie could not update its desktop window.';
    });
  window.duckieDesktop = Object.freeze({
    interactive() {},
    quit: () => send('quit'),
    expand: (value) => send('expand', value),
    resize: (value) => send('resize', value),
    beginMove: () => send('drag'),
    endMove() {},
    setPushToTalk: (value) => window.__TAURI_INTERNALS__.invoke('pet_action', { action: 'shortcut', value }),
    onPushToTalk(callback) {
      const down = () => callback('press'), up = () => callback('release');
      window.addEventListener('duckie-press', down);
      window.addEventListener('duckie-release', up);
      return () => {
        window.removeEventListener('duckie-press', down);
        window.removeEventListener('duckie-release', up);
      };
    },
    onInterrupt(callback) {
      window.addEventListener('duckie-interrupt', callback);
      return () => window.removeEventListener('duckie-interrupt', callback);
    },
  });
})();
