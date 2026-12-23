'use strict';

const chats = (() => {
  let user;
  let session = 0;
  let revision;
  let list = [];
  let selected;
  let thread;
  let history = [];
  let historyThrough = 0;
  let changesThrough;
  let olderChanges;
  let messageAction;
  let messageEditor;
  let imageViewer;
  let historyRevision;
  let formerAuthors = new Map();
  let scrollPosition;
  let historyRowsValid = true;
  let headerAvatar;
  let more = false;
  let selecting = 0;
  let readThrough = 0;
  let threadUpdate;
  let pendingOpen;
  let retryOpen;
  let dialing;
  let dialingDeadline;
  let starting;
  let joining;
  let accepting;
  let retryCallId;
  let incoming;
  let incomingCaller;
  let incomingDeadline;
  let incomingAlert;
  let incomingExit;
  let answering;
  let groupEditor;
  let watchError = '';
  let sharing = false;
  let viewingVoice = false;
  let windowVisible = true;
  let filePicker;
  const dismissedCalls = new Set();
  const endedCalls = new Set();
  const leftGroupCalls = new Set();
  const chatRows = new Map();
  const drafts = new Map();
  const draftAttachments = new Map();
  const threadCache = new Map();
  const openingThreads = new Map();
  const outbox = new Map();
  const outboxRows = new Map();
  const maxCachedRows = 600;
  const previewTypes = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
  const previews = new WeakMap();
  const previewObserver = new IntersectionObserver((entries) => {
    for (const { isIntersecting, target } of entries) {
      if (!isIntersecting) continue;
      previewObserver.unobserve(target);
      const preview = previews.get(target);
      if (preview) void loadImagePreview(target, preview);
    }
  }, { root: $('chat-scroll') });

  function problem(error) {
    if (error.code === 'SESSION_EXPIRED') handleError(error, 'chats-error');
    else message(page === 'chats' ? 'chats-error' : 'social-error', locale.error(error));
  }

  function setThreadVisible(open, motion = true) {
    const layout = $('chat-layout');
    const changed = layout.dataset.open !== String(open);
    layout.dataset.open = String(open);
    $('chat-thread').hidden = !open;
    $('chat-idle').hidden = open;
    if (changed && motion && page === 'chats') {
      const inactiveView = compactLayout.matches ? 'chat-directory' : 'chat-idle';
      animateView($(open ? 'chat-thread' : inactiveView), open ? 7 : -7);
    }
  }

  function reset() {
    session += 1;
    selecting += 1;
    user = revision = selected = thread = dialing = starting = incoming = incomingCaller = answering = undefined;
    clearTimeout(dialingDeadline);
    clearTimeout(incomingDeadline);
    callSounds.ring();
    dismissedCalls.clear();
    endedCalls.clear();
    leftGroupCalls.clear();
    history = [];
    historyThrough = 0;
    changesThrough = undefined;
    olderChanges = undefined;
    closeMessageActions();
    closeImageViewer();
    historyRevision = undefined;
    formerAuthors.clear();
    scrollPosition = undefined;
    list = [];
    pendingOpen = threadUpdate = undefined;
    setOpenStatus();
    $('chat-list-loading').hidden = true;
    joining = accepting = retryCallId = undefined;
    watchError = '';
    outbox.clear();
    outboxRows.clear();
    openingThreads.clear();
    $('chat-messages').replaceChildren();
    $('chat-outbox').replaceChildren();
    drafts.clear();
    draftAttachments.clear();
    filePicker = undefined;
    previewObserver.disconnect();
    threadCache.clear();
    $('chat-input').value = '';
    clearComposer();
    showIncomingBanner(false, false);
    showIncomingAlert();
    $('chats-badge').hidden = true;
    message('chats-error');
    if ($('group-dialog').open) $('group-dialog').close();
    setThreadVisible(false, false);
    voiceChanged();
    renderList();
  }

  function createChatRow(entry) {
    const item = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'chat-contact';
    button.dataset.chat = entry.id;
    if (selected === entry.id) button.setAttribute('aria-current', 'true');
    const mark = document.createElement('span');
    mark.className = 'avatar';
    mark.setAttribute('aria-hidden', 'true');
    if (entry.kind === 'group') avatar(mark, '', entry.photo, 'friends');
    else avatar(mark, entry.name, entry.peer?.photo);
    const identity = document.createElement('span');
    identity.className = 'identity';
    const title = document.createElement('strong');
    title.textContent = entry.name;
    const preview = document.createElement('span');
    if (entry.call) {
      button.dataset.call = entry.call.state;
      preview.className = 'chat-contact-call';
      let label = l('Chamada em andamento');
      if (entry.call.state === 'ringing') label = entry.call.callerId === user.id ? l('Ligando…') : l('Chamada recebida');
      preview.append(icon('phone'));
      locale.appendText(preview, label);
    } else {
      const previewText = ['call', 'deleted'].includes(entry.lastKind) ? l(entry.lastText) : entry.lastText;
      locale.setText(preview, previewText || (entry.kind === 'group' ? l('Grupo') : '@' + entry.peer.handle));
    }
    identity.append(title, preview);
    button.append(mark, identity);
    if (entry.unread) {
      const badge = document.createElement('span');
      badge.className = 'badge';
      locale.setText(badge, () => entry.unread > 99 ? locale.number(99) + '+' : locale.number(entry.unread));
      locale.attr(badge, 'aria-label', l(entry.unread === 1 ? '{count} mensagem não lida' : '{count} mensagens não lidas',
        { count: entry.unread }));
      button.append(badge);
    }
    button.addEventListener('click', () => void open(entry.id, true));
    item.append(button);
    return item;
  }

  function sameChatRow(a, b) {
    return a.name === b.name && a.kind === b.kind && a.photo === b.photo &&
      a.peer?.photo === b.peer?.photo && a.peer?.handle === b.peer?.handle &&
      a.lastText === b.lastText && a.lastKind === b.lastKind && a.unread === b.unread &&
      a.call?.state === b.call?.state && a.call?.callerId === b.call?.callerId;
  }

  function renderList() {
    const directory = $('chat-list');
    const activeId = document.activeElement?.dataset.chat;
    const wanted = new Set(list.map((entry) => entry.id));
    for (const [id, row] of chatRows) {
      if (wanted.has(id)) continue;
      row.item.remove();
      chatRows.delete(id);
    }
    let position = directory.firstElementChild;
    for (const entry of list) {
      let row = chatRows.get(entry.id);
      if (!row || !sameChatRow(row.entry, entry)) {
        const item = createChatRow(entry);
        if (row?.item === position) position = row.item.nextElementSibling;
        row?.item.remove();
        row = { entry, item };
        chatRows.set(entry.id, row);
      }
      if (row.item !== position) directory.insertBefore(row.item, position);
      position = row.item.nextElementSibling;
    }
    const active = chatRows.get(activeId)?.item.firstElementChild;
    if (active && document.activeElement !== active) active.focus({ preventScroll: true });
    $('chat-list-empty').hidden = revision === undefined || list.length > 0;
    const unread = list.reduce((total, entry) => total + entry.unread, 0);
    locale.setText($('chats-badge'), () => unread > 99 ? locale.number(99) + '+' : locale.number(unread));
    $('chats-badge').hidden = !unread;
    renderVoiceDock();
  }

  function updateChatSelection(previous) {
    chatRows.get(previous)?.item.firstElementChild.removeAttribute('aria-current');
    chatRows.get(selected)?.item.firstElementChild.setAttribute('aria-current', 'true');
  }

  function renderHeader() {
    if (!thread || !user) return;
    const group = thread.kind === 'group';
    const peer = thread.members.find((member) => member.id !== user.id);
    locale.setText($('chat-name'), group ? thread.name : peer?.name || l('Conversa'));
    const size = thread.members.length;
    locale.setText($('chat-subtitle'), group ? l(size === 1 ? '{count} participante' : '{count} participantes', { count: size })
      : peer ? '@' + peer.handle : '');
    const name = group ? '' : peer?.name;
    const photo = group ? thread.photo : peer?.photo;
    if (!headerAvatar || headerAvatar.group !== group || headerAvatar.name !== name || headerAvatar.photo !== photo) {
      avatar($('chat-avatar'), name, photo, group ? 'friends' : 'person');
      headerAvatar = { group, name, photo };
    }
    callVoice.updateParticipants(thread);
    $('chat-group').hidden = !group;
    const leavingThisCall = callVoice.leaving(thread.id);
    const call = leavingThisCall && !group ? null : thread.call;
    const waiting = call?.state === 'ringing';
    const caller = call?.callerId === user.id;
    const startingHere = starting?.id === thread.id && !starting.awaitingDeparture && !call;
    const incomingShown = waiting && !caller && incoming?.id === thread.id;
    const activeVoice = callVoice.state();
    const inThisCall = activeVoice?.conversationId === thread.id;
    const outgoing = waiting && caller;
    const connectingHere = !inThisCall && (joining === thread.id || accepting === thread.id);
    $('chat-call').hidden = incomingShown || inThisCall || outgoing || startingHere || connectingHere;
    $('chat-call').disabled = Boolean(joining || answering || activeVoice || starting);
    const joinLabel = call?.id && retryCallId === call.id ? l('Tentar novamente')
      : group && leftGroupCalls.has(call?.id) ? l('Voltar à chamada') : l('Entrar na chamada');
    locale.setText($('chat-call'), call?.state === 'active' ? joinLabel : waiting ? l('Aceitar chamada') : group ? l('Iniciar chamada') : l('Ligar'));
    const notice = $('chat-call-notice');
    notice.hidden = (!call && !startingHere && !connectingHere) || (incomingShown && !connectingHere) || inThisCall || leavingThisCall;
    notice.dataset.ringing = String(Boolean(waiting || startingHere));
    $('chat-call-cancel').hidden = !outgoing;

    let title = '';
    let detail = '';
    if (connectingHere) title = l('Conectando…');
    else if (startingHere || waiting) {
      if (group) title = l('Iniciando chamada no grupo…');
      else if (startingHere || caller) title = peer ? l('Ligando para {name}…', { name: peer.name }) : l('Ligando…');
      else title = peer ? l('{name} está ligando', { name: peer.name }) : l('Chamada recebida');
      if (outgoing) detail = l('Aguardando atendimento');
    } else if (call) {
      const organizer = thread.members.find((member) => member.id === call.callerId);
      const names = call.participantIds.map((id) => thread.members.find((member) => member.id === id)?.name).filter(Boolean);
      title = group && organizer && !caller ? l('{name} iniciou a chamada', { name: organizer.name }) : l('Chamada em andamento');
      detail = names.length ? () => locale.translate('Na chamada · {names}', { names: new Intl.ListFormat(locale.current).format(names) }) : '';
    }
    message('chat-call-state', title);
    message('chat-call-detail', detail);
  }

  function messageRow(entry, pending = false, reusedAttachment) {
    const item = document.createElement('li');
    item.className = 'chat-message';
    item.dataset.own = String(pending || entry.authorId === user.id);
    item.dataset.kind = entry.kind || 'text';
    if (!pending) item.dataset.seq = String(entry.seq);
    if (entry.deleted) item.dataset.deleted = 'true';
    const body = document.createElement('p');
    body.className = 'chat-body';
    locale.setText(body, entry.deleted ? l('Mensagem excluída') : entry.kind === 'call' ? l(entry.text) : entry.text);
    const details = document.createElement('span');
    details.className = 'chat-meta';
    const authorId = pending ? user.id : entry.authorId;
    const sender = thread.members.find(({ id }) => id === authorId) || formerAuthors.get(authorId) ||
      (authorId === user.id ? user : undefined);
    if (item.dataset.kind !== 'call') {
      const mark = document.createElement('span');
      mark.className = 'avatar chat-message-avatar';
      mark.setAttribute('aria-hidden', 'true');
      avatar(mark, sender?.name || entry.authorName, sender?.photo);
      item.append(mark);
    }
    if (!pending && thread.kind === 'group' && item.dataset.kind !== 'call' && authorId !== user.id) {
      const author = document.createElement('strong');
      locale.setText(author, sender?.name || entry.authorName || l('Participante'));
      details.append(author);
    }
    const time = document.createElement('span');
    locale.setText(time, pending ? entry.error ? l('Envio pendente') : l('Enviando…') : () => locale.date(entry.createdAt));
    details.append(time);
    if (entry.edited && !entry.deleted) {
      const edited = document.createElement('span');
      locale.setText(edited, l('Editada'));
      details.append(edited);
    }
    if (!pending && !entry.deleted && entry.kind === 'text' && authorId === user.id && changesThrough !== undefined) {
      const menu = document.createElement('button');
      menu.type = 'button';
      menu.className = 'button quiet chat-message-menu';
      menu.popoverTargetElement = $('chat-message-actions');
      menu.append(icon('more'));
      locale.attr(menu, 'aria-label', l('Ações da mensagem'));
      locale.attr(menu, 'title', l('Ações da mensagem'));
      menu.addEventListener('click', () => { messageAction = { id: selected, seq: entry.seq, session }; });
      item.addEventListener('contextmenu', (event) => {
        event.preventDefault();
        messageAction = { id: selected, seq: entry.seq, session };
        const actions = $('chat-message-actions');
        actions.hidePopover();
        actions.showPopover({ source: menu });
      });
      details.append(menu);
    }
    if (entry.text || entry.deleted) item.append(body);
    if (entry.attachment && !entry.deleted) item.append(reusedAttachment || attachmentRow(entry, pending));
    item.append(details);
    if (pending && entry.error) {
      time.className = 'chat-send-error';
      locale.attr(time, 'title', entry.error);
      const retry = document.createElement('button');
      retry.className = 'button quiet chat-retry';
      retry.type = 'button';
      locale.setText(retry, l('Tentar novamente'));
      retry.addEventListener('click', () => void send(entry));
      details.append(retry);
    }
    return item;
  }

  function fileSize(size) {
    if (size < 1024) return locale.number(size) + ' B';
    const megabytes = size >= 1024 * 1024;
    return locale.number(size / (megabytes ? 1024 * 1024 : 1024), { maximumFractionDigits: 1 }) +
      (megabytes ? ' MB' : ' KB');
  }

  function showImagePreview(preview, file) {
    const { image, placeholder } = preview;
    const url = URL.createObjectURL(file);
    image.src = url;
    return image.decode().then(() => {
      const scroll = $('chat-scroll');
      const pinned = image.isConnected && scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 6;
      image.hidden = false;
      placeholder.hidden = true;
      if (pinned) bottom();
    }, () => {}).finally(() => URL.revokeObjectURL(url));
  }

  function readChatImage(preview) {
    if (preview.file) return Promise.resolve(preview.file);
    const { id, seq, mime } = preview;
    // Share the in-flight download without keeping every full-size image in the history cache.
    preview.download ??= account('chatAttachment', { id, seq })
      .then(({ bytes }) => new Blob([bytes], { type: mime }))
      .finally(() => { preview.download = undefined; });
    return preview.download;
  }

  async function loadImagePreview(card, preview) {
    const { id, image } = preview;
    if (!card.isConnected || id !== selected || !image.hidden || preview.loading) return;
    const current = session;
    preview.loading = true;
    try {
      const file = await readChatImage(preview);
      if (current === session) await showImagePreview(preview, file);
    } catch (error) {
      if (error.code === 'SESSION_EXPIRED' && current === session) problem(error);
    } finally { preview.loading = false; }
  }

  function closeImageViewer() {
    const viewer = imageViewer;
    if (!viewer) return;
    imageViewer = undefined;
    $('chat-image-viewer').close();
    $('chat-image-original').removeAttribute('src');
    if (viewer.url) URL.revokeObjectURL(viewer.url);
  }

  function updateImageTools(viewer) {
    const ready = Boolean(viewer.blob);
    $('chat-image-zoom-out').disabled = !ready || viewer.zoom <= 1;
    $('chat-image-zoom-in').disabled = !ready || viewer.zoom >= 4;
    $('chat-image-download').disabled = !ready || !viewer.seq || Boolean(viewer.downloading);
    $('chat-image-forward').disabled = !ready || !viewer.seq || Boolean(viewer.forwarding);
    $('chat-image-original').style.setProperty('--image-zoom', viewer.zoom);
  }

  function zoomChatImage(factor) {
    const viewer = imageViewer;
    const stage = $('chat-image-stage');
    const x = (stage.scrollLeft + stage.clientWidth / 2) / stage.scrollWidth;
    const y = (stage.scrollTop + stage.clientHeight / 2) / stage.scrollHeight;
    viewer.zoom = Math.min(4, Math.max(1, viewer.zoom * factor));
    updateImageTools(viewer);
    stage.scrollLeft = x * stage.scrollWidth - stage.clientWidth / 2;
    stage.scrollTop = y * stage.scrollHeight - stage.clientHeight / 2;
  }

  async function loadViewerImage(viewer) {
    const image = $('chat-image-original');
    $('chat-image-retry').hidden = true;
    message('chat-image-status', l('Carregando imagem…'));
    try {
      const blob = await readChatImage(viewer.preview);
      if (imageViewer !== viewer) return;
      viewer.url = URL.createObjectURL(blob);
      image.src = viewer.url;
      await image.decode();
      if (imageViewer !== viewer) return;
      viewer.blob = blob;
      image.style.setProperty('--image-width', image.naturalWidth + 'px');
      image.style.setProperty('--image-ratio', image.naturalWidth / image.naturalHeight);
      image.hidden = false;
      message('chat-image-status');
      updateImageTools(viewer);
      if (viewer.preview.image.hidden && !viewer.preview.loading) void showImagePreview(viewer.preview, blob);
    } catch (error) {
      if (imageViewer !== viewer) return;
      if (viewer.url) URL.revokeObjectURL(viewer.url);
      viewer.url = undefined;
      image.removeAttribute('src');
      if (error.code === 'SESSION_EXPIRED') return problem(error);
      message('chat-image-status', l('Não foi possível abrir a imagem.'));
      $('chat-image-retry').hidden = false;
    }
  }

  function openImageViewer(preview) {
    closeImageViewer();
    const viewer = { preview, seq: preview.seq, zoom: 1 };
    imageViewer = viewer;
    const image = $('chat-image-original');
    image.hidden = true;
    image.alt = preview.image.alt;
    $('chat-image-destination').hidden = true;
    $('chat-image-forward').setAttribute('aria-expanded', 'false');
    updateImageTools(viewer);
    $('chat-image-viewer').showModal();
    void loadViewerImage(viewer);
  }

  async function downloadViewerImage() {
    const viewer = imageViewer;
    viewer.downloading = true;
    updateImageTools(viewer);
    try { await window.callmont.saveChatAttachment({ id: viewer.preview.id, seq: viewer.seq }); }
    catch (error) {
      if (imageViewer !== viewer) return;
      if (error.code === 'SESSION_EXPIRED') problem(error);
      else message('chat-image-status', locale.error(error));
    } finally {
      viewer.downloading = false;
      if (imageViewer === viewer) updateImageTools(viewer);
    }
  }

  function chooseImageDestination() {
    const form = $('chat-image-destination');
    const select = $('chat-image-chat');
    form.hidden = !form.hidden;
    $('chat-image-forward').setAttribute('aria-expanded', String(!form.hidden));
    if (form.hidden) return;
    if (!imageViewer.forward) {
      const option = new Option('', '');
      option.disabled = true;
      const destinations = list.filter(({ id }) => id !== imageViewer.preview.id);
      locale.setText(option, destinations.length ? l('Selecione uma conversa') : l('Nenhuma outra conversa disponível'));
      select.replaceChildren(option, ...destinations.map(({ id, name, peer }) =>
        new Option(peer ? name + ' · @' + peer.handle : name, id)));
      select.value = '';
      select.disabled = !destinations.length;
      $('chat-image-send').disabled = true;
      locale.setText($('chat-image-send'), l('Enviar'));
    }
    (select.disabled ? $('chat-image-send') : select).focus();
  }

  function attachmentData(file) {
    const reader = new FileReader();
    return new Promise((resolve, reject) => {
      reader.addEventListener('load', () => resolve(reader.result.slice(reader.result.indexOf(',') + 1)));
      reader.addEventListener('error', reject);
      reader.readAsDataURL(file);
    });
  }

  async function forwardViewerImage(event) {
    event.preventDefault();
    const viewer = imageViewer;
    const select = $('chat-image-chat');
    const button = $('chat-image-send');
    if (!viewer?.blob || !viewer.seq || button.disabled || !select.value) return;
    const id = select.value;
    viewer.forwarding = true;
    updateImageTools(viewer);
    button.disabled = select.disabled = true;
    message('chat-image-status', l('Enviando…'));
    try {
      if (!viewer.forward) {
        const data = await attachmentData(viewer.blob);
        if (imageViewer !== viewer) return;
        const attachment = { file: viewer.blob, mime: viewer.blob.type, name: viewer.preview.image.alt, data };
        viewer.forward = { id, attachment, text: '', clientId: crypto.randomUUID() };
        outbox.set(viewer.forward.clientId, viewer.forward);
      }
      const sent = await send(viewer.forward);
      if (imageViewer !== viewer) return;
      if (!sent) {
        message('chat-image-status', viewer.forward.error || l('Não foi possível encaminhar a imagem.'));
        locale.setText(button, l('Tentar novamente'));
        return;
      }
      viewer.forward = undefined;
      $('chat-image-destination').hidden = true;
      $('chat-image-forward').setAttribute('aria-expanded', 'false');
      message('chat-image-status', l('Imagem encaminhada.'));
    } catch {
      if (imageViewer !== viewer) return;
      select.disabled = false;
      message('chat-image-status', l('Não foi possível ler o arquivo.'));
    } finally {
      if (imageViewer === viewer) {
        viewer.forwarding = false;
        button.disabled = false;
        updateImageTools(viewer);
        ($('chat-image-destination').hidden ? $('chat-image-forward') : button).focus();
      }
    }
  }

  function attachmentRow(entry, pending) {
    const { attachment, seq } = entry;
    const id = selected;
    const card = document.createElement('div');
    card.className = 'chat-attachment';
    if (previewTypes.has(attachment.mime)) {
      const thumbnail = document.createElement('button');
      thumbnail.className = 'chat-image-thumbnail';
      thumbnail.type = 'button';
      locale.attr(thumbnail, 'aria-label', l('Ampliar {name}', { name: attachment.name }));
      const placeholder = icon('photo');
      const image = document.createElement('img');
      image.hidden = true;
      image.alt = attachment.name;
      thumbnail.append(placeholder, image);
      card.append(thumbnail);
      const preview = { id, seq, image, placeholder, mime: attachment.mime, file: attachment.file, clientId: entry.clientId };
      thumbnail.addEventListener('click', () => openImageViewer(preview));
      if (pending) void showImagePreview(preview, attachment.file);
      else {
        previews.set(card, preview);
        previewObserver.observe(card);
      }
      return card;
    }
    const file = document.createElement('button');
    file.className = 'button secondary';
    file.type = 'button';
    file.disabled = pending;
    locale.attr(file, 'aria-label', l('Baixar {name}', { name: attachment.name }));
    const info = document.createElement('span');
    info.className = 'chat-attachment-info';
    const name = document.createElement('strong');
    name.textContent = attachment.name;
    const size = document.createElement('span');
    locale.setText(size, () => fileSize(attachment.size));
    info.append(name, size);
    file.append(icon('file'), info);
    if (!pending) file.append(icon('download'));
    file.addEventListener('click', async () => {
      const current = session;
      file.disabled = true;
      locale.setText(size, l('Baixando…'));
      try { await window.callmont.saveChatAttachment({ id, seq }); }
      catch (error) { if (current === session) problem(error); }
      finally {
        file.disabled = false;
        locale.setText(size, () => fileSize(attachment.size));
      }
    });
    card.append(file);
    return card;
  }

  function renderDraftAttachment() {
    const draft = draftAttachments.get(selected);
    $('chat-draft-attachment').hidden = !draft;
    $('chat-send').disabled = Boolean(draft && draft.data === undefined);
    if (!draft) return;
    $('chat-draft-name').textContent = draft.name;
    locale.setText($('chat-draft-size'), () => fileSize(draft.size));
  }

  function clearComposer() {
    message('chat-attachment-error');
    $('chat-emoji-picker').hidePopover();
    renderDraftAttachment();
  }

  async function prepareAttachment(file) {
    if (!file || !thread) return;
    if (file.size > 10 * 1024 * 1024) {
      message('chat-attachment-error', l('O arquivo deve ter até 10 MB.'));
      return;
    }
    const id = selected;
    const draft = { name: file.name, size: file.size, mime: file.type, file };
    draftAttachments.set(id, draft);
    clearComposer();
    try {
      const data = await attachmentData(file);
      if (draftAttachments.get(id) !== draft) return;
      draft.data = data;
      if (id === selected) renderDraftAttachment();
    } catch {
      if (draftAttachments.get(id) !== draft) return;
      draftAttachments.delete(id);
      if (id !== selected) return;
      renderDraftAttachment();
      message('chat-attachment-error', l('Não foi possível ler o arquivo.'));
    }
  }

  function renderOutbox() {
    if (!thread) return;
    const container = $('chat-outbox');
    for (const [id, row] of outboxRows) {
      const entry = outbox.get(id);
      if (entry?.id === selected && !entry.confirmed) continue;
      row.element.remove();
      outboxRows.delete(id);
    }
    for (const entry of outbox.values()) {
      if (entry.id !== selected || entry.confirmed) continue;
      const row = outboxRows.get(entry.clientId);
      if (row && row.error === entry.error) continue;
      const element = messageRow(entry, true);
      if (row) row.element.replaceWith(element);
      else container.append(element);
      outboxRows.set(entry.clientId, { element, error: entry.error });
    }
    $('chat-thread-empty').hidden = Boolean(history.length || outboxRows.size);
  }

  function appendMessages(entries) {
    const messages = $('chat-messages');
    const tail = document.createDocumentFragment();
    for (const entry of entries) {
      if (entry.authorId === user.id) {
        outbox.delete(entry.clientId);
        if (imageViewer && !imageViewer.seq && entry.attachment &&
            imageViewer.preview.clientId === entry.clientId && imageViewer.preview.id === selected) {
          imageViewer.seq = entry.seq;
          updateImageTools(imageViewer);
        }
      }
      const index = entry.seq > (history.at(-1)?.seq ?? 0) ? -1 : history.findIndex(({ seq }) => seq >= entry.seq);
      if (index >= 0 && history[index].seq === entry.seq) {
        messages.append(tail);
        replaceMessage(index, entry);
        continue;
      }
      const row = messageRow(entry);
      if (index < 0) {
        history.push(entry);
        tail.append(row);
      } else {
        messages.append(tail);
        history.splice(index, 0, entry);
        messages.insertBefore(row, messages.children[index]);
      }
    }
    messages.append(tail);
    renderOutbox();
  }

  function newerMessage(current, next) {
    if ((next.changeVersion ?? 0) <= (current.changeVersion ?? 0)) return current;
    return { ...next, authorName: next.authorName ?? current.authorName };
  }

  function replaceMessage(index, entry) {
    const previous = history[index];
    const updated = newerMessage(previous, entry);
    if (updated === previous) return;
    const row = $('chat-messages').children[index];
    const attachment = row.querySelector('.chat-attachment');
    if (attachment && updated.deleted) {
      previewObserver.unobserve(attachment);
      if (imageViewer?.seq === updated.seq) closeImageViewer();
    }
    history[index] = updated;
    row.replaceWith(messageRow(updated, false, attachment));
  }

  function applyMessageChanges(entries) {
    for (const entry of entries) {
      if (olderChanges) {
        const previous = olderChanges.get(entry.seq);
        olderChanges.set(entry.seq, previous ? newerMessage(previous, entry) : entry);
      }
      const index = history.findIndex(({ seq }) => seq === entry.seq);
      if (index >= 0) replaceMessage(index, entry);
    }
  }

  function closeMessageActions() {
    messageAction = messageEditor = undefined;
    $('chat-message-actions').hidePopover();
    if ($('chat-message-dialog').open) $('chat-message-dialog').close();
  }

  function showMessageEditor(deleting) {
    const target = messageAction;
    if (!target || target.session !== session || target.id !== selected) return;
    const entry = history.find(({ seq }) => seq === target.seq);
    if (!entry || entry.authorId !== user.id || entry.kind !== 'text' || entry.deleted) return;
    $('chat-message-actions').hidePopover();
    messageEditor = { ...target, entry, deleting };
    const edit = $('chat-message-text');
    edit.value = entry.text;
    edit.disabled = deleting;
    edit.required = !entry.attachment;
    $('chat-message-edit').hidden = deleting;
    $('chat-message-delete-note').hidden = !deleting;
    locale.setText($('chat-message-title'), deleting ? l('Excluir mensagem') : l('Editar mensagem'));
    const confirm = $('chat-message-confirm');
    confirm.classList.toggle('primary', !deleting);
    confirm.classList.toggle('chat-message-destructive', deleting);
    locale.setText(confirm, deleting ? l('Excluir mensagem') : l('Salvar alterações'));
    confirm.disabled = false;
    $('chat-message-cancel').disabled = false;
    message('chat-message-error');
    $('chat-message-dialog').showModal();
    (deleting ? $('chat-message-cancel') : edit).focus();
  }

  async function saveMessageChange(event) {
    event.preventDefault();
    const editor = messageEditor;
    const confirm = $('chat-message-confirm');
    if (!editor || editor.session !== session || confirm.disabled) return;
    const { deleting, id, seq, entry } = editor;
    const text = $('chat-message-text').value.trim();
    if (!deleting && !text && !entry.attachment) {
      message('chat-message-error', l('Escreva uma mensagem de até 4.000 caracteres.'));
      return;
    }
    message('chat-message-error');
    confirm.disabled = true;
    $('chat-message-cancel').disabled = true;
    try {
      const { message: updated } = await account(deleting ? 'deleteMessage' : 'editMessage', {
        id, seq, version: entry.changeVersion ?? 0, text: deleting ? undefined : text,
      });
      if (editor.session !== session) return;
      if (id === selected && thread) applyMessageChanges([updated]);
      else {
        const cached = threadCache.get(id);
        const index = cached?.history.findIndex((row) => row.seq === seq) ?? -1;
        if (index >= 0) {
          cached.history[index] = newerMessage(cached.history[index], updated);
          cached.rows = undefined;
        }
      }
      if (messageEditor === editor) {
        closeMessageActions();
        if (selected === id && page === 'chats') {
          ($('chat-messages').querySelector('[data-seq="' + seq + '"] .chat-message-menu') || $('chat-scroll')).focus({ preventScroll: true });
        }
      }
    } catch (error) {
      if (editor.session !== session) return;
      if (error.code === 'SESSION_EXPIRED') problem(error);
      else if (messageEditor === editor) message('chat-message-error', locale.error(error));
      else problem(error);
    } finally {
      if (messageEditor === editor) {
        confirm.disabled = false;
        $('chat-message-cancel').disabled = false;
      }
    }
  }

  function rememberAuthors(result) {
    for (const author of result.authors || []) formerAuthors.set(author.id, author);
  }

  function bottom() { $('chat-scroll').scrollTop = $('chat-scroll').scrollHeight; }

  function rememberScroll() {
    const scroll = $('chat-scroll');
    if (!thread || !scroll.clientHeight) return;
    scrollPosition = scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 6 ? null : scroll.scrollTop;
  }

  function restoreScroll() {
    const scroll = $('chat-scroll');
    if (!scroll.clientHeight || scrollPosition === undefined) return;
    if (scrollPosition === null) bottom();
    else scroll.scrollTop = scrollPosition;
    scrollPosition = undefined;
  }

  function cacheThread(id, cached) {
    threadCache.delete(id);
    threadCache.set(id, cached);
    if (threadCache.size > 8) threadCache.delete(threadCache.keys().next().value);
    let available = maxCachedRows;
    for (const entry of [...threadCache.values()].reverse()) {
      const size = entry.rows?.childElementCount ?? 0;
      if (size > available) entry.rows = undefined;
      else available -= size;
    }
  }

  function rememberThread() {
    if (!thread) return;
    rememberScroll();
    const cached = {
      thread, history, historyThrough, changesThrough, revision: historyRevision, formerAuthors, more, scrollPosition, language: locale.current,
    };
    if (historyRowsValid && history.length <= maxCachedRows) {
      cached.rows = document.createDocumentFragment();
      cached.rows.append(...$('chat-messages').children);
    }
    cacheThread(selected, cached);
  }

  function markRead() {
    const current = selected;
    const seq = historyThrough;
    if (page !== 'chats' || document.hidden || !document.hasFocus() || !thread ||
        !$('chat-text').getClientRects().length || !seq || seq <= readThrough) return;
    if (list.find((entry) => entry.id === current)?.unread === 0) return;
    const selection = selecting;
    readThrough = seq;
    void account('readConversation', { id: current, seq }).catch(() => {
      if (selecting === selection && readThrough === seq) readThrough = 0;
    });
  }

  function rememberDraft() {
    if (selected) drafts.set(selected, $('chat-input').value);
  }

  function renderVoiceDock(state = callVoice.state()) {
    const dock = $('voice-dock');
    dock.hidden = !state || !user;
    if (dock.hidden) return;
    const entry = list.find(({ id }) => id === state.conversationId);
    const name = entry?.name || state.conversationName || l('Conversa');
    const destination = $('voice-destination');
    locale.setText(destination, name);
    locale.attr(destination, 'title', name);
    $('return-voice').hidden = page === 'chats' && selected === state.conversationId;
  }

  function voiceChanged() {
    const state = callVoice.state();
    const viewing = Boolean(state && page === 'chats' && state.conversationId === selected);
    const receivingScreen = Boolean(viewing && state.sharing);
    const openedScreen = receivingScreen && !sharing;
    const closedScreen = !receivingScreen && sharing;
    const openedControls = viewing && !viewingVoice;
    const panes = $('voice-panes');
    if (openedScreen) panes.dataset.view = 'screen';
    if (!receivingScreen) {
      panes.dataset.view = 'chat';
      panes.dataset.focus = 'false';
      $('focus-transmission').setAttribute('aria-pressed', 'false');
      locale.setText($('focus-transmission'), l('Ampliar'));
    }
    sharing = receivingScreen;
    viewingVoice = viewing;
    panes.dataset.sharing = String(receivingScreen);
    $('in-call').dataset.sharing = String(receivingScreen);
    if (!viewing) $('participant-audio').hidePopover();
    $('in-call').hidden = !viewing;
    $('voice-controls').hidden = !viewing;
    $('leave-room').hidden = !viewing;
    $('voice-switch').hidden = !receivingScreen;
    locale.setText($('voice-switch'), panes.dataset.view === 'screen' ? l('Ver chat') : l('Ver transmissão'));
    renderVoiceDock(state);
    const transitioning = document.documentElement.matches(':active-view-transition-type(call-view)');
    if (!transitioning) {
      if (openedControls) animateView($('voice-controls'), 4);
      if (openedScreen) animateView($('stage'), 0);
      if (closedScreen && page === 'chats') animateView($('chat-text'), 0);
    }
    updateIncomingButtons();
    updateCallRing();
    renderHeader();
  }

  function setOpenStatus(text = '', retry) {
    retryOpen = retry;
    message('chat-idle-status', text);
    $('chat-load').hidden = !text;
    $('chat-retry-load').hidden = !retry;
  }

  function unselect() {
    rememberDraft();
    pendingOpen = undefined;
    setOpenStatus();
    selecting += 1;
    const previous = selected;
    selected = thread = undefined;
    closeMessageActions();
    closeImageViewer();
    changesThrough = olderChanges = undefined;
    history = [];
    historyThrough = 0;
    formerAuthors = new Map();
    scrollPosition = undefined;
    readThrough = 0;
    $('chat-input').value = '';
    previewObserver.disconnect();
    $('chat-messages').replaceChildren();
    $('chat-outbox').replaceChildren();
    outboxRows.clear();
    clearComposer();
    setThreadVisible(false);
    updateChatSelection(previous);
    voiceChanged();
  }

  function selectThread(id) {
    rememberDraft();
    previewObserver.disconnect();
    threadCache.delete(id);
    rememberThread();
    selecting += 1;
    const previous = selected;
    selected = id;
    updateChatSelection(previous);
    thread = undefined;
    historyRowsValid = true;
    closeMessageActions();
    closeImageViewer();
    changesThrough = olderChanges = undefined;
    $('chat-outbox').replaceChildren();
    outboxRows.clear();
    history = [];
    historyThrough = 0;
    formerAuthors = new Map();
    scrollPosition = undefined;
    readThrough = 0;
    $('chat-input').value = drafts.get(id) || '';
    clearComposer();
    $('chat-older').disabled = false;
    setOpenStatus();
    message('chats-error');
  }

  function displayThread(next, focus, motion = true, cached) {
    preserveAcceptedCall(next, list.find((entry) => entry.id === next.id)?.call);
    thread = next;
    more = cached?.more ?? next.hasMore;
    historyThrough = cached?.historyThrough ?? next.messages.at(-1)?.seq ?? 0;
    changesThrough = cached?.changesThrough ?? next.changesThrough;
    historyRevision = cached?.revision;
    formerAuthors = cached?.formerAuthors ?? new Map();
    rememberAuthors(next);
    const messages = $('chat-messages');
    $('chat-older').hidden = !more;
    if (cached?.rows && cached.language === locale.current) {
      history = cached.history;
      messages.replaceChildren(cached.rows);
      for (const card of messages.querySelectorAll('.chat-attachment')) {
        if (previews.get(card)?.image.hidden) previewObserver.observe(card);
      }
      renderOutbox();
    } else {
      messages.replaceChildren();
      appendMessages(cached?.history ?? next.messages);
    }
    const confirmed = [...outbox.values()].filter((entry) => entry.id === next.id && entry.confirmed);
    if (confirmed.length) appendMessages(confirmed.map((entry) => entry.confirmed));
    setThreadVisible(true, motion);
    voiceChanged();
    scrollPosition = cached?.scrollPosition ?? null;
    restoreScroll();
    if (focus && page === 'chats') $('chat-name').focus({ preventScroll: true });
    if (!cached) markRead();
  }

  function readInitialThread(id) {
    if (openingThreads.has(id)) return openingThreads.get(id);
    const request = account('conversation', { id }).finally(() => {
      if (openingThreads.get(id) === request) openingThreads.delete(id);
    });
    openingThreads.set(id, request);
    return request;
  }

  async function open(id, focus = false) {
    if (selected === id && thread) { setThreadVisible(true); voiceChanged(); return; }
    if (selected === id && pendingOpen?.selection === selecting) return;
    const cached = threadCache.get(id);
    selectThread(id);
    if (cached) {
      const entry = list.find((item) => item.id === id);
      const next = entry ? { ...cached.thread, call: entry.call } : cached.thread;
      displayThread(next, focus, true, cached);
      // The conversation watcher invalidates this snapshot as soon as the server changes.
      if (historyRevision && historyRevision === revision && !watchError) markRead();
      else void updateThread();
      return;
    }
    const current = selecting;
    const observedRevision = revision;
    const owner = session;
    pendingOpen = { selection: current };
    setOpenStatus(l('Carregando conversa…'));
    setThreadVisible(false, false);
    try {
      const next = await readInitialThread(id);
      if (current !== selecting) {
        if (owner === session && id !== selected && !threadCache.has(id) && list.some((entry) => entry.id === id)) {
          cacheThread(id, {
            thread: next, history: next.messages, historyThrough: next.messages.at(-1)?.seq ?? 0,
            changesThrough: next.changesThrough, revision: observedRevision, formerAuthors: new Map(), more: next.hasMore, scrollPosition: null,
          });
        }
        return;
      }
      setOpenStatus();
      displayThread(next, focus);
      historyRevision = observedRevision;
      if (observedRevision !== revision) void updateThread();
    } catch (error) {
      if (current !== selecting) return;
      if (error.code === 'SESSION_EXPIRED') problem(error);
      else if (error.status === 404 || error.status === 403) { unselect(); problem(error); }
      else setOpenStatus(locale.error(error), () => open(id, focus));
    } finally {
      if (pendingOpen?.selection === current) pendingOpen = undefined;
    }
  }

  async function updateThread() {
    if (!thread) return;
    const current = selecting;
    if (threadUpdate?.selection === current) { threadUpdate.again = true; return; }
    const id = selected;
    const update = { selection: current, again: false };
    threadUpdate = update;
    try {
      let next;
      do {
        const observedDialing = dialing;
        const observedRevision = revision;
        next = await account('conversation', { id, after: historyThrough, changesAfter: changesThrough ?? 0 });
        if (current !== selecting) return;
        if (observedRevision !== revision && thread.kind === 'direct') next.call = thread.call;
        else preserveAcceptedCall(next, thread.call);
        const scroll = $('chat-scroll');
        const nearBottom = next.messages.length && scroll.clientHeight && scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 55;
        historyRowsValid &&= next.members.length === thread.members.length && next.members.every((member, index) => {
          const previous = thread.members[index];
          return member.id === previous.id && member.name === previous.name && member.photo === previous.photo;
        });
        thread = next;
        rememberAuthors(next);
        renderHeader();
        updateOutgoing(id, next.call, observedDialing);
        changesThrough = next.changesThrough ?? changesThrough;
        if (next.messages.length) appendMessages(next.messages);
        if (next.changes?.length) applyMessageChanges(next.changes);
        historyThrough = next.messages.at(-1)?.seq ?? historyThrough;
        historyRevision = observedRevision;
        if (nearBottom) bottom();
      } while ((next.hasMore && next.messages.length) || next.changesHasMore);
      markRead();
    } catch (error) {
      if (current === selecting) {
        if (error.status === 404 || error.status === 403) unselect();
        problem(error);
      }
    } finally {
      if (threadUpdate === update) threadUpdate = undefined;
      if (current === selecting && update.again) void updateThread();
    }
  }

  async function loadOlder() {
    if (!thread || !history.length || !more) return;
    const button = $('chat-older');
    if (button.disabled) return;
    const current = selecting;
    button.disabled = true;
    const observedChanges = olderChanges = new Map();
    try {
      const result = await account('conversation', { id: selected, before: history[0].seq });
      if (current !== selecting) return;
      const scroll = $('chat-scroll');
      const messages = $('chat-messages');
      const edge = scroll.getBoundingClientRect().top;
      let anchor = messages.firstElementChild;
      while (anchor && anchor.getBoundingClientRect().bottom <= edge) anchor = anchor.nextElementSibling;
      const top = anchor?.getBoundingClientRect().top;
      rememberAuthors(result);
      const older = result.messages.map((entry) => {
        const change = observedChanges.get(entry.seq);
        return change ? newerMessage(entry, change) : entry;
      });
      history.unshift(...older);
      messages.prepend(...older.map((entry) => messageRow(entry)));
      more = result.hasMore;
      button.hidden = !more;
      if (anchor) {
        const shift = anchor.getBoundingClientRect().top - top;
        scroll.scrollTop += shift;
      }
    } catch (error) { if (current === selecting) problem(error); }
    finally {
      if (olderChanges === observedChanges) olderChanges = undefined;
      if (current === selecting) button.disabled = false;
    }
  }

  async function send(entry) {
    const current = session;
    entry.error = '';
    if (entry.id === selected) {
      renderOutbox();
      bottom();
    }
    try {
      const { id, clientId, text, attachment } = entry;
      const { message: saved } = await account('sendMessage', {
        id, clientId, text, attachment: attachment && { name: attachment.name, data: attachment.data },
      });
      if (current !== session) return false;
      if (!outbox.has(entry.clientId)) return true;
      if (saved?.clientId === entry.clientId && saved.authorId === user.id) {
        if (entry.id === selected && thread) {
          const scroll = $('chat-scroll');
          const nearBottom = scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 55;
          // A POST confirms this message only. History still needs to fetch any earlier arrivals.
          appendMessages([saved]);
          if (nearBottom) bottom();
        } else entry.confirmed = saved;
        return true;
      } else if (entry.id === selected) void updateThread();
    } catch (error) {
      if (current !== session) return false;
      if (!outbox.has(entry.clientId)) return true;
      entry.error = locale.error(error);
      if (entry.id === selected) renderOutbox();
      if (error.code === 'SESSION_EXPIRED') problem(error);
    }
    return false;
  }

  function canShowIncoming(entry, now) {
    const { call } = entry;
    if (!call || call.callerId === user.id || !(call.expiresAt > now) || dismissedCalls.has(call.id) ||
        leftGroupCalls.has(call.id)) return false;
    if (entry.kind === 'direct') return call.state === 'ringing';
    return call.state === 'active' && !call.participantIds.includes(user.id) && callVoice.state()?.conversationId !== entry.id;
  }

  function preserveAcceptedCall(entry, previous) {
    if (endedCalls.has(entry.call?.id)) {
      entry.call = null;
      return;
    }
    if (entry.call?.state !== 'ringing') return;
    const visible = thread?.id === entry.id ? thread.call : undefined;
    const accepted = [previous, visible].find((call) => call?.id === entry.call.id && call.state === 'active');
    if (accepted) entry.call = accepted;
  }

  function updateIncomingButtons() {
    $('chat-ring-accept').disabled = Boolean(answering || joining || starting || callVoice.state());
    $('chat-ring-decline').disabled = Boolean(answering);
  }

  function updateCallRing() {
    const voice = callVoice.state();
    if (dialing) callSounds.ring('ringback', dialing.callId, true);
    else if (starting?.kind === 'group' && !voice?.connected && !callVoice.leaving()) {
      callSounds.ring('ringback', starting.id, true);
    } else if (incoming && answering !== incoming.call.id && !joining && !voice) {
      callSounds.ring('incoming', incoming.call.id, incoming.kind === 'direct');
    } else callSounds.ring();
  }

  function renderIncomingCopy() {
    if (!incoming) return;
    const group = incoming.kind === 'group';
    message('chat-ring-name', incomingCaller?.name || (group ? l('Chamada em grupo') : incoming.name));
    const groupContext = l(incomingCaller ? 'Iniciou uma chamada em {name}' : 'Chamada em {name}', { name: incoming.name });
    message('chat-ring-detail', group ? groupContext : l('Está ligando para você.'));
    locale.setText($('chat-ring-accept').lastElementChild, group ? l('Participar') : l('Aceitar'));
    locale.setText($('chat-ring-decline'), group ? l('Agora não') : l('Recusar'));
  }

  function showIncomingBanner(show, animate = true) {
    const banner = $('chat-ring');
    if (show || !animate) {
      clearTimeout(incomingExit?.timer);
      incomingExit?.animation.cancel();
      incomingExit = undefined;
      banner.inert = !show;
      banner.hidden = !show;
      return;
    }
    if (banner.hidden || incomingExit) return;

    banner.inert = true;
    const exit = animateCallNoticeExit(banner, -6, true);
    if (!exit) {
      banner.hidden = true;
      return;
    }
    const closing = { animation: exit, timer: setTimeout(finish, 250) };
    incomingExit = closing;
    function finish() {
      if (incomingExit !== closing) return;
      clearTimeout(closing.timer);
      banner.hidden = true;
      incomingExit = undefined;
      exit.cancel();
    }
    void exit.finished.then(finish, finish);
  }

  function stopIncomingAlert() {
    clearTimeout(incomingAlert?.retry);
    incomingAlert = undefined;
  }

  function showIncomingAlert(entry) {
    stopIncomingAlert();
    if (!entry) {
      void window.callmont.showCallAlert(null).catch(() => {});
      return;
    }

    const { id, call: { id: callId } } = entry;
    const alert = {};
    incomingAlert = alert;
    const eligible = () => incomingAlert === alert && incoming?.call.id === callId &&
      answering !== callId && canShowIncoming(incoming, Date.now());

    function attempt() {
      if (!eligible()) return;
      void window.callmont.showCallAlert({ id, callId }).then((person) => {
        if (!person || !eligible()) return;
        incomingCaller = person;
        renderIncomingCopy();
      }, () => {
        if (eligible()) alert.retry = setTimeout(attempt, 1000);
      });
    }

    attempt();
  }

  function renderIncoming() {
    if (!user) return;
    const now = Date.now();
    const available = list.filter((entry) => canShowIncoming(entry, now));
    const next = available.find((entry) => entry.kind === 'direct') || available[0];
    const callId = next?.call.id;
    const changed = callId !== incoming?.call.id;
    incoming = next;
    showIncomingBanner(Boolean(incoming && answering !== callId));

    if (changed) {
      clearTimeout(incomingDeadline);
      incomingCaller = undefined;
      if (next) {
        const members = thread?.id === next.id ? thread.members : connections.friends;
        incomingCaller = next.peer || members.find((member) => member.id === next.call.callerId);
        incomingDeadline = setTimeout(renderIncoming, Math.max(0, next.call.expiresAt - Date.now()));
      }
      showIncomingAlert(next);
    }
    renderIncomingCopy();
    updateIncomingButtons();
    updateCallRing();
    renderHeader();
  }

  function stopDialing() {
    dialing = undefined;
    clearTimeout(dialingDeadline);
    updateCallRing();
  }

  function updateOutgoing(id, call, observedDialing) {
    if (!dialing || dialing.id !== id) return;
    if (call?.id === dialing.callId) {
      if (call.state !== 'active') return;
      stopDialing();
      void join(id, call.id);
    } else if (dialing === observedDialing) stopDialing();
  }

  async function watch(current) {
    while (current === session && user) {
      try {
        const observedDialing = dialing;
        const next = await account('conversations', { since: revision });
        if (current !== session) return;
        revision = next.version;
        $('chat-list-loading').hidden = true;
        if (next.conversations) {
          const previousCalls = new Map(list.map((entry) => [entry.id, entry.call]));
          for (const entry of next.conversations) preserveAcceptedCall(entry, previousCalls.get(entry.id));
          const knownIds = new Set(next.conversations.map((entry) => entry.id));
          for (const id of threadCache.keys()) {
            if (!knownIds.has(id)) threadCache.delete(id);
          }
          list = next.conversations;
          if (thread?.kind === 'direct') {
            const listed = list.find((entry) => entry.id === thread.id);
            if (listed && (!thread.call || previousCalls.get(thread.id)?.id === thread.call.id)) thread.call = listed.call;
          }
          const voice = callVoice.state();
          if (voice && previousCalls.get(voice.conversationId)?.id === voice.callId &&
              !list.some((entry) => entry.id === voice.conversationId && entry.call?.id === voice.callId)) {
            void callVoice.leave(l('A chamada foi encerrada.'), { transitionToChat: true });
          }
          for (const callId of dismissedCalls) {
            if (!list.some((entry) => entry.call?.id === callId)) dismissedCalls.delete(callId);
          }
          for (const callId of leftGroupCalls) {
            if (!list.some((entry) => entry.call?.id === callId)) leftGroupCalls.delete(callId);
          }
          renderList();
          renderIncoming();
          updateOutgoing(dialing?.id, list.find((entry) => entry.id === dialing?.id)?.call, observedDialing);
          if (thread) void updateThread();
        }
        if (watchError && $('chats-error').textContent === locale.resolve(watchError)) message('chats-error');
        watchError = '';
      } catch (error) {
        if (current !== session) return;
        if (error.code === 'SESSION_EXPIRED') { problem(error); return; }
        $('chat-list-loading').hidden = true;
        watchError = error.status === 404 ? l('Atualize o serviço de contas para usar conversas.') : locale.error(error);
        message('chats-error', watchError);
        await new Promise((resolve) => setTimeout(resolve, error.status === 404 ? 12000 : 2400));
      }
    }
  }

  function transitionCallView(type, update, sameThread = false) {
    const scroll = $('chat-scroll');
    const scrollTop = scroll.scrollTop;
    const wasVisible = sameThread && scroll.clientHeight > 0;
    const pinned = wasVisible && scroll.scrollHeight - scrollTop - scroll.clientHeight < 6;
    const inline = wasVisible && $('voice-panes').dataset.sharing !== 'true';
    const apply = () => {
      update();
      if (wasVisible && scroll.clientHeight > 0) scroll.scrollTop = pinned ? scroll.scrollHeight : scrollTop;
    };
    if (!windowVisible || reducedViewMotion.matches || document.hidden || !document.startViewTransition) {
      apply();
      return;
    }

    const types = ['call-view', type, inline ? 'call-inline' : 'call-switch'];
    if (inline && pinned) types.push('call-history-bottom');
    const view = Promise.withResolvers();
    let applied = false;
    function applyOnce() {
      if (applied) return;
      applied = true;
      try { apply(); view.resolve(); }
      catch (error) { view.reject(error); }
    }

    let transition;
    try { transition = document.startViewTransition({ types, update: applyOnce }); }
    catch { applyOnce(); return view.promise; }
    const fallback = setTimeout(() => {
      if (applied) return;
      transition.skipTransition();
      applyOnce();
    }, 250);
    void transition.ready.catch(() => {});
    void transition.updateCallbackDone.catch(applyOnce);
    void transition.finished.catch(() => {});
    const onMotionChange = ({ matches }) => { if (matches) transition.skipTransition(); };
    reducedViewMotion.addEventListener('change', onMotionChange);
    return view.promise.finally(() => {
      clearTimeout(fallback);
      reducedViewMotion.removeEventListener('change', onMotionChange);
    });
  }

  async function join(id, callId) {
    if (joining) return false;
    if (callVoice.state()) { problem(new Error('Saia da chamada atual primeiro.')); return false; }
    const current = session;
    joining = id;
    retryCallId = undefined;
    message('chats-error');
    updateIncomingButtons();
    updateCallRing();
    renderHeader();
    try {
      if (!await waitForDeparture(current)) return false;
      const conversation = selected === id && thread ? thread : await account('conversation', { id });
      if (current !== session) return false;
      await callVoice.join(conversation, callId, (showConnecting) => transitionCallView('call-entry', () => {
        if (current !== session) return;
        setPage('chats', false);
        if (selected !== id || !thread) {
          const cached = threadCache.get(id);
          selectThread(id);
          displayThread(conversation, true, false, cached);
        }
        showConnecting();
      }, selected === id && Boolean(thread) && page === 'chats'));
      if (current !== session) return false;
      const voice = callVoice.state();
      const connected = voice?.connected === true && voice.callId === callId;
      if (connected && conversation.kind === 'group') dismissedCalls.add(callId);
      return connected;
    } catch (error) {
      if (current === session) {
        if (error.code === 'CALL_ENDED') chats.confirmCallLeft({ conversationId: id, callId }, { call: null });
        else retryCallId = callId;
        problem(error);
      }
      return false;
    } finally {
      if (current === session) {
        joining = undefined;
        renderIncoming();
      }
    }
  }

  async function waitForDeparture(current) {
    const pending = callVoice.departure();
    if (!pending) return current === session;
    toast(l('Aguarde a saída da chamada anterior.'));
    const released = await pending;
    if (released && current === session && $('toast').textContent === locale.translate('Aguarde a saída da chamada anterior.')) {
      voiceMessage('toast', '');
    }
    return released && current === session;
  }

  async function respondToCall(entry, action) {
    if (!entry?.call) return;
    const current = session;
    const { id, call } = entry;
    const response = await account('conversationCall', { id, action, callId: call.id });
    if (current !== session) return;
    if (action === 'accept') {
      const nextCall = response.call?.id === call.id && response.call.state === 'active' ? response.call : null;
      const listed = list.find((item) => item.id === id && item.call?.id === call.id);
      if (listed) listed.call = nextCall;
      if (thread?.id === id && thread.call?.id === call.id) thread.call = nextCall;
      renderList();
      renderIncoming();
      if (!nextCall) throw Object.assign(new Error('Esta chamada já terminou.'), { code: 'CALL_ENDED' });
      return join(id, call.id);
    }
    if (action === 'cancel' && dialing?.callId === call.id) stopDialing();
    return true;
  }

  async function answerIncoming(entry, action) {
    if (!entry?.call || answering) return;
    if (action === 'accept' && (joining || starting || callVoice.state())) {
      problem(new Error('Saia da chamada atual primeiro.'));
      return;
    }

    const current = session;
    const { id, kind, call } = entry;
    answering = call.id;
    if (action === 'accept') accepting = id;
    updateIncomingButtons();
    updateCallRing();
    renderHeader();
    let retryAlert = false;
    try {
      if (action === 'accept' && !await waitForDeparture(current)) return;
      if (incoming?.call.id === call.id) {
        showIncomingBanner(false);
        stopIncomingAlert();
        void window.callmont.dismissCallAlert(call.id).catch(() => {});
      }
      if (kind === 'group' && action === 'accept') await join(id, call.id);
      else {
        const completed = kind === 'group' || await respondToCall(entry, action);
        if (current === session && completed) dismissedCalls.add(call.id);
      }
    } catch (error) {
      if (current === session) {
        if (error.code === 'CALL_ENDED') chats.confirmCallLeft({ conversationId: id, callId: call.id }, { call: null });
        else retryAlert = true;
        problem(error);
      }
    } finally {
      if (current === session && answering === call.id) {
        answering = accepting = undefined;
        renderIncoming();
        if (retryAlert && incoming?.call.id === call.id) showIncomingAlert(incoming);
      }
    }
  }

  async function primaryCall() {
    if (!thread || answering || joining || starting || callVoice.state()) return;
    const current = session;
    const { id, kind, call } = thread;
    if (callVoice.departure()) {
      if (incoming?.id === id) return answerIncoming(incoming, 'accept');
      starting = { id, kind, awaitingDeparture: true };
      renderHeader();
      updateIncomingButtons();
      let released;
      try { released = await waitForDeparture(current); }
      finally {
        if (current === session) {
          starting = undefined;
          renderIncoming();
        }
      }
      if (released && selected === id) return primaryCall();
      return;
    }
    if (!call) {
      starting = { id, kind };
      updateCallRing();
    }
    message('chats-error');
    try {
      if (!call && kind === 'direct') {
        await transitionCallView('call-preview', renderHeader, true);
      } else renderHeader();
      if (current !== session) return;
      if (call && (call.state === 'ringing' || incoming?.call.id === call.id)) await answerIncoming(thread, 'accept');
      else if (call?.state === 'active') await join(id, call.id);
      else {
        const { call: created } = await account('conversationCall', { id, action: 'start' });
        if (current !== session) return;
        if (thread?.id === id) thread.call = created;
        if (kind === 'group') await join(id, created.id);
        else {
          dialing = { id, callId: created.id };
          clearTimeout(dialingDeadline);
          dialingDeadline = setTimeout(stopDialing, Math.max(0, created.expiresAt - Date.now()));
          updateOutgoing(id, list.find((entry) => entry.id === id)?.call);
          updateCallRing();
        }
      }
      if (current === session) await updateThread();
    } catch (error) { if (current === session) problem(error); }
    finally {
      if (current === session) {
        starting = undefined;
        updateCallRing();
        renderHeader();
      }
    }
  }

  function renderGroupImage(editor) {
    const { group, photo, loading, saving } = editor;
    const image = photo === undefined ? group?.photo : photo;
    avatar($('group-image-preview'), '', image, 'friends');
    locale.setText($('choose-group-image'), image ? l('Alterar imagem do grupo') : l('Adicionar imagem'));
    $('remove-group-image').hidden = !image;
    for (const id of ['choose-group-image', 'remove-group-image', 'group-save']) $(id).disabled = Boolean(loading || saving);
  }

  function groupMemberRow(person, group, canEditMembers) {
    const li = document.createElement('li');
    const selectable = canEditMembers && person.id !== user.id;
    const label = document.createElement(selectable ? 'label' : 'div');
    label.className = 'group-member-main';
    const identity = document.createElement('span');
    identity.className = 'identity';
    const name = document.createElement('strong');
    name.textContent = person.name;
    const info = document.createElement('span');
    const role = person.id === group?.ownerId ? '@{handle} · Admin principal'
      : person.role === 'admin' && !selectable ? '@{handle} · Admin' : '';
    locale.setText(info, role ? l(role, { handle: person.handle }) : '@' + person.handle);
    identity.append(name, info);

    let membership;
    if (selectable) {
      membership = document.createElement('input');
      membership.type = 'checkbox';
      membership.name = 'member';
      membership.value = person.id;
      membership.checked = Boolean(group?.members.some((member) => member.id === person.id));
      label.append(membership);
    }
    label.append(identity);
    if (person.id === group?.creatorId) label.append(creatorCrown());
    li.append(label);

    if (group && membership) {
      const adminLabel = document.createElement('label');
      adminLabel.className = 'group-role';
      const admin = document.createElement('input');
      admin.type = 'checkbox';
      admin.name = 'admin';
      admin.value = person.id;
      admin.checked = person.role === 'admin';
      admin.disabled = !membership.checked;
      locale.attr(admin, 'aria-label', l('Admin do grupo para @{handle}', { handle: person.handle }));
      membership.addEventListener('change', () => { admin.disabled = !membership.checked; });
      adminLabel.append(admin);
      locale.appendText(adminLabel, l('Admin'));
      li.append(adminLabel);
    }
    return li;
  }

  function showGroup(editing) {
    const group = editing ? thread : undefined;
    const canEditMembers = !group || group.ownerId === user.id;
    const canEditPhoto = canEditMembers || group.members.some((member) => member.id === user.id && member.role === 'admin');
    const editor = { group, canEditMembers, canEditPhoto };
    groupEditor = editor;
    const candidates = new Map((group?.members || []).map((person) => [person.id, person]));
    if (canEditMembers) {
      for (const friend of connections.friends) {
        if (!candidates.has(friend.id)) candidates.set(friend.id, friend);
      }
    }
    locale.setText($('group-dialog-title'), group ? l('Membros do grupo') : l('Novo grupo'));
    $('group-name').value = group?.name || '';
    $('group-name').disabled = !canEditMembers;
    $('group-name-field').hidden = !canEditMembers;
    $('group-image-field').hidden = !canEditPhoto;
    $('group-save').hidden = !canEditPhoto;
    locale.setText($('group-save'), group ? (canEditMembers ? l('Salvar grupo') : l('Salvar imagem')) : l('Criar grupo'));
    $('group-leave').hidden = !group;
    renderGroupImage(editor);
    $('group-members').replaceChildren(...[...candidates.values()].map((person) => groupMemberRow(person, group, canEditMembers)));
    if (!candidates.size) {
      const empty = document.createElement('li');
      locale.setText(empty, l('Adicione amigos para incluí-los no grupo.'));
      $('group-members').append(empty);
    }
    message('group-error');
    $('group-dialog').showModal();
  }

  $('choose-group-image').addEventListener('click', () => $('group-image-file').click());
  $('remove-group-image').addEventListener('click', () => {
    groupEditor.photo = null;
    renderGroupImage(groupEditor);
  });
  $('group-image-file').addEventListener('change', async (event) => {
    const input = event.currentTarget;
    const file = input.files[0];
    input.value = '';
    const editor = groupEditor;
    if (!file || !editor?.canEditPhoto || editor.loading || editor.saving) return;
    editor.loading = true;
    renderGroupImage(editor);
    message('group-error');
    try { editor.photo = await resizePhoto(file); }
    catch (error) {
      if (editor === groupEditor && $('group-dialog').open) message('group-error', locale.error(error));
    } finally {
      editor.loading = false;
      if (editor === groupEditor && $('group-dialog').open) renderGroupImage(editor);
    }
  });

  $('group-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const editor = groupEditor;
    if (!editor?.canEditPhoto || editor.loading || editor.saving) return;
    const id = editor.group?.id;
    const data = { id, photo: editor.photo };
    if (editor.canEditMembers) {
      const values = new FormData(event.currentTarget);
      data.name = $('group-name').value;
      data.memberIds = values.getAll('member');
      if (id) data.adminIds = values.getAll('admin');
    }
    editor.saving = true;
    renderGroupImage(editor);
    try {
      const result = await account(id ? 'updateGroup' : 'createGroup', data);
      if (editor !== groupEditor || !$('group-dialog').open) return;
      $('group-dialog').close();
      if (id) await updateThread();
      else await open(result.id, true);
    } catch (error) {
      if (error.code === 'SESSION_EXPIRED') problem(error);
      else if (editor === groupEditor && $('group-dialog').open) message('group-error', locale.error(error));
    } finally {
      editor.saving = false;
      if (editor === groupEditor && $('group-dialog').open) renderGroupImage(editor);
    }
  });
  $('group-leave').addEventListener('click', async () => {
    const id = groupEditor?.group?.id;
    if (!id || groupEditor.saving) return;
    $('group-leave').disabled = true;
    try { await account('leaveGroup', { id }); $('group-dialog').close(); if (selected === id) unselect(); }
    catch (error) { if (error.code === 'SESSION_EXPIRED') problem(error); else message('group-error', locale.error(error)); }
    finally { $('group-leave').disabled = false; }
  });
  $('group-close').addEventListener('click', () => $('group-dialog').close());
  $('new-group').addEventListener('click', () => showGroup(false));
  $('chat-group').addEventListener('click', () => { if (thread?.kind === 'group') showGroup(true); });
  $('chat-message-edit-action').addEventListener('click', () => showMessageEditor(false));
  $('chat-message-delete-action').addEventListener('click', () => showMessageEditor(true));
  $('chat-message-form').addEventListener('submit', saveMessageChange);
  $('chat-message-cancel').addEventListener('click', closeMessageActions);
  $('chat-image-close').addEventListener('click', closeImageViewer);
  $('chat-image-viewer').addEventListener('cancel', (event) => {
    event.preventDefault();
    closeImageViewer();
  });
  $('chat-image-retry').addEventListener('click', () => void loadViewerImage(imageViewer));
  $('chat-image-zoom-in').addEventListener('click', () => zoomChatImage(2));
  $('chat-image-zoom-out').addEventListener('click', () => zoomChatImage(0.5));
  $('chat-image-download').addEventListener('click', () => void downloadViewerImage());
  $('chat-image-forward').addEventListener('click', chooseImageDestination);
  $('chat-image-chat').addEventListener('change', ({ currentTarget }) => {
    $('chat-image-send').disabled = !currentTarget.value;
  });
  $('chat-image-destination').addEventListener('submit', forwardViewerImage);
  $('chat-message-dialog').addEventListener('cancel', (event) => {
    if ($('chat-message-confirm').disabled) event.preventDefault();
  });
  $('chat-message-dialog').addEventListener('close', () => {
    if (!$('chat-message-dialog').open) messageEditor = undefined;
  });
  $('chat-older').addEventListener('click', loadOlder);
  $('chat-retry-load').addEventListener('click', () => void retryOpen?.());
  $('return-voice').addEventListener('click', () => {
    const state = callVoice.state();
    if (!state) return;
    setPage('chats');
    if (selected === state.conversationId && thread) $('chat-name').focus({ preventScroll: true });
    else void open(state.conversationId, true);
  });
  $('voice-switch').addEventListener('click', () => {
    const pane = $('voice-panes');
    pane.dataset.view = pane.dataset.view === 'screen' ? 'chat' : 'screen';
    voiceChanged();
    animateView($(pane.dataset.view === 'screen' ? 'stage' : 'chat-text'), 0);
    markRead();
  });
  $('focus-transmission').addEventListener('click', (event) => {
    const panes = $('voice-panes');
    const expanded = panes.dataset.focus !== 'true';
    panes.dataset.focus = String(expanded);
    event.currentTarget.setAttribute('aria-pressed', String(expanded));
    locale.setText(event.currentTarget, expanded ? l('Ver chat') : l('Ampliar'));
    animateView($(expanded ? 'stage' : 'chat-text'), 0);
  });
  $('chat-back').addEventListener('click', () => {
    previewObserver.disconnect();
    rememberThread();
    unselect();
    $('chat-list').querySelector('button')?.focus();
  });
  $('chat-call').addEventListener('click', primaryCall);
  $('chat-call-cancel').addEventListener('click', () => void respondToCall(thread, 'cancel').catch(problem));
  $('chat-ring-accept').addEventListener('click', () => void answerIncoming(incoming, 'accept'));
  $('chat-ring-decline').addEventListener('click', () => void answerIncoming(incoming, 'decline'));
  window.callmont.onCallAlertAnswer(({ id, callId, action }) => {
    if (incoming?.id === id && incoming.call.id === callId) void answerIncoming(incoming, action);
  });
  $('chat-attach').addEventListener('click', () => {
    filePicker = { session, conversation: selected };
    $('chat-file').click();
  });
  $('chat-file').addEventListener('cancel', () => { filePicker = undefined; });
  $('chat-file').addEventListener('change', ({ currentTarget: input }) => {
    const [file] = input.files;
    input.value = '';
    const owner = filePicker;
    filePicker = undefined;
    if (!owner || (owner.session === session && owner.conversation === selected)) prepareAttachment(file);
  });
  $('chat-remove-attachment').addEventListener('click', () => {
    draftAttachments.delete(selected);
    clearComposer();
    $('chat-input').focus();
  });
  $('chat-emoji-picker').addEventListener('beforetoggle', function buildPicker(event) {
    if (event.newState !== 'open') return;
    const picker = event.currentTarget;
    picker.removeEventListener('beforetoggle', buildPicker);
    for (const emoji of [
      '😀', '😊', '😂', '🤣', '😍', '🥰', '😎', '🤔',
      '😅', '😮', '😭', '😢', '😡', '😴', '🙃', '😉',
      '👍', '👎', '👏', '🙌', '🙏', '🤝', '💪', '✌️',
      '❤️', '💙', '🔥', '✨', '🎉', '💯', '✅', '👀',
    ]) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'button quiet';
      button.textContent = emoji;
      button.addEventListener('click', () => {
        const input = $('chat-input');
        const start = input.selectionStart;
        const end = input.selectionEnd;
        if (input.value.length - (end - start) + emoji.length > input.maxLength) return;
        input.setRangeText(emoji, start, end, 'end');
        $('chat-emoji-picker').hidePopover();
        input.focus();
      });
      picker.append(button);
    }
  });
  $('chat-compose').addEventListener('submit', (event) => {
    event.preventDefault();
    const input = $('chat-input');
    const text = input.value.trim();
    const attachment = draftAttachments.get(selected);
    if (!thread || (!text && !attachment) || (attachment && attachment.data === undefined)) return;
    const entry = { id: selected, text, attachment, clientId: crypto.randomUUID() };
    outbox.set(entry.clientId, entry);
    input.value = '';
    draftAttachments.delete(selected);
    clearComposer();
    input.focus();
    void send(entry);
  });
  $('chat-input').addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); $('chat-compose').requestSubmit(); }
  });
  window.addEventListener('focus', markRead);
  document.addEventListener('visibilitychange', markRead);
  window.callmont.onWindowVisibility((visible) => {
    windowVisible = visible;
    if (visible) return;
    for (const cached of threadCache.values()) cached.rows = undefined;
  });

  return {
    reset,
    transitionCallView,
    voiceChanged,
    markGroupCallLeft: (id) => leftGroupCalls.add(id),
    confirmCallLeft({ conversationId, callId, kind }, result) {
      if (!user) return;
      const ended = result?.call === null || (kind === 'direct' && result?.call?.id !== callId);
      if (ended && retryCallId === callId) retryCallId = undefined;
      if (ended) endedCalls.add(callId);
      const update = (entry) => {
        if (entry?.id !== conversationId || entry.call?.id !== callId) return;
        if (ended) entry.call = null;
        else if (result?.call?.id === callId) entry.call = result.call;
        else entry.call = { ...entry.call, participantIds: entry.call.participantIds.filter((id) => id !== user.id) };
      };
      update(thread);
      update(threadCache.get(conversationId)?.thread);
      update(list.find(({ id }) => id === conversationId));
      renderList();
      renderIncoming();
    },
    start(profile, id) {
      reset();
      user = profile;
      $('chat-list-loading').hidden = false;
      void watch(session);
      if (id) void open(id);
    },
    rememberScroll,
    view() { restoreScroll(); markRead(); },
    async openFriend(friendId) {
      if (pendingOpen?.friendId === friendId) { setPage('chats'); return; }
      setPage('chats');
      const existing = list.find((entry) => entry.kind === 'direct' && entry.peer?.id === friendId);
      if (existing) return open(existing.id, true);
      unselect();
      const current = selecting;
      pendingOpen = { selection: current, friendId };
      setOpenStatus(l('Carregando conversa…'));
      message('chats-error');
      try {
        const { id } = await account('openDirectConversation', { friendId });
        if (current === selecting) await open(id, true);
      } catch (error) {
        if (current !== selecting) return;
        if (error.code === 'SESSION_EXPIRED') problem(error);
        else setOpenStatus(locale.error(error), () => chats.openFriend(friendId));
      } finally {
        if (pendingOpen?.selection === current) pendingOpen = undefined;
      }
    },
  };
})();
