'use strict';

let AudioPresets, Room, RoomEvent, Track, VideoPreset, VideoQuality, supportsH265;
let voiceSdk;

function loadVoiceSdk() {
  if (voiceSdk) return voiceSdk;
  const script = document.createElement('script');
  script.src = 'livekit.js';
  voiceSdk = new Promise((resolve, reject) => {
    function fail() {
      script.remove();
      voiceSdk = undefined;
      reject(new Error('Não foi possível carregar o áudio da chamada. Tente novamente.'));
    }
    script.addEventListener('error', fail, { once: true });
    script.addEventListener('load', () => {
      if (!window.LivekitClient?.Room) { fail(); return; }
      ({ AudioPresets, Room, RoomEvent, Track, VideoPreset, VideoQuality, supportsH265 } = window.LivekitClient);
      resolve();
    }, { once: true });
    document.head.append(script);
  });
  return voiceSdk;
}

const voiceElement = (id) => document.getElementById(id);
const api = window.telemont;
const element = (tag, text, className) => {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
};
function voiceIcon(name) {
  const ns = 'http://www.w3.org/2000/svg';
  const node = document.createElementNS(ns, 'svg');
  const use = document.createElementNS(ns, 'use');
  node.setAttribute('class', 'icon');
  node.setAttribute('aria-hidden', 'true');
  use.setAttribute('href', `#i-${name}`);
  node.append(use);
  return node;
}

let room;
let selectedSource;
let share;
let busyShare = false;
let toastTimer;
let stageTrack;
let stageIdentity;
let videoSample;
let remoteScreens = [];
let avatarRows = new Map();
let callSilence;
let microphoneMuted = false;
let outputMuted = false;
let audioUpdateRoom;
const vocals = new Map();
const mutedParticipants = new Set();
let participantAudioIdentity;
const audioElements = new Map();
let loudSpeakers = new Set();

const saved = (key) => localStorage.getItem(`telemont.${key}`) || '';
const store = (key, value) => localStorage.setItem(`telemont.${key}`, value);
const supportsNoiseSuppression = Boolean(navigator.mediaDevices.getSupportedConstraints().noiseSuppression);
const noiseSuppressionEnabled = () => saved('noiseSuppression') !== 'off';

function voiceMessage(id, value) {
  voiceElement(id).textContent = value || '';
  voiceElement(id).hidden = !value;
}

function toast(value) {
  clearTimeout(toastTimer);
  voiceMessage('toast', value);
  toastTimer = setTimeout(() => voiceMessage('toast', ''), 4900);
}

function renderSpeaking() {
  for (const [identity, row] of avatarRows) row.toggleAttribute('data-speaking', loudSpeakers.has(identity));
}

function renderParticipantAudio() {
  const row = avatarRows.get(participantAudioIdentity);
  if (!row) {
    voiceElement('participant-audio').hidePopover();
    participantAudioIdentity = undefined;
    return;
  }
  const volume = vocals.get(participantAudioIdentity) ?? 100;
  const muted = mutedParticipants.has(participantAudioIdentity);
  voiceElement('participant-audio-name').textContent = row.querySelector('.call-participant-name').textContent;
  voiceElement('participant-volume').value = String(volume);
  voiceElement('participant-volume-value').value = volume + '%';
  const button = voiceElement('participant-mute');
  button.setAttribute('aria-pressed', String(muted));
  button.textContent = muted ? 'Reativar voz' : 'Silenciar voz';
}

function updateParticipantVoice() {
  const participant = room?.remoteParticipants.get(participantAudioIdentity);
  const track = participant?.getTrackPublication(Track.Source.Microphone)?.track;
  if (track) updateRemoteAudioVolume({ track, participant, source: Track.Source.Microphone });
  renderParticipantAudio();
}

voiceElement('participant-volume').addEventListener('input', (event) => {
  if (!participantAudioIdentity) return;
  vocals.set(participantAudioIdentity, event.currentTarget.valueAsNumber);
  updateParticipantVoice();
});

voiceElement('participant-mute').addEventListener('click', () => {
  if (!participantAudioIdentity) return;
  if (mutedParticipants.has(participantAudioIdentity)) mutedParticipants.delete(participantAudioIdentity);
  else mutedParticipants.add(participantAudioIdentity);
  updateParticipantVoice();
});

function renderParticipants() {
  const entries = room ? [room.localParticipant, ...room.remoteParticipants.values()] : [];
  const previousRows = avatarRows;
  const list = voiceElement('participants');
  const changed = entries.length !== previousRows.size || entries.some(({ identity }) => !previousRows.has(identity));
  const positions = new Map();
  if (changed && !reducedViewMotion.matches && list.getClientRects().length) {
    for (const [identity, row] of previousRows) positions.set(identity, row.getBoundingClientRect());
  }
  avatarRows = new Map();
  voiceElement('participant-count').textContent = entries.length;
  const nodes = entries.map((participant) => {
    const local = participant === room.localParticipant;
    const person = voiceContext?.profiles.get(participant.identity);
    const name = person?.name || participant.name || 'Participante';
    const row = previousRows.get(participant.identity) || element('li', undefined, 'call-participant');
    row.dataset.participant = participant.identity;
    const portrait = element('span', undefined, 'call-portrait');
    const picture = element('span', undefined, 'avatar');
    picture.setAttribute('aria-hidden', 'true');
    avatar(picture, name, person?.photo);
    const label = element('span', undefined, 'call-participant-label');
    const nameText = element('span', name, 'call-participant-name');
    nameText.title = name;
    label.append(nameText);
    if (participant.identity === voiceContext?.creatorId) label.append(creatorCrown());
    const isMuted = !participant.isMicrophoneEnabled;
    const indicator = voiceIcon(isMuted ? 'mic-off' : 'mic');
    indicator.setAttribute('role', 'img');
    indicator.setAttribute('aria-hidden', 'false');
    indicator.setAttribute('aria-label', isMuted ? 'Microfone silenciado' : 'Microfone ativo');
    indicator.classList.add('call-microphone-status');
    portrait.append(picture, indicator);
    if (local) {
      row.replaceChildren(portrait, label, element('span', 'Você', 'call-participant-self'));
    } else {
      let trigger = row.firstElementChild;
      if (!trigger) {
        trigger = element('button', undefined, 'call-participant-trigger');
        trigger.type = 'button';
        trigger.setAttribute('popovertarget', 'participant-audio');
        trigger.addEventListener('click', (event) => {
          const panel = voiceElement('participant-audio');
          const switching = panel.matches(':popover-open') && participantAudioIdentity !== participant.identity;
          participantAudioIdentity = participant.identity;
          renderParticipantAudio();
          if (switching) {
            event.preventDefault();
            panel.hidePopover();
            panel.showPopover({ source: trigger });
          }
        });
        row.append(trigger);
      }
      trigger.title = `Ajustar áudio de ${name}`;
      trigger.setAttribute('aria-label', trigger.title);
      const description = participant.identity === voiceContext?.creatorId
        ? 'Criador do grupo. ' + indicator.getAttribute('aria-label')
        : indicator.getAttribute('aria-label');
      trigger.setAttribute('aria-description', description);
      trigger.replaceChildren(portrait, label);
    }
    avatarRows.set(participant.identity, row);
    return row;
  });
  for (const [identity, row] of previousRows) {
    if (!avatarRows.has(identity)) row.remove();
  }
  for (const [index, row] of nodes.entries()) {
    const current = list.children[index];
    if (current !== row) list.insertBefore(row, current || null);
    if (!previousRows.has(row.dataset.participant)) animateView(row, 4);
  }
  for (const [identity, before] of positions) {
    const row = avatarRows.get(identity);
    if (!row) continue;
    for (const animation of row.getAnimations()) {
      if (animation.id === 'view-entry') animation.cancel();
    }
    const after = row.getBoundingClientRect();
    const x = before.left - after.left;
    const y = before.top - after.top;
    if (Math.abs(x) < 1 && Math.abs(y) < 1) continue;
    row.animate([{ translate: `${x}px ${y}px` }, { translate: 'none' }], {
      duration: 210, easing: 'cubic-bezier(.18, .75, .24, 1)',
    }).id = 'view-entry';
  }
  if (participantAudioIdentity) renderParticipantAudio();
  renderSpeaking();
  renderAudioControls();
}

function renderAudioControls() {
  const busy = connectingToRoom || Boolean(leavingRoom) || Boolean(room && audioUpdateRoom === room);
  const isMuted = Boolean(callSilence) || (room ? !room.localParticipant.isMicrophoneEnabled : microphoneMuted);
  const mic = voiceElement('toggle-mic');
  mic.setAttribute('aria-pressed', String(isMuted));
  mic.title = isMuted ? 'Ativar microfone' : 'Silenciar microfone';
  mic.setAttribute('aria-label', mic.title);
  mic.disabled = busy || Boolean(callSilence);
  voiceElement('microphone').disabled = Boolean(room) && busy;
  voiceElement('speakers').disabled = outputChanging || Boolean(requestedSink);

  const suppressNoise = supportsNoiseSuppression && noiseSuppressionEnabled();
  for (const id of ['toggle-noise-suppression', 'settings-noise-suppression']) {
    const control = voiceElement(id);
    control.disabled = busy || !supportsNoiseSuppression;
    control.setAttribute('aria-checked', String(suppressNoise));
  }
  voiceMessage('noise-support-note', supportsNoiseSuppression ? '' : 'Recurso indisponível neste ambiente.');
  const output = voiceElement('toggle-output-audio');
  output.disabled = Boolean(callSilence);
  output.setAttribute('aria-pressed', String(outputMuted || Boolean(callSilence)));
  output.textContent = outputMuted || callSilence ? 'Reativar áudio recebido' : 'Silenciar áudio recebido';

  const silence = voiceElement('toggle-call-silence');
  silence.disabled = busy;
  silence.setAttribute('aria-pressed', String(Boolean(callSilence)));
  silence.title = callSilence ? 'Restaurar o áudio da chamada' : 'Silenciar o microfone e o áudio da chamada';
}

function setCallSilence(state) {
  callSilence = state;
  for (const audio of audioElements.values()) updateRemoteAudioVolume(audio);
  renderAudioControls();
}

function updateVideoDetails() {
  const video = voiceElement('screen-video');
  const local = stageIdentity === room?.localParticipant.identity;
  const width = videoSample?.width || video.videoWidth;
  const height = videoSample?.height || video.videoHeight;
  const info = [width && height ? `${width} × ${height}` : 'Aguardando vídeo'];
  if (Number.isFinite(videoSample?.fps)) info.push(`${Math.round(videoSample.fps)} fps`);
  if (!local && document.fullscreenElement === voiceElement('stage') && Number.isFinite(videoSample?.displayedFps)) {
    info.push(`${Math.round(videoSample.displayedFps)} fps na tela`);
  }
  if (videoSample?.bitrate > 0) info.push(`${(videoSample.bitrate / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} Mb/s`);
  voiceElement('screen-details').textContent = `${local ? 'Ao vivo · ' : ''}${info.join(' · ')}`;
}

async function sampleVideo() {
  const track = stageTrack;
  const video = voiceElement('screen-video');
  if (!track || document.hidden || !video.getClientRects().length) return;
  const local = stageIdentity === room?.localParticipant.identity;
  const type = local ? 'outbound-rtp' : 'inbound-rtp';
  const bytesKey = local ? 'bytesSent' : 'bytesReceived';
  try {
    const report = await track.getRTCStatsReport();
    if (!report || track !== stageTrack) return;
    const sample = [...report.values()].filter((stat) => stat.type === type && stat.kind === 'video' && stat.frameWidth && stat.active !== false)
      .sort((a, b) => b.frameWidth * b.frameHeight - a.frameWidth * a.frameHeight)[0];
    if (!sample) return;
    const comparable = videoSample?.id === sample.id && sample.timestamp > videoSample.time;
    const seconds = comparable ? (sample.timestamp - videoSample.time) / 1000 : 0;
    const frames = local ? sample.framesEncoded : sample.framesDecoded;
    const bitrate = seconds ? Math.max(0, (sample[bytesKey] - videoSample.bytes) * 8 / seconds) : 0;
    const fps = seconds && Number.isFinite(frames) && Number.isFinite(videoSample.frames)
      ? Math.max(0, (frames - videoSample.frames) / seconds)
      : sample.framesPerSecond;
    const playback = local ? null : video.getVideoPlaybackQuality();
    const displayedFrames = playback ? playback.totalVideoFrames - playback.droppedVideoFrames : undefined;
    const displayedFps = seconds && displayedFrames >= videoSample.displayedFrames
      ? (displayedFrames - videoSample.displayedFrames) / seconds : undefined;
    videoSample = { id: sample.id, width: sample.frameWidth, height: sample.frameHeight, fps, frames,
      displayedFrames, displayedFps,
      bytes: sample[bytesKey], time: sample.timestamp, bitrate };
    updateVideoDetails();
  } catch { /* The track may end between reading the report and rendering it. */ }
}

function updateRemoteAudioVolume({ track, participant, source }) {
  let volume = 100;
  if (source === Track.Source.Microphone) {
    volume = mutedParticipants.has(participant.identity) ? 0 : vocals.get(participant.identity) ?? 100;
  }
  if (source === Track.Source.ScreenShareAudio) {
    volume = participant.identity === stageIdentity ? Number(voiceElement('screen-volume').value) : 0;
  }
  track.setVolume(callSilence || outputMuted ? 0 : volume / 100);
}

function setScreenAudio() {
  let subscribed = false;
  for (const audio of audioElements.values()) {
    if (audio.source !== Track.Source.ScreenShareAudio) continue;
    subscribed ||= audio.participant.identity === stageIdentity;
    updateRemoteAudioVolume(audio);
  }
  voiceElement('screen-volume-label').hidden = !subscribed;
}

function updateScreenSubscriptions() {
  const video = voiceElement('screen-video');
  const visible = !document.hidden && !video.hidden && video.getClientRects().length > 0;
  for (const { publication, participant } of remoteScreens) {
    const selected = visible && participant.identity === stageIdentity;
    if (selected) {
      publication.setVideoQuality(VideoQuality.HIGH);
      publication.setVideoFPS(60);
    }
    publication.setEnabled(selected);
  }
}

function updateScreenPlayback() {
  const video = voiceElement('screen-video');
  if (!video.srcObject) return;
  const isPreview = stageIdentity === room?.localParticipant.identity;
  if (isPreview && !document.hasFocus()) video.pause();
  else if (video.paused) void video.play().catch(() => {});
}

function updateScreenPlayout() {
  const expanded = document.fullscreenElement === voiceElement('stage');
  stageTrack?.setPlayoutDelay?.(expanded ? 0.08 : undefined);
}

function renderStage() {
  const video = voiceElement('screen-video');
  const participants = room ? [room.localParticipant, ...room.remoteParticipants.values()] : [];
  const screens = participants.flatMap((participant) => {
    const publication = participant.getTrackPublication(Track.Source.ScreenShare);
    return publication && !publication.isMuted ? [{ participant, publication }] : [];
  });
  remoteScreens = screens.filter(({ participant }) => participant !== room?.localParticipant);
  const selected = screens.find(({ participant }) => participant.identity === stageIdentity) || screens[0];
  stageIdentity = selected?.participant.identity;
  const picker = voiceElement('stream-picker');
  picker.replaceChildren(...screens.map(({ participant }) => new Option(participant.name || 'Participante', participant.identity)));
  if (selected) picker.value = stageIdentity;
  voiceElement('stream-list').hidden = screens.length < 2;
  const track = selected?.publication.track;
  if (stageTrack !== track) {
    stageTrack?.setPlayoutDelay?.(undefined);
    stageTrack?.detach(video);
    if (!track) video.srcObject = null;
    stageTrack = track;
    videoSample = undefined;
    updateScreenPlayout();
  }
  video.hidden = !selected;
  voiceElement('stage-empty').hidden = Boolean(selected);
  voiceElement('screen-bar').hidden = !selected;
  if (track && !video.srcObject) {
    track.attach(video);
    video.muted = true;
  }
  updateScreenPlayback();
  if (selected) {
    const name = selected.participant.name || 'Participante';
    voiceElement('screen-owner').textContent = name;
  }
  updateVideoDetails();
  setScreenAudio();
  chats.voiceChanged();
  updateScreenSubscriptions();
}

function subscribeAudio(track, publication, participant) {
  const media = track.attach();
  const source = publication.source;
  const audio = { track, media, participant, source };
  audioElements.set(track.sid, audio);
  if (source === Track.Source.ScreenShareAudio) setScreenAudio();
  else updateRemoteAudioVolume(audio);
  voiceElement('remote-audio').append(media);
  const sink = requestedSink || outputSink;
  if (sink !== 'default') void media.setSinkId(sink).catch(() => {});
  void media.play().catch(() => {});
}

function removeAudio(track) {
  const audio = audioElements.get(track.sid);
  if (!audio) return;
  track.detach(audio.media);
  audio.media.remove();
  audioElements.delete(track.sid);
}

function setConnectionStatus(connecting) {
  const status = voiceElement('call-status');
  status.removeAttribute('data-connecting');
  status.toggleAttribute('data-reconnecting', connecting);
  status.querySelector('b').textContent = connecting ? 'Reconectando…' : 'Em chamada';
}

function attachRoomEvents(instance) {
  const refresh = () => {
    if (room !== instance) return;
    renderParticipants();
    renderStage();
  };
  for (const [event, sound] of [[RoomEvent.ParticipantConnected, 'connect'], [RoomEvent.ParticipantDisconnected, 'disconnect']]) {
    instance.on(event, () => {
      if (room === instance && voiceContext?.connected && voiceContext.kind === 'group' && !leavingRoom) {
        callSounds.cue(sound, true);
      }
      refresh();
    });
  }
  for (const event of [RoomEvent.TrackMuted, RoomEvent.TrackUnmuted, RoomEvent.TrackPublished, RoomEvent.TrackUnpublished,
    RoomEvent.LocalTrackPublished, RoomEvent.LocalTrackUnpublished]) instance.on(event, refresh);
  instance.on(RoomEvent.ActiveSpeakersChanged, (participants) => {
    loudSpeakers = new Set(participants.map(({ identity }) => identity));
    renderSpeaking();
  });
  instance.on(RoomEvent.TrackSubscribed, (track, publication, participant) => {
    if (room !== instance) return;
    if (track.kind === Track.Kind.Audio) subscribeAudio(track, publication, participant);
    refresh();
  });
  instance.on(RoomEvent.TrackUnsubscribed, (track) => {
    removeAudio(track);
    refresh();
  });
  instance.on(RoomEvent.Reconnecting, () => setConnectionStatus(true));
  instance.on(RoomEvent.Reconnected, () => { setConnectionStatus(false); refresh(); });
  instance.on(RoomEvent.Disconnected, () => {
    if (room === instance && !connectingToRoom) {
      void leave('A conexão com a chamada foi encerrada.', { transitionToChat: true });
    }
  });
}

function microphoneSensitivity() {
  const value = Number(saved('micSensitivity') || 100);
  return Number.isFinite(value) ? Math.max(0, Math.min(200, value)) : 100;
}

function microphoneGainProcessor() {
  return {
    name: 'callmont-microphone-gain',
    async init({ track, audioContext }) {
      this.source = audioContext.createMediaStreamSource(new MediaStream([track]));
      this.gain = audioContext.createGain();
      this.gain.gain.value = microphoneSensitivity() / 100;
      this.destination = audioContext.createMediaStreamDestination();
      this.source.connect(this.gain).connect(this.destination);
      [this.processedTrack] = this.destination.stream.getAudioTracks();
    },
    async restart(options) {
      await this.destroy();
      await this.init(options);
    },
    setGain(value) {
      if (this.gain) this.gain.gain.setTargetAtTime(value, this.gain.context.currentTime, .015);
    },
    async destroy() {
      this.source?.disconnect();
      this.gain?.disconnect();
      this.processedTrack?.stop();
      this.source = this.gain = this.destination = this.processedTrack = undefined;
    },
  };
}

async function syncMicrophoneGain(instance) {
  const track = instance?.localParticipant.getTrackPublication(Track.Source.Microphone)?.audioTrack;
  if (!track) return;
  if (!track.getProcessor() && microphoneSensitivity() !== 100) await track.setProcessor(microphoneGainProcessor());
  track.getProcessor()?.setGain?.(microphoneSensitivity() / 100);
}

function microphoneOptions(noiseSuppression = noiseSuppressionEnabled()) {
  return {
    deviceId: preferredDevice('microphone'),
    echoCancellation: true,
    autoGainControl: true,
    noiseSuppression,
  };
}

async function restartMicrophone(instance, track, options) {
  const previous = track.getSourceTrackSettings();
  try {
    // Chromium can ignore processing changes on an already captured microphone.
    await track.restartTrack(options);
    const noiseSuppression = track.getSourceTrackSettings().noiseSuppression;
    if (typeof noiseSuppression === 'boolean' && noiseSuppression !== options.noiseSuppression) {
      throw new Error('A supressão de ruído não foi aplicada.');
    }
  } catch (error) {
    if (room === instance && !leavingRoom) {
      try {
        await track.restartTrack({
          ...options,
          deviceId: previous.deviceId || options.deviceId,
          noiseSuppression: previous.noiseSuppression,
        });
      } catch {
        await instance.localParticipant.setMicrophoneEnabled(false).catch(() => {});
      }
    }
    throw error;
  }
}

async function turnOnMicrophone(instance) {
  const options = microphoneOptions();
  const track = instance.localParticipant.getTrackPublication(Track.Source.Microphone)?.audioTrack;
  try {
    if (track && activeMicrophone !== options.deviceId) await switchMicrophone(instance, options.deviceId);
    const current = track?.getSourceTrackSettings().noiseSuppression;
    if (typeof current === 'boolean' && current !== options.noiseSuppression) {
      await restartMicrophone(instance, track, options);
    }
    if (room !== instance || leavingRoom) return;
    try {
      await instance.localParticipant.setMicrophoneEnabled(true, options);
      activeMicrophone = options.deviceId;
    } catch (error) {
      if (options.deviceId === 'default' || !['NotFoundError', 'OverconstrainedError'].includes(error.name)) throw error;
      await instance.localParticipant.setMicrophoneEnabled(true, { ...options, deviceId: 'default' });
      activeMicrophone = 'default';
      void loadDevices();
    }
    await syncMicrophoneGain(instance).catch(() => toast('Não foi possível aplicar a sensibilidade do microfone.'));
  }
  catch (error) {
    if (room === instance) toast(error.name === 'NotFoundError'
      ? 'Nenhum microfone disponível. Você ainda pode ouvir a sala.'
      : 'Não foi possível ativar o microfone. Confira o dispositivo e as permissões do Windows.');
  } finally {
    if (room === instance) renderParticipants();
  }
}

let connectingToRoom = false;
let leavingRoom;
let voiceContext;
let connectGeneration = 0;

function renderVoiceWorkspace() {
  renderAudioControls();
  voiceElement('share-screen').disabled = connectingToRoom || Boolean(leavingRoom) || busyShare;
  voiceElement('leave-room').disabled = connectingToRoom || Boolean(leavingRoom);
  chats.voiceChanged();
}

async function connectToRoom(loadCall, context, reveal) {
  if (connectingToRoom || leavingRoom || room) throw new Error('Já existe uma chamada em andamento.');
  connectingToRoom = true;
  const generation = ++connectGeneration;
  function showConnecting() {
    voiceContext = context;
    const status = voiceElement('call-status');
    status.setAttribute('data-connecting', '');
    status.removeAttribute('data-reconnecting');
    status.querySelector('b').textContent = 'Conectando…';
    renderParticipants();
    renderStage();
    renderVoiceWorkspace();
  }

  let instance;
  try {
    const transition = reveal?.(showConnecting);
    if (!reveal) showConnecting();
    if (transition) await transition.updateCallbackDone;
    if (generation !== connectGeneration || voiceContext !== context) return;
    await loadVoiceSdk();
    if (generation !== connectGeneration) return;
    const [call] = await Promise.all([loadCall(), transition?.finished]);
    if (generation !== connectGeneration) {
      await api.leaveChatCall();
      return;
    }
    // The SFU still lowers quality for congestion. DOM dimensions would cap a visible
    // screen share even on a good connection, so pause offscreen video explicitly.
    instance = new Room({ adaptiveStream: false, dynacast: true });
    room = instance;
    attachRoomEvents(instance);
    await instance.connect(call.url, call.token, { autoSubscribe: true, websocketTimeout: 8000 });
    if (generation !== connectGeneration) return;
    await api.chatConnected();
    if (generation !== connectGeneration) return;
    context.connected = true;
    setConnectionStatus(false);
    callSounds.ring();
    callSounds.cue('connect');
    renderParticipants();
    renderStage();
    if (!microphoneMuted && !callSilence) void updateCallAudio(turnOnMicrophone);
  } catch (error) {
    if (generation === connectGeneration) await leave();
    throw error;
  } finally {
    connectingToRoom = false;
    renderVoiceWorkspace();
    void loadDevices();
  }
}

api.onChatEnded(() => {
  if (voiceContext?.conversationId) void leave('A chamada foi encerrada.', { transitionToChat: true });
});

async function leave(reason, { transitionToChat = false } = {}) {
  if (leavingRoom) return;
  connectGeneration += 1;
  const current = room;
  const context = voiceContext;
  leavingRoom = { conversationId: context?.conversationId };
  if (context?.connected && context.kind === 'group') chats.markGroupCallLeft(context.callId);
  const returnToChat = transitionToChat && context?.conversationId &&
    !voiceElement('voice-controls').hidden && !document.fullscreenElement;
  const focusChat = returnToChat && document.activeElement === voiceElement('leave-room');

  function clearCall() {
    room = undefined;
    activeMicrophone = undefined;
    voiceContext = undefined;
  }

  try {
    if (returnToChat) {
      voiceElement('leave-room').disabled = true;
      const transition = chats.transitionCallView('call-exit', () => {
        clearCall();
        for (const { track } of current?.localParticipant.trackPublications.values() || []) {
          if (track?.mediaStreamTrack) track.mediaStreamTrack.enabled = false;
        }
        renderVoiceWorkspace();
        if (focusChat && !voiceElement('chat-thread').hidden) {
          voiceElement('chat-name').focus({ preventScroll: true });
        }
      }, true);
      if (transition) await transition.finished.catch(() => {});
    } else {
      clearCall();
    }

    await stopShare(current);
    await current?.disconnect().catch(() => {});
    if (context?.connected) callSounds.cue('disconnect');
    if (context?.conversationId) await api.leaveChatCall();
    for (const { track } of audioElements.values()) removeAudio(track);
    loudSpeakers.clear();
    vocals.clear();
    mutedParticipants.clear();
    stageIdentity = undefined;
    renderStage();
    voiceElement('capture').close();
    if (reason) toast(reason);
  } finally {
    leavingRoom = undefined;
    renderVoiceWorkspace();
  }
}

const callVoice = {
  state: () => voiceContext && { ...voiceContext, sharing: Boolean(stageIdentity) },
  leaving: (id) => Boolean(leavingRoom && (id === undefined || leavingRoom.conversationId === id)),
  join(conversation, callId, reveal) {
    const { id, kind, members, creatorId } = conversation;
    return connectToRoom(() => window.callmont.openChatCall({ id, callId }), {
      conversationId: id, callId, kind, creatorId, profiles: new Map(members.map((member) => [member.id, member])),
    }, reveal);
  },
  updateParticipants(conversation) {
    if (voiceContext?.conversationId !== conversation.id) return;
    const { profiles, creatorId } = voiceContext;
    if (creatorId === conversation.creatorId && profiles.size === conversation.members.length &&
        conversation.members.every(({ id, name, photo }) => profiles.get(id)?.name === name && profiles.get(id)?.photo === photo)) return;
    voiceContext.profiles = new Map(conversation.members.map((member) => [member.id, member]));
    voiceContext.creatorId = conversation.creatorId;
    renderParticipants();
  },
  leave,
};

async function updateCallAudio(change, errorMessage = 'Não foi possível ajustar o áudio da chamada.') {
  const instance = room;
  if (leavingRoom || (instance && audioUpdateRoom === instance)) return;
  audioUpdateRoom = instance;
  renderAudioControls();
  try {
    await change(instance);
  } catch {
    if (room === instance && !leavingRoom) toast(errorMessage);
  } finally {
    if (audioUpdateRoom === instance) audioUpdateRoom = undefined;
    if (room === instance) {
      if (instance) renderParticipants();
      else renderAudioControls();
    }
    flushDeviceChanges();
  }
}

voiceElement('leave-room').addEventListener('click', () => void leave(undefined, { transitionToChat: true }));
voiceElement('toggle-mic').addEventListener('click', () => {
  if (callSilence) return;
  void updateCallAudio(async (instance) => {
    if (!instance) {
      microphoneMuted = !microphoneMuted;
      return;
    }
    const mute = instance.localParticipant.isMicrophoneEnabled;
    if (mute) await instance.localParticipant.setMicrophoneEnabled(false);
    else await turnOnMicrophone(instance);
    if (room !== instance || leavingRoom) return;
    const isMuted = !instance.localParticipant.isMicrophoneEnabled;
    if (isMuted === mute) microphoneMuted = isMuted;
  });
});
function toggleNoiseSuppression() {
  voiceSettings.stopTest();
  void updateCallAudio(async (instance) => {
    const enabled = !noiseSuppressionEnabled();
    const localParticipant = instance?.localParticipant;
    const track = localParticipant?.getTrackPublication(Track.Source.Microphone)?.audioTrack;
    if (localParticipant?.isMicrophoneEnabled && track) {
      await restartMicrophone(instance, track, microphoneOptions(enabled));
    }
    if (room === instance && !leavingRoom) store('noiseSuppression', enabled ? 'on' : 'off');
  }, 'Não foi possível alterar a supressão de ruído do microfone.');
}
for (const id of ['toggle-noise-suppression', 'settings-noise-suppression']) {
  voiceElement(id).addEventListener('click', toggleNoiseSuppression);
}
voiceElement('toggle-output-audio').addEventListener('click', () => {
  outputMuted = !outputMuted;
  for (const audio of audioElements.values()) updateRemoteAudioVolume(audio);
  renderAudioControls();
  toast(outputMuted ? 'Áudio recebido silenciado.' : 'Áudio recebido reativado.');
});
voiceElement('toggle-call-silence').addEventListener('click', () => {
  void updateCallAudio(async (instance) => {
    if (callSilence) {
      if (instance && callSilence.restoreMicrophone) await turnOnMicrophone(instance);
      if (room === instance && !leavingRoom) setCallSilence(undefined);
      return;
    }
    const restoreMicrophone = instance?.localParticipant.isMicrophoneEnabled ?? !microphoneMuted;
    setCallSilence({ restoreMicrophone });
    try {
      if (instance && restoreMicrophone) await instance.localParticipant.setMicrophoneEnabled(false);
    } catch (error) {
      if (room === instance) setCallSilence(undefined);
      throw error;
    }
  });
});

const audioDeviceKinds = { microphone: 'audioinput', speakers: 'audiooutput' };
let availableDevices;
let deviceScan;
let activeMicrophone;
let outputSink = saved('speakers') || 'default';
let requestedSink;
let outputChanging = false;
let reconcilePending = false;

function preferredDevice(id) {
  const preferred = saved(id) || 'default';
  if (!availableDevices || preferred === 'default') return preferred;
  return availableDevices.some((device) => device.kind === audioDeviceKinds[id] && device.deviceId === preferred)
    ? preferred : 'default';
}

function updateDeviceNote() {
  const missing = Object.keys(audioDeviceKinds).filter((id) => {
    const preference = saved(id);
    return preference && preference !== 'default' && preferredDevice(id) === 'default';
  });
  const text = missing.length === 2 ? 'Microfone e saída salvos desconectados. Usando o padrão do Windows.'
    : missing[0] === 'microphone' ? 'Microfone salvo desconectado. Usando o padrão do Windows.'
    : missing[0] === 'speakers' ? 'Saída salva desconectada. Usando o padrão do Windows.' : '';
  voiceMessage('device-note', text);
}

function loadDevices() {
  if (deviceScan) return deviceScan;
  if (!availableDevices) voiceMessage('device-note', 'Carregando dispositivos de áudio…');
  deviceScan = navigator.mediaDevices.enumerateDevices().then((devices) => {
    availableDevices = devices;
    for (const [id, kind] of Object.entries(audioDeviceKinds)) {
      const choices = devices.filter((device) => device.kind === kind && device.deviceId &&
        device.deviceId !== 'default' && device.deviceId !== 'communications');
      const select = voiceElement(id);
      select.replaceChildren(new Option('Padrão do Windows', 'default'),
        ...choices.map(({ deviceId, label }, index) => new Option(label || 'Dispositivo ' + (index + 1), deviceId)));
      select.value = preferredDevice(id);
    }
    updateDeviceNote();
    reconcilePending = true;
  }).catch(() => voiceMessage('device-note', 'Não foi possível ler os dispositivos de áudio.'))
    .finally(() => { deviceScan = undefined; flushDeviceChanges(); });
  return deviceScan;
}

async function switchMicrophone(instance, deviceId) {
  if (!instance || deviceId === activeMicrophone) return;
  if (!(await instance.switchActiveDevice('audioinput', deviceId, deviceId !== 'default'))) throw new Error();
  if (room === instance && !leavingRoom) activeMicrophone = deviceId;
}

async function applyOutput(deviceId) {
  const media = [...audioElements.values()].map((audio) => audio.media);
  const probe = document.createElement('audio');
  requestedSink = deviceId;
  renderAudioControls();
  try {
    await probe.setSinkId(deviceId);
    await Promise.all(media.map((audio) => audio.setSinkId(deviceId)));
    outputSink = deviceId;
    callSounds.setOutput(deviceId);
  } catch (error) {
    await Promise.allSettled([...audioElements.values()].map((audio) => audio.media.setSinkId(outputSink)));
    throw error;
  } finally { requestedSink = undefined; renderAudioControls(); }
}

function flushDeviceChanges() {
  if (!reconcilePending || connectingToRoom || leavingRoom || audioUpdateRoom || outputChanging || requestedSink) return;
  const microphone = preferredDevice('microphone');
  const speakers = preferredDevice('speakers');
  const changeMicrophone = room?.localParticipant.isMicrophoneEnabled && activeMicrophone !== microphone;
  const changeSpeakers = outputSink !== speakers;
  reconcilePending = false;
  if (!changeMicrophone && !changeSpeakers) return;
  void updateCallAudio(async (instance) => {
    if (changeMicrophone) {
      voiceSettings.stopTest();
      await switchMicrophone(instance, microphone).catch(() => {
        voiceMessage('device-note', 'O microfone desconectou. Escolha um dispositivo de entrada.');
      });
    }
    if (changeSpeakers) await applyOutput(speakers).catch(() => {
      voiceMessage('device-note', 'A saída desconectou. Escolha outro dispositivo de saída.');
    });
  });
}

voiceElement('microphone').addEventListener('change', () => {
  const select = voiceElement('microphone');
  const deviceId = select.value;
  voiceSettings.stopTest();
  void updateCallAudio(async (instance) => {
    try {
      await switchMicrophone(instance, deviceId);
      if (room === instance && !leavingRoom) {
        store('microphone', deviceId);
        select.value = preferredDevice('microphone');
        updateDeviceNote();
      }
    } catch {
      select.value = preferredDevice('microphone');
      voiceMessage('device-note', 'O microfone escolhido não está disponível.');
    }
  });
});
voiceElement('speakers').addEventListener('change', async () => {
  const select = voiceElement('speakers');
  if (outputChanging || requestedSink) return;
  outputChanging = true;
  select.disabled = true;
  try {
    await applyOutput(select.value);
    store('speakers', outputSink);
    select.value = preferredDevice('speakers');
    updateDeviceNote();
  } catch {
    select.value = preferredDevice('speakers');
    voiceMessage('device-note', 'A saída de áudio escolhida não está disponível.');
  } finally {
    outputChanging = false;
    select.disabled = false;
    flushDeviceChanges();
  }
});
callSounds.setOutput(outputSink);
navigator.mediaDevices.addEventListener('devicechange', () => {
  if (room || voiceSettings.visible || availableDevices) void loadDevices();
});

const voiceSettings = (() => {
  let visible = false;
  let test;
  const sensitivity = voiceElement('mic-sensitivity');
  const level = voiceElement('mic-level');
  const testButton = voiceElement('test-microphone');

  function showSensitivity() {
    voiceElement('mic-sensitivity-value').textContent = microphoneSensitivity() + '%';
  }

  function stopTest(text = '') {
    const current = test;
    test = undefined;
    clearInterval(current?.timer);
    current?.source?.disconnect();
    if (current?.context) void current.context.close().catch(() => {});
    current?.stream?.getTracks().forEach((track) => track.stop());
    level.value = 0;
    testButton.textContent = 'Testar microfone';
    testButton.setAttribute('aria-pressed', 'false');
    voiceMessage('mic-test-note', text);
  }

  async function startTest() {
    const current = {};
    test = current;
    testButton.textContent = 'Parar teste';
    testButton.setAttribute('aria-pressed', 'true');
    voiceMessage('mic-test-note', 'Preparando o microfone…');
    try {
      const currentTrack = room?.localParticipant.isMicrophoneEnabled
        ? room.localParticipant.getTrackPublication(Track.Source.Microphone)?.audioTrack : undefined;
      const processor = currentTrack?.getProcessor();
      const options = microphoneOptions();
      if (!currentTrack) {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: options });
        if (test !== current) { stream.getTracks().forEach((track) => track.stop()); return; }
        current.stream = stream;
        void loadDevices();
      }
      const track = currentTrack?.mediaStreamTrack || current.stream.getAudioTracks()[0];
      if (!track) throw new Error('Nenhum microfone disponível.');
      current.context = new AudioContext();
      current.source = current.context.createMediaStreamSource(new MediaStream([track]));
      const analyser = current.context.createAnalyser();
      analyser.fftSize = 512;
      current.source.connect(analyser);
      await current.context.resume();
      if (test !== current) return;
      const samples = new Float32Array(analyser.fftSize);
      voiceMessage('mic-test-note', 'Fale para verificar o nível do microfone.');
      current.timer = setInterval(() => {
        if (track.readyState !== 'live' || (currentTrack && (!room || !currentTrack.mediaStreamTrack.enabled ||
            currentTrack.mediaStreamTrack !== track || currentTrack.isMuted))) {
          stopTest('O microfone mudou ou foi desligado. Inicie o teste novamente.');
          return;
        }
        analyser.getFloatTimeDomainData(samples);
        let peak = 0;
        for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
        level.value = Math.min(1, peak * (processor ? 1 : microphoneSensitivity() / 100));
      }, 80);
    } catch (error) {
      if (test === current) stopTest(error.name === 'NotAllowedError'
        ? 'Permita o acesso ao microfone nas configurações do Windows.'
        : 'Não foi possível testar o microfone. Confira o dispositivo selecionado.');
    }
  }

  sensitivity.value = String(microphoneSensitivity());
  showSensitivity();
  sensitivity.addEventListener('input', () => {
    store('micSensitivity', sensitivity.value);
    showSensitivity();
    const track = room?.localParticipant.getTrackPublication(Track.Source.Microphone)?.audioTrack;
    track?.getProcessor()?.setGain?.(microphoneSensitivity() / 100);
  });
  sensitivity.addEventListener('change', () => {
    if (room?.localParticipant.isMicrophoneEnabled) {
      void updateCallAudio(syncMicrophoneGain, 'Não foi possível aplicar a sensibilidade do microfone.');
    }
  });
  testButton.addEventListener('click', () => {
    if (test) stopTest();
    else void startTest();
  });
  voiceElement('system-settings').addEventListener('click', () => {
    void api.microphoneSettings().catch(() => toast('Não foi possível abrir as configurações do Windows.'));
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) stopTest(); });
  window.addEventListener('pagehide', () => stopTest());

  return {
    get visible() { return visible; },
    setVisible(next) {
      if (visible === next) return;
      visible = next;
      if (visible) void loadDevices();
      else stopTest();
    },
    stopTest,
  };
})();

for (const button of document.querySelectorAll('[data-close]')) {
  button.addEventListener('click', () => voiceElement(button.dataset.close).close());
}

function chooseSource(source, button) {
  selectedSource = source;
  for (const option of voiceElement('sources').querySelectorAll('button')) option.setAttribute('aria-pressed', String(option === button));
  voiceElement('share-audio').disabled = !source.audioMode;
  voiceElement('share-audio-label').textContent = source.screen ? 'Compartilhar áudio do sistema' : 'Compartilhar áudio do aplicativo';
  if (source.audioMode === 'system') {
    voiceElement('share-audio-note').textContent = 'Inclui o som que estiver tocando no Windows.';
  } else if (source.audioMode === 'application') {
    voiceElement('share-audio-note').textContent = 'Inclui o som do aplicativo selecionado, inclusive de outras janelas dele.';
  } else {
    voiceElement('share-audio-note').textContent = 'O áudio isolado não está disponível para esta janela. Você pode transmitir a imagem.';
  }
  voiceElement('start-capture').disabled = false;
}

async function openCapture() {
  if (!room || busyShare) return;
  selectedSource = undefined;
  voiceElement('start-capture').disabled = true;
  voiceElement('share-audio').disabled = true;
  voiceElement('share-audio-note').textContent = 'Escolha uma fonte para ver as opções de áudio.';
  voiceMessage('capture-error', '');
  voiceElement('sources').replaceChildren(element('p', 'Procurando telas e janelas…'));
  voiceElement('capture').showModal();
  try {
    const sources = await api.sources();
    if (!voiceElement('capture').open) return;
    const choices = sources.map((source) => {
      const item = element('button', undefined, 'source');
      item.dataset.screen = String(source.screen);
      if (source.thumbnail) {
        const preview = element('img');
        preview.src = source.thumbnail;
        preview.alt = '';
        item.append(preview);
      } else {
        const placeholder = element('span', undefined, 'source-placeholder');
        placeholder.append(voiceIcon(source.screen ? 'display' : 'window'));
        item.append(placeholder);
      }
      item.append(element('span', source.name));
      item.title = source.name;
      item.setAttribute('aria-pressed', 'false');
      item.addEventListener('click', () => chooseSource(source, item));
      return item;
    });
    voiceElement('sources').replaceChildren(...choices);
    if (sources.length) chooseSource(sources[0], choices[0]);
    else voiceMessage('capture-error', 'Nenhuma tela ou janela de aplicativo está disponível.');
  } catch { voiceMessage('capture-error', 'Não foi possível listar as telas do Windows.'); }
}

const profiles = {
  720:  { width: 1280, motion: 3_500_000, detail: 2_800_000 },
  1080: { width: 1920, motion: 7_000_000, detail: 5_000_000 },
  1440: { width: 2560, motion: 12_000_000, detail: 8_000_000 },
  2160: { width: 3840, motion: 22_000_000, detail: 14_000_000 },
};

function screenEncoding(height, priority, video, hevc = false) {
  const motion = priority === 'motion';
  const fps = motion ? 60 : 30;
  const capture = video.getSettings();
  const shortSide = Math.min(capture.width || profiles[height].width, capture.height || height);
  // Keep one spatial fallback in Movimento so the publisher does not encode
  // three versions of the desktop while the subscriber is probing for bandwidth.
  const presets = motion
    ? [shortSide > 720 ? new VideoPreset(1280, 720, 2_800_000, 60) : new VideoPreset(640, 360, 850_000, 30)]
    : [new VideoPreset(640, 360, 750_000, 20), new VideoPreset(960, 540, 1_500_000, 30)];
  const supportsH264 = RTCRtpSender.getCapabilities('video')?.codecs.some(({ mimeType }) => mimeType === 'video/H264');
  return {
    source: Track.Source.ScreenShare,
    videoCodec: hevc ? 'h265' : motion ? (supportsH264 ? 'h264' : 'vp8') : 'vp9',
    backupCodec: hevc ? { codec: 'h264' } : motion ? false : { codec: 'vp8' },
    simulcast: !hevc,
    screenShareEncoding: { maxBitrate: profiles[height][priority], maxFramerate: fps },
    screenShareSimulcastLayers: presets.filter(({ height: layer }) => layer < shortSide),
    degradationPreference: motion ? 'maintain-framerate' : 'maintain-resolution',
  };
}

async function waitForScreenEncoding(track, active) {
  const deadline = performance.now() + 5000;
  while (active() && performance.now() < deadline) {
    const stats = await track?.getRTCStatsReport();
    if ([...(stats?.values() || [])].some((row) => row.type === 'outbound-rtp' && row.framesEncoded > 0)) return;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error('O codificador HEVC não entregou vídeo.');
}

function updateShareButton() {
  const button = voiceElement('share-screen');
  button.classList.toggle('danger', Boolean(share));
  button.classList.toggle('primary', !share);
  button.disabled = busyShare;
  const base = share ? 'Parar' : 'Compartilhar';
  const detail = share ? ' transmissão' : ' tela';
  const label = element('span', base);
  label.append(element('span', detail, 'voice-room-label'));
  button.setAttribute('aria-label', base + detail);
  button.replaceChildren(voiceIcon(share ? 'stop' : 'screen'), label);
}

async function stopShare(instance = room) {
  const current = share;
  share = undefined;
  if (current) {
    for (const track of current.getTracks()) track.stop();
    if (instance) await Promise.allSettled(current.getTracks().map(
      (track) => instance.localParticipant.unpublishTrack(track, false),
    ));
  }
  if (room === instance) renderStage();
  updateShareButton();
}

async function waitForCaptureFrame(track, dialog) {
  const preview = element('video');
  preview.muted = true;
  const listeners = new AbortController();
  const options = { once: true, signal: listeners.signal };
  let deadline;
  try {
    await new Promise((resolve, reject) => {
      preview.addEventListener('loadeddata', resolve, options);
      track.addEventListener('ended', () => reject(new Error('A fonte de vídeo foi encerrada.')), options);
      dialog.addEventListener('close', () => reject(new Error('A transmissão foi cancelada.')), options);
      deadline = setTimeout(() => reject(new Error(
        'O Windows abriu a captura, mas não entregou imagem. Confira se o monitor está ativo ou escolha outra fonte.',
      )), 9000);
      preview.srcObject = new MediaStream([track]);
      void preview.play().catch(reject);
    });
  } finally {
    clearTimeout(deadline);
    listeners.abort();
    preview.pause();
    preview.srcObject = null;
  }
}

async function startShare() {
  const instance = room;
  const source = selectedSource;
  if (!instance || !source || share || busyShare) return;
  busyShare = true;
  voiceElement('start-capture').disabled = true;
  updateShareButton();
  const height = Number(voiceElement('resolution').value);
  const priority = voiceElement('profile').value;
  const { width } = profiles[height];
  const maxFramerate = priority === 'motion' ? 60 : 30;
  const wantsAudio = Boolean(source.audioMode && voiceElement('share-audio').checked);
  let media;
  try {
    await api.selectSource({ id: source.id, audio: wantsAudio });
    media = await navigator.mediaDevices.getDisplayMedia({
      video: { width: { ideal: width, max: width }, height: { ideal: height, max: height },
        frameRate: { ideal: maxFramerate, max: maxFramerate } },
      audio: wantsAudio ? { echoCancellation: false, autoGainControl: false, noiseSuppression: false } : false,
      systemAudio: wantsAudio && source.screen ? 'include' : 'exclude',
      windowAudio: wantsAudio && !source.screen ? 'window' : 'exclude',
    });
    if (room !== instance || !voiceElement('capture').open) throw new Error('A transmissão foi cancelada.');
    const [video] = media.getVideoTracks();
    const [audio] = media.getAudioTracks();
    if (!video) throw new Error('O Windows não retornou vídeo da fonte selecionada.');
    if (wantsAudio && !audio) throw new Error('O Windows não disponibilizou o áudio desta fonte. Escolha outra fonte ou desmarque a opção de áudio.');
    await waitForCaptureFrame(video, voiceElement('capture'));
    if (room !== instance || !voiceElement('capture').open) throw new Error('A transmissão foi cancelada.');
    share = media;
    video.contentHint = priority === 'motion' ? 'motion' : 'detail';
    video.addEventListener('ended', () => { if (share === media) void stopShare(instance); }, { once: true });
    if (audio) {
      audio.contentHint = 'music';
      audio.addEventListener('ended', () => { if (share === media) void stopShare(instance); }, { once: true });
    }
    // An individual call can use one hardware encoder. Groups keep separate
    // spatial layers so each viewer can adapt to their own connection.
    const reportsHevcEncoder = supportsH265();
    const advertisesHevc = reportsHevcEncoder || RTCRtpReceiver.getCapabilities('video')?.codecs
      .some(({ mimeType }) => mimeType === 'video/H265');
    const hevc = priority === 'motion' && voiceContext?.kind === 'direct' && advertisesHevc;
    const active = () => share === media && room === instance && voiceElement('capture').open;
    try {
      const publication = await instance.localParticipant.publishTrack(video, screenEncoding(height, priority, video, hevc));
      // Chromium can negotiate a Windows HEVC encoder even when its initial sender
      // capabilities only listed a decoder. Check that this path produces frames.
      if (hevc && !reportsHevcEncoder) await waitForScreenEncoding(publication.track, active);
    } catch (error) {
      if (!hevc || !active()) throw error;
      await instance.localParticipant.unpublishTrack(video, false);
      if (!active()) throw error;
      await instance.localParticipant.publishTrack(video, screenEncoding(height, priority, video));
    }
    if (!active()) throw new Error('A transmissão foi cancelada.');
    if (audio) await instance.localParticipant.publishTrack(audio, {
      source: Track.Source.ScreenShareAudio, audioPreset: AudioPresets.musicHighQualityStereo,
      forceStereo: true, dtx: false, red: true,
    });
    if (share !== media || room !== instance || !voiceElement('capture').open) throw new Error('A transmissão foi cancelada.');
    stageIdentity = instance.localParticipant.identity;
    voiceElement('capture').close();
    renderStage();
  } catch (error) {
    if (media) {
      if (share === media) await stopShare(instance);
      else {
        for (const track of media.getTracks()) track.stop();
        await Promise.allSettled(media.getTracks().map((track) => instance.localParticipant.unpublishTrack(track, false)));
      }
    }
    voiceMessage('capture-error', error.message || 'Não foi possível iniciar a transmissão.');
  } finally {
    busyShare = false;
    voiceElement('start-capture').disabled = !selectedSource;
    updateShareButton();
  }
}

voiceElement('start-capture').addEventListener('click', () => void startShare());
voiceElement('share-screen').addEventListener('click', () => {
  if (share) void stopShare();
  else void openCapture();
});
voiceElement('stream-picker').addEventListener('change', () => { stageIdentity = voiceElement('stream-picker').value; renderStage(); });
voiceElement('screen-volume').addEventListener('input', setScreenAudio);
voiceElement('screen-video').addEventListener('resize', updateVideoDetails);
new ResizeObserver(updateScreenSubscriptions).observe(voiceElement('screen-video'));
document.addEventListener('visibilitychange', updateScreenSubscriptions);
window.addEventListener('focus', updateScreenPlayback);
window.addEventListener('blur', updateScreenPlayback);
document.addEventListener('fullscreenchange', () => {
  updateScreenPlayout();
  const silence = voiceElement('toggle-call-silence');
  if (document.fullscreenElement === voiceElement('stage')) {
    voiceElement('participant-audio').hidePopover();
    voiceElement('expand').before(silence);
  } else voiceElement('call-silence-slot').append(silence);
});
setInterval(sampleVideo, 1500);
voiceElement('expand').addEventListener('click', async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await voiceElement('stage').requestFullscreen();
  } catch { toast('Não foi possível abrir em tela cheia.'); }
});
renderAudioControls();
