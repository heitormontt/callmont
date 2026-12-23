'use strict';

let AudioPresets, LocalAudioTrack, Room, RoomEvent, Track, VideoPreset, VideoQuality, supportsH265;
let voiceSdk;

function loadVoiceSdk() {
  if (voiceSdk) return voiceSdk;
  const script = document.createElement('script');
  script.src = 'livekit.js';
  voiceSdk = new Promise((resolve, reject) => {
    const timeout = setTimeout(fail, 8000);
    function fail() {
      clearTimeout(timeout);
      script.removeEventListener('load', loaded);
      script.removeEventListener('error', fail);
      script.remove();
      voiceSdk = undefined;
      reject(new Error('Não foi possível carregar o áudio da chamada. Tente novamente.'));
    }
    script.addEventListener('error', fail, { once: true });
    function loaded() {
      if (!window.LivekitClient?.Room) { fail(); return; }
      clearTimeout(timeout);
      script.removeEventListener('error', fail);
      ({ AudioPresets, LocalAudioTrack, Room, RoomEvent, Track, VideoPreset, VideoQuality, supportsH265 } = window.LivekitClient);
      resolve();
    }
    script.addEventListener('load', loaded, { once: true });
    document.head.append(script);
  });
  return voiceSdk;
}

const voiceElement = (id) => document.getElementById(id);
const api = window.telemont;
const element = (tag, text, className) => {
  const node = document.createElement(tag);
  if (text !== undefined) locale.setText(node, text);
  if (className) node.className = className;
  return node;
};
function voiceOption(text, value) {
  const option = new Option('', value);
  locale.setText(option, text);
  return option;
}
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
let capturePickerRequest = 0;
let toastTimer;
let stageTrack;
let stageIdentity;
let lastAudibleScreenVolume = 100;
let videoSample;
let remoteScreens = [];
const announcedScreens = new Set();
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
  locale.setText(voiceElement(id), value);
  voiceElement(id).hidden = !locale.resolve(value);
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
  const label = row.querySelector('.call-participant-name');
  locale.setText(voiceElement('participant-audio-name'), () => label.textContent);
  voiceElement('participant-volume').value = String(volume);
  voiceElement('participant-volume-value').value = volume + '%';
  const button = voiceElement('participant-mute');
  button.setAttribute('aria-pressed', String(muted));
  locale.setText(button, muted ? l('Reativar voz') : l('Silenciar voz'));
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
  locale.setText(voiceElement('participant-count'), () => locale.number(entries.length));
  const nodes = entries.map((participant) => {
    const local = participant === room.localParticipant;
    const person = voiceContext?.profiles.get(participant.identity);
    const name = person?.name || participant.name || l('Participante');
    const row = previousRows.get(participant.identity) || element('li', undefined, 'call-participant');
    row.dataset.participant = participant.identity;
    const portrait = element('span', undefined, 'call-portrait');
    const picture = element('span', undefined, 'avatar');
    picture.setAttribute('aria-hidden', 'true');
    avatar(picture, name, person?.photo);
    const label = element('span', undefined, 'call-participant-label');
    const nameText = element('span', name, 'call-participant-name');
    locale.attr(nameText, 'title', name);
    label.append(nameText);
    if (participant.identity === voiceContext?.creatorId) label.append(creatorCrown());
    const isMuted = !participant.isMicrophoneEnabled;
    const indicator = voiceIcon(isMuted ? 'mic-off' : 'mic');
    indicator.setAttribute('role', 'img');
    indicator.setAttribute('aria-hidden', 'false');
    const microphoneState = l(isMuted ? 'Microfone silenciado' : 'Microfone ativo');
    locale.attr(indicator, 'aria-label', microphoneState);
    indicator.classList.add('call-microphone-status');
    portrait.append(picture, indicator);
    if (local) {
      row.replaceChildren(portrait, label, element('span', l('Você'), 'call-participant-self'));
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
      const controlName = l('Ajustar áudio de {name}', { name });
      locale.attr(trigger, 'title', controlName);
      locale.attr(trigger, 'aria-label', controlName);
      const description = participant.identity === voiceContext?.creatorId
        ? () => locale.translate('Criador do grupo. {description}', { description: microphoneState() })
        : microphoneState;
      locale.attr(trigger, 'aria-description', description);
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
  const microphoneAction = l(isMuted ? 'Ativar microfone' : 'Silenciar microfone');
  locale.attr(mic, 'title', microphoneAction);
  locale.attr(mic, 'aria-label', microphoneAction);
  mic.disabled = busy || Boolean(callSilence);
  voiceElement('microphone').disabled = Boolean(room) && busy;
  voiceElement('speakers').disabled = outputChanging || Boolean(requestedSink);

  const suppressNoise = supportsNoiseSuppression && noiseSuppressionEnabled();
  for (const id of ['toggle-noise-suppression', 'settings-noise-suppression']) {
    const control = voiceElement(id);
    control.disabled = busy || !supportsNoiseSuppression;
    control.setAttribute('aria-checked', String(suppressNoise));
  }
  voiceMessage('noise-support-note', supportsNoiseSuppression ? '' : l('Recurso indisponível neste ambiente.'));
  const output = voiceElement('toggle-output-audio');
  output.disabled = Boolean(callSilence);
  output.setAttribute('aria-pressed', String(outputMuted || Boolean(callSilence)));
  locale.setText(output, outputMuted || callSilence ? l('Reativar áudio recebido') : l('Silenciar áudio recebido'));

  const silence = voiceElement('toggle-call-silence');
  silence.disabled = busy;
  silence.setAttribute('aria-pressed', String(Boolean(callSilence)));
  const silenceAction = l(callSilence ? 'Restaurar o áudio da chamada' : 'Silenciar o microfone e o áudio da chamada');
  locale.attr(silence, 'title', silenceAction);
  locale.attr(silence, 'aria-label', silenceAction);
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
  const info = [width && height ? () => locale.number(width, { useGrouping: false }) + ' × ' + locale.number(height, { useGrouping: false }) : l('Aguardando vídeo')];
  if (Number.isFinite(videoSample?.fps)) info.push(l('{rate} fps', { rate: Math.round(videoSample.fps) }));
  if (!local && document.fullscreenElement === voiceElement('stage') && Number.isFinite(videoSample?.displayedFps)) {
    info.push(l('{rate} fps na tela', { rate: Math.round(videoSample.displayedFps) }));
  }
  if (videoSample?.bitrate > 0) {
    const bitrate = videoSample.bitrate / 1e6;
    info.push(() => locale.translate('{rate} Mb/s', { rate: locale.number(bitrate, { maximumFractionDigits: 1 }) }));
  }
  locale.setText(voiceElement('screen-details'), () => {
    const details = info.map(locale.resolve).join(' · ');
    return local ? locale.translate('Ao vivo · {details}', { details }) : details;
  });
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
    volume = participant.identity === stageIdentity ? voiceElement('screen-volume').valueAsNumber : 0;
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
  voiceElement('screen-audio-controls').hidden = !subscribed;
}

function updateScreenVolume() {
  const volume = voiceElement('screen-volume').valueAsNumber;
  const muted = volume === 0;
  if (!muted) lastAudibleScreenVolume = volume;
  const button = voiceElement('toggle-screen-audio');
  button.setAttribute('aria-pressed', String(muted));
  button.querySelector('use').setAttribute('href', muted ? '#i-volume-off' : '#i-volume');
  locale.attr(button, 'title', l(muted ? 'Reativar áudio da transmissão' : 'Silenciar áudio da transmissão'));
  setScreenAudio();
}

function updateScreenSubscriptions() {
  const video = voiceElement('screen-video');
  const visible = !document.hidden && !video.hidden && video.getClientRects().length > 0;
  for (const { publication, participant } of remoteScreens) {
    const selected = visible && participant.identity === stageIdentity;
    if (selected) {
      publication.setVideoQuality(VideoQuality.HIGH);
      publication.setVideoFPS(60);
      if (voiceContext?.connected && publication.track &&
          video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && !announcedScreens.has(participant.identity)) {
        announcedScreens.add(participant.identity);
        if (!callSilence && !outputMuted) callSounds.screenShare();
      }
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
  for (const identity of announcedScreens) {
    if (!remoteScreens.some(({ participant }) => participant.identity === identity)) announcedScreens.delete(identity);
  }
  const selected = screens.find(({ participant }) => participant.identity === stageIdentity) || screens[0];
  stageIdentity = selected?.participant.identity;
  const picker = voiceElement('stream-picker');
  picker.replaceChildren(...screens.map(({ participant }) => voiceOption(participant.name || l('Participante'), participant.identity)));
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
    const name = selected.participant.name || l('Participante');
    locale.setText(voiceElement('screen-owner'), name);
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
  locale.setText(status.querySelector('b'), connecting ? l('Reconectando…') : l('Voz conectada'));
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
  instance.on(RoomEvent.Reconnecting, () => {
    if (room === instance && voiceContext?.connected) setConnectionStatus(true);
  });
  instance.on(RoomEvent.Reconnected, () => {
    if (room === instance && voiceContext?.connected) setConnectionStatus(false);
    refresh();
  });
  instance.on(RoomEvent.Disconnected, () => {
    if (room === instance && !connectingToRoom) {
      void leave(l('A conexão com a chamada foi encerrada.'), { transitionToChat: true });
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
    await syncMicrophoneGain(instance).catch(() => toast(l('Não foi possível aplicar a sensibilidade do microfone.')));
  }
  catch (error) {
    if (room === instance) toast(error.name === 'NotFoundError'
      ? l('Nenhum microfone disponível. Você ainda pode ouvir a sala.')
      : l('Não foi possível ativar o microfone. Confira o dispositivo e as permissões do Windows.'));
  } finally {
    if (room === instance) renderParticipants();
  }
}

let connectingToRoom = false;
let leavingRoom;
let voiceContext;
let connectGeneration = 0;
const hangupButtons = [voiceElement('leave-room'), voiceElement('leave-voice')];

function renderVoiceWorkspace() {
  renderAudioControls();
  updateShareButton();
  for (const button of hangupButtons) button.disabled = connectingToRoom || Boolean(leavingRoom);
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
    locale.setText(status.querySelector('b'), l('Conectando…'));
    renderParticipants();
    renderStage();
    renderVoiceWorkspace();
  }

  let instance;
  try {
    if (reveal) await reveal(showConnecting);
    else showConnecting();
    if (generation !== connectGeneration || voiceContext !== context) return;
    await loadVoiceSdk();
    if (generation !== connectGeneration) return;
    const call = await loadCall();
    const access = { callId: context.callId, lease: call.lease };
    if (generation !== connectGeneration) {
      await api.leaveChatCall(access);
      return;
    }
    context.access = access;
    // The SFU still lowers quality for congestion. DOM dimensions would cap a visible
    // screen share even on a good connection, so pause offscreen video explicitly.
    instance = new Room({ adaptiveStream: false, dynacast: true });
    room = instance;
    attachRoomEvents(instance);
    let timeout;
    try {
      await Promise.race([
        instance.connect(call.url, call.token, { autoSubscribe: true, websocketTimeout: 8000 }),
        new Promise((_, reject) => {
          timeout = setTimeout(() => reject(new Error('A conexão com a chamada expirou.')), 25000);
        }),
      ]);
    } finally { clearTimeout(timeout); }
    if (generation !== connectGeneration) return;
    await api.chatConnected(access);
    if (generation !== connectGeneration) return;
    context.connected = true;
    setConnectionStatus(false);
    callSounds.ring();
    callSounds.cue('connect');
    renderParticipants();
    renderStage();
    if (!microphoneMuted && !callSilence) void updateCallAudio(turnOnMicrophone);
  } catch (error) {
    if (generation === connectGeneration) void leave(undefined, { abandon: !context.connected });
    throw error;
  } finally {
    connectingToRoom = false;
    renderVoiceWorkspace();
    void loadDevices();
  }
}

api.onChatEnded(({ callId, lease }) => {
  if (voiceContext?.access?.callId === callId && voiceContext.access.lease === lease) {
    void leave(l('A chamada foi encerrada.'), { transitionToChat: true });
  }
});

async function leave(reason, { transitionToChat = false, abandon = false } = {}) {
  if (leavingRoom) return;
  connectGeneration += 1;
  const current = room;
  const context = voiceContext;
  const departure = Promise.withResolvers();
  leavingRoom = { conversationId: context?.conversationId, settled: departure.promise };
  if (context?.connected && context.kind === 'group') chats.markGroupCallLeft(context.callId);
  const returnToChat = transitionToChat && context?.conversationId &&
    !voiceElement('voice-controls').hidden && !document.fullscreenElement;
  const wasHangupFocused = hangupButtons.includes(document.activeElement);
  for (const button of hangupButtons) button.disabled = true;

  room = undefined;
  activeMicrophone = undefined;
  voiceContext = undefined;
  for (const { track } of current?.localParticipant.trackPublications.values() || []) {
    if (track?.mediaStreamTrack) track.mediaStreamTrack.enabled = false;
  }
  for (const { track } of audioElements.values()) removeAudio(track);
  loudSpeakers.clear();
  vocals.clear();
  mutedParticipants.clear();
  stageIdentity = undefined;
  void stopShare(current);
  void current?.disconnect().catch(() => {});
  voiceElement('capture').close();
  if (context?.connected) callSounds.cue('disconnect');

  const view = Promise.withResolvers();
  let updated = false;
  function updateView() {
    if (updated) return;
    updated = true;
    renderStage();
    renderVoiceWorkspace();
    if (wasHangupFocused && !room) {
      const target = returnToChat && !voiceElement('chat-thread').hidden
        ? voiceElement('chat-name')
        : document.querySelector('.navigation [aria-current="page"]');
      target?.focus({ preventScroll: true });
    }
    view.resolve();
  }

  const release = context?.access ? api.leaveChatCall({ ...context.access, abandon }) : undefined;
  try {
    const transition = returnToChat && chats.transitionCallView('call-exit', updateView, true);
    if (transition) void transition.catch(updateView);
    else updateView();
  } catch {
    updateView();
  }
  let released = false;
  try {
    const result = await release;
    await view.promise;
    if (context?.access && profile) {
      chats.confirmCallLeft(context, result);
    }
    released = true;
    if (reason) toast(reason);
  } catch (error) {
    updateView();
    if (profile && error.code !== 'SESSION_CHANGED') toast(locale.error(error));
  } finally {
    await view.promise;
    leavingRoom = undefined;
    renderVoiceWorkspace();
    departure.resolve(released);
  }
}

const callVoice = {
  state: () => voiceContext && { ...voiceContext, sharing: Boolean(stageIdentity) },
  leaving: (id) => Boolean(leavingRoom && (id === undefined || leavingRoom.conversationId === id)),
  departure: () => leavingRoom?.settled,
  join(conversation, callId, reveal) {
    const { id, kind, members, creatorId } = conversation;
    const conversationName = kind === 'group' ? conversation.name : members.find(({ id }) => id !== profile?.id)?.name;
    return connectToRoom(() => window.callmont.openChatCall({ id, callId }), {
      conversationId: id, conversationName, callId, kind, creatorId,
      profiles: new Map(members.map((member) => [member.id, member])),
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

async function updateCallAudio(change, errorMessage = l('Não foi possível ajustar o áudio da chamada.')) {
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

for (const button of hangupButtons) {
  button.addEventListener('click', () => void leave(undefined, { transitionToChat: true }));
}
voiceElement('toggle-mic').addEventListener('click', () => {
  if (callSilence) return;
  void updateCallAudio(async (instance) => {
    const wasMuted = instance ? !instance.localParticipant.isMicrophoneEnabled : microphoneMuted;
    if (instance) {
      if (wasMuted) await turnOnMicrophone(instance);
      else await instance.localParticipant.setMicrophoneEnabled(false);
      if (room !== instance || leavingRoom) return;
    }
    const isMuted = instance ? !instance.localParticipant.isMicrophoneEnabled : !wasMuted;
    if (isMuted === wasMuted) return;
    microphoneMuted = isMuted;
    callSounds.controlMuted(isMuted);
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
  }, l('Não foi possível alterar a supressão de ruído do microfone.'));
}
for (const id of ['toggle-noise-suppression', 'settings-noise-suppression']) {
  voiceElement(id).addEventListener('click', toggleNoiseSuppression);
}
voiceElement('toggle-output-audio').addEventListener('click', () => {
  outputMuted = !outputMuted;
  for (const audio of audioElements.values()) updateRemoteAudioVolume(audio);
  renderAudioControls();
  callSounds.controlMuted(outputMuted);
  toast(outputMuted ? l('Áudio recebido silenciado.') : l('Áudio recebido reativado.'));
});
voiceElement('toggle-call-silence').addEventListener('click', () => {
  void updateCallAudio(async (instance) => {
    if (callSilence) {
      if (instance && callSilence.restoreMicrophone) await turnOnMicrophone(instance);
      if (room === instance && !leavingRoom) {
        setCallSilence(undefined);
        callSounds.controlMuted(false);
      }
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
    if (room === instance && !leavingRoom) callSounds.controlMuted(true);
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
  const text = missing.length === 2 ? l('Microfone e saída salvos desconectados. Usando o padrão do Windows.')
    : missing[0] === 'microphone' ? l('Microfone salvo desconectado. Usando o padrão do Windows.')
    : missing[0] === 'speakers' ? l('Saída salva desconectada. Usando o padrão do Windows.') : '';
  voiceMessage('device-note', text);
}

function loadDevices() {
  if (deviceScan) return deviceScan;
  if (!availableDevices) voiceMessage('device-note', l('Carregando dispositivos de áudio…'));
  deviceScan = navigator.mediaDevices.enumerateDevices().then((devices) => {
    availableDevices = devices;
    for (const [id, kind] of Object.entries(audioDeviceKinds)) {
      const choices = devices.filter((device) => device.kind === kind && device.deviceId &&
        device.deviceId !== 'default' && device.deviceId !== 'communications');
      const select = voiceElement(id);
      select.replaceChildren(voiceOption(l('Padrão do Windows'), 'default'),
        ...choices.map(({ deviceId, label }, index) => voiceOption(label || l('Dispositivo {number}', { number: index + 1 }), deviceId)));
      select.value = preferredDevice(id);
    }
    updateDeviceNote();
    reconcilePending = true;
  }).catch(() => voiceMessage('device-note', l('Não foi possível ler os dispositivos de áudio.')))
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
  const playback = voiceElement('mic-test-playback');
  requestedSink = deviceId;
  renderAudioControls();
  try {
    await playback.setSinkId(deviceId);
    const changes = await Promise.allSettled(media.map((audio) => audio.setSinkId(deviceId)));
    const failed = changes.find((change) => change.status === 'rejected');
    if (failed) throw failed.reason;
    outputSink = deviceId;
    callSounds.setOutput(deviceId);
  } catch (error) {
    await Promise.allSettled([
      playback.setSinkId(outputSink),
      ...[...audioElements.values()].map((audio) => audio.media.setSinkId(outputSink)),
    ]);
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
        voiceMessage('device-note', l('O microfone desconectou. Escolha um dispositivo de entrada.'));
      });
    }
    if (changeSpeakers) await applyOutput(speakers).catch(() => {
      voiceMessage('device-note', l('A saída desconectou. Escolha outro dispositivo de saída.'));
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
      voiceMessage('device-note', l('O microfone escolhido não está disponível.'));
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
    voiceMessage('device-note', l('A saída de áudio escolhida não está disponível.'));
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
  const playback = voiceElement('mic-test-playback');
  playback.volume = .35;

  function showSensitivity() {
    locale.setText(voiceElement('mic-sensitivity-value'), () => locale.number(microphoneSensitivity() / 100, { style: 'percent' }));
  }

  function stopTest(text = '') {
    const current = test;
    test = undefined;
    clearInterval(current?.timer);
    playback.pause();
    playback.srcObject = null;
    current?.playbackStream?.getTracks().forEach((track) => track.stop());
    current?.source?.disconnect();
    if (current?.context) void current.context.close().catch(() => {});
    current?.stream?.getTracks().forEach((track) => track.stop());
    level.value = 0;
    locale.setText(testButton, l('Testar microfone'));
    testButton.setAttribute('aria-pressed', 'false');
    voiceMessage('mic-test-note', text);
  }

  async function startTest() {
    const current = {};
    test = current;
    locale.setText(testButton, l('Parar teste'));
    testButton.setAttribute('aria-pressed', 'true');
    voiceMessage('mic-test-note', l('Preparando o microfone…'));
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
      const gain = current.context.createGain();
      if (!processor) {
        current.gain = gain;
        gain.gain.value = microphoneSensitivity() / 100;
      }
      current.source.connect(gain).connect(analyser);
      await current.context.resume();
      if (test !== current) return;

      // Windows system-audio capture would send the local test playback to the call.
      const monitoring = !share?.capturesSystemAudio;
      if (monitoring) {
        try {
          await playback.setSinkId(requestedSink || outputSink);
          if (test !== current) return;
          const destination = current.context.createMediaStreamDestination();
          analyser.connect(destination);
          current.playbackStream = destination.stream;
          playback.srcObject = current.playbackStream;
          await playback.play();
        } catch {
          if (test === current) stopTest(l('Não foi possível reproduzir sua voz. Confira a saída de áudio.'));
          return;
        }
        if (test !== current) return;
      }
      const samples = new Float32Array(analyser.fftSize);
      voiceMessage('mic-test-note', monitoring
        ? l('Fale para ouvir sua voz na saída selecionada.')
        : l('O retorno de voz está pausado durante o compartilhamento do áudio do sistema.'));
      current.timer = setInterval(() => {
        if (track.readyState !== 'live' || (currentTrack && (!room || !currentTrack.mediaStreamTrack.enabled ||
            currentTrack.mediaStreamTrack !== track || currentTrack.isMuted))) {
          stopTest(l('O microfone mudou ou foi desligado. Inicie o teste novamente.'));
          return;
        }
        analyser.getFloatTimeDomainData(samples);
        let peak = 0;
        for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
        level.value = Math.min(1, peak);
      }, 80);
    } catch (error) {
      if (test === current) stopTest(error.name === 'NotAllowedError'
        ? l('Permita o acesso ao microfone nas configurações do Windows.')
        : l('Não foi possível testar o microfone. Confira o dispositivo selecionado.'));
    }
  }

  sensitivity.value = String(microphoneSensitivity());
  showSensitivity();
  sensitivity.addEventListener('input', () => {
    store('micSensitivity', sensitivity.value);
    showSensitivity();
    if (test?.gain) test.gain.gain.setTargetAtTime(microphoneSensitivity() / 100, test.context.currentTime, .015);
    const track = room?.localParticipant.getTrackPublication(Track.Source.Microphone)?.audioTrack;
    track?.getProcessor()?.setGain?.(microphoneSensitivity() / 100);
  });
  sensitivity.addEventListener('change', () => {
    if (room?.localParticipant.isMicrophoneEnabled) {
      void updateCallAudio(syncMicrophoneGain, l('Não foi possível aplicar a sensibilidade do microfone.'));
    }
  });
  testButton.addEventListener('click', () => {
    if (test) stopTest();
    else void startTest();
  });
  voiceElement('system-settings').addEventListener('click', () => {
    void api.microphoneSettings().catch(() => toast(l('Não foi possível abrir as configurações do Windows.')));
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
  locale.setText(voiceElement('share-audio-label'), source.screen ? l('Compartilhar áudio do sistema') : l('Compartilhar áudio do aplicativo'));
  if (source.audioMode === 'system') {
    locale.setText(voiceElement('share-audio-note'), l('Inclui o som que estiver tocando no Windows.'));
  } else if (source.audioMode === 'application') {
    locale.setText(voiceElement('share-audio-note'), l('Inclui o som do aplicativo selecionado, inclusive de outras janelas dele.'));
  } else {
    locale.setText(voiceElement('share-audio-note'), l('O áudio isolado não está disponível para esta janela. Você pode transmitir a imagem.'));
  }
  voiceElement('start-capture').disabled = false;
}

async function openCapture() {
  const instance = room;
  const dialog = voiceElement('capture');
  if (!instance || busyShare || dialog.open) return;
  const request = ++capturePickerRequest;
  const current = share;
  locale.setText(voiceElement('capture-title'), l(current ? 'Editar transmissão' : 'Compartilhar tela'));
  locale.setText(voiceElement('start-capture'), l(current ? 'Aplicar alterações' : 'Iniciar transmissão'));
  if (current) {
    voiceElement('resolution').value = String(current.height);
    voiceElement('profile').value = current.priority;
    voiceElement('share-audio').checked = Boolean(current.media.getAudioTracks().length);
  }
  selectedSource = undefined;
  voiceElement('start-capture').disabled = true;
  voiceElement('share-audio').disabled = true;
  locale.setText(voiceElement('share-audio-note'), l('Escolha uma fonte para ver as opções de áudio.'));
  voiceMessage('capture-error', '');
  voiceElement('sources').replaceChildren(element('p', l('Procurando telas e janelas…')));
  dialog.showModal();
  const isCurrent = () => request === capturePickerRequest && dialog.open && room === instance && share === current;
  try {
    const sources = await api.sources();
    if (!isCurrent()) return;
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
    const index = current ? sources.findIndex(({ id }) => id === current.source.id) : 0;
    if (!sources.length) voiceMessage('capture-error', l('Nenhuma tela ou janela de aplicativo está disponível.'));
    else if (index >= 0) chooseSource(sources[index], choices[index]);
  } catch {
    if (isCurrent()) voiceMessage('capture-error', l('Não foi possível listar as telas do Windows.'));
  }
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
  // Keep one spatial fallback at 60 fps so the publisher does not encode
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
  const edit = voiceElement('edit-share');
  button.classList.toggle('danger', Boolean(share));
  button.classList.toggle('primary', !share);
  button.disabled = busyShare || connectingToRoom || Boolean(leavingRoom);
  edit.hidden = !share;
  edit.disabled = button.disabled;
  const action = l(share ? 'Parar transmissão' : 'Compartilhar tela');
  const label = element('span', action);
  locale.attr(button, 'aria-label', action);
  button.replaceChildren(voiceIcon(share ? 'stop' : 'screen'), label);
}

async function discardShareTracks(instance, tracks) {
  for (const track of tracks) track.stop();
  if (instance) await Promise.allSettled(tracks.map((track) => instance.localParticipant.unpublishTrack(track, false)));
}

async function stopShare(instance = room) {
  const current = share;
  share = undefined;
  if (current) {
    voiceElement('capture').close();
    callSounds.setSystemAudioCapture(false);
    await discardShareTracks(instance, current.media.getTracks());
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

async function publishScreenVideo(participant, video, height, priority, isCurrent) {
  // Groups keep spatial layers so viewers can adapt to their own bandwidth.
  const reportsHevcEncoder = supportsH265();
  const advertisesHevc = reportsHevcEncoder || RTCRtpReceiver.getCapabilities('video')?.codecs
    .some(({ mimeType }) => mimeType === 'video/H265');
  const hevc = priority === 'motion' && voiceContext?.kind === 'direct' && advertisesHevc;
  try {
    const publication = await participant.publishTrack(video, screenEncoding(height, priority, video, hevc));
    // Chromium can negotiate HEVC even when its initial capabilities only listed a decoder.
    if (hevc && !reportsHevcEncoder) await waitForScreenEncoding(publication.track, isCurrent);
  } catch (error) {
    if (!hevc || !isCurrent()) throw error;
    await participant.unpublishTrack(video, false);
    if (!isCurrent()) throw error;
    await participant.publishTrack(video, screenEncoding(height, priority, video));
  }
}

function setCaptureBusy(busy) {
  busyShare = busy;
  voiceElement('sources').inert = busy;
  voiceElement('resolution').disabled = busy;
  voiceElement('profile').disabled = busy;
  voiceElement('share-audio').disabled = busy || !selectedSource?.audioMode;
  const apply = voiceElement('start-capture');
  apply.disabled = busy || !selectedSource;
  locale.setText(apply, l(share
    ? busy ? 'Aplicando alterações…' : 'Aplicar alterações'
    : busy ? 'Iniciando transmissão…' : 'Iniciar transmissão'));
  updateShareButton();
}

async function startShare() {
  const instance = room;
  const source = selectedSource;
  const dialog = voiceElement('capture');
  if (!instance || !source || !dialog.open || busyShare) return;
  const previous = share;
  const height = Number(voiceElement('resolution').value);
  const priority = voiceElement('profile').value;
  const { width } = profiles[height];
  const maxFramerate = priority === 'motion' ? 60 : 30;
  const wantsAudio = Boolean(source.audioMode && voiceElement('share-audio').checked);
  const capturesSystemAudio = wantsAudio && source.audioMode === 'system';
  const previousAudio = previous?.media.getAudioTracks()[0];
  const sameSource = previous?.source.id === source.id;
  if (sameSource && previous.height === height && previous.priority === priority && wantsAudio === Boolean(previousAudio)) {
    dialog.close();
    return;
  }
  const keepAudio = sameSource && wantsAudio && Boolean(previousAudio);
  const captureAudio = wantsAudio && !keepAudio;
  const isCurrent = () => room === instance && share === previous && dialog.open;
  let restorePreviousAudio;
  let newTracks = [];
  setCaptureBusy(true);
  voiceMessage('capture-error', '');
  try {
    await api.selectSource({ id: source.id, audio: captureAudio });
    if (!isCurrent()) return;
    const media = await navigator.mediaDevices.getDisplayMedia({
      video: { width: { ideal: width, max: width }, height: { ideal: height, max: height },
        frameRate: { ideal: maxFramerate, max: maxFramerate } },
      audio: captureAudio ? { echoCancellation: false, autoGainControl: false, noiseSuppression: false } : false,
      systemAudio: captureAudio && capturesSystemAudio ? 'include' : 'exclude',
      windowAudio: captureAudio && !source.screen ? 'window' : 'exclude',
    });
    newTracks = media.getTracks();
    if (!isCurrent()) return;
    const [video] = media.getVideoTracks();
    const [audio] = media.getAudioTracks();
    if (!video) throw new Error('O Windows não retornou vídeo da fonte selecionada.');
    if (captureAudio && !audio) throw new Error('O Windows não disponibilizou o áudio desta fonte. Escolha outra fonte ou desmarque a opção de áudio.');
    await waitForCaptureFrame(video, dialog);
    if (!isCurrent()) return;
    video.contentHint = priority === 'motion' ? 'motion' : 'detail';
    const participant = instance.localParticipant;
    // Publish first so capture and negotiation failures leave the current source on air.
    await publishScreenVideo(participant, video, height, priority, isCurrent);
    if (!isCurrent()) return;
    if (audio) {
      audio.contentHint = 'music';
      if (capturesSystemAudio) callSounds.setSystemAudioCapture(true);
      const nextAudio = new LocalAudioTrack(audio, undefined, true);
      if (previousAudio) await nextAudio.mute();
      await participant.publishTrack(nextAudio, {
        source: Track.Source.ScreenShareAudio, audioPreset: AudioPresets.musicHighQualityStereo,
        forceStereo: true, dtx: false, red: true,
      });
      if (!isCurrent()) return;
      if (previousAudio) {
        restorePreviousAudio = previousAudio.enabled;
        previousAudio.enabled = false;
        await nextAudio.unmute();
      }
    }
    if (!isCurrent()) return;
    if (newTracks.some((track) => track.readyState === 'ended')) throw new Error('A fonte de vídeo foi encerrada.');
    if (keepAudio) media.addTrack(previousAudio);
    for (const track of newTracks) {
      track.addEventListener('ended', () => {
        if (share?.media.getTracks().includes(track)) void stopShare(instance);
      }, { once: true });
    }
    share = { media, source, height, priority, capturesSystemAudio };
    newTracks = [];
    const cleanup = discardShareTracks(instance, previous?.media.getTracks().filter((track) => !media.getTracks().includes(track)) ?? []);
    stageIdentity = participant.identity;
    dialog.close();
    renderStage();
    await cleanup;
    if (!previous && !callSilence && !outputMuted) callSounds.screenShare();
  } catch (error) {
    if (isCurrent()) {
      const fallback = previous
        ? 'Não foi possível atualizar a transmissão. A fonte anterior continua ativa.'
        : 'Não foi possível iniciar a transmissão.';
      voiceMessage('capture-error', error.message ? locale.error(error) : l(fallback));
    }
  } finally {
    const cleanup = discardShareTracks(instance, newTracks);
    if (restorePreviousAudio !== undefined && share === previous) previousAudio.enabled = restorePreviousAudio;
    await cleanup;
    callSounds.setSystemAudioCapture(Boolean(share?.capturesSystemAudio));
    setCaptureBusy(false);
    if (!dialog.open && room === instance && document.activeElement === document.body) {
      voiceElement(share && previous ? 'edit-share' : 'share-screen').focus({ preventScroll: true });
    }
  }
}

voiceElement('edit-share').addEventListener('click', () => void openCapture());
voiceElement('start-capture').addEventListener('click', () => void startShare());
voiceElement('share-screen').addEventListener('click', () => {
  if (share) void stopShare();
  else void openCapture();
});
voiceElement('stream-picker').addEventListener('change', () => { stageIdentity = voiceElement('stream-picker').value; renderStage(); });
const screenVolume = voiceElement('screen-volume');
screenVolume.addEventListener('input', updateScreenVolume);
voiceElement('toggle-screen-audio').addEventListener('click', () => {
  screenVolume.valueAsNumber = screenVolume.valueAsNumber === 0 ? lastAudibleScreenVolume : 0;
  updateScreenVolume();
});
voiceElement('screen-video').addEventListener('resize', updateVideoDetails);
voiceElement('screen-video').addEventListener('playing', updateScreenSubscriptions);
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
  } catch { toast(l('Não foi possível abrir em tela cheia.')); }
});
renderAudioControls();
