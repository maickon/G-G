/* ==========================================================================
   GRIFOS E GÁRGULAS — sala-ui.js
   Liga a UI do modal de Sala ao módulo Sala (sala.js). Depende de ficha.js
   (Estado.ficha, abrirModal) e de sala.js (window.Sala, jogadorOnline).
   ========================================================================== */
'use strict';

let ultimaSala = null;     // último snapshot do room (para espectar)
let espectarUid = null;    // jogador sendo espectado

function configurarSalaUI() {
  const q = (s) => document.querySelector(s);
  const btnSala = q('#btn-sala');
  if (btnSala && typeof abrirModal === 'function') {
    btnSala.addEventListener('click', () => { sincronizarNome(); abrirModal('#modal-sala'); renderSala(ultimaSala); });
  }

  q('#sala-btn-criar').addEventListener('click', async () => {
    sincronizarNome();
    limparErro();
    try {
      await Sala._pronto;
      const senha = q('#sala-senha-criar').value.trim();
      await Sala.criar(senha);
      // Host inicializa os baralhos COMPARTILHADOS da sala (a partir dos JSON estáticos)
      if (typeof mesaCarregarIndice === 'function') {
        await mesaCarregarIndice();
        await Sala.initBaralhos(mesaBaralhosIniciais());
      }
      if (typeof persistir === 'function') persistir();   // envia a ficha completa ao room
      q('#sala-senha-criar').value = '';
      // renderSala será chamado pelo onAtualizar
    } catch (e) { mostrarErro(e.message); }
  });

  q('#sala-btn-entrar').addEventListener('click', async () => {
    sincronizarNome();
    limparErro();
    try {
      await Sala._pronto;
      const codigo = q('#sala-codigo').value.trim().toUpperCase();
      const senha = q('#sala-senha-entrar').value.trim();
      if (!codigo) return mostrarErro('Informe o código da sala.');
      await Sala.entrar(codigo, senha);
      if (typeof persistir === 'function') persistir();   // envia a ficha completa ao room
      q('#sala-codigo').value = ''; q('#sala-senha-entrar').value = '';
    } catch (e) { mostrarErro(e.message); }
  });

  q('#sala-btn-sair').addEventListener('click', async () => { await Sala.sair(); });
  q('#sala-btn-excluir').addEventListener('click', async () => {
    if (!(await confirmar('Excluir a sala e todos os seus dados? Esta ação não pode ser desfeita.'))) return;
    await Sala.excluir();
  });

  // Espectar: fechar
  const eFechar = q('#espectar-fechar'); if (eFechar) eFechar.addEventListener('click', fecharEspectar);
  // Carta em tela cheia: fechar (✕ ou fundo)
  document.querySelectorAll('#modal-carta-cheia [data-cheia-fechar]').forEach(el => el.addEventListener('click', fecharCartaCheia));

  // Toda atualização de sala re-renderiza o painel.
  Sala.onAtualizar(renderSala);

  // Mostra o modo (Firebase real vs. teste local) na nota.
  Sala._pronto.then(() => {
    const n = q('.sala-nota'); if (!n) return;
    n.innerHTML = (Sala.modo === 'firebase')
      ? '🌐 <b>Conectado ao servidor</b> (Firebase) — jogue com amigos em qualquer aparelho.'
      : 'Modo de teste <b>local</b>: abra o jogo em <b>outra aba</b> para simular outro jogador na mesma sala.';
  });

  function sincronizarNome() {
    const f = (typeof Estado !== 'undefined' && Estado.ficha) ? Estado.ficha : null;
    const nome = (f && f.classe && f.classe !== 'Nenhum') ? f.classe : 'Jogador';
    Sala.defina(nome, f ? f.id : null);
  }
  function mostrarErro(msg) { const e = q('#sala-erro'); e.textContent = '⚠ ' + msg; e.hidden = false; }
  function limparErro() { q('#sala-erro').hidden = true; }
}

/* Renderiza o painel conforme dentro/fora de sala. */
function renderSala(sala) {
  const q = (s) => document.querySelector(s);
  const dentro = Sala.emSala();
  ultimaSala = sala;
  if (espectarUid && (!sala || !sala.players || !sala.players[espectarUid])) fecharEspectar();
  q('#sala-fora').hidden = dentro;
  q('#sala-dentro').hidden = !dentro;
  const badge = q('#sala-badge');
  if (badge) badge.hidden = !dentro;

  if (!dentro) return;
  q('#sala-codigo-valor').textContent = Sala.codigo || '—';
  q('#sala-btn-excluir').hidden = !Sala.souHost();

  if (!sala || !sala.players) return;

  // Roster (online primeiro)
  const players = Object.keys(sala.players).map(pid => Object.assign({ pid }, sala.players[pid]));
  players.sort((a, b) => (a.pid < b.pid ? -1 : (a.pid > b.pid ? 1 : 0)));   // ordem ESTÁVEL (não pula a cada ping)
  q('#sala-qtd').textContent = players.filter(jogadorOnline).length;
  const roster = q('#sala-roster'); roster.innerHTML = '';
  players.forEach(p => {
    const online = jogadorOnline(p);
    const ehHost = sala.meta && sala.meta.host === p.pid;
    const ehEu = p.pid === Sala.pid;
    const el = document.createElement('div');
    el.className = 'sala-jogador sala-jog-click' + (online ? '' : ' offline');
    el.innerHTML =
      `<span class="sala-jog-status" title="${online ? 'online' : 'offline'}"></span>
       <span class="sala-jog-nome">${escapar(p.nome || 'Jogador')}${ehEu ? ' (você)' : ''}</span>
       ${ehHost ? '<span class="sala-jog-host">host</span>' : ''}
       <span class="sala-jog-ver">ver 👁</span>`;
    el.addEventListener('click', () => abrirEspectar(p.pid));
    roster.appendChild(el);
  });

  // Log (mais recente embaixo)
  const log = q('#sala-log'); log.innerHTML = '';
  (sala.log || []).slice(-40).forEach(e => {
    const el = document.createElement('div');
    el.className = 'sala-log-linha';
    el.innerHTML = `<span class="sala-log-hora">${hora(e.ts)}</span> <b>${escapar(e.nome || 'Jogador')}</b> ${escapar(e.texto || '')}`;
    log.appendChild(el);
  });
  log.scrollTop = log.scrollHeight;

  // Se estou espectando alguém, atualiza a tela dele ao vivo.
  if (espectarUid && !q('#modal-espectar').hidden) renderEspectar();
}

/* ==========================================================================
   ESPECTAR — "Mesas dos Jogadores": lista todos, foca em status-base + cartas
   na mesa (sem habilidades). Cartas na mesa abrem em tela cheia ao clicar.
   ========================================================================== */
function abrirEspectar(uid) {
  espectarUid = uid || espectarUid;
  document.querySelector('#modal-espectar').hidden = false;
  const pronto = (typeof mesaCarregarIndice === 'function') ? mesaCarregarIndice() : Promise.resolve();
  pronto.then(renderEspectar);
}
function fecharEspectar() { const m = document.querySelector('#modal-espectar'); if (m) m.hidden = true; }

function renderEspectar() {
  const q = (s) => document.querySelector(s);
  const sala = ultimaSala;
  if (!sala || !sala.players || !Object.keys(sala.players).length) { fecharEspectar(); return; }

  const players = Object.keys(sala.players).map(pid => Object.assign({ pid }, sala.players[pid]))
    .sort((a, b) => (a.pid < b.pid ? -1 : 1));   // ordem estável
  if (!espectarUid || !sala.players[espectarUid]) espectarUid = players[0].pid;

  // Chips: todos os jogadores (clicar troca o selecionado)
  const chips = q('#espectar-chips'); chips.innerHTML = '';
  players.forEach(p => {
    const b = document.createElement('button');
    b.className = 'espectar-chip' + (p.pid === espectarUid ? ' sel' : '') + (jogadorOnline(p) ? '' : ' offline');
    b.innerHTML = `<span class="sala-jog-status"></span>${escapar(p.nome || 'Jogador')}`;
    b.addEventListener('click', () => { espectarUid = p.pid; renderEspectar(); });
    chips.appendChild(b);
  });

  const p = sala.players[espectarUid];
  q('#espectar-nome').textContent = (p.nome || 'Jogador') + (espectarUid === Sala.pid ? ' (você)' : '');

  // Status base (discreto, sem habilidades)
  const sinal = (n) => (n < 0 ? '−' : '+') + Math.abs(n);
  const dano = (p.dadoDano || '—') + (p.danoMod ? ' ' + sinal(p.danoMod) : '');
  const mov = (p.dadoMov || '—') + (p.movMod ? ' ' + sinal(p.movMod) : '');
  const tile = (l, v) => `<div class="espectar-tile"><span class="espectar-tile-v">${escapar(v)}</span><span class="espectar-tile-l">${l}</span></div>`;
  q('#espectar-status').innerHTML =
    tile('❤ PV', (p.pv != null ? p.pv : '—') + ' / ' + (p.pvMax != null ? p.pvMax : '—')) +
    tile('🛡 Defesa', p.defesa != null ? p.defesa : '—') +
    tile('⚔ Dano', dano) + tile('👣 Mov', mov) +
    tile('💰 Ouro', p.gold != null ? p.gold : '—') +
    tile('🎫 Fichas', p.fichas != null ? p.fichas : '—') +
    tile('⬆ Elevação', p.nivel != null ? p.nivel : 0);

  // Cartas na mesa (campo) — clicar abre em tela cheia
  const campo = p.campo || [];
  q('#espectar-campo-qtd').textContent = campo.length;
  const cc = q('#espectar-campo'); cc.innerHTML = '';
  if (!campo.length) cc.innerHTML = '<p class="mesa-vazia">Nenhuma carta na mesa.</p>';
  else campo.forEach(id => {
    const carta = (typeof INDICE !== 'undefined') ? INDICE[id] : null;
    if (!carta) return;
    const outer = document.createElement('div'); outer.className = 'mesa-carta-mini';
    const inner = document.createElement('div'); outer.appendChild(inner); cc.appendChild(outer);
    renderizarCarta(carta, inner); ajustarFonte(inner, carta);
    outer.addEventListener('click', () => verCartaCheia(id));
  });
}

/* Ver uma carta em tela cheia (somente leitura). */
function verCartaCheia(id) {
  const carta = (typeof INDICE !== 'undefined') ? INDICE[id] : null; if (!carta) return;
  const alvo = document.querySelector('#carta-cheia-alvo'); alvo.innerHTML = '';
  const inner = document.createElement('div'); alvo.appendChild(inner);
  renderizarCarta(carta, inner); ajustarFonte(inner, carta);
  document.querySelector('#modal-carta-cheia').hidden = false;
}
function fecharCartaCheia() { const m = document.querySelector('#modal-carta-cheia'); if (m) m.hidden = true; }

function escapar(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
function hora(ts) { const d = new Date(ts || Date.now()); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); }

document.addEventListener('DOMContentLoaded', configurarSalaUI);
