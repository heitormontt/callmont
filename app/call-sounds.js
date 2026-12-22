'use strict';

const callSounds = (() => {
  const preference = 'callmont.callSounds';
  const clips = new Map();
  let enabled = localStorage.getItem(preference) !== 'off';
  let ringing;
  let output = 'default';
  let outputReady = Promise.resolve();
  let lastPeerCue = -Infinity;
  let capturingSystemAudio = false;
  let controlQueue = Promise.resolve();
  let controlPlayback = new AbortController();

  function route(audio, deviceId) {
    return audio.setSinkId(deviceId).catch(() => {
      if (output === deviceId && deviceId !== 'default') return audio.setSinkId('default').catch(() => {});
    });
  }

  function clip(name) {
    if (!clips.has(name)) {
      const audio = new Audio('call-sounds/' + name + '.wav');
      if (output !== 'default') void route(audio, output);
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

  async function play(name, volume, repeat = false) {
    if (!enabled) return;
    const audio = clip(name);
    audio.volume = volume;
    audio.loop = repeat;
    audio.currentTime = 0;
    return audio.play();
  }

  async function playControlCue(name, signal) {
    await outputReady;
    if (signal.aborted) return;
    const audio = clip(name);
    await new Promise((resolve) => {
      const listeners = new AbortController();
      const options = { once: true, signal: listeners.signal };
      function finish() {
        listeners.abort();
        resolve();
      }
      audio.addEventListener('ended', finish, options);
      audio.addEventListener('error', finish, options);
      signal.addEventListener('abort', finish, options);
      void play(name, .32).catch(finish);
    });
  }

  function clearControlQueue() {
    controlPlayback.abort();
    controlPlayback = new AbortController();
    controlQueue = Promise.resolve();
  }

  function stopAll() {
    clearControlQueue();
    for (const name of clips.keys()) stop(name);
  }

  function playRing() {
    if (ringing) void play('ring', ringing.name === 'incoming' ? .42 : .34, ringing.repeat).catch(() => {});
  }

  clip('mic-mute');
  clip('mic-unmute');
  const setting = document.getElementById('call-sounds-enabled');
  setting.checked = enabled;
  setting.addEventListener('change', () => {
    enabled = setting.checked;
    localStorage.setItem(preference, enabled ? 'on' : 'off');
    if (enabled) playRing();
    else stopAll();
  });

  window.addEventListener('pagehide', stopAll);

  return {
    setOutput(deviceId) {
      output = deviceId;
      outputReady = Promise.all([...clips.values()].map((audio) => route(audio, deviceId)));
    },
    ring(name, id, repeat = false) {
      if (ringing?.id === id && ringing?.name === name) return;
      if (ringing) stop('ring');
      ringing = id ? { name, id, repeat } : undefined;
      playRing();
    },
    controlMuted(muted) {
      if (!enabled || capturingSystemAudio) return;
      const { signal } = controlPlayback;
      controlQueue = controlQueue.then(() => playControlCue(muted ? 'mic-mute' : 'mic-unmute', signal));
    },
    screenShare() {
      if (!capturingSystemAudio) void play('screen-share', .32).catch(() => {});
    },
    setSystemAudioCapture(active) {
      capturingSystemAudio = active;
      if (active) {
        clearControlQueue();
        stop('mic-mute');
        stop('mic-unmute');
        stop('screen-share');
      }
    },
    cue(name, peer = false) {
      if (!enabled) return;
      const now = performance.now();
      if (peer && now - lastPeerCue < 450) return;
      lastPeerCue = now;
      stop(name === 'connect' ? 'disconnect' : 'connect');
      void play(name, peer ? .19 : .34).catch(() => {});
    },
  };
})();
