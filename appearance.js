'use strict';

(() => {
  const root = document.documentElement;
  const dialog = document.getElementById('appearance-dialog');
  const mode = document.getElementById('display-mode');
  const style = document.getElementById('accent-style');
  const color = document.getElementById('accent-color');
  const gradient = document.getElementById('gradient-color');
  const defaults = { mode: 'light', style: 'solid', color: '#146c57', gradient: '#354ec4' };
  let saved = {};
  try {
    const value = JSON.parse(localStorage.getItem('guitar-songs.appearance'));
    saved = value || { mode: localStorage.getItem('guitar-songs.theme') };
  } catch {}
  const validColor = value => /^#[\da-f]{6}$/i.test(value || '');
  function populate(settings) {
    mode.value = ['light', 'dark'].includes(settings.mode) ? settings.mode : defaults.mode;
    style.value = settings.style === 'gradient' ? 'gradient' : 'solid';
    color.value = validColor(settings.color) ? settings.color : defaults.color;
    gradient.value = validColor(settings.gradient) ? settings.gradient : defaults.gradient;
  }
  function apply() {
    const settings = { mode: mode.value, style: style.value, color: color.value, gradient: gradient.value };
    root.dataset.theme = settings.mode;
    root.style.setProperty('--user-accent', settings.color);
    root.style.setProperty('--user-gradient', settings.style === 'gradient' ? settings.gradient : settings.color);
    document.getElementById('gradient-setting').hidden = settings.style !== 'gradient';
    try { localStorage.setItem('guitar-songs.appearance', JSON.stringify(settings)); } catch {}
  }
  populate(saved);
  apply();
  for (const control of [mode, style, color, gradient]) control.addEventListener('input', apply);
  document.getElementById('theme').onclick = () => dialog.showModal();
  document.getElementById('reset-theme').onclick = () => {
    populate(defaults);
    apply();
  };
})();
