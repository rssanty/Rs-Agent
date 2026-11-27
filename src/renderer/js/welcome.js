// Bienvenida: logo y saludo con el nombre del equipo en un chat vacío; desaparece con el primer mensaje.
let userName = '';
function syncWelcome() {
  const w = $('welcome'), log = $(tab === 'work' ? 'logWork' : 'logChat');
  const show = (view === 'chat' || view === 'work') && !log.hidden && log.children.length === 0;
  if (show) {
    $('welTitle').textContent = userName ? 'Bienvenido, ' + userName : 'Bienvenido';
    $('welSub').textContent = tab === 'work' ? '¿Qué hacemos en este proyecto?' : '¿En qué te ayudo hoy?';
    $('welHint').textContent = tab === 'work' ? 'Escribe / para skills, @ para archivos y # para herramientas MCP.' : 'Escribe / para skills y # para herramientas MCP.';
  }
  w.hidden = !show;
}
const welcomeObserver = new MutationObserver(syncWelcome);
for (const id of ['logChat', 'logWork']) welcomeObserver.observe($(id), { childList: true, attributes: true, attributeFilter: ['hidden'] });
welcomeObserver.observe($('vChat'), { attributes: true, attributeFilter: ['hidden'] });
api.userName().then(r => { userName = String((r && r.name) || '').replace(/\.local$/i, ''); syncWelcome(); }).catch(() => {});
syncWelcome();
