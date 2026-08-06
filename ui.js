/* ==========================================================================
   GRIFOS E GÁRGULAS — ui.js
   Diálogos PRÓPRIOS do sistema (substituem alert()/confirm() nativos).
   window.confirmar(msg) -> Promise<bool>   |   window.avisar(msg) -> Promise
   Carregado antes dos demais scripts. Depende do #modal-dialogo no HTML.
   ========================================================================== */
'use strict';

let _dlgResolve = null;

function _abrirDialogo(msg, comCancelar, okLabel) {
  const m = document.querySelector('#modal-dialogo');
  if (!m) { // fallback defensivo
    const ok = comCancelar ? window.confirm(msg) : (window.alert(msg), true);
    return Promise.resolve(ok);
  }
  document.querySelector('#dialogo-msg').textContent = msg;
  document.querySelector('#dialogo-cancelar').hidden = !comCancelar;
  document.querySelector('#dialogo-ok').textContent = okLabel || 'OK';
  m.hidden = false;
  return new Promise((res) => { _dlgResolve = res; });
}
function _fecharDialogo(valor) {
  const m = document.querySelector('#modal-dialogo');
  if (m) m.hidden = true;
  const r = _dlgResolve; _dlgResolve = null;
  if (r) r(valor);
}

/** Confirmação (OK/Cancelar) → true/false. */
function confirmar(msg, okLabel) { return _abrirDialogo(msg, true, okLabel || 'Confirmar'); }
/** Aviso (só OK). */
function avisar(msg) { return _abrirDialogo(msg, false, 'OK'); }

document.addEventListener('DOMContentLoaded', () => {
  const ok = document.querySelector('#dialogo-ok');
  const cancelar = document.querySelector('#dialogo-cancelar');
  const fundo = document.querySelector('#modal-dialogo .modal-dialogo-fundo');
  if (ok) ok.addEventListener('click', () => _fecharDialogo(true));
  if (cancelar) cancelar.addEventListener('click', () => _fecharDialogo(false));
  if (fundo) fundo.addEventListener('click', () => _fecharDialogo(false));
  document.addEventListener('keydown', (e) => {
    if (document.querySelector('#modal-dialogo') && !document.querySelector('#modal-dialogo').hidden && e.key === 'Escape') _fecharDialogo(false);
  });
});

window.confirmar = confirmar;
window.avisar = avisar;
