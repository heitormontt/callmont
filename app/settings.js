'use strict';

const settings = (() => {
  const panels = { audio: 'voice-settings', profile: 'settings', shortcuts: 'shortcut-settings', language: 'language-settings' };
  const shortcutActions = { mic: 'toggle-mic', output: 'toggle-output-audio' };
  const defaultShortcuts = { mic: 'Control+Shift+KeyM', output: 'Control+Shift+KeyO' };
  const shortcutKey = 'callmont.shortcuts';
  const shortcutPattern = /^Control\+(?:Alt|Shift)\+(?:Key[A-Z]|Digit[0-9])$/;
  const reserved = new Set(['Control+Shift+KeyI', 'Control+Shift+KeyJ', 'Control+Shift+KeyR',
    'Control+Shift+KeyT', 'Control+Shift+KeyV', 'Control+Shift+KeyW', 'Control+Alt+Digit0']);
  const validShortcut = (value) => typeof value === 'string' && shortcutPattern.test(value) && !reserved.has(value);

  let shortcuts = { ...defaultShortcuts };
  let recording;
  let section;
  let previous;
  let draft;
  let saving = false;
  let photoLoading = false;
  const handleInput = $('settings-handle');
  const profileFields = $('profile-fields');

  for (const { id, name, flag } of languages) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'button secondary language-option';
    button.dataset.language = id;
    button.setAttribute('aria-pressed', String(locale.current === id));
    const image = document.createElement('img');
    image.className = 'language-flag';
    image.src = 'flags/' + flag + '.png';
    image.alt = '';
    const label = document.createElement('span');
    label.lang = id;
    label.textContent = name;
    button.append(image, label);
    button.addEventListener('click', () => locale.select(id));
    $('language-options').append(button);
  }
  document.addEventListener('callmont-language-change', () => {
    for (const button of $('language-options').children) {
      button.setAttribute('aria-pressed', String(button.dataset.language === locale.current));
    }
  });

  try {
    const savedShortcuts = JSON.parse(localStorage.getItem(shortcutKey));
    if (validShortcut(savedShortcuts?.mic) && validShortcut(savedShortcuts?.output) &&
        savedShortcuts.mic !== savedShortcuts.output) shortcuts = savedShortcuts;
  } catch { /* Older profiles can start with the default shortcuts. */ }

  function shortcutLabel(value) {
    return value.replace('Control', 'Ctrl').replace(/(?:Key|Digit)/, '').replaceAll('+', ' + ');
  }

  function showShortcuts() {
    for (const [action, id] of Object.entries(shortcutActions)) {
      $('shortcut-' + action + '-value').textContent = shortcutLabel(shortcuts[action]);
      locale.setText($('shortcut-' + action), recording === action ? l('Cancelar') : l('Alterar'));
      $(id).setAttribute('aria-keyshortcuts', shortcuts[action].replace(/(?:Key|Digit)/, ''));
    }
  }

  function setRecording(action) {
    recording = action;
    showShortcuts();
    message('shortcut-error');
    message('shortcut-status', action ? l('Pressione a nova combinação ou Esc para cancelar.') : '');
  }

  function saveShortcuts(next) {
    try { localStorage.setItem(shortcutKey, JSON.stringify(next)); }
    catch { message('shortcut-error', l('Não foi possível salvar os atalhos. Tente novamente.')); return; }
    shortcuts = next;
    setRecording();
    message('shortcut-status', l('Atalhos atualizados.'));
  }

  for (const action of Object.keys(shortcutActions)) {
    $('shortcut-' + action).addEventListener('click', () => setRecording(recording === action ? undefined : action));
  }
  $('reset-shortcuts').addEventListener('click', () => saveShortcuts({ ...defaultShortcuts }));
  showShortcuts();

  window.addEventListener('keydown', (event) => {
    if (!profile || event.isComposing || event.defaultPrevented) return;
    if (recording) {
      if (event.key === 'Tab') return;
      event.preventDefault();
      event.stopPropagation();
      if (event.key === 'Escape') { setRecording(); return; }
      if (event.repeat || ['Control', 'Alt', 'Shift', 'AltGraph', 'Meta'].includes(event.key)) return;
    }
    const modified = event.ctrlKey && event.shiftKey !== event.altKey && !event.metaKey && !event.getModifierState('AltGraph');
    const combination = modified ? 'Control+' + (event.shiftKey ? 'Shift+' : 'Alt+') + event.code : '';
    if (recording) {
      if (!validShortcut(combination)) {
        message('shortcut-error', l('Escolha uma combinação disponível com Ctrl e Shift ou Alt, mais uma letra ou número.'));
        return;
      }
      if (Object.entries(shortcuts).some(([action, value]) => action !== recording && value === combination)) {
        message('shortcut-error', l('Essa combinação já está em uso por outro atalho do Callmont.'));
        return;
      }
      saveShortcuts({ ...shortcuts, [recording]: combination });
      return;
    }
    if (event.repeat || document.querySelector('dialog[open]')) return;
    const action = Object.keys(shortcuts).find((key) => shortcuts[key] === combination);
    if (action) {
      event.preventDefault();
      $(shortcutActions[action]).click();
    }
  }, { capture: true });

  function renderProfilePhoto() {
    if (!draft) return;
    const photo = draft.photo === undefined ? profile.photo : draft.photo;
    avatar($('settings-avatar'), $('settings-name').value, photo);
    $('remove-profile-photo').hidden = !photo;
  }

  function renderProfileControls() {
    profileFields.disabled = saving;
    $('choose-profile-photo').disabled = photoLoading;
    $('remove-profile-photo').disabled = photoLoading;
    $('save-profile').disabled = saving || photoLoading;
    $('logout').disabled = saving;
    $('cancel-profile').disabled = saving;
  }

  function resetProfile() {
    draft = profile ? {} : undefined;
    photoLoading = false;
    if (!draft) return;
    $('settings-name').value = profile.name;
    handleInput.value = '@' + profile.handle;
    handleInput.removeAttribute('aria-invalid');
    renderProfilePhoto();
    renderProfileControls();
    message('profile-error');
    message('profile-status');
  }

  $('settings-name').addEventListener('input', () => {
    if (draft?.photo === null || (draft?.photo === undefined && !profile?.photo)) renderProfilePhoto();
  });
  handleInput.addEventListener('input', () => {
    handleInput.removeAttribute('aria-invalid');
    message('profile-error');
  });
  $('cancel-profile').addEventListener('click', resetProfile);
  $('choose-profile-photo').addEventListener('click', () => $('profile-file').click());
  $('remove-profile-photo').addEventListener('click', () => {
    if (!draft) return;
    draft.photo = null;
    renderProfilePhoto();
  });
  $('profile-file').addEventListener('change', async (event) => {
    const input = event.currentTarget;
    const file = input.files[0];
    input.value = '';
    const current = draft;
    if (!current || !file || saving || photoLoading) return;
    photoLoading = true;
    renderProfileControls();
    message('profile-error');
    try {
      const photo = await resizePhoto(file);
      if (draft === current) { current.photo = photo; renderProfilePhoto(); }
    } catch (error) {
      if (draft === current) message('profile-error', locale.error(error));
    } finally {
      if (draft === current) { photoLoading = false; renderProfileControls(); }
    }
  });

  function handleProblem(text) {
    handleInput.setAttribute('aria-invalid', 'true');
    message('profile-error', text);
  }

  $('profile-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!profile || !draft || saving || photoLoading) return;
    const current = draft;
    const user = profile;
    const handle = handleInput.value.trim().replace(/^@/, '').toLowerCase();
    message('profile-status');
    message('profile-error');
    if (!/^[a-z0-9_]{3,24}$/.test(handle)) {
      handleProblem(l('Use de 3 a 24 letras sem acento, números ou _ no @.'));
      handleInput.focus();
      return;
    }
    const changedHandle = handle !== user.handle;
    saving = true;
    renderProfileControls();
    locale.setText($('save-profile'), l('Salvando…'));
    try {
      const updated = await account('profile', {
        name: $('settings-name').value, handle: changedHandle ? handle : undefined, photo: current.photo,
      });
      if (profile !== user) return;
      profile = updated;
      renderAccount();
      if (draft === current) {
        resetProfile();
        message('profile-status', l('Perfil atualizado.'));
      } else message('social-status', l('Perfil atualizado.'));
    } catch (error) {
      if (profile !== user) return;
      if (error.code === 'SESSION_EXPIRED') handleError(error, 'profile-error');
      else if (draft === current) {
        if (error.status === 409 && changedHandle) handleProblem(locale.error(error));
        else if (error.status === 404 && changedHandle) message('profile-error', l('O serviço de contas precisa ser atualizado para aceitar a troca de @.'));
        else message('profile-error', locale.error(error));
      }
    } finally {
      saving = false;
      locale.setText($('save-profile'), l('Salvar alterações'));
      renderProfileControls();
      if (draft === current && handleInput.getAttribute('aria-invalid') === 'true') handleInput.focus();
    }
  });

  $('logout').addEventListener('click', async () => {
    if (!profile || saving) return;
    saving = true;
    renderProfileControls();
    try { await account('logout'); showAuth(); }
    catch (error) { handleError(error, 'profile-error'); }
    finally { saving = false; renderProfileControls(); }
  });

  function select(next) {
    if (section === next) return;
    if (section === 'shortcuts') setRecording();
    section = next;
    for (const [name, panel] of Object.entries(panels)) {
      const current = name === section;
      $(panel).hidden = !current;
      $('settings-nav-' + name).setAttribute('aria-pressed', String(current));
    }
    if (section === 'profile' && !draft) resetProfile();
    voiceSettings.setVisible(section === 'audio');
    if (page === 'settings') animateView($(panels[section]), 4);
  }

  function open(next, origin) {
    if (!profile) return;
    if (page !== 'settings') previous = { page, origin };
    select(next);
    setPage('settings');
    $('settings-nav-' + next).focus({ preventScroll: true });
  }

  function close() {
    if (page !== 'settings') return;
    const target = previous;
    setPage(target?.page || 'chats');
    if (target?.origin?.id !== 'open-voice-settings') target?.origin?.focus({ preventScroll: true });
    else $('microphone-options-trigger').focus({ preventScroll: true });
  }

  $('nav-settings').addEventListener('click', (event) => open('audio', event.currentTarget));
  $('open-profile').addEventListener('click', (event) => open('profile', event.currentTarget));
  $('open-voice-settings').addEventListener('click', (event) => {
    $('microphone-options').hidePopover();
    open('audio', event.currentTarget);
  });
  $('close-settings').addEventListener('click', close);
  for (const name of Object.keys(panels)) $('settings-nav-' + name).addEventListener('click', () => select(name));
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || page !== 'settings' || document.querySelector('dialog[open], :popover-open') ||
        document.fullscreenElement) return;
    event.preventDefault();
    close();
  });

  return {
    leave() {
      section = previous = draft = undefined;
      setRecording();
      voiceSettings.setVisible(false);
    },
  };
})();
