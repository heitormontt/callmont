'use strict';

const { AudioPresets, Room, RoomEvent, Track, VideoPreset } = window.LivekitClient;

const $ = (id) => document.getElementById(id);
const api = window.telemont;
const element = (tag, text, className) => {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
};
function icon(name) {
  const ns = 'http://www.w3.org/2000/svg';
  const node = document.createElementNS(ns, 'svg');
  const use = document.createElementNS(ns, 'use');
  node.setAttribute('class', 'icon');
  node.setAttribute('aria-hidden', 'true');
  use.setAttribute('href', `#i-${name}`);
  node.append(use);
  return node;
}

let mode = 'create';
let room;
let metadata;
let selectedSource;
let share;
let busyShare = false;
let toastTimer;
let copyTimer;
let stageTrack;
let stageIdentity;
let avatarRows = new Map();
const vocals = new Map();
const audioElements = new Map();
let loudSpeakers = new Set();

const saved = (key) => localStorage.getItem(`telemont.${key}`) || '';
const store = (key, value) => localStorage.setItem(`telemont.${key}`, value);

function message(id, value) {
  $(id).textContent = value || '';
  $(id).hidden = !value;
}

function toast(value) {
  clearTimeout(toastTimer);
  message('toast', value);
  toastTimer = setTimeout(() => message('toast', ''), 4900);
}

function setMode(next, focusTab = false) {
  mode = next;
  for (const key of ['create', 'join']) {
    const active = key === mode;
    const button = $(`tab-${key}`);
    button.setAttribute('aria-selected', String(active));
    button.tabIndex = active ? 0 : -1;
  }
  $('room-form').setAttribute('aria-labelledby', `tab-${mode}`);
  $('create-fields').hidden = mode !== 'create';
  $('join-fields').hidden = mode !== 'join';
  $('invite-url').disabled = mode !== 'join';
  $('invite-url').required = mode === 'join';
  $('server-url').disabled = mode !== 'create';
  $('connection-mode').hidden = mode !== 'create';
  $('submit-room').querySelector('span').textContent = mode === 'create' ? 'Criar sala' : 'Entrar na sala';
  message('home-error', '');
  if (focusTab) $(`tab-${mode}`).focus();
}

for (const tab of document.querySelectorAll('[data-mode]')) {
  tab.addEventListener('click', () => setMode(tab.dataset.mode));
  tab.addEventListener('keydown', (event) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const next = event.key === 'Home' ? 'create' : event.key === 'End' ? 'join' : mode === 'create' ? 'join' : 'create';
    setMode(next, true);
  });
}

function showInvite(value) {
  if (!value) return;
  $('invite-url').value = value;
  if (room) {
    toast('Convite recebido. Saia da sala atual para usá-lo.');
    return;
  }
  setMode('join');
  ($('nickname').value ? $('submit-room') : $('nickname')).focus();
}

$('nickname').value = saved('name');
$('server-url').value = saved('server');
function updateNetworkLabel() {
  const status = $('connection-mode');
  const remote = Boolean($('server-url').value.trim());
  status.replaceChildren(element('span'), remote ? 'Servidor pela internet' : 'Rede local');
  $('attach-installer').disabled = remote;
  $('adapter').disabled = remote;
}
updateNetworkLabel();
$('server-url').addEventListener('input', updateNetworkLabel);
$('attach-installer').addEventListener('click', async () => {
  try {
    const name = await api.chooseInstaller();
    if (name) message('installer-status', `Disponível para download no convite: ${name}`);
  } catch (error) { message('installer-status', error.message); }
});
void api.addresses().then((adapters) => {
  const options = [new Option('Automática', ''), ...adapters.map(({ address, name }) => new Option(`${name} · ${address}`, address))];
  $('adapter').replaceChildren(...options);
  $('adapter-field').hidden = adapters.length < 2;
  if (adapters.some(({ address }) => address === saved('adapter'))) $('adapter').value = saved('adapter');
}).catch(() => {});
api.onInvite(showInvite);
void api.pendingInvite().then(showInvite);

function renderSpeaking() {
  for (const [identity, row] of avatarRows) row.toggleAttribute('data-speaking', loudSpeakers.has(identity));
}

function renderParticipants() {
  const previous = document.activeElement?.dataset.voice;
  const entries = room ? [room.localParticipant, ...room.remoteParticipants.values()] : [];
  avatarRows = new Map();
  $('participant-count').textContent = entries.length;
  const nodes = entries.map((participant) => {
    const local = participant === room.localParticipant;
    const name = participant.name || 'Participante';
    const row = element('li', undefined, 'person');
    const initials = Array.from(name.trim()).slice(0, 2).join('').toLocaleUpperCase('pt-BR');
    row.append(element('span', initials, 'avatar'), element('span', local ? `${name} (você)` : name));
    const isMuted = !participant.isMicrophoneEnabled;
    const indicator = icon(isMuted ? 'mic-off' : 'mic');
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
        participant.getTrackPublication(Track.Source.Microphone)?.track?.setVolume(value / 100);
      });
      row.append(volume);
    }
    avatarRows.set(participant.identity, row);
    return row;
  });
  $('participants').replaceChildren(...nodes);
  if (previous) $('participants').querySelector(`[data-voice="${CSS.escape(previous)}"]`)?.focus();
  renderSpeaking();
  const isMuted = !room?.localParticipant.isMicrophoneEnabled;
  const mic = $('toggle-mic');
  mic.replaceChildren(icon(isMuted ? 'mic-off' : 'mic'), element('span', isMuted ? 'Ativar microfone' : 'Silenciar'));
  mic.classList.toggle('danger', isMuted);
}

function updateVideoDetails() {
  const video = $('screen-video');
  const local = stageIdentity === room?.localParticipant.identity;
  const info = video.videoWidth ? `${video.videoWidth} × ${video.videoHeight}` : 'Aguardando vídeo';
  $('screen-details').textContent = `${local ? 'Você está transmitindo · ' : ''}${info}`;
}

function setScreenAudio() {
  let subscribed = false;
  for (const { track, participant, source } of audioElements.values()) {
    if (source !== Track.Source.ScreenShareAudio) continue;
    const active = participant.identity === stageIdentity;
    subscribed ||= active;
    track.setVolume(active ? Number($('screen-volume').value) / 100 : 0);
  }
  $('screen-volume-label').hidden = !subscribed;
}

function renderStage() {
  const video = $('screen-video');
  const participants = room ? [room.localParticipant, ...room.remoteParticipants.values()] : [];
  const screens = participants.flatMap((participant) => {
    const publication = participant.getTrackPublication(Track.Source.ScreenShare);
    return publication && !publication.isMuted ? [{ participant, publication }] : [];
  });
  const selected = screens.find(({ participant }) => participant.identity === stageIdentity) || screens[0];
  stageIdentity = selected?.participant.identity;
  const picker = $('stream-picker');
  picker.replaceChildren(...screens.map(({ participant }) => new Option(participant.name || 'Participante', participant.identity)));
  if (selected) picker.value = stageIdentity;
  $('stream-list').hidden = screens.length < 2;
  const track = selected?.publication.track;
  if (stageTrack !== track) {
    stageTrack?.detach(video);
    if (!track) video.srcObject = null;
    stageTrack = track;
  }
  video.hidden = !selected;
  $('stage-empty').hidden = Boolean(selected);
  $('screen-bar').hidden = !selected;
  if (track && !video.srcObject) {
    track.attach(video);
    video.muted = true;
    void video.play().catch(() => {});
  }
  if (selected) $('screen-owner').textContent = `Tela de ${selected.participant.name || 'Participante'}`;
  updateVideoDetails();
  setScreenAudio();
}

function subscribeAudio(track, publication, participant) {
  const media = track.attach();
  $('remote-audio').append(media);
  const source = publication.source;
  audioElements.set(track.sid, { track, media, participant, source });
  const sink = saved('speakers');
  if (sink) void media.setSinkId(sink).catch(() => {});
  if (source === Track.Source.Microphone) track.setVolume((vocals.get(participant.identity) ?? 100) / 100);
  setScreenAudio();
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
  const status = $('call-status');
  status.toggleAttribute('data-reconnecting', connecting);
  status.querySelector('b').textContent = connecting ? 'Reconectando…' : 'Na sala';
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
      void leave('A conexão com a sala foi encerrada.').then(() => { if (fromConversation) return api.returnToRooms(); });
    }
  });
}

async function turnOnMicrophone(instance) {
  const preferred = saved('microphone');
  const options = { echoCancellation: true, autoGainControl: true, noiseSuppression: true };
  if (preferred && preferred !== 'default') options.deviceId = preferred;
  try { await instance.localParticipant.setMicrophoneEnabled(true, options); }
  catch (error) {
    if (room === instance) toast(error.name === 'NotFoundError'
      ? 'Nenhum microfone disponível. Você ainda pode ouvir a sala.'
      : 'Não foi possível ativar o microfone. Confira o dispositivo e as permissões do Windows.');
  } finally {
    if (room === instance) renderParticipants();
  }
}

async function connectToRoom(loadCall, { host = false, invitationId, conversation = false } = {}) {
  if (connectingToRoom || room) return;
  connectingToRoom = true;
  const button = $('submit-room');
  button.disabled = true;
  $('tab-create').disabled = true;
  $('tab-join').disabled = true;
  button.querySelector('span').textContent = 'Conectando…';
  message('home-error', '');
  let instance;
  try {
    const call = await loadCall();
    instance = new Room({ adaptiveStream: { pixelDensity: 'screen' }, dynacast: true });
    room = instance;
    metadata = call;
    attachRoomEvents(instance);
    await instance.connect(call.url, call.token, { autoSubscribe: true, websocketTimeout: 8000 });
    if (conversation) await api.chatConnected();
    $('home').hidden = true;
    $('in-call').hidden = false;
    $('in-call-invite-friend').hidden = !host;
    $('copy-invite').hidden = conversation;
    $('call-title').textContent = call.title;
    setConnectionStatus(false);
    renderParticipants();
    renderStage();
    $(conversation ? 'toggle-mic' : 'copy-invite').focus();
    void turnOnMicrophone(instance);
    if (invitationId) {
      void api.acknowledgeRoomInvite(invitationId).catch(() => toast('A sala abriu, mas o convite continua na sua lista.'));
    }
  } catch (error) {
    if (room === instance) await leave();
    message('home-error', error.message || 'Não foi possível entrar na sala.');
  } finally {
    connectingToRoom = false;
    button.disabled = false;
    $('tab-create').disabled = false;
    $('tab-join').disabled = false;
    button.querySelector('span').textContent = mode === 'create' ? 'Criar sala' : 'Entrar na sala';
  }
}

let connectingToRoom = false;
let fromWorkspace = false;
let fromConversation = false;

$('room-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const name = $('nickname').value.trim();
  if (!name) { message('home-error', 'Informe seu nome para entrar.'); $('nickname').focus(); return; }
  const server = $('server-url').value.trim();
  const address = $('adapter').value;
  const selectedMode = mode;
  store('name', name);
  if (selectedMode === 'create') {
    store('server', server);
    store('adapter', address);
  }
  void connectToRoom(() => selectedMode === 'create'
    ? api.createRoom({ name, title: $('room-name').value, server, address })
    : api.joinRoom({ name, invite: $('invite-url').value }));
});

if (api.pendingRoom) {
  void api.pendingRoom().then((entry) => {
    if (!entry) return;
    fromWorkspace = true;
    fromConversation = Boolean(entry.conversation);
    $('back-to-rooms').hidden = false;
    if (fromConversation) $('back-to-rooms').textContent = 'Voltar à conversa';
    $('nickname').value = entry.name || '';
    setMode('join');
    $('invite-url').value = entry.call.invite || '';
    void connectToRoom(() => entry.call, entry);
  }).catch((error) => message('home-error', error.message));
}

api.onChatEnded?.(() => {
  if (fromConversation && room) void leave().then(() => api.returnToRooms());
});

$('back-to-rooms').addEventListener('click', async () => {
  if (connectingToRoom) return;
  if (room) await leave();
  void api.returnToRooms();
});

$('in-call-invite-friend').addEventListener('click', async () => {
  const selector = $('room-friend');
  selector.replaceChildren(new Option('Selecione um amigo', ''));
  $('send-call-invite').disabled = true;
  $('invite-friend-dialog').showModal();
  message('call-invite-error', '');
  try {
    const friends = await api.roomFriends();
    selector.append(...friends.map(({ id, name, handle }) => new Option(name + ' · @' + handle, id)));
    if (!friends.length) message('call-invite-error', 'Adicione um amigo no Callmont para enviar convites por aqui.');
    $('send-call-invite').disabled = !friends.length;
  } catch (error) { message('call-invite-error', error.message); }
});

$('close-invite-friend').addEventListener('click', () => $('invite-friend-dialog').close());
$('invite-friend-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const friendId = $('room-friend').value;
  if (!friendId) return;
  $('send-call-invite').disabled = true;
  message('call-invite-error', '');
  try {
    await api.sendRoomInvite(friendId);
    $('invite-friend-dialog').close();
    toast('Convite enviado.');
  } catch (error) { message('call-invite-error', error.message); }
  finally { $('send-call-invite').disabled = false; }
});

async function leave(reason) {
  const current = room;
  room = undefined;
  metadata = undefined;
  await stopShare(current);
  await current?.disconnect().catch(() => {});
  for (const { track } of audioElements.values()) removeAudio(track);
  loudSpeakers.clear();
  vocals.clear();
  stageIdentity = undefined;
  renderStage();
  $('capture').close();
  $('in-call').hidden = true;
  $('home').hidden = false;
  $('invite-friend-dialog').close();
  $('submit-room').focus();
  if (reason) message('home-error', reason);
}

$('leave-room').addEventListener('click', async () => {
  await leave();
  if (fromWorkspace) void api.returnToRooms();
});
$('toggle-mic').addEventListener('click', async () => {
  const current = room;
  if (!current) return;
  $('toggle-mic').disabled = true;
  try {
    if (current.localParticipant.isMicrophoneEnabled) await current.localParticipant.setMicrophoneEnabled(false);
    else await turnOnMicrophone(current);
    renderParticipants();
  } catch { toast('Não foi possível ajustar o microfone.'); }
  finally { $('toggle-mic').disabled = false; }
});

$('copy-invite').addEventListener('click', async () => {
  if (!metadata) return;
  const button = $('copy-invite');
  try {
    await api.copyInvite(metadata.invite);
    button.replaceChildren(icon('check'), element('span', 'Convite copiado'));
    clearTimeout(copyTimer);
    copyTimer = setTimeout(() => button.replaceChildren(icon('link'), element('span', 'Copiar convite')), 2000);
  } catch { toast('Não foi possível copiar o convite.'); }
});

async function loadDevices() {
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    for (const [id, kind] of [['microphone', 'audioinput'], ['speakers', 'audiooutput']]) {
      const values = devices.filter((device) => device.kind === kind && device.deviceId && device.deviceId !== 'default' && device.deviceId !== 'communications');
      const choices = values.map(({ deviceId, label }, index) => new Option(label || `Dispositivo ${index + 1}`, deviceId));
      const select = $(id);
      select.replaceChildren(new Option('Padrão do Windows', 'default'), ...choices);
      select.value = values.some((device) => device.deviceId === saved(id)) ? saved(id) : 'default';
    }
    $('device-note').textContent = 'O Windows pode pedir acesso ao microfone na primeira chamada.';
  } catch {
    $('device-note').textContent = 'Não foi possível ler os dispositivos de áudio.';
  }
}

$('open-settings').addEventListener('click', () => { $('settings').showModal(); void loadDevices(); });
$('system-settings').addEventListener('click', () => void api.microphoneSettings().catch(() => toast('Não foi possível abrir as configurações do Windows.')));
$('microphone').addEventListener('change', async () => {
  const deviceId = $('microphone').value;
  const previous = saved('microphone');
  store('microphone', deviceId);
  if (!room?.localParticipant.isMicrophoneEnabled) return;
  try {
    if (!(await room.switchActiveDevice('audioinput', deviceId, true))) throw new Error();
  } catch {
    store('microphone', previous);
    await loadDevices();
    $('device-note').textContent = 'O microfone escolhido não está disponível.';
  }
});
$('speakers').addEventListener('change', async () => {
  const deviceId = $('speakers').value;
  const elements = [...audioElements.values()].map(({ media }) => media);
  try {
    await Promise.all(elements.map((audio) => audio.setSinkId(deviceId)));
    store('speakers', deviceId);
  } catch {
    await Promise.allSettled(elements.map((audio) => audio.setSinkId(saved('speakers') || 'default')));
    await loadDevices();
    $('device-note').textContent = 'A saída de áudio escolhida não está disponível.';
  }
});
navigator.mediaDevices.addEventListener('devicechange', () => { if ($('settings').open) void loadDevices(); });
for (const button of document.querySelectorAll('[data-close]')) {
  button.addEventListener('click', () => $(button.dataset.close).close());
}

function chooseSource(source, button) {
  selectedSource = source;
  for (const option of $('sources').querySelectorAll('button')) option.setAttribute('aria-pressed', String(option === button));
  $('share-audio').disabled = !source.screen;
  $('share-audio-note').textContent = source.screen
    ? 'O monitor pode transmitir o áudio que estiver tocando no Windows.'
    : 'Para transmitir com áudio, selecione um monitor.';
  $('start-capture').disabled = false;
}

async function openCapture() {
  if (!room || busyShare) return;
  selectedSource = undefined;
  $('start-capture').disabled = true;
  $('share-audio').disabled = true;
  $('share-audio-note').textContent = 'O áudio do Windows acompanha a captura de um monitor.';
  message('capture-error', '');
  $('sources').replaceChildren(element('p', 'Procurando telas e janelas…'));
  $('capture').showModal();
  try {
    const sources = await api.sources();
    if (!$('capture').open) return;
    const choices = sources.map((source) => {
      const item = element('button', undefined, 'source');
      if (source.thumbnail) {
        const preview = element('img');
        preview.src = source.thumbnail;
        preview.alt = '';
        item.append(preview);
      } else {
        const placeholder = element('span', undefined, 'source-placeholder');
        placeholder.append(icon(source.screen ? 'display' : 'window'));
        item.append(placeholder);
      }
      item.append(element('span', source.name));
      item.title = source.name;
      item.setAttribute('aria-pressed', 'false');
      item.addEventListener('click', () => chooseSource(source, item));
      return item;
    });
    $('sources').replaceChildren(...choices);
    if (sources.length) chooseSource(sources[0], choices[0]);
    else message('capture-error', 'Nenhuma tela ou janela de aplicativo está disponível.');
  } catch { message('capture-error', 'Não foi possível listar as telas do Windows.'); }
}

const profiles = {
  720:  { width: 1280, motion: 3_500_000, detail: 2_800_000 },
  1080: { width: 1920, motion: 7_000_000, detail: 5_000_000 },
  1440: { width: 2560, motion: 12_000_000, detail: 8_000_000 },
  2160: { width: 3840, motion: 22_000_000, detail: 14_000_000 },
};

function updateShareButton() {
  const button = $('share-screen');
  button.classList.toggle('danger', Boolean(share));
  button.classList.toggle('primary', !share);
  button.disabled = busyShare;
  button.replaceChildren(icon(share ? 'stop' : 'screen'),
    element('span', share ? 'Parar transmissão' : 'Compartilhar tela'));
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
  $('start-capture').disabled = true;
  updateShareButton();
  const height = Number($('resolution').value);
  const priority = $('profile').value;
  const { width } = profiles[height];
  const maxFramerate = priority === 'motion' ? 60 : 30;
  const wantsAudio = source.screen && $('share-audio').checked;
  let media;
  try {
    await api.selectSource({ id: source.id, audio: wantsAudio });
    media = await navigator.mediaDevices.getDisplayMedia({
      video: { width: { max: width }, height: { max: height }, frameRate: { max: maxFramerate } },
      audio: wantsAudio ? { echoCancellation: false, autoGainControl: false, noiseSuppression: false } : false,
      systemAudio: wantsAudio ? 'include' : 'exclude',
    });
    if (room !== instance || !$('capture').open) throw new Error('A transmissão foi cancelada.');
    const [video] = media.getVideoTracks();
    const [audio] = media.getAudioTracks();
    if (!video) throw new Error('O Windows não retornou vídeo da fonte selecionada.');
    if (wantsAudio && !audio) throw new Error('O Windows não disponibilizou o áudio. Selecione outro monitor ou desative o áudio.');
    await waitForCaptureFrame(video, $('capture'));
    if (room !== instance || !$('capture').open) throw new Error('A transmissão foi cancelada.');
    share = media;
    video.contentHint = priority === 'motion' ? 'motion' : 'detail';
    video.addEventListener('ended', () => { if (share === media) void stopShare(instance); }, { once: true });
    if (audio) {
      audio.contentHint = 'music';
      audio.addEventListener('ended', () => { if (share === media) void stopShare(instance); }, { once: true });
    }
    await instance.localParticipant.publishTrack(video, {
      source: Track.Source.ScreenShare, videoCodec: 'vp9', backupCodec: false, simulcast: true,
      screenShareEncoding: { maxBitrate: profiles[height][priority], maxFramerate },
      screenShareSimulcastLayers: [new VideoPreset(640, 360, 750_000, 20), new VideoPreset(960, 540, 1_500_000, 30)],
      degradationPreference: priority === 'motion' ? 'maintain-framerate' : 'maintain-resolution',
    });
    if (share !== media || room !== instance || !$('capture').open) throw new Error('A transmissão foi cancelada.');
    if (audio) await instance.localParticipant.publishTrack(audio, {
      source: Track.Source.ScreenShareAudio, audioPreset: AudioPresets.musicHighQualityStereo,
      forceStereo: true, dtx: false, red: true,
    });
    if (share !== media || room !== instance || !$('capture').open) throw new Error('A transmissão foi cancelada.');
    stageIdentity = instance.localParticipant.identity;
    $('capture').close();
    renderStage();
  } catch (error) {
    if (media) {
      if (share === media) await stopShare(instance);
      else {
        for (const track of media.getTracks()) track.stop();
        await Promise.allSettled(media.getTracks().map((track) => instance.localParticipant.unpublishTrack(track, false)));
      }
    }
    message('capture-error', error.message || 'Não foi possível iniciar a transmissão.');
  } finally {
    busyShare = false;
    $('start-capture').disabled = !selectedSource;
    updateShareButton();
  }
}

$('start-capture').addEventListener('click', () => void startShare());
$('share-screen').addEventListener('click', () => {
  if (share) void stopShare();
  else void openCapture();
});
$('stream-picker').addEventListener('change', () => { stageIdentity = $('stream-picker').value; renderStage(); });
$('screen-volume').addEventListener('input', setScreenAudio);
$('screen-video').addEventListener('resize', updateVideoDetails);
$('expand').addEventListener('click', async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await $('stage').requestFullscreen();
  } catch { toast('Não foi possível abrir em tela cheia.'); }
});
