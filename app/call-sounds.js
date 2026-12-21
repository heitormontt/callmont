'use strict';

const callSounds = (() => {
  const preference = 'callmont.callSounds';
  const clips = new Map();
  let enabled = localStorage.getItem(preference) !== 'off';
  let ringing;
  let lastPeerCue = -Infinity;

  function clip(name) {
    if (!clips.has(name)) clips.set(name, new Audio(`call-sounds/${name}.wav`));
    return clips.get(name);
  }

  function stop(name) {
    const audio = clips.get(name);
    if (!audio) return;
    audio.pause();
    if (audio.currentTime) audio.currentTime = 0;
  }

  function play(name, volume, repeat = false) {
    if (!enabled) return;
    const audio = clip(name);
    audio.volume = volume;
    audio.loop = repeat;
    audio.currentTime = 0;
    void audio.play().catch(() => {});
  }

  function playRing() {
    if (ringing) play(ringing.name, ringing.name === 'incoming' ? .42 : .34, ringing.repeat);
  }

  const setting = document.getElementById('call-sounds-enabled');
  setting.checked = enabled;
  setting.addEventListener('change', () => {
    enabled = setting.checked;
    localStorage.setItem(preference, enabled ? 'on' : 'off');
    if (enabled) playRing();
    else for (const name of clips.keys()) stop(name);
  });

  window.addEventListener('pagehide', () => {
    for (const name of clips.keys()) stop(name);
  });

  return {
    ring(name, id, repeat = false) {
      if (ringing?.id === id && ringing?.name === name) return;
      if (ringing) stop(ringing.name);
      ringing = id ? { name, id, repeat } : undefined;
      playRing();
    },
    cue(name, peer = false) {
      if (!enabled) return;
      const now = performance.now();
      if (peer && now - lastPeerCue < 450) return;
      lastPeerCue = now;
      stop(name === 'connect' ? 'disconnect' : 'connect');
      play(name, peer ? .19 : .34);
    },
  };
})();
