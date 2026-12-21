'use strict';

const { AudioPresets, Room, RoomEvent, Track, VideoPreset, VideoQuality, supportsH265 } = window.LivekitClient;

const integratedVoice = Boolean(document.getElementById('chats-view'));
const voiceElement = (id) => document.getElementById(integratedVoice && id === 'settings' ? 'voice-settings' : id);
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

let roomMode = 'create';
let room;
let metadata;
let selectedSource;
let share;
let busyShare = false;
let toastTimer;
let copyTimer;
let stageTrack;
let stageIdentity;
let videoSample;
let remoteScreens = [];
let avatarRows = new Map();
let callSilence;
let audioUpdateRoom;
const vocals = new Map();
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

function setMode(next, focusTab = false) {
  const changed = roomMode !== next;
  roomMode = next;
  for (const key of ['create', 'join']) {
    const active = key === roomMode;
    const button = voiceElement(`tab-${key}`);
    button.setAttribute('aria-selected', String(active));
    button.tabIndex = active ? 0 : -1;
  }
  voiceElement('room-form').setAttribute('aria-labelledby', `tab-${roomMode}`);
  voiceElement('create-fields').hidden = roomMode !== 'create';
  voiceElement('join-fields').hidden = roomMode !== 'join';
  voiceElement('invite-url').disabled = roomMode !== 'join';
  voiceElement('invite-url').required = roomMode === 'join';
  voiceElement('server-url').disabled = roomMode !== 'create';
  voiceElement('connection-mode').hidden = roomMode !== 'create';
  voiceElement('submit-room').querySelector('span').textContent = roomMode === 'create' ? 'Criar sala' : 'Entrar na sala';
  voiceMessage('home-error', '');
  if (changed) animateView(voiceElement(roomMode + '-fields'));
  if (focusTab) voiceElement(`tab-${roomMode}`).focus();
}

function showInvite(value) {
  if (!value) return;
  if (integratedVoice) { chats.showInvite(value); return; }
  voiceElement('invite-url').value = value;
  if (room) {
    toast('Convite recebido. Saia da sala atual para usá-lo.');
    return;
  }
  setMode('join');
  (voiceElement('nickname').value ? voiceElement('submit-room') : voiceElement('nickname')).focus();
}

if (!integratedVoice) {
  for (const tab of document.querySelectorAll('[data-mode]')) {
    tab.addEventListener('click', () => setMode(tab.dataset.mode));
    tab.addEventListener('keydown', (event) => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const next = event.key === 'Home' ? 'create' : event.key === 'End' ? 'join' : roomMode === 'create' ? 'join' : 'create';
      setMode(next, true);
    });
  }

  voiceElement('nickname').value = saved('name');
  voiceElement('server-url').value = saved('server');
  function updateNetworkLabel() {
    const status = voiceElement('connection-mode');
    const remote = Boolean(voiceElement('server-url').value.trim());
    status.replaceChildren(element('span'), remote ? 'Servidor pela internet' : 'Rede local');
    voiceElement('attach-installer').disabled = remote;
    voiceElement('adapter').disabled = remote;
  }
  updateNetworkLabel();
  voiceElement('server-url').addEventListener('input', updateNetworkLabel);
  voiceElement('attach-installer').addEventListener('click', async () => {
    try {
      const name = await api.chooseInstaller();
      if (name) voiceMessage('installer-status', `Disponível para download no convite: ${name}`);
    } catch (error) { voiceMessage('installer-status', error.message); }
  });
  void api.addresses().then((adapters) => {
    const options = [new Option('Automática', ''), ...adapters.map(({ address, name }) => new Option(`${name} · ${address}`, address))];
    voiceElement('adapter').replaceChildren(...options);
    voiceElement('adapter-field').hidden = adapters.length < 2;
    if (adapters.some(({ address }) => address === saved('adapter'))) voiceElement('adapter').value = saved('adapter');
  }).catch(() => {});
  void api.pendingInvite().then(showInvite);
}
api.onInvite(showInvite);

function renderSpeaking() {
  for (const [identity, row] of avatarRows) row.toggleAttribute('data-speaking', loudSpeakers.has(identity));
}

function renderParticipants() {
  const previous = document.activeElement?.dataset.voice;
  const entries = room ? [room.localParticipant, ...room.remoteParticipants.values()] : [];
  avatarRows = new Map();
  voiceElement('participant-count').textContent = entries.length;
  const nodes = entries.map((participant) => {
    const local = participant === room.localParticipant;
    const name = participant.name || 'Participante';
    const row = element('li', undefined, 'person');
    const initials = Array.from(name.trim()).slice(0, 2).join('').toLocaleUpperCase('pt-BR');
    row.append(element('span', initials, 'avatar'), element('span', local ? `${name} (você)` : name));
    const isMuted = !participant.isMicrophoneEnabled;
    const indicator = voiceIcon(isMuted ? 'mic-off' : 'mic');
    indicator.setAttribute('role', 'img');
    indicator.setAttribute('aria-hidden', 'false');
    indicator.setAttribute('aria-label', isMuted ? 'Microfone silenciado' : 'Microfone ativo');
    row.append(indicator);
    if (!local) {
      const volume = element('input', undefined, 'voice-volume');
      volume.type = 'range';
      volume.min = '0';
      volume.max = '100';
      volume.value = String(vocals.get(participant.identity) ?? 100);
      volume.dataset.voice = participant.identity;
      volume.setAttribute('aria-label', `Volume de ${name}`);
      volume.addEventListener('input', () => {
        const value = Number(volume.value);
        vocals.set(participant.identity, value);
        const track = participant.getTrackPublication(Track.Source.Microphone)?.track;
        if (track) updateRemoteAudioVolume({ track, participant, source: Track.Source.Microphone });
      });
      row.append(volume);
    }
    avatarRows.set(participant.identity, row);
    return row;
  });
  voiceElement('participants').replaceChildren(...nodes);
  if (previous) voiceElement('participants').querySelector(`[data-voice="${CSS.escape(previous)}"]`)?.focus();
  renderSpeaking();
  renderAudioControls();
}

function renderAudioControls() {
  const busy = !room || connectingToRoom || Boolean(leavingRoom) || audioUpdateRoom === room;
  const isMuted = !room?.localParticipant.isMicrophoneEnabled;
  const mic = voiceElement('toggle-mic');
  if (integratedVoice) {
    mic.setAttribute('aria-pressed', String(isMuted));
    mic.title = isMuted ? 'Ativar microfone' : 'Silenciar microfone';
  } else {
    mic.replaceChildren(voiceIcon(isMuted ? 'mic-off' : 'mic'), element('span', isMuted ? 'Ativar microfone' : 'Silenciar'));
    mic.classList.toggle('danger', isMuted);
  }
  mic.disabled = busy || Boolean(callSilence);
  voiceElement('microphone').disabled = Boolean(room) && busy;

  const noiseSuppression = voiceElement('toggle-noise-suppression');
  const suppressNoise = supportsNoiseSuppression && noiseSuppressionEnabled();
  noiseSuppression.disabled = busy || !supportsNoiseSuppression;
  if (integratedVoice) noiseSuppression.setAttribute('aria-checked', String(suppressNoise));
  else {
    noiseSuppression.setAttribute('aria-pressed', String(suppressNoise));
    noiseSuppression.querySelector('use').setAttribute('href', suppressNoise ? '#i-check' : '#i-waveform');
  }
  noiseSuppression.title = supportsNoiseSuppression
    ? (suppressNoise ? 'Supressão de ruído ativada' : 'Supressão de ruído desativada')
    : 'Supressão de ruído indisponível neste ambiente';

  const silence = voiceElement('toggle-call-silence');
  silence.disabled = busy;
  silence.setAttribute('aria-pressed', String(Boolean(callSilence)));
  if (!integratedVoice) {
    silence.classList.toggle('danger', Boolean(callSilence));
    silence.querySelector('use').setAttribute('href', callSilence ? '#i-volume-off' : '#i-volume');
  }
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
  if (source === Track.Source.Microphone) volume = vocals.get(participant.identity) ?? 100;
  if (source === Track.Source.ScreenShareAudio) {
    volume = participant.identity === stageIdentity ? Number(voiceElement('screen-volume').value) : 0;
  }
  track.setVolume(callSilence ? 0 : volume / 100);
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
    voiceElement('screen-owner').textContent = integratedVoice ? name : 'Tela de ' + name;
  }
  updateVideoDetails();
  setScreenAudio();
  if (integratedVoice) chats.voiceChanged();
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
  const sink = saved('speakers');
  if (sink) void media.setSinkId(sink).catch(() => {});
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
  status.querySelector('b').textContent = connecting ? 'Reconectando…' : integratedVoice ? 'Em chamada' : 'Na sala';
}

function attachRoomEvents(instance) {
  const refresh = () => {
    if (room !== instance) return;
    renderParticipants();
    renderStage();
  };
  for (const event of [RoomEvent.ParticipantConnected, RoomEvent.ParticipantDisconnected,
    RoomEvent.TrackMuted, RoomEvent.TrackUnmuted, RoomEvent.TrackPublished, RoomEvent.TrackUnpublished,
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
      void leave('A conexão com a chamada foi encerrada.');
    }
  });
}

function microphoneOptions(noiseSuppression = noiseSuppressionEnabled()) {
  return {
    deviceId: saved('microphone') || 'default',
    echoCancellation: true,
    autoGainControl: true,
    noiseSuppression,
  };
}

async function restartMicrophone(instance, track, options) {
  const previous = track.mediaStreamTrack.getSettings();
  try {
    // Chromium can ignore processing changes on an already captured microphone.
    await track.restartTrack(options);
    if (track.mediaStreamTrack.getSettings().noiseSuppression !== options.noiseSuppression) {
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
  const current = track?.mediaStreamTrack.getSettings().noiseSuppression;
  try {
    if (typeof current === 'boolean' && current !== options.noiseSuppression) {
      await restartMicrophone(instance, track, options);
    }
    if (room === instance && !leavingRoom) await instance.localParticipant.setMicrophoneEnabled(true, options);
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
  if (!integratedVoice) return;
  const active = Boolean(voiceContext);
  const audioControls = voiceElement('call-audio-controls');
  const audioHost = active && voiceElement('workspace').dataset.guest === 'true'
    ? voiceElement('guest-call-audio') : voiceElement('account-dock');
  if (!active || audioControls.parentElement !== audioHost) voiceElement('microphone-options').hidePopover();
  if (audioControls.parentElement !== audioHost) audioHost.append(audioControls);
  audioControls.hidden = !active;
  voiceElement('share-screen').disabled = connectingToRoom || Boolean(leavingRoom) || busyShare;
  voiceElement('leave-room').disabled = connectingToRoom || Boolean(leavingRoom);
  chats.voiceChanged();
}

async function connectToRoom(loadCall, context, reveal) {
  if (connectingToRoom || leavingRoom || room) throw new Error('Já existe uma chamada em andamento.');
  connectingToRoom = true;
  const generation = ++connectGeneration;
  const button = voiceElement('submit-room');
  if (button) {
    button.disabled = true;
    voiceElement('tab-create').disabled = true;
    voiceElement('tab-join').disabled = true;
    button.querySelector('span').textContent = 'Conectando…';
    voiceMessage('home-error', '');
  }
  function showConnecting() {
    voiceContext = context;
    if (!integratedVoice) return;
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
    if (generation !== connectGeneration || (context && voiceContext !== context)) return;
    const [call] = await Promise.all([loadCall(), transition?.finished]);
    if (generation !== connectGeneration) {
      if (context?.conversationId) await api.leaveChatCall();
      return;
    }
    // The SFU still lowers quality for congestion. DOM dimensions would cap a visible
    // screen share even on a good connection, so pause offscreen video explicitly.
    instance = new Room({ adaptiveStream: false, dynacast: true });
    room = instance;
    metadata = call;
    attachRoomEvents(instance);
    await instance.connect(call.url, call.token, { autoSubscribe: true, websocketTimeout: 8000 });
    if (generation !== connectGeneration) return;
    if (context?.conversationId) await api.chatConnected();
    if (generation !== connectGeneration) return;
    if (!integratedVoice) {
      voiceElement('home').hidden = true;
      voiceElement('in-call').hidden = false;
      voiceElement('call-title').textContent = call.title;
      animateView(voiceElement('in-call'));
      voiceElement('copy-invite').focus();
    }
    setConnectionStatus(false);
    renderParticipants();
    renderStage();
    if (integratedVoice) chats.voiceChanged();
    void updateCallAudio(turnOnMicrophone);
  } catch (error) {
    if (generation === connectGeneration) await leave(undefined, { retryInvite: Boolean(context?.invite) });
    if (integratedVoice) throw error;
    voiceMessage('home-error', error.message || 'Não foi possível entrar na sala.');
  } finally {
    connectingToRoom = false;
    renderVoiceWorkspace();
    if (button) {
      button.disabled = false;
      voiceElement('tab-create').disabled = false;
      voiceElement('tab-join').disabled = false;
      button.querySelector('span').textContent = roomMode === 'create' ? 'Criar sala' : 'Entrar na sala';
    }
  }
}

if (!integratedVoice) {
  voiceElement('room-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const name = voiceElement('nickname').value.trim();
    if (!name) { voiceMessage('home-error', 'Informe seu nome para entrar.'); voiceElement('nickname').focus(); return; }
    const server = voiceElement('server-url').value.trim();
    const address = voiceElement('adapter').value;
    store('name', name);
    if (roomMode === 'create') {
      store('server', server);
      store('adapter', address);
    }
    void connectToRoom(() => roomMode === 'create'
      ? api.createRoom({ name, title: voiceElement('room-name').value, server, address })
      : api.joinRoom({ name, invite: voiceElement('invite-url').value }));
  });
}

api.onChatEnded?.(() => {
  if (voiceContext?.conversationId) void leave('A chamada foi encerrada.');
});

async function leave(reason, { retryInvite = false, transitionToChat = false } = {}) {
  if (leavingRoom) return;
  connectGeneration += 1;
  const current = room;
  const context = voiceContext;
  leavingRoom = { conversationId: context?.conversationId };
  const returnToChat = transitionToChat && integratedVoice && context?.conversationId &&
    !voiceElement('voice-controls').hidden && !document.fullscreenElement;
  const focusChat = returnToChat && document.activeElement === voiceElement('leave-room');

  function clearCall() {
    room = undefined;
    voiceContext = undefined;
    metadata = undefined;
    callSilence = undefined;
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
      });
      if (transition) await transition.finished.catch(() => {});
    } else {
      clearCall();
    }

    await stopShare(current);
    await current?.disconnect().catch(() => {});
    if (context?.conversationId) await api.leaveChatCall();
    for (const { track } of audioElements.values()) removeAudio(track);
    loudSpeakers.clear();
    vocals.clear();
    stageIdentity = undefined;
    renderStage();
    voiceElement('capture').close();
    if (integratedVoice) {
      if (context?.invite && !retryInvite) chats.endInvite();
      if (reason) toast(reason);
    } else {
      const wasInCall = !voiceElement('in-call').hidden;
      voiceElement('in-call').hidden = true;
      voiceElement('home').hidden = false;
      if (wasInCall) animateView(voiceElement('home'), -7);
      voiceElement('submit-room').focus();
      if (reason) voiceMessage('home-error', reason);
    }
  } finally {
    leavingRoom = undefined;
    renderVoiceWorkspace();
  }
}

const callVoice = {
  state: () => voiceContext && { ...voiceContext, sharing: Boolean(stageIdentity) },
  leaving: (id) => Boolean(leavingRoom && (id === undefined || leavingRoom.conversationId === id)),
  join: (id, callId, kind, reveal) => connectToRoom(() => window.callmont.openChatCall({ id, callId }), { conversationId: id, kind }, reveal),
  joinInvite: (invite, name) => connectToRoom(() => api.joinRoom({ invite, name }), { invite }),
  leave,
};

async function updateCallAudio(change, errorMessage = 'Não foi possível ajustar o áudio da chamada.') {
  const instance = room;
  if (!instance || leavingRoom || audioUpdateRoom === instance) return;
  audioUpdateRoom = instance;
  renderAudioControls();
  try {
    await change(instance);
  } catch {
    if (room === instance && !leavingRoom) toast(errorMessage);
  } finally {
    if (audioUpdateRoom === instance) audioUpdateRoom = undefined;
    if (room === instance) renderParticipants();
  }
}

voiceElement('leave-room').addEventListener('click', () => void leave(undefined, { transitionToChat: true }));
voiceElement('toggle-mic').addEventListener('click', () => {
  if (callSilence) return;
  void updateCallAudio(async (instance) => {
    if (instance.localParticipant.isMicrophoneEnabled) await instance.localParticipant.setMicrophoneEnabled(false);
    else await turnOnMicrophone(instance);
  });
});
voiceElement('toggle-noise-suppression').addEventListener('click', () => {
  void updateCallAudio(async (instance) => {
    const enabled = !noiseSuppressionEnabled();
    const { localParticipant } = instance;
    const track = localParticipant.getTrackPublication(Track.Source.Microphone)?.audioTrack;
    if (localParticipant.isMicrophoneEnabled && track) {
      await restartMicrophone(instance, track, microphoneOptions(enabled));
    }
    if (room === instance && !leavingRoom) store('noiseSuppression', enabled ? 'on' : 'off');
  }, 'Não foi possível alterar a supressão de ruído do microfone.');
});
voiceElement('toggle-call-silence').addEventListener('click', () => {
  void updateCallAudio(async (instance) => {
    if (callSilence) {
      if (callSilence.restoreMicrophone) await turnOnMicrophone(instance);
      if (room === instance) setCallSilence(undefined);
      return;
    }
    const restoreMicrophone = instance.localParticipant.isMicrophoneEnabled;
    setCallSilence({ restoreMicrophone });
    try {
      if (restoreMicrophone) await instance.localParticipant.setMicrophoneEnabled(false);
    } catch (error) {
      if (room === instance) setCallSilence(undefined);
      throw error;
    }
  });
});

voiceElement('copy-invite')?.addEventListener('click', async () => {
  if (!metadata) return;
  const button = voiceElement('copy-invite');
  try {
    await api.copyInvite(metadata.invite);
    button.replaceChildren(voiceIcon('check'), element('span', 'Convite copiado'));
    clearTimeout(copyTimer);
    copyTimer = setTimeout(() => button.replaceChildren(voiceIcon('link'), element('span', 'Copiar convite')), 2000);
  } catch { toast('Não foi possível copiar o convite.'); }
});

async function loadDevices() {
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    for (const [id, kind] of [['microphone', 'audioinput'], ['speakers', 'audiooutput']]) {
      const values = devices.filter((device) => device.kind === kind && device.deviceId && device.deviceId !== 'default' && device.deviceId !== 'communications');
      const choices = values.map(({ deviceId, label }, index) => new Option(label || `Dispositivo ${index + 1}`, deviceId));
      const select = voiceElement(id);
      select.replaceChildren(new Option('Padrão do Windows', 'default'), ...choices);
      select.value = values.some((device) => device.deviceId === saved(id)) ? saved(id) : 'default';
    }
    voiceElement('device-note').textContent = 'O Windows pode pedir acesso ao microfone na primeira chamada.';
  } catch {
    voiceElement('device-note').textContent = 'Não foi possível ler os dispositivos de áudio.';
  }
}

voiceElement(integratedVoice ? 'open-voice-settings' : 'open-settings').addEventListener('click', () => {
  voiceElement('microphone-options')?.hidePopover();
  voiceElement('settings').showModal();
  void loadDevices();
});
voiceElement('system-settings').addEventListener('click', () => void api.microphoneSettings().catch(() => toast('Não foi possível abrir as configurações do Windows.')));
voiceElement('microphone').addEventListener('change', () => {
  const deviceId = voiceElement('microphone').value;
  if (!room) {
    store('microphone', deviceId);
    return;
  }
  void updateCallAudio(async (instance) => {
    try {
      if (!(await instance.switchActiveDevice('audioinput', deviceId, true))) throw new Error();
      if (room === instance && !leavingRoom) store('microphone', deviceId);
    } catch {
      if (room !== instance || leavingRoom) return;
      await loadDevices();
      voiceElement('device-note').textContent = 'O microfone escolhido não está disponível.';
    }
  });
});
voiceElement('speakers').addEventListener('change', async () => {
  const deviceId = voiceElement('speakers').value;
  const elements = [...audioElements.values()].map(({ media }) => media);
  try {
    await Promise.all(elements.map((audio) => audio.setSinkId(deviceId)));
    store('speakers', deviceId);
  } catch {
    await Promise.allSettled(elements.map((audio) => audio.setSinkId(saved('speakers') || 'default')));
    await loadDevices();
    voiceElement('device-note').textContent = 'A saída de áudio escolhida não está disponível.';
  }
});
navigator.mediaDevices.addEventListener('devicechange', () => { if (voiceElement('settings').open) void loadDevices(); });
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
  if (document.fullscreenElement === voiceElement('stage')) voiceElement('expand').before(silence);
  else if (integratedVoice) voiceElement('call-silence-slot').append(silence);
  else voiceElement('toggle-mic').after(silence);
});
setInterval(sampleVideo, 1500);
voiceElement('expand').addEventListener('click', async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await voiceElement('stage').requestFullscreen();
  } catch { toast('Não foi possível abrir em tela cheia.'); }
});
