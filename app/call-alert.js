'use strict';

let audio;
let ring;

function stop() {
  clearInterval(ring);
  if (audio && audio.state !== 'closed') void audio.close().catch(() => {});
}

async function show() {
  const caller = await window.callAlert.details();
  if (!caller) return;
  document.getElementById('caller-name').textContent = caller.name;
  document.getElementById('caller-handle').textContent = '@' + caller.handle;
  if (caller.group) {
    document.getElementById('call-alert-kind').textContent = 'Chamada em grupo';
    const group = document.getElementById('caller-group');
    group.textContent = caller.group;
    group.hidden = false;
    document.getElementById('accept').textContent = 'Participar';
    document.getElementById('decline').textContent = 'Agora não';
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
      stop();
      void window.callAlert.answer(action);
    });
  }
  window.addEventListener('pagehide', stop, { once: true });
  if (document.hidden) await new Promise((resolve) => document.addEventListener('visibilitychange', resolve, { once: true }));
  document.getElementById('alert').hidden = false;
  audio = new AudioContext();
  function chime() {
    for (const [offset, frequency] of [[0, 660], [.23, 880]]) {
      const note = audio.createOscillator();
      const gain = audio.createGain();
      const start = audio.currentTime + offset;
      note.frequency.value = frequency;
      gain.gain.setValueAtTime(.001, start);
      gain.gain.linearRampToValueAtTime(.11, start + .025);
      gain.gain.exponentialRampToValueAtTime(.001, start + .32);
      note.connect(gain).connect(audio.destination);
      note.start(start);
      note.stop(start + .33);
    }
  }
  await audio.resume();
  if (audio.state !== 'running') return;
  chime();
  if (!caller.group) ring = setInterval(chime, 2300);
}

window.callAlert.onDismiss(() => {
  stop();
  const alert = document.getElementById('alert');
  alert.inert = true;
  const exit = animateCallNoticeExit(alert, 10);
  const dismissed = () => window.callAlert.dismissed();
  if (!exit) dismissed();
  else void exit.finished.then(dismissed, dismissed);
});

void show().catch(stop);
