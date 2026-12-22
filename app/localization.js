'use strict';

// Flag PNGs from Flagcdn (https://flagcdn.com/).
const languages = [
  { id: 'pt-BR', name: 'Português (Brasil)', flag: 'br' },
  { id: 'pt-PT', name: 'Português (Portugal)', flag: 'pt' },
  { id: 'en-US', name: 'English', flag: 'us' },
  { id: 'es-ES', name: 'Español', flag: 'es' },
  { id: 'fr-FR', name: 'Français', flag: 'fr' },
  { id: 'de-DE', name: 'Deutsch', flag: 'de' },
];

const locale = (() => {
  const storageKey = 'callmont.language';
  const fallback = languages[0].id;
  const messages = new Map(translationRows.trim().split('\n').map((row) => {
    const [source, ...values] = row.split('|');
    return [source, values.map((value) => value === '=' ? source : value)];
  }));
  const sourceByCode = {
    SESSION_EXPIRED: 'Sua sessão expirou. Entre novamente.',
    SESSION_CHANGED: 'A conta mudou durante esta ação. Tente novamente.',
    INVALID_HANDLE: 'Use de 3 a 24 letras sem acento, números ou _ no @.',
    HANDLE_TAKEN: 'Esse @ já está em uso.',
    HANDLE_NOT_FOUND: 'Nenhuma conta com esse @ foi encontrada.',
    INVALID_CREDENTIALS: 'E-mail ou senha incorretos.',
    EMAIL_TAKEN: 'Já existe uma conta com esse e-mail.',
    SERVICE_UNREACHABLE: 'Não foi possível conectar ao serviço de contas. Verifique sua conexão e tente novamente.',
    SERVICE_UNAVAILABLE: 'O serviço de contas está indisponível.',
    CONVERSATION_NOT_FOUND: 'Conversa indisponível.',
    CALL_ENDED: 'Esta chamada já terminou.',
  };
  const bindings = new WeakMap();
  const settingsSync = window.callmont?.setLocale;
  let current = fallback;
  let index = 0;
  const numbers = new Map();
  let dates;

  function normalize(value) { return languages.some(({ id }) => id === value) ? value : fallback; }

  function number(value, options = {}) {
    const key = JSON.stringify(options);
    if (!numbers.has(key)) numbers.set(key, new Intl.NumberFormat(current, options));
    return numbers.get(key).format(value);
  }

  function translate(source, parameters = {}) {
    return (index > 0 ? messages.get(source)?.[index - 1] || source : source)
      .replace(/\{([a-zA-Z][a-zA-Z0-9]*)\}/g, (token, key) => {
        const value = parameters[key];
        return value == null ? token : typeof value === 'number' ? number(value) : resolve(value);
      });
  }

  function resolve(value) { return typeof value === 'function' ? value() : value ?? ''; }

  function bind(node, attribute, value) {
    let values = bindings.get(node);
    if (typeof value === 'function') {
      if (!values) bindings.set(node, values = new Map());
      values.set(attribute, value);
    } else values?.delete(attribute);

    const text = resolve(value);
    if (attribute) {
      if (node.getAttribute(attribute) !== text) node.setAttribute(attribute, text);
    } else if (node.nodeValue !== text) node.nodeValue = text;
  }

  function setText(element, value) {
    if (!element.firstChild || element.childNodes.length !== 1 || element.firstChild.nodeType !== Node.TEXT_NODE) {
      element.replaceChildren(document.createTextNode(''));
    }
    bind(element.firstChild, '', value);
  }

  function appendText(element, value) {
    const node = document.createTextNode('');
    bind(node, '', value);
    element.append(node);
  }

  function walk(callback) {
    const walker = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) callback(node);
  }

  function select(value, { persist = true } = {}) {
    const next = normalize(value);
    const changed = current !== next;
    current = next;
    index = languages.findIndex(({ id }) => id === next);
    document.documentElement.lang = next;
    if (persist && settingsSync) {
      try { localStorage.setItem(storageKey, next); } catch { /* Still apply the choice to this window. */ }
      void settingsSync(next).catch(() => {});
    }
    if (!changed) return;
    numbers.clear();
    dates = undefined;
    walk((node) => {
      for (const [attribute, value] of bindings.get(node) || []) bind(node, attribute, value);
    });
    document.dispatchEvent(new CustomEvent('callmont-language-change', { detail: next }));
  }

  // Only bind text initially shipped in the document. User content arrives after this script.
  walk((node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const source = node.nodeValue.trim();
      if (messages.has(source)) {
        const original = node.nodeValue;
        bind(node, '', () => original.replace(source, () => translate(source)));
      }
    } else for (const attribute of ['aria-label', 'title', 'placeholder', 'alt']) {
      const source = node.getAttribute(attribute);
      if (messages.has(source)) bind(node, attribute, () => translate(source));
    }
  });

  let saved;
  try { saved = localStorage.getItem(storageKey); } catch { /* Use the default. */ }
  select(saved, { persist: Boolean(settingsSync) });

  return {
    get current() { return current; },
    select, translate, resolve, setText, appendText, attr: bind, number,
    date(value) {
      dates ||= new Intl.DateTimeFormat(current, { dateStyle: 'short', timeStyle: 'short' });
      return dates.format(value);
    },
    error(error) {
      if (typeof error === 'function') return error;
      const code = error?.code;
      const source = Object.hasOwn(sourceByCode, code) ? sourceByCode[code] : typeof error === 'string' ? error : error?.message;
      return () => messages.has(source) ? translate(source) : current === fallback && source
        ? source : translate('Não foi possível concluir a ação. Tente novamente.');
    },
  };
})();

const l = (source, parameters) => () => locale.translate(source, parameters);

const validationInputs = new WeakSet();

function localizeValidation(field) {
  if (!field.validity || typeof field.setCustomValidity !== 'function') return;
  if (validationInputs.has(field)) field.setCustomValidity('');
  const { valueMissing, typeMismatch, tooShort, tooLong, patternMismatch } = field.validity;
  const text = valueMissing ? l('Preencha este campo.')
    : typeMismatch && field.type === 'email' ? l('Informe um e-mail válido.')
    : tooShort ? l('Use pelo menos {count} caracteres.', { count: field.minLength })
    : tooLong ? l('Use até {count} caracteres.', { count: field.maxLength })
    : patternMismatch ? l('Confira o formato deste campo.') : null;
  if (text) {
    validationInputs.add(field);
    field.setCustomValidity(text());
  } else validationInputs.delete(field);
}

document.addEventListener('invalid', (event) => localizeValidation(event.target), true);
document.addEventListener('input', ({ target }) => {
  if (!validationInputs.has(target)) return;
  target.setCustomValidity('');
  validationInputs.delete(target);
});
document.addEventListener('callmont-language-change', () => {
  for (const field of document.querySelectorAll('input, textarea, select')) {
    if (validationInputs.has(field)) localizeValidation(field);
  }
});
