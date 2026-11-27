const { ipcRenderer } = require('electron');
window.addEventListener('DOMContentLoaded', () => {
  const q = new URLSearchParams(location.search);
  document.documentElement.dataset.theme = q.get('th') === 'light' ? 'light' : 'dark';
  const k = q.get('k');
  document.documentElement.dataset.kind = k === 'ask' || k === 'err' ? k : 'ok';
  document.getElementById('t').textContent = q.get('t') || '';
  document.getElementById('b').textContent = q.get('b') || '';
  document.getElementById('card').addEventListener('click', e => ipcRenderer.send(e.target.closest('#x') ? 'toast:close' : 'toast:click'));
});
