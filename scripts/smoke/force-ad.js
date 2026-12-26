// Real-page probe: pretends an ad is on screen for 6 seconds, to exercise a dodge without waiting
// for YouTube to serve one. The reload and resume that follow are real; the ad is not.
// Use only in your own test tab. Then run state.js after a few seconds.
(() => {
  const player = document.getElementById('movie_player');
  const at = document.querySelector('video')?.currentTime;
  const timer = setInterval(() => player.classList.add('ad-showing'), 40);
  setTimeout(() => {
    clearInterval(timer);
    player.classList.remove('ad-showing');
  }, 6000);
  return `ad forced at ${at?.toFixed(1)}s`;
})();
