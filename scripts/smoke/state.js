// Real-page probe: paste into the DevTools console on a YouTube watch page (or run it from an
// agent's browser tool). Reports what the extension thinks is happening. Read only.
(() => {
  const run = (() => {
    try {
      return JSON.parse(sessionStorage.getItem('nobody-asked:run:v1')) || {};
    } catch {
      return {};
    }
  })();
  const video = document.querySelector('video');
  const overlay = document.getElementById('nobody-asked-overlay')?.shadowRoot;
  return {
    // a field only current builds write: false means Chrome is still running an older copy
    currentBuild: 'held' in run,
    phase: run.phase,
    reloads: run.reloads,
    resumeTarget: run.resumeTarget,
    videoTime: video?.currentTime,
    paused: video?.paused,
    muted: video?.muted,
    adOnScreen: /ad-showing|ad-interrupting/.test(document.getElementById('movie_player')?.className || ''),
    line: overlay?.querySelector('.line')?.textContent,
    meta: overlay?.querySelector('.meta')?.textContent,
  };
})();
