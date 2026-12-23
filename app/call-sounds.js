'use strict';

const callSounds = (() => {
  const preference = 'callmont.callSounds';
  const clips = new Map();
  let enabled = localStorage.getItem(preference) !== 'off';
  let ringing;
  let output = 'default';
  let lastPeerCue = -Infinity;
  let capturingSystemAudio = false;
  let controlQueue = Promise.resolve();
  let controlPlayback = new AbortController();

  function route(clip, deviceId) {
    clip.routing = (clip.routing ?? Promise.resolve()).then(async () => {
      if (output !== deviceId) return;
      try { await clip.audio.setSinkId(deviceId); }
      catch {
        if (output === deviceId && deviceId !== 'default') {
          try { await clip.audio.setSinkId('default'); } catch { /* Use the current device. */ }
        }
      }
    });
  }

  function clip(name) {
    if (!clips.has(name)) {
      const audio = new Audio('call-sounds/' + name + '.wav');
      const entry = { audio, playback: 0 };
      if (output !== 'default') route(entry, output);
      clips.set(name, entry);
    }
    return clips.get(name);
  }

  function stop(name) {
    const entry = clips.get(name);
    if (!entry) return;
    entry.playback += 1;
    const { audio } = entry;
    audio.pause();
    if (audio.currentTime) audio.currentTime = 0;
  }

  async function play(name, volume, repeat = false) {
    if (!enabled) return false;
    const entry = clip(name);
    const playback = ++entry.playback;
    let routing;
    do {
      routing = entry.routing;
      if (routing) await routing;
      if (playback !== entry.playback || !enabled) return false;
    } while (routing !== entry.routing);
    const { audio } = entry;
    audio.volume = volume;
    audio.loop = repeat;
    audio.currentTime = 0;
    await audio.play();
    return true;
  }

  async function playControlCue(name, signal) {
    if (signal.aborted) return;
    const { audio } = clip(name);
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
      void play(name, .32).then((started) => { if (!started) finish(); }, finish);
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
      if (output === deviceId) return;
      output = deviceId;
      for (const entry of clips.values()) route(entry, deviceId);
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
