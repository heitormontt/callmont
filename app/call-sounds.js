'use strict';

const callSounds = (() => {
  const preference = 'callmont.callSounds';
  const clips = new Map();
  let enabled = localStorage.getItem(preference) !== 'off';
  let ringing;
  let output = 'default';
  let lastPeerCue = -Infinity;

  function clip(name) {
    if (!clips.has(name)) {
      const audio = new Audio('call-sounds/' + name + '.wav');
      if (output !== 'default') void audio.setSinkId(output).catch(() => {});
      clips.set(name, audio);
    }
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
    if (ringing) play('ring', ringing.name === 'incoming' ? .42 : .34, ringing.repeat);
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
    setOutput(deviceId) {
      output = deviceId;
      for (const audio of clips.values()) void audio.setSinkId(deviceId).catch(() => {});
    },
    ring(name, id, repeat = false) {
      if (ringing?.id === id && ringing?.name === name) return;
      if (ringing) stop('ring');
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
