'use strict';

let latestLanguage;

async function show() {
  const caller = await window.callAlert.details();
  if (!caller) return;
  locale.select(latestLanguage ?? caller.language, { persist: false });
  document.getElementById('caller-name').textContent = caller.name;
  document.getElementById('caller-handle').textContent = '@' + caller.handle;
  if (caller.group) {
    locale.setText(document.getElementById('call-alert-kind'), l('Chamada em grupo'));
    const group = document.getElementById('caller-group');
    group.textContent = caller.group;
    group.hidden = false;
    locale.setText(document.getElementById('accept'), l('Participar'));
    locale.setText(document.getElementById('decline'), l('Agora não'));
  }
  const photo = document.getElementById('caller-photo');
  photo.textContent = caller.name.trim().split(/\s+/).slice(0, 2).map((part) => [...part][0]).join('').toLocaleUpperCase('pt-BR');
  if (caller.photo) {
    const image = document.createElement('img');
    image.src = caller.photo;
    image.alt = '';
    photo.replaceChildren(image);
  }
  for (const action of ['accept', 'decline']) {
    document.getElementById(action).addEventListener('click', () => {
      void window.callAlert.answer(action);
    });
  }
  if (document.hidden) await new Promise((resolve) => document.addEventListener('visibilitychange', resolve, { once: true }));
  document.getElementById('alert').hidden = false;
}

window.callAlert.onLocale((language) => {
  latestLanguage = language;
  locale.select(language, { persist: false });
});

window.callAlert.onDismiss(() => {
  const alert = document.getElementById('alert');
  alert.inert = true;
  const exit = animateCallNoticeExit(alert, 10);
  const dismissed = () => window.callAlert.dismissed();
  if (!exit) dismissed();
  else void exit.finished.then(dismissed, dismissed);
});

void show().catch(() => {});
