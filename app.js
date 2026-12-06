const tabs = Array.from(document.querySelectorAll('[role="tab"]'));
const motion = window.matchMedia('(prefers-reduced-motion: no-preference)');
function showFeature(tab, animate = true) {
  for (const item of tabs) {
    const selected = item === tab;
    item.setAttribute('aria-selected', String(selected));
    item.tabIndex = selected ? 0 : -1;
    document.getElementById(item.getAttribute('aria-controls')).hidden = !selected;
  }
  if (animate && motion.matches && window.gsap) {
    gsap.fromTo(document.getElementById(tab.getAttribute('aria-controls')).children,
      { y: 9, opacity: .6 }, { y: 0, opacity: 1, duration: .4, stagger: .05, overwrite: true });
  }
}
tabs.forEach((tab, index) => {
  tab.addEventListener('click', () => {
    showFeature(tab);
    history.replaceState(null, '', '#' + tab.getAttribute('aria-controls'));
  });
  tab.addEventListener('keydown', event => {
    const next = {ArrowLeft:(index+tabs.length-1)%tabs.length, ArrowRight:(index+1)%tabs.length, Home:0, End:tabs.length-1}[event.key];
    if (next === undefined) return;
    event.preventDefault();
    tabs[next].focus();
    tabs[next].click();
  });
});
function syncFeature() {
  const tab = tabs.find(item => '#' + item.getAttribute('aria-controls') === location.hash);
  if (tab) {
    showFeature(tab, false);
    document.getElementById('ozellikler').scrollIntoView();
  }
}
showFeature(tabs[0], false);
syncFeature();
window.addEventListener('hashchange', syncFeature);
for (const link of document.querySelectorAll('.shortcuts a')) {
  link.addEventListener('click', event => {
    event.preventDefault();
    const id = link.hash.slice(1);
    showFeature(document.getElementById('t-' + id));
    history.pushState(null, '', link.hash);
    document.getElementById('ozellikler').scrollIntoView();
    document.getElementById('t-' + id).focus({preventScroll:true});
  });
}
const repository = window.siteConfig?.repositoryUrl?.trim();
if (repository && /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/?$/.test(repository)) {
  for (const link of document.querySelectorAll('.repo')) {
    link.href = repository;
  }
}
const tools = Array.from(document.querySelectorAll('.tool-list details'));
const toolImage = document.querySelector('#tool-shot img');
const featuredImages = document.querySelectorAll('.feature .shot img');
const dialog = document.querySelector('dialog');
const dialogImage = dialog.querySelector('img');
let selectedTool = tools.find(detail => detail.open);
let enlargedImage;

function screenshotPath(name) {
  const language = window.siteLanguage?.language || 'tr';
  return `assets/screenshots/${language}/${name}.png`;
}
function updateToolImage() {
  toolImage.src = screenshotPath(selectedTool.dataset.screenshot);
  toolImage.alt = window.siteLanguage?.translate(selectedTool.dataset.alt) || selectedTool.dataset.alt;
}
function updateDialogImage() {
  dialogImage.src = enlargedImage.src;
  dialogImage.alt = enlargedImage.alt;
}

tools.forEach(detail => {
  detail.addEventListener('toggle', () => {
    if (!detail.open) return;
    tools.filter(other => other !== detail).forEach(other => other.open = false);
    selectedTool = detail;
    updateToolImage();
    if (motion.matches && window.gsap) gsap.fromTo(toolImage, {opacity:.65}, {opacity:1, duration:.3});
  });
});
document.addEventListener('languagechange', () => {
  for (const image of featuredImages) image.src = screenshotPath(image.dataset.screenshot);
  updateToolImage();
  if (dialog.open) updateDialogImage();
});
for (const shot of document.querySelectorAll('.shot')) {
  shot.addEventListener('click', () => {
    enlargedImage = shot.querySelector('img');
    updateDialogImage();
    dialog.showModal();
  });
}
dialog.querySelector('button').addEventListener('click', () => dialog.close());
dialog.addEventListener('click', event => {
  if (event.target === dialog) dialog.close();
});
if (window.gsap) {
  gsap.matchMedia().add('(prefers-reduced-motion: no-preference)', () => {
    gsap.from('[data-enter]', {y:16, opacity:.35, duration:.72, stagger:.09, ease:'power3.out'});
    gsap.from('.hero-art img', {y:28, scale:.96, rotation:-4, opacity:.5, duration:1.15, ease:'power3.out'});
  });
}
