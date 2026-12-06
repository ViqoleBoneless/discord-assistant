(() => {
  const key = 'discordasistan.website.language';
  const dictionary = window.siteEnglish || {};
  const root = document.documentElement;
  let selected = null;
  try { const saved = localStorage.getItem(key); if (saved === 'tr' || saved === 'en') selected = saved; } catch {}
  let language = selected || fallback();
  let ready = false;
  const records = [];
  function fallback() {
    const locale = navigator.languages?.[0] || navigator.language || '';
    const region = locale.match(/[-_]([a-z]{2})(?:$|-)/i)?.[1]?.toUpperCase();
    if (region) return region === 'TR' ? 'tr' : 'en';
    return Intl.DateTimeFormat().resolvedOptions().timeZone === 'Europe/Istanbul' || /^tr(?:$|-)/i.test(locale) ? 'tr' : 'en';
  }
  function translate(value) {
    if (language === 'tr') return value;
    const normalized = value.replace(/\s+/g, ' ').trim();
    if (Object.hasOwn(dictionary, normalized)) return value.replace(/\S[\s\S]*\S|\S/, dictionary[normalized]);
    // Only the two example JSON values are translated; JSON keys remain intact.
    return value.replaceAll('Topluluk buluşması', 'Community meetup').replaceAll('Cuma akşamı ses kanalında buluşuyoruz.', 'Join us in voice chat on Friday evening.');
  }
  function apply() {
    root.lang = language;
    for (const record of records) {
      if (record.attribute) record.node.setAttribute(record.attribute, translate(record.value));
      else record.node.nodeValue = translate(record.value);
    }
    document.querySelectorAll('[data-language]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.language === language)));
    document.dispatchEvent(new Event('languagechange'));
    root.removeAttribute('data-language-loading');
  }
  function setLanguage(value) {
    if (value !== 'tr' && value !== 'en') return;
    selected = language = value;
    try { localStorage.setItem(key, value); } catch {}
    if (ready) apply();
  }
  window.siteLanguage = { translate, setLanguage, get language() { return language; } };
  root.setAttribute('data-language-loading', '');
  // Country lookup has a bounded wait. A manual choice always overrides its result.
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 1500);
  const detection = selected ? Promise.resolve() : fetch('https://api.country.is/', {
    signal: controller.signal, credentials: 'omit', referrerPolicy: 'no-referrer'
  }).then(response => response.ok ? response.json() : null).then(result => {
    if (!selected && /^[A-Z]{2}$/.test(result?.country)) language = result.country === 'TR' ? 'tr' : 'en';
  }).catch(() => {}).finally(() => clearTimeout(timeout));
  // Never leave content hidden if an unrelated script fails.
  setTimeout(() => root.removeAttribute('data-language-loading'), 1800);
  document.addEventListener('DOMContentLoaded', async () => {
    const walker = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (node.nodeValue.trim() && !node.parentElement.closest('script,style,[translate="no"]')) records.push({node, value: node.nodeValue});
    }
    document.querySelectorAll('[aria-label],[alt],[data-alt],meta[name="description"],meta[property^="og:"]').forEach(node => {
      for (const attribute of ['aria-label','alt','data-alt','content']) {
        if (node.hasAttribute(attribute) && !node.closest('[translate="no"]')) records.push({node, attribute, value: node.getAttribute(attribute)});
      }
    });
    document.querySelectorAll('[data-language]').forEach(button => button.addEventListener('click', () => setLanguage(button.dataset.language)));
    ready = true;
    await detection;
    apply();
  });
  window.addEventListener('storage', event => {
    if (event.key === key && (event.newValue === 'tr' || event.newValue === 'en')) {
      selected = language = event.newValue;
      if (ready) apply();
    }
  });
})();
