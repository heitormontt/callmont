'use strict';

const chats = (() => {
  let user;
  let session = 0;
  let revision;
  let list = [];
  let selected;
  let thread;
  let history = [];
  let more = false;
  let selecting = 0;
  let readThrough = 0;
  let updating = false;
  let updateAgain = false;
  let dialing;
  let starting;
  let joining = false;
  let incoming;
  let incomingCaller;
  let incomingDeadline;
  let incomingExit;
  let answering;
  let groupEditor;
  let watchError = '';
  let sharing = false;
  let viewingVoice = false;
  const dismissedCalls = new Set();
  const drafts = new Map();
  const outbox = new Map();
  const timestamp = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

  function problem(error) {
    if (error.code === 'SESSION_EXPIRED') handleError(error, 'chats-error');
    else message(page === 'chats' ? 'chats-error' : 'social-error', error.message);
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
    clearTimeout(incomingDeadline);
    dismissedCalls.clear();
    history = [];
    list = [];
    joining = false;
    watchError = '';
    outbox.clear();
    drafts.clear();
    $('chat-input').value = '';
    showIncomingBanner(false, false);
    void window.callmont.showCallAlert(null).catch(() => {});
    $('chats-badge').hidden = true;
    message('chats-error');
    if ($('group-dialog').open) $('group-dialog').close();
    setThreadVisible(false, false);
    voiceChanged();
    renderList();
  }

  function renderList() {
    const activeId = document.activeElement?.dataset.chat;
    $('chat-list').replaceChildren(...list.map((entry) => {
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
        let label = 'Chamada em andamento';
        if (entry.call.state === 'ringing') label = entry.call.callerId === user.id ? 'Ligando…' : 'Chamada recebida';
        preview.append(icon('phone'), label);
      } else {
        preview.textContent = entry.lastText || (entry.kind === 'group' ? 'Grupo' : '@' + entry.peer.handle);
      }
      identity.append(title, preview);
      button.append(mark, identity);
      if (entry.unread) {
        const badge = document.createElement('span');
        badge.className = 'badge';
        badge.textContent = entry.unread > 99 ? '99+' : String(entry.unread);
        badge.setAttribute('aria-label', entry.unread + ' mensagens não lidas');
        button.append(badge);
      }
      button.addEventListener('click', () => void open(entry.id, true));
      item.append(button);
      return item;
    }));
    if (activeId) [...$('chat-list').querySelectorAll('button')].find((button) => button.dataset.chat === activeId)?.focus();
    $('chat-list-empty').hidden = list.length > 0;
    const unread = list.reduce((total, entry) => total + entry.unread, 0);
    $('chats-badge').textContent = unread > 99 ? '99+' : String(unread);
    $('chats-badge').hidden = !unread;
  }

  function updateChatSelection() {
    for (const button of $('chat-list').querySelectorAll('button[data-chat]')) {
      if (button.dataset.chat === selected) button.setAttribute('aria-current', 'true');
      else button.removeAttribute('aria-current');
    }
  }

  function renderHeader() {
    if (!thread || !user) return;
    const group = thread.kind === 'group';
    const peer = thread.members.find((member) => member.id !== user.id);
    $('chat-name').textContent = group ? thread.name : peer?.name || 'Conversa';
    const size = thread.members.length;
    $('chat-subtitle').textContent = group ? `${size} ${size === 1 ? 'participante' : 'participantes'}` : peer ? '@' + peer.handle : '';
    if (group) avatar($('chat-avatar'), '', thread.photo, 'friends');
    else avatar($('chat-avatar'), peer?.name, peer?.photo);
    callVoice.updateParticipants(thread);
    $('chat-group').hidden = !group;
    const call = thread.call;
    const waiting = call?.state === 'ringing';
    const caller = call?.callerId === user.id;
    const startingHere = starting === thread.id && !call;
    const incomingShown = waiting && !caller && incoming?.id === thread.id;
    const activeVoice = callVoice.state();
    const inThisCall = activeVoice?.conversationId === thread.id;
    const leavingThisCall = callVoice.leaving(thread.id);
    const outgoing = waiting && caller;
    $('chat-call').hidden = incomingShown || inThisCall || leavingThisCall || outgoing || startingHere;
    $('chat-call').disabled = joining || callVoice.leaving() || Boolean(activeVoice) || Boolean(starting);
    $('chat-call').textContent = call?.state === 'active' ? 'Entrar na chamada' : waiting ? 'Aceitar chamada' : group ? 'Iniciar chamada' : 'Ligar';
    const notice = $('chat-call-notice');
    notice.hidden = (!call && !startingHere) || incomingShown || inThisCall || leavingThisCall;
    notice.dataset.ringing = String(Boolean(waiting || startingHere));
    $('chat-call-cancel').hidden = !outgoing;

    let title = '';
    let detail = '';
    if (startingHere || waiting) {
      if (group) title = 'Iniciando chamada no grupo…';
      else if (startingHere || caller) title = peer ? `Ligando para ${peer.name}…` : 'Ligando…';
      else title = peer ? `${peer.name} está ligando` : 'Chamada recebida';
      if (outgoing) detail = 'Aguardando atendimento';
    } else if (call) {
      const organizer = thread.members.find((member) => member.id === call.callerId);
      const names = call.participantIds.map((id) => thread.members.find((member) => member.id === id)?.name).filter(Boolean);
      title = group && organizer && !caller ? organizer.name + ' iniciou a chamada' : 'Chamada em andamento';
      detail = names.length ? 'Na chamada · ' + names.join(', ') : '';
    }
    message('chat-call-state', title);
    message('chat-call-detail', detail);
  }

  function messageRow(entry, pending = false) {
    const item = document.createElement('li');
    item.className = 'chat-message';
    item.dataset.own = String(pending || entry.authorId === user.id);
    item.dataset.kind = entry.kind || 'text';
    const body = document.createElement('p');
    body.className = 'chat-body';
    body.textContent = entry.text;
    const details = document.createElement('span');
    details.className = 'chat-meta';
    if (!pending && thread.kind === 'group' && entry.kind !== 'call' && entry.authorId !== user.id) {
      const author = document.createElement('strong');
      author.textContent = entry.authorName || thread.members.find((member) => member.id === entry.authorId)?.name || 'Participante';
      details.append(author);
    }
    const time = document.createElement('span');
    time.textContent = pending ? entry.error ? 'Envio pendente' : 'Enviando…' : timestamp.format(entry.createdAt);
    details.append(time);
    item.append(body, details);
    if (pending && entry.error) {
      time.className = 'chat-send-error';
      time.title = entry.error;
      const retry = document.createElement('button');
      retry.className = 'button quiet chat-retry';
      retry.type = 'button';
      retry.textContent = 'Tentar novamente';
      retry.addEventListener('click', () => void send(entry));
      details.append(retry);
    }
    return item;
  }

  function renderOutbox() {
    if (!thread) return;
    $('chat-outbox').replaceChildren(...[...outbox.values()].filter((entry) => entry.id === selected).map((entry) => messageRow(entry, true)));
    $('chat-thread-empty').hidden = Boolean(history.length || $('chat-outbox').children.length);
  }

  function appendMessages(entries) {
    const known = new Set(history.map((entry) => entry.seq));
    const added = entries.filter((entry) => !known.has(entry.seq));
    for (const entry of added) if (entry.authorId === user.id) outbox.delete(entry.clientId);
    history.push(...added);
    $('chat-messages').append(...added.map((entry) => messageRow(entry)));
    renderOutbox();
  }

  function bottom() { $('chat-scroll').scrollTop = $('chat-scroll').scrollHeight; }

  function markRead() {
    const current = selected;
    const seq = history.at(-1)?.seq;
    if (page !== 'chats' || document.hidden || !document.hasFocus() || !thread ||
        !$('chat-text').getClientRects().length || !seq || seq <= readThrough) return;
    readThrough = seq;
    void account('readConversation', { id: current, seq }).catch(() => { if (selected === current && readThrough === seq) readThrough = 0; });
  }

  function rememberDraft() {
    if (selected) drafts.set(selected, $('chat-input').value);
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
      $('focus-transmission').textContent = 'Ampliar';
    }
    sharing = receivingScreen;
    viewingVoice = viewing;
    panes.dataset.sharing = String(receivingScreen);
    $('in-call').dataset.sharing = String(receivingScreen);
    if (!viewing) $('participant-audio').hidePopover();
    $('in-call').hidden = !viewing;
    $('voice-controls').hidden = !viewing;
    $('call-status').hidden = !viewing;
    $('leave-room').hidden = !viewing;
    $('voice-switch').hidden = !receivingScreen;
    $('voice-switch').textContent = panes.dataset.view === 'screen' ? 'Ver chat' : 'Ver transmissão';
    $('return-voice').hidden = !state || viewing;
    const transitioning = document.documentElement.matches(':active-view-transition-type(call-view)');
    if (!transitioning) {
      if (openedControls) animateView($('voice-controls'), 4);
      if (openedScreen) animateView($('stage'), 0);
      if (closedScreen && page === 'chats') animateView($('chat-text'), 0);
    }
    updateIncomingButtons();
    renderHeader();
  }

  function unselect() {
    rememberDraft();
    selecting += 1;
    selected = thread = undefined;
    history = [];
    readThrough = 0;
    $('chat-input').value = '';
    setThreadVisible(false);
    updateChatSelection();
    voiceChanged();
  }

  function selectThread(id) {
    rememberDraft();
    selecting += 1;
    selected = id;
    updateChatSelection();
    thread = undefined;
    history = [];
    readThrough = 0;
    $('chat-input').value = drafts.get(id) || '';
    message('chats-error');
  }

  function displayThread(next, focus, motion = true) {
    thread = next;
    more = next.hasMore;
    $('chat-messages').replaceChildren();
    $('chat-older').hidden = !more;
    renderHeader();
    appendMessages(next.messages);
    setThreadVisible(true, motion);
    voiceChanged();
    bottom();
    if (focus) $('chat-name').focus({ preventScroll: true });
    markRead();
  }

  async function open(id, focus = false) {
    if (selected === id && thread) { setThreadVisible(true); voiceChanged(); return; }
    selectThread(id);
    const current = selecting;
    setThreadVisible(false, false);
    try {
      const next = await account('conversation', { id });
      if (current === selecting) displayThread(next, focus);
    } catch (error) {
      if (current === selecting) { unselect(); problem(error); }
    }
  }

  async function updateThread() {
    if (!thread) return;
    if (updating) { updateAgain = true; return; }
    const current = selecting;
    const id = selected;
    updating = true;
    try {
      let next;
      do {
        next = await account('conversation', { id, after: history.at(-1)?.seq || 0 });
        if (current !== selecting) return;
        const scroll = $('chat-scroll');
        const nearBottom = scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 55;
        thread = next;
        renderHeader();
        if (dialing?.id === id && next.call?.id === dialing.callId && next.call.state === 'active') {
          dialing = undefined;
          void join(id, next.call.id);
        }
        appendMessages(next.messages);
        if (nearBottom) bottom();
      } while (next.hasMore && next.messages.length);
      markRead();
    } catch (error) {
      if (current === selecting) {
        if (error.status === 404) unselect();
        problem(error);
      }
    } finally {
      updating = false;
      if (updateAgain) { updateAgain = false; void updateThread(); }
    }
  }

  async function loadOlder() {
    if (!thread || !history.length || !more) return;
    const button = $('chat-older');
    const current = selecting;
    button.disabled = true;
    try {
      const result = await account('conversation', { id: selected, before: history[0].seq });
      if (current !== selecting) return;
      const scroll = $('chat-scroll');
      const height = scroll.scrollHeight;
      history.unshift(...result.messages);
      $('chat-messages').prepend(...result.messages.map((entry) => messageRow(entry)));
      more = result.hasMore;
      button.hidden = !more;
      scroll.scrollTop += scroll.scrollHeight - height;
    } catch (error) { if (current === selecting) problem(error); }
    finally { button.disabled = false; }
  }

  async function send(entry) {
    const current = session;
    entry.error = '';
    renderOutbox();
    if (entry.id === selected) bottom();
    try {
      await account('sendMessage', entry);
      if (current === session && entry.id === selected) await updateThread();
      if (current === session && entry.id !== selected) outbox.delete(entry.clientId);
    } catch (error) {
      if (current !== session || !outbox.has(entry.clientId)) return;
      entry.error = error.message;
      renderOutbox();
      if (error.code === 'SESSION_EXPIRED') problem(error);
    }
  }

  function canShowIncoming(entry, now) {
    const { call } = entry;
    if (!call || call.callerId === user.id || !(call.expiresAt > now) || dismissedCalls.has(call.id)) return false;
    if (entry.kind === 'direct') return call.state === 'ringing';
    return call.state === 'active' && !call.participantIds.includes(user.id) && callVoice.state()?.conversationId !== entry.id;
  }

  function updateIncomingButtons() {
    const pending = incoming && answering === incoming.call.id;
    $('chat-ring-accept').disabled = Boolean(pending || joining || callVoice.leaving() || callVoice.state());
    $('chat-ring-decline').disabled = Boolean(pending);
  }

  function renderIncomingCopy() {
    if (!incoming) return;
    const group = incoming.kind === 'group';
    message('chat-ring-name', incomingCaller?.name || (group ? 'Chamada em grupo' : incoming.name));
    const groupContext = incomingCaller ? 'Iniciou uma chamada em ' : 'Chamada em ';
    message('chat-ring-detail', group ? groupContext + incoming.name : 'Está ligando para você.');
    $('chat-ring-accept').lastElementChild.textContent = group ? 'Participar' : 'Aceitar';
    $('chat-ring-decline').textContent = group ? 'Agora não' : 'Recusar';
  }

  function showIncomingBanner(show, animate = true) {
    const banner = $('chat-ring');
    if (show || !animate) {
      incomingExit?.cancel();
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
    incomingExit = exit;
    void exit.finished.then(() => {
      if (incomingExit !== exit) return;
      banner.hidden = true;
      incomingExit = undefined;
      exit.cancel();
    }, () => {});
    return exit;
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
      const current = session;
      if (next) {
        const members = thread?.id === next.id ? thread.members : connections.friends;
        incomingCaller = next.peer || members.find((member) => member.id === next.call.callerId);
        incomingDeadline = setTimeout(renderIncoming, Math.max(0, next.call.expiresAt - Date.now()));
      }
      void window.callmont.showCallAlert(next ? { id: next.id, callId } : null).then((person) => {
        if (!person || session !== current || incoming?.call.id !== callId) return;
        incomingCaller = person;
        renderIncomingCopy();
      }).catch(() => {});
    }
    renderIncomingCopy();
    updateIncomingButtons();
    renderHeader();
  }

  function connectAnsweredCall() {
    const outgoing = list.find((entry) => entry.id === dialing?.id)?.call;
    if (outgoing?.id === dialing?.callId && outgoing?.state === 'active') {
      const { id, callId } = dialing;
      dialing = undefined;
      void join(id, callId);
    }
  }

  async function watch(current) {
    while (current === session && user) {
      try {
        const next = await account('conversations', { since: revision });
        if (current !== session) return;
        revision = next.version;
        if (next.conversations) {
          list = next.conversations;
          for (const callId of dismissedCalls) {
            if (!list.some((entry) => entry.call?.id === callId)) dismissedCalls.delete(callId);
          }
          renderList();
          renderIncoming();
          connectAnsweredCall();
          if (thread) void updateThread();
        }
        if (watchError && $('chats-error').textContent === watchError) message('chats-error');
        watchError = '';
      } catch (error) {
        if (current !== session) return;
        if (error.code === 'SESSION_EXPIRED') { problem(error); return; }
        watchError = error.status === 404 ? 'Atualize o serviço de contas para usar conversas.' : error.message;
        message('chats-error', watchError);
        await new Promise((resolve) => setTimeout(resolve, error.status === 404 ? 12000 : 2400));
      }
    }
  }

  function transitionCallView(type, update) {
    if (reducedViewMotion.matches || document.hidden || !document.startViewTransition) {
      update();
      return;
    }

    const transition = document.startViewTransition({ types: ['call-view', type], update });
    const onMotionChange = ({ matches }) => { if (matches) transition.skipTransition(); };
    reducedViewMotion.addEventListener('change', onMotionChange);
    const cleanup = () => reducedViewMotion.removeEventListener('change', onMotionChange);
    void transition.finished.then(cleanup, cleanup);
    return transition;
  }

  async function join(id, callId, noticeExit) {
    if (joining) return;
    if (callVoice.state() || callVoice.leaving()) { problem(new Error('Saia da chamada atual primeiro.')); return; }
    const current = session;
    const selection = selecting;
    joining = true;
    updateIncomingButtons();
    renderHeader();
    try {
      const [next] = await Promise.all([
        selected === id && thread ? undefined : account('conversation', { id }),
        noticeExit?.finished.catch(() => {}),
      ]);
      if (current !== session || selection !== selecting) return;
      const conversation = next || thread;
      await callVoice.join(conversation, callId, (showConnecting) => transitionCallView('call-entry', () => {
        if (current !== session || selection !== selecting) return;
        setPage('chats', false);
        if (next) {
          selectThread(id);
          displayThread(next, true, false);
        }
        showConnecting();
      }));
      if (current === session && callVoice.state()?.conversationId === id && conversation.kind === 'group') dismissedCalls.add(callId);
      voiceChanged();
    }
    catch (error) { if (current === session) problem(error); }
    finally {
      if (current === session) {
        joining = false;
        renderIncoming();
      }
    }
  }

  async function respondToCall(entry, action, noticeExit) {
    if (!entry?.call) return;
    const current = session;
    const { id, call } = entry;
    const response = await account('conversationCall', { id, action, callId: call.id });
    if (current !== session) return;
    if (action === 'accept' && response.call) await join(id, call.id, noticeExit);
    if (action === 'cancel') dialing = undefined;
  }

  async function answerIncoming(entry, action) {
    if (!entry || answering === entry.call.id) return;
    if (action === 'accept' && (joining || callVoice.leaving() || callVoice.state())) {
      problem(new Error('Saia da chamada atual primeiro.'));
      return;
    }

    const current = session;
    const { id, kind, call } = entry;
    answering = call.id;
    updateIncomingButtons();
    let noticeExit;
    if (incoming?.call.id === call.id) {
      noticeExit = showIncomingBanner(false);
      void window.callmont.dismissCallAlert(call.id).catch(() => {});
    }
    try {
      if (kind === 'group' && action === 'accept') await join(id, call.id, noticeExit);
      else {
        if (kind === 'direct') await respondToCall(entry, action, noticeExit);
        if (current === session) dismissedCalls.add(call.id);
      }
    } catch (error) { if (current === session) problem(error); }
    finally {
      if (current === session && answering === call.id) {
        answering = undefined;
        renderIncoming();
      }
    }
  }

  async function primaryCall() {
    if (!thread || joining || starting || callVoice.leaving() || callVoice.state()) return;
    const current = session;
    const { id, kind, call } = thread;
    if (!call) starting = id;
    renderHeader();
    message('chats-error');
    try {
      if (call && (call.state === 'ringing' || incoming?.call.id === call.id)) await answerIncoming(thread, 'accept');
      else if (call?.state === 'active') await join(id, call.id);
      else {
        const { call: created } = await account('conversationCall', { id, action: 'start' });
        if (current !== session) return;
        if (thread?.id === id) thread.call = created;
        if (kind === 'group') await join(id, created.id);
        else {
          dialing = { id, callId: created.id };
          connectAnsweredCall();
        }
      }
      if (current === session) await updateThread();
    } catch (error) { if (current === session) problem(error); }
    finally {
      if (current === session) {
        starting = undefined;
        renderHeader();
      }
    }
  }

  function renderGroupImage(editor) {
    const { group, photo, loading, saving } = editor;
    const image = photo === undefined ? group?.photo : photo;
    avatar($('group-image-preview'), '', image, 'friends');
    $('choose-group-image').textContent = image ? 'Alterar imagem do grupo' : 'Adicionar imagem';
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
    const role = person.id === group?.ownerId ? ' · Admin principal' : person.role === 'admin' && !selectable ? ' · Admin' : '';
    info.textContent = '@' + person.handle + role;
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
      admin.setAttribute('aria-label', 'Admin do grupo para @' + person.handle);
      membership.addEventListener('change', () => { admin.disabled = !membership.checked; });
      adminLabel.append(admin, 'Admin');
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
    $('group-dialog-title').textContent = group ? 'Membros do grupo' : 'Novo grupo';
    $('group-name').value = group?.name || '';
    $('group-name').disabled = !canEditMembers;
    $('group-name-field').hidden = !canEditMembers;
    $('group-image-field').hidden = !canEditPhoto;
    $('group-save').hidden = !canEditPhoto;
    $('group-save').textContent = group ? (canEditMembers ? 'Salvar grupo' : 'Salvar imagem') : 'Criar grupo';
    $('group-leave').hidden = !group;
    renderGroupImage(editor);
    $('group-members').replaceChildren(...[...candidates.values()].map((person) => groupMemberRow(person, group, canEditMembers)));
    if (!candidates.size) {
      const empty = document.createElement('li');
      empty.textContent = 'Adicione amigos para convidá-los ao grupo.';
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
      if (editor === groupEditor && $('group-dialog').open) message('group-error', error.message);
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
      else if (editor === groupEditor && $('group-dialog').open) message('group-error', error.message);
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
    catch (error) { if (error.code === 'SESSION_EXPIRED') problem(error); else message('group-error', error.message); }
    finally { $('group-leave').disabled = false; }
  });
  $('group-close').addEventListener('click', () => $('group-dialog').close());
  $('new-group').addEventListener('click', () => showGroup(false));
  $('chat-group').addEventListener('click', () => { if (thread?.kind === 'group') showGroup(true); });
  $('chat-older').addEventListener('click', loadOlder);
  $('return-voice').addEventListener('click', () => {
    const state = callVoice.state();
    if (!state) return;
    setPage('chats');
    void open(state.conversationId, true);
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
    event.currentTarget.textContent = expanded ? 'Ver chat' : 'Ampliar';
    animateView($(expanded ? 'stage' : 'chat-text'), 0);
  });
  $('chat-back').addEventListener('click', () => { unselect(); $('chat-list').querySelector('button')?.focus(); });
  $('chat-call').addEventListener('click', primaryCall);
  $('chat-call-cancel').addEventListener('click', () => void respondToCall(thread, 'cancel').catch(problem));
  $('chat-ring-accept').addEventListener('click', () => void answerIncoming(incoming, 'accept'));
  $('chat-ring-decline').addEventListener('click', () => void answerIncoming(incoming, 'decline'));
  window.callmont.onCallAlertAnswer(({ id, callId, action }) => {
    if (incoming?.id === id && incoming.call.id === callId) void answerIncoming(incoming, action);
  });
  $('chat-compose').addEventListener('submit', (event) => {
    event.preventDefault();
    const input = $('chat-input');
    const text = input.value.trim();
    if (!thread || !text) return;
    const entry = { id: selected, text, clientId: crypto.randomUUID() };
    outbox.set(entry.clientId, entry);
    input.value = '';
    input.focus();
    void send(entry);
  });
  $('chat-input').addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); $('chat-compose').requestSubmit(); }
  });
  window.addEventListener('focus', markRead);
  document.addEventListener('visibilitychange', markRead);

  return {
    reset,
    transitionCallView,
    voiceChanged,
    start(profile, id) {
      reset();
      user = profile;
      void watch(session);
      if (id) void open(id);
    },
    view() { markRead(); },
    async openFriend(friendId) {
      setPage('chats');
      try {
        const { id } = await account('openDirectConversation', { friendId });
        await open(id, true);
      } catch (error) { problem(error); }
    },
  };
})();
