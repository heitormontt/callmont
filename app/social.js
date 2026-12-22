'use strict';

const $ = (id) => document.getElementById(id);
const svgNamespace = 'http://www.w3.org/2000/svg';
const emptyConnections = () => ({ friends: [], received: [], sent: [] });
const compactLayout = matchMedia('(max-width: 930px)');

let profile;
let mode = 'login';
let page = 'friends';
let connections = emptyConnections();
let connectionsVersion = '';
let selectedFriend;
let searchResult;
let registerPhoto = null;
let editedPhoto;
let connectionsRefresh;
let connectionsError = '';

async function account(operation, data) {
  const { value, error, code, status } = await window.callmont.accounts(operation, data);
  if (error) throw Object.assign(new Error(error), { code, status });
  return value;
}

function icon(name) {
  const svg = document.createElementNS(svgNamespace, 'svg');
  const use = document.createElementNS(svgNamespace, 'use');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  use.setAttribute('href', '#i-' + name);
  svg.append(use);
  return svg;
}

function message(id, text = '') {
  const element = $(id);
  if (element.textContent !== text) element.textContent = text;
  element.hidden = !text;
}

function avatar(element, name = '', photo, fallback = 'person') {
  element.replaceChildren();
  if (photo) {
    const picture = document.createElement('img');
    picture.alt = '';
    picture.src = photo;
    picture.addEventListener('error', () => {
      if (picture.parentElement === element) avatar(element, name, null, fallback);
    }, { once: true });
    element.append(picture);
    return;
  }
  const words = name.trim().split(/\s+/).filter(Boolean);
  const initials = [words[0], words.length > 1 && words.at(-1)]
    .filter(Boolean).map((word) => Array.from(word)[0]).join('').toLocaleUpperCase('pt-BR');
  if (initials) element.textContent = initials;
  else element.append(icon(fallback));
}

function creatorCrown() {
  const badge = document.createElement('span');
  badge.className = 'creator-crown';
  badge.title = 'Criador do grupo';
  badge.setAttribute('role', 'img');
  badge.setAttribute('aria-label', badge.title);
  badge.append(icon('crown'));
  return badge;
}

async function resizePhoto(file) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 8 * 1024 * 1024) {
    throw new Error('Escolha uma foto JPG, PNG ou WebP de até 8 MB.');
  }
  let image;
  try { image = await createImageBitmap(file); }
  catch { throw new Error('Não foi possível abrir a foto. Escolha outro arquivo.'); }
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 192;
    canvas.height = 192;
    const side = Math.min(image.width, image.height);
    canvas.getContext('2d').drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, 192, 192);
    return canvas.toDataURL('image/webp', .83);
  } finally { image.close(); }
}

function bindPhoto({ input, choose, remove, removePhoto, save, error, setPhoto }) {
  $(choose).addEventListener('click', () => $(input).click());
  $(remove).addEventListener('click', removePhoto);
  $(input).addEventListener('change', async () => {
    const file = $(input).files[0];
    $(input).value = '';
    if (!file) return;
    $(choose).disabled = true;
    $(remove).disabled = true;
    $(save).disabled = true;
    message(error);
    try { setPhoto(await resizePhoto(file)); }
    catch (failure) { message(error, failure.message); }
    finally {
      $(choose).disabled = false;
      $(remove).disabled = false;
      $(save).disabled = false;
    }
  });
}

function setPasswordVisibility(visible) {
  $('auth-password').type = visible ? 'text' : 'password';
  const toggle = $('toggle-auth-password');
  toggle.setAttribute('aria-label', visible ? 'Ocultar senha' : 'Mostrar senha');
  toggle.querySelector('use').setAttribute('href', visible ? '#i-eye-off' : '#i-eye');
}

function showMode(next, focus = false) {
  const changed = mode !== next;
  mode = next;
  const register = mode === 'register';
  const title = register ? 'Criar conta' : 'Entrar';
  $('auth-title').textContent = title;
  $('auth-submit').firstElementChild.textContent = title;
  $('auth-to-login').hidden = !register;
  $('auth-to-register').hidden = register;
  setPasswordVisibility(false);
  $('register-fields').hidden = !register;
  $('register-photo').hidden = !register;
  $('auth-name').disabled = !register;
  $('auth-handle').disabled = !register;
  $('auth-password').autocomplete = register ? 'new-password' : 'current-password';
  $('auth-password').minLength = register ? 8 : 1;
  $('password-hint').hidden = !register;
  message('auth-error');
  if (focus) {
    if (changed) animateView($('auth-form'));
    $('auth-title').focus();
  }
}

let authTransition;

function focusWelcomeAction() {
  $('auth-welcome').querySelector('.auth-welcome-actions button:not([hidden]):not(:disabled)')?.focus();
}

function showAuthView(formOpen, focus = false) {
  if (formOpen) $('auth-mark').classList.remove('auth-mark-intro');
  $('auth').classList.toggle('auth-form-open', formOpen);
  $('auth-welcome').hidden = formOpen;
  $('auth-panel').hidden = !formOpen;
  if (focus) {
    if (formOpen) $('auth-email').focus();
    else focusWelcomeAction();
  }
}

function transitionAuth(type, update) {
  authTransition?.skipTransition();
  if (reducedViewMotion.matches || document.hidden || !document.startViewTransition) {
    authTransition = undefined;
    update();
    return;
  }

  const transition = document.startViewTransition({
    types: [type],
    update: () => {
      if (authTransition === transition) update();
    },
  });
  authTransition = transition;
  const clear = () => {
    if (authTransition === transition) authTransition = undefined;
  };
  void transition.finished.then(clear, clear);
  return transition.updateCallbackDone;
}

function navigateAuth(formOpen) {
  void transitionAuth('auth-entry', () => {
    if ($('auth').hidden) return;
    if (!formOpen && mode === 'register') showMode('login');
    showAuthView(formOpen, true);
  });
}

function showAuth({ profile: savedProfile, error, reconnect = false } = {}) {
  const fromWorkspace = !$('workspace').hidden;
  if (callVoice.state()?.conversationId) void callVoice.leave();
  chats.reset();
  profile = undefined;
  connections = emptyConnections();
  connectionsVersion = '';
  connectionsRefresh = undefined;
  connectionsError = '';
  selectedFriend = undefined;
  if ($('settings').open) $('settings').close();
  $('microphone-options').hidePopover();
  $('help-panel').hidePopover();
  if ($('voice-settings').open) $('voice-settings').close();
  $('workspace').hidden = true;
  $('startup').hidden = true;
  const auth = $('auth');
  const formOpen = !auth.hidden && !$('auth-panel').hidden;
  if (auth.hidden) $('auth-mark').classList.toggle('auth-mark-intro', !reducedViewMotion.matches);
  auth.hidden = false;
  showAuthView(formOpen);
  $('auth-password').value = '';
  $('auth-continue').hidden = !savedProfile;
  $('auth-continue-handle').textContent = savedProfile ? '@' + savedProfile.handle : '';
  $('retry-session').hidden = !reconnect;
  const enter = $('auth-enter');
  const alternate = Boolean(savedProfile || reconnect);
  enter.textContent = alternate ? 'Usar outra conta' : 'Entrar';
  enter.classList.toggle('quiet', alternate);
  enter.classList.toggle('auth-action', !alternate);
  showMode('login');
  message('auth-welcome-error', error);
  if (formOpen) message('auth-error', error);
  if (fromWorkspace) animateView($('auth').querySelector('.auth-content'), -7);
}

function renderAccount() {
  avatar($('account-avatar'), profile.name, profile.photo);
  $('account-name').textContent = profile.name;
  $('account-handle').textContent = '@' + profile.handle;
}

function showWorkspace(user) {
  profile = user;
  $('auth').hidden = true;
  $('startup').hidden = true;
  $('workspace').hidden = false;
  $('auth-form').reset();
  registerPhoto = null;
  $('remove-register-photo').hidden = true;
  avatar($('register-avatar'));
  renderAccount();
  message('social-error');
  message('social-status');
  const conversationId = /^#conversa=([0-9a-f-]+)$/.exec(location.hash)?.[1];
  setPage('chats', false);
  chats.start(user, conversationId);
  showSearch(false);
  renderConnections(false);
  $('nav-chats').focus({ preventScroll: true });
  void refreshConnections({ report: false });
}

async function bootstrap(enterWorkspace = false) {
  try {
    const session = await account('bootstrap');
    if (enterWorkspace && session.profile) {
      await transitionAuth('workspace-entry', () => showWorkspace(session.profile));
    } else {
      if (enterWorkspace && !session.error) session.error = 'Sua sessão expirou. Entre novamente.';
      showAuth(session);
    }
  } catch (error) { showAuth({ error: error.message }); }
}

async function recoverSession(enterWorkspace) {
  const buttons = [$('auth-continue'), $('retry-session'), $('auth-enter')];
  for (const button of buttons) button.disabled = true;
  message('auth-welcome-error');
  try { await bootstrap(enterWorkspace); }
  finally {
    for (const button of buttons) button.disabled = false;
    if (!$('auth').hidden) focusWelcomeAction();
  }
}

function handleError(error, field) {
  if (error.code === 'SESSION_EXPIRED') showAuth({ error: error.message });
  else message(field, error.message);
}

$('auth-mark').addEventListener('animationend', (event) => {
  if (event.animationName === 'auth-handset-exit') event.currentTarget.classList.remove('auth-mark-intro');
});
reducedViewMotion.addEventListener('change', ({ matches }) => {
  if (!matches) return;
  $('auth-mark').classList.remove('auth-mark-intro');
  authTransition?.skipTransition();
});
$('auth-enter').addEventListener('click', () => navigateAuth(true));
$('open-support-email').addEventListener('click', async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  message('support-email-error');
  try { await window.callmont.openSupportEmail(); }
  catch { message('support-email-error', 'Não foi possível abrir seu aplicativo de e-mail. Use o endereço acima.'); }
  finally { button.disabled = false; }
});
$('auth-continue').addEventListener('click', () => recoverSession(true));
$('retry-session').addEventListener('click', () => recoverSession(false));
$('auth-back').addEventListener('click', () => {
  $('auth-password').value = '';
  setPasswordVisibility(false);
  navigateAuth(false);
});
$('show-login').addEventListener('click', () => showMode('login', true));
$('show-register').addEventListener('click', () => showMode('register', true));
$('toggle-auth-password').addEventListener('click', () => setPasswordVisibility($('auth-password').type === 'password'));

$('auth-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  if ($('auth-submit').disabled) return;
  const operation = mode;
  const email = $('auth-email').value;
  const password = $('auth-password').value;
  const button = $('auth-submit');
  const buttonText = button.firstElementChild;
  const previousLabel = buttonText.textContent;
  button.disabled = true;
  $('auth-back').disabled = true;
  buttonText.textContent = operation === 'register' ? 'Criando conta…' : 'Entrando…';
  $('show-register').disabled = true;
  $('show-login').disabled = true;
  $('auth-form').setAttribute('aria-busy', 'true');
  message('auth-error');
  try {
    const user = await account(operation, {
      email, password, name: $('auth-name').value,
      handle: $('auth-handle').value, photo: registerPhoto,
    });
    await transitionAuth('workspace-entry', () => showWorkspace(user));
  } catch (error) {
    message('auth-error', error.message);
  } finally {
    button.disabled = false;
    $('auth-back').disabled = false;
    buttonText.textContent = previousLabel;
    $('show-register').disabled = false;
    $('show-login').disabled = false;
    $('auth-form').removeAttribute('aria-busy');
  }
});

function setRegisterPhoto(photo) {
  registerPhoto = photo;
  avatar($('register-avatar'), $('auth-name').value, photo);
  $('remove-register-photo').hidden = !photo;
}
$('auth-name').addEventListener('input', () => setRegisterPhoto(registerPhoto));
bindPhoto({
  input: 'register-file', choose: 'choose-register-photo', remove: 'remove-register-photo', save: 'auth-submit',
  error: 'auth-error', setPhoto: setRegisterPhoto, removePhoto: () => setRegisterPhoto(null),
});

function setPage(next, motion = true) {
  const changed = page !== next;
  if (!changed && motion) return;
  page = next;
  $('workspace').dataset.page = page;
  const friends = page === 'friends';
  $('page-title').textContent = { friends: 'Amigos', requests: 'Solicitações', chats: 'Conversas' }[page];
  $('friends-view').hidden = !friends;
  $('requests-view').hidden = page !== 'requests';
  $('chats-view').hidden = page !== 'chats';
  $('chat-page-actions').hidden = page !== 'chats';
  $('add-friend').hidden = page === 'chats';
  renderConnectionsLoading();
  for (const [id, current] of [['nav-friends', friends], ['nav-requests', page === 'requests'], ['nav-chats', page === 'chats']]) {
    if (current) $(id).setAttribute('aria-current', 'page');
    else $(id).removeAttribute('aria-current');
  }
  message('social-status');
  if (!friends) showFriend(undefined);
  $('add-friend').setAttribute('aria-expanded', String(friends && !$('friend-search').hidden));
  chats.voiceChanged();
  if (changed && motion) {
    const workspace = $('workspace');
    animateView(workspace.querySelector('.page-heading'), 4);
    animateView(workspace.querySelector('.workspace-grid'));
  }
}

$('nav-friends').addEventListener('click', () => { setPage('friends'); void refreshConnections(); });
$('nav-requests').addEventListener('click', () => { setPage('requests'); void refreshConnections(); });
$('nav-chats').addEventListener('click', () => { setPage('chats'); chats.view(); });
$('friend-chat').addEventListener('click', () => { if (selectedFriend) void chats.openFriend(selectedFriend); });

function personRow(person, { select, actions } = {}) {
  const row = document.createElement('li');
  row.className = 'people-row';
  row.dataset.handle = person.handle;
  const content = document.createElement(select ? 'button' : 'div');
  content.className = 'person-core';
  const picture = document.createElement('span');
  picture.className = 'avatar';
  picture.setAttribute('aria-hidden', 'true');
  avatar(picture, person.name, person.photo);

  const identity = document.createElement('span');
  identity.className = 'identity';
  const name = document.createElement('strong');
  const handle = document.createElement('span');
  name.textContent = person.name;
  handle.textContent = '@' + person.handle;
  identity.append(name, handle);
  content.append(picture, identity);
  if (select) {
    content.type = 'button';
    content.dataset.friend = person.id;
    content.setAttribute('aria-pressed', String(selectedFriend === person.id));
    content.addEventListener('click', () => showFriend(person.id, true));
    content.append(icon('next'));
  }
  row.append(content);
  if (actions) row.append(actions);
  return row;
}

function actionButton(label, variant, action, { iconName } = {}) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'button ' + variant;
  if (iconName) button.append(icon(iconName));
  button.append(label);
  button.addEventListener('click', async () => {
    if (button.disabled) return;
    const group = Array.from(button.parentElement.querySelectorAll('button'));
    for (const item of group) item.disabled = true;
    try { await action(); }
    finally { for (const item of group) item.disabled = false; }
  });
  return button;
}

function requestActions(person, group) {
  const buttons = document.createElement('div');
  buttons.className = 'row-actions';
  const run = (action, notice) => async () => {
    message('social-error');
    try {
      await account('respond', { id: person.id, action });
      await refreshConnections({ fresh: true });
      if (profile) message('social-status', notice);
    } catch (error) {
      handleError(error, 'social-error');
      void refreshConnections({ report: false, fresh: true });
    }
  };
  if (group === 'received') {
    buttons.append(actionButton('Aceitar', 'primary', run('accept', 'Amizade adicionada.')));
    buttons.append(actionButton('Recusar', 'quiet', run('decline', 'Solicitação recusada.')));
  } else {
    buttons.append(actionButton('Cancelar', 'quiet', run('cancel', 'Solicitação cancelada.')));
  }
  return buttons;
}

function renderConnections(loaded = true) {
  const { friends, received, sent } = connections;
  $('friend-list').replaceChildren(...friends.map((person) => personRow(person, { select: true })));
  $('received-list').replaceChildren(...received.map((person) => personRow(person, { actions: requestActions(person, 'received') })));
  $('sent-list').replaceChildren(...sent.map((person) => personRow(person, { actions: requestActions(person, 'sent') })));
  for (const [countId, emptyId, count] of [
    ['friend-count', 'friends-empty', friends.length],
    ['received-count', 'received-empty', received.length],
    ['sent-count', 'sent-empty', sent.length],
  ]) {
    $(countId).textContent = String(count);
    $(countId).hidden = !loaded;
    $(emptyId).hidden = !loaded || Boolean(count);
  }
  $('requests-badge').textContent = String(received.length);
  $('requests-badge').hidden = received.length === 0;
  showFriend(selectedFriend);
  renderSearchResult();
}

function renderConnectionsLoading() {
  $('connections-loading').hidden = page === 'chats' || !connectionsRefresh || Boolean(connectionsVersion);
}

function refreshConnections({ report = true, fresh = false } = {}) {
  if (!profile) return;
  if (connectionsRefresh && !fresh) {
    connectionsRefresh.report ||= report;
    return connectionsRefresh.result;
  }
  const current = { report };
  connectionsRefresh = current;
  renderConnectionsLoading();
  current.result = account('connections').then((next) => {
    if (current !== connectionsRefresh) return;
    if (connectionsError && $('social-error').textContent === connectionsError) message('social-error');
    connectionsError = '';
    const version = JSON.stringify(next);
    if (version === connectionsVersion) return;
    connections = next;
    if (searchResult) {
      const id = searchResult.profile.id;
      const match = ['friends', 'received', 'sent'].find((group) => next[group].some((person) => person.id === id));
      searchResult.status = match || 'none';
    }
    connectionsVersion = version;
    renderConnections();
  }).catch((error) => {
    if (current !== connectionsRefresh || !(current.report || error.code === 'SESSION_EXPIRED')) return;
    connectionsError = error.message;
    handleError(error, 'social-error');
  }).finally(() => {
    if (current === connectionsRefresh) {
      connectionsRefresh = undefined;
      renderConnectionsLoading();
    }
  });
  return current.result;
}

function placeFriendPanel() {
  const panel = $('friend-profile');
  if (compactLayout.matches) panel.parentElement.prepend(panel);
  else panel.parentElement.append(panel);
}

compactLayout.addEventListener('change', placeFriendPanel);
placeFriendPanel();

function showFriend(id, focus = false) {
  const person = connections.friends.find((friend) => friend.id === id);
  const changed = selectedFriend !== person?.id;
  selectedFriend = person?.id;
  $('friend-profile').dataset.selected = String(Boolean(person));
  $('profile-placeholder').hidden = Boolean(person);
  $('selected-profile').hidden = !person;
  $('close-friend-profile').hidden = !person;
  for (const button of $('friend-list').querySelectorAll('button[data-friend]')) {
    button.setAttribute('aria-pressed', String(button.dataset.friend === selectedFriend));
  }
  if (!person) return;
  $('friend-name').textContent = person.name;
  $('friend-tag').textContent = '@' + person.handle;
  avatar($('friend-avatar'), person.name, person.photo);
  if (focus && changed && !reducedViewMotion.matches) {
    animateView($('selected-profile'), 4);
    const reflection = $('profile-reflection');
    for (const animation of reflection.getAnimations()) animation.cancel();
    reflection.animate([
      { transform: 'translateX(-65%)', opacity: .22 },
      { opacity: .83, offset: .23 },
      { transform: 'translateX(65%)', opacity: 0 },
    ], { duration: 700, easing: 'cubic-bezier(.2, .7, .3, 1)' });
  }
  if (focus && compactLayout.matches) $('friend-name').focus();
}

$('close-friend-profile').addEventListener('click', () => {
  const previous = selectedFriend;
  showFriend(undefined);
  animateView($(compactLayout.matches ? 'friends-view' : 'profile-placeholder'), -4);
  $('friend-list').querySelector('button[data-friend="' + previous + '"]')?.focus();
});

function showSearch(show, focus = false) {
  $('friend-search').hidden = !show;
  $('add-friend').setAttribute('aria-expanded', String(show));
  if (show && focus) {
    animateView($('friend-search'), 4);
    $('friend-handle').focus();
  }
  if (!show) {
    $('friend-handle').value = '';
    searchResult = undefined;
    renderSearchResult();
    message('search-error');
  }
}

$('add-friend').addEventListener('click', () => {
  if (page !== 'friends') {
    setPage('friends');
    showSearch(true, true);
  } else showSearch($('friend-search').hidden, true);
});
$('empty-add').addEventListener('click', () => showSearch(true, true));

function renderSearchResult() {
  const container = $('search-result');
  container.replaceChildren();
  if (!searchResult) return;
  const { profile: found, status } = searchResult;
  const latest = ['friends', 'received', 'sent'].find((group) => connections[group].some((person) => person.id === found.id));
  const relationship = latest || status;
  const control = document.createElement('div');
  control.className = 'row-actions';
  if (relationship === 'none') {
    control.append(actionButton('Enviar solicitação', 'primary', async () => {
      message('search-error');
      try {
        await account('add', { id: found.id });
        if (searchResult?.profile.id === found.id) searchResult.status = 'sent';
        renderSearchResult();
        await refreshConnections({ fresh: true });
      } catch (error) {
        handleError(error, 'search-error');
        void refreshConnections({ report: false, fresh: true });
      }
    }));
  } else {
    const text = document.createElement('span');
    text.className = 'selected-status';
    text.textContent = { friends: 'Já são amigos', accepted: 'Já são amigos', received: 'Solicitação recebida', sent: 'Solicitação enviada' }[relationship];
    control.append(text);
  }
  const list = document.createElement('ul');
  list.className = 'people-list';
  list.append(personRow(found, { actions: control }));
  container.append(list);
}

$('search-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  if ($('search-submit').disabled) return;
  const handle = $('friend-handle').value;
  const currentProfile = profile;
  const stillSearching = () => profile === currentProfile && !$('friend-search').hidden && $('friend-handle').value === handle;
  $('search-submit').disabled = true;
  searchResult = undefined;
  renderSearchResult();
  message('search-error');
  try {
    const result = await account('search', { handle });
    if (stillSearching()) {
      searchResult = result;
      renderSearchResult();
    }
  } catch (error) {
    if (stillSearching() || (profile === currentProfile && error.code === 'SESSION_EXPIRED')) handleError(error, 'search-error');
  } finally { $('search-submit').disabled = false; }
});

$('friend-handle').addEventListener('input', () => {
  searchResult = undefined;
  renderSearchResult();
  message('search-error');
});

function renderSettingsPhoto() {
  const photo = editedPhoto === undefined ? profile.photo : editedPhoto;
  avatar($('settings-avatar'), $('settings-name').value, photo);
  $('remove-profile-photo').hidden = !photo;
}

$('open-profile').addEventListener('click', () => {
  editedPhoto = undefined;
  $('settings-name').value = profile.name;
  $('settings-handle').textContent = '@' + profile.handle;
  renderSettingsPhoto();
  message('profile-error');
  $('settings').showModal();
});
$('close-settings').addEventListener('click', () => $('settings').close());
$('settings-name').addEventListener('input', renderSettingsPhoto);
bindPhoto({
  input: 'profile-file', choose: 'choose-profile-photo', remove: 'remove-profile-photo', save: 'save-profile',
  error: 'profile-error',
  setPhoto(photo) { editedPhoto = photo; if (profile) renderSettingsPhoto(); },
  removePhoto() { editedPhoto = null; renderSettingsPhoto(); },
});

$('profile-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  if ($('save-profile').disabled) return;
  $('save-profile').disabled = true;
  $('logout').disabled = true;
  message('profile-error');
  try {
    profile = await account('profile', { name: $('settings-name').value, photo: editedPhoto });
    renderAccount();
    $('settings').close();
    message('social-status', 'Perfil atualizado.');
  } catch (error) { handleError(error, 'profile-error'); }
  finally { $('save-profile').disabled = false; $('logout').disabled = false; }
});

$('logout').addEventListener('click', async () => {
  $('logout').disabled = true;
  $('save-profile').disabled = true;
  try { await account('logout'); showAuth(); }
  catch (error) { handleError(error, 'profile-error'); }
  finally { $('logout').disabled = false; $('save-profile').disabled = false; }
});

function refreshActivity() {
  void refreshConnections({ report: false });
}
window.addEventListener('focus', refreshActivity);
setInterval(refreshActivity, 15_000);
document.addEventListener('DOMContentLoaded', () => bootstrap(), { once: true });
