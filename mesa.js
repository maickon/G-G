/* ==========================================================================
   GRIFOS E GÁRGULAS — mesa.js
   Mesa virtual. Trabalha com IDs de carta (a carta completa vem do JSON do
   baralho, indexado em INDICE). Dois modos:
     - OFFLINE (sem sala): montes/mão/campo locais, persistidos em localStorage.
     - ONLINE (em sala): baralhos COMPARTILHADOS no room; a mão/campo/estado de
       cada jogador ficam em players/<uid>. Comprar saca do baralho compartilhado.
   Depende de carta-render.js (renderizarCarta/ajustarFonte), ficha.js (Estado,
   alterarFichas, abrirModal) e sala.js (window.Sala, jogadorOnline).
   ========================================================================== */
'use strict';

const BARALHOS = [
  { cor: 'verde',    nome: 'Estalagem',   icone: '🍺', corTema: '#1a4a1a' },
  { cor: 'vermelho', nome: 'Perigo',      icone: '💀', corTema: '#4a1a1a' },
  { cor: 'azul',     nome: 'Magia',       icone: '🧙', corTema: '#1a2a4a' },
  { cor: 'amarelo',  nome: 'Ferreiro',    icone: '⚒️', corTema: '#4a3a0a' },
  { cor: 'dourado',  nome: 'Espólio',     icone: '💰', corTema: '#7a5c12' },
  { cor: 'laranja',  nome: 'Missão',      icone: '📜', corTema: '#a85a1a' },
  { cor: 'cinza',    nome: 'Contratempo', icone: '🕞', corTema: '#3f3f47' },
  { cor: 'roxo',     nome: 'Maldição',    icone: '👻', corTema: '#2d1a4a' },
  { cor: 'centro',   nome: 'Eldervair',   icone: '✨', corTema: '#1a1a0a' },
  { cor: 'objetivo', nome: 'Objetivo',    icone: '🏆', corTema: '#0a0a0a' }
];
const NOME_BARALHO = Object.fromEntries(BARALHOS.map(b => [b.cor, b.nome]));
const MAX_MAO = 7;
/* O campo só aceita cartas permanentes: Espólio, Equipamento, Missão e Maldição,
   no máximo 3 de cada tipo (12 no total). As demais cores resolvem na hora e
   não ficam em jogo. */
const CORES_CAMPO = ['dourado', 'amarelo', 'laranja', 'roxo'];
const MAX_POR_TIPO_CAMPO = 3;
const MAX_CAMPO = CORES_CAMPO.length * MAX_POR_TIPO_CAMPO;   // 12
const CHAVE_MESA = 'geg-mesa-v2';

const INDICE = {};        // id -> carta completa
const LISTAS = {};        // cor -> [ids] (baralho completo, da fonte estática)
let indiceCarregado = false;

const MesaEstado = {
  offlineCarregado: false,
  montes: {},             // OFFLINE: cor -> [ids]
  mao: [], campo: [],     // OFFLINE: [ids]
  revelada: null,         // id sacado aguardando destino
  detalhe: null,          // { id, origem:'mao'|'campo' }
  salaAtual: null         // último snapshot da sala (ONLINE)
};

let arraste = null;   // estado do drag-and-drop em andamento (ver iniciarArraste)

const qm = (sel) => document.querySelector(sel);
const online = () => (typeof Sala !== 'undefined' && Sala.emSala());
const resolver = (id) => INDICE[id] || null;
const corDe = (id) => { const c = resolver(id); return c ? c.tipo : null; };

/* ---------- Fontes de estado unificadas (ids) ---------- */
function jogadorAtual() { const s = MesaEstado.salaAtual; return (s && s.players) ? s.players[Sala.pid] : null; }
function minhaMao()  { if (online()) { const p = jogadorAtual(); return (p && p.mao)   ? p.mao   : []; } return MesaEstado.mao; }
function meuCampo()  { if (online()) { const p = jogadorAtual(); return (p && p.campo) ? p.campo : []; } return MesaEstado.campo; }
function qtdMonte(cor) {
  if (online()) { const s = MesaEstado.salaAtual; const d = s && s.decks && s.decks[cor]; return d ? Object.keys(d).length : 0; }
  return (MesaEstado.montes[cor] || []).length;
}
function contarCampoPorCor(cor) { return meuCampo().filter(x => corDe(x) === cor).length; }

/** Confere se uma carta pode ir para o campo (tipo permitido + cota de 3 por tipo). */
function podeIrParaCampo(id) {
  const cor = corDe(id);
  if (!CORES_CAMPO.includes(cor)) return { ok: false, motivo: 'Só Espólio, Equipamento, Missão e Maldição podem ficar no campo.' };
  if (contarCampoPorCor(cor) >= MAX_POR_TIPO_CAMPO) return { ok: false, motivo: 'O campo já tem ' + MAX_POR_TIPO_CAMPO + ' cartas de ' + (NOME_BARALHO[cor] || cor) + ' (máximo por tipo).' };
  return { ok: true };
}

/* ---------- Carregar índice/baralhos estáticos ---------- */
async function carregarIndice() {
  if (indiceCarregado) return;
  await Promise.all(BARALHOS.map(async (b) => {
    LISTAS[b.cor] = [];
    try {
      const d = await fetch('data/baralhos/' + b.cor + '.json').then(r => (r.ok ? r.json() : null));
      if (d && d.cartas) d.cartas.forEach(c => { if (c.id) { INDICE[c.id] = c; LISTAS[b.cor].push(c.id); } });
    } catch (e) { /* baralho ausente = vazio */ }
  }));
  indiceCarregado = true;
}
/** Conjunto {id:true} por cor — para o host inicializar os baralhos do room. */
function baralhosIniciaisSet() {
  const decks = {};
  BARALHOS.forEach(b => { const set = {}; (LISTAS[b.cor] || []).forEach(id => set[id] = true); decks[b.cor] = set; });
  return decks;
}

/* ---------- Offline (localStorage) ---------- */
function embaralhar(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
function persistirMesa() {
  if (online()) return;   // online mora no room
  try { localStorage.setItem(CHAVE_MESA, JSON.stringify({ montes: MesaEstado.montes, mao: MesaEstado.mao, campo: MesaEstado.campo })); } catch (e) {}
}
function lerMesaSalva() { try { return JSON.parse(localStorage.getItem(CHAVE_MESA)); } catch (e) { return null; } }
function carregarOffline() {
  const s = lerMesaSalva();
  if (s && s.montes) { MesaEstado.montes = s.montes; MesaEstado.mao = s.mao || []; MesaEstado.campo = s.campo || []; }
  else {
    MesaEstado.montes = {};
    BARALHOS.forEach(b => MesaEstado.montes[b.cor] = embaralhar((LISTAS[b.cor] || []).slice()));
    MesaEstado.mao = []; MesaEstado.campo = [];
  }
  MesaEstado.offlineCarregado = true;
}

/* ---------- Abrir / fechar ---------- */
async function abrirMesa() {
  await carregarIndice();
  if (!online() && !MesaEstado.offlineCarregado) carregarOffline();
  qm('#modal-mesa').hidden = false;
  document.body.classList.add('mesa-aberta');
  renderMesa();
}
function fecharMesa() { qm('#modal-mesa').hidden = true; document.body.classList.remove('mesa-aberta'); }

async function reiniciarMesa() {
  if (online()) { avisar('No modo multiplayer, os baralhos são compartilhados — não dá para reiniciar sozinho.'); return; }
  if (!(await confirmar('Reiniciar a mesa? Devolve todas as cartas aos baralhos e reembaralha.'))) return;
  try { localStorage.removeItem(CHAVE_MESA); } catch (e) {}
  MesaEstado.offlineCarregado = false;
  carregarOffline();
  renderMesa();
}

/* ---------- Devolver ao monte (offline) ---------- */
function devolverOffline(id) {
  const cor = corDe(id); if (!cor) return;
  if (!MesaEstado.montes[cor]) MesaEstado.montes[cor] = [];
  MesaEstado.montes[cor].push(id); embaralhar(MesaEstado.montes[cor]);
}

/* ---------- Comprar (clique no baralho) ---------- */
async function sacar(cor) {
  if (qtdMonte(cor) <= 0) { avisar('O baralho de ' + (NOME_BARALHO[cor] || cor) + ' está vazio.'); return; }
  let id;
  if (online()) { id = await Sala.sacarBaralho(cor); if (!id) { avisar('O baralho está vazio.'); return; } }
  else { id = MesaEstado.montes[cor].shift(); persistirMesa(); }
  MesaEstado.revelada = id;
  renderRevelacao();
}

/* Coloca a carta revelada no destino (livre: mão, campo ou devolver). */
async function colocarRevelada(destino) {
  const id = MesaEstado.revelada; if (!id) return;
  const nome = (resolver(id) || {}).nome || 'uma carta';
  if (destino === 'mao') {
    if (minhaMao().length >= MAX_MAO) { avisar('Mão cheia (' + MAX_MAO + '). Descarte uma carta antes.'); return; }
    if (online()) { await Sala.atualizarEstado({ mao: minhaMao().concat(id) }); await Sala.logar('comprou "' + nome + '" para a mão.'); }
    else { MesaEstado.mao.push(id); }
  } else if (destino === 'campo') {
    const v = podeIrParaCampo(id);
    if (!v.ok) { avisar(v.motivo); return; }
    if (online()) { await Sala.atualizarEstado({ campo: meuCampo().concat(id) }); await Sala.logar('jogou "' + nome + '" no campo.'); }
    else { MesaEstado.campo.push(id); }
  } else {
    if (online()) { await Sala.devolverBaralho(corDe(id), id); await Sala.logar('devolveu uma carta ao baralho.'); }
    else { devolverOffline(id); }
  }
  MesaEstado.revelada = null;
  qm('#mesa-revelacao').hidden = true;
  persistirMesa(); renderMesa();
}

/**
 * Move uma carta entre mão e campo (os dois sentidos), respeitando os limites.
 * Usada tanto pelos botões do detalhe quanto pelo drag-and-drop. NÃO renderiza —
 * quem chama decide quando re-renderizar (para não piscar durante o drag).
 */
async function moverEntreZonas(id, origem, destino) {
  if (origem === destino) return false;
  const nome = (resolver(id) || {}).nome || 'a carta';
  const semId = (lista) => lista.filter(x => x !== id);
  if (destino === 'campo') {
    const v = podeIrParaCampo(id);
    if (!v.ok) { avisar(v.motivo); return false; }
    if (online()) { await Sala.atualizarEstado({ mao: semId(minhaMao()), campo: meuCampo().concat(id) }); await Sala.logar('jogou "' + nome + '" no campo.'); }
    else { MesaEstado.mao = semId(MesaEstado.mao); MesaEstado.campo.push(id); }
  } else {
    if (minhaMao().length >= MAX_MAO) { avisar('Mão cheia (' + MAX_MAO + '). Descarte uma carta antes.'); return false; }
    if (online()) { await Sala.atualizarEstado({ campo: semId(meuCampo()), mao: minhaMao().concat(id) }); await Sala.logar('recolheu "' + nome + '" para a mão.'); }
    else { MesaEstado.campo = semId(MesaEstado.campo); MesaEstado.mao.push(id); }
  }
  persistirMesa();
  return true;
}

/* ---------- Ações de gerência (detalhe) ---------- */
async function acaoDetalhe(acao) {
  const d = MesaEstado.detalhe; if (!d) return;
  const id = d.id; const cor = corDe(id); const nome = (resolver(id) || {}).nome || 'a carta';
  const semId = (lista) => lista.filter(x => x !== id);

  if (d.origem === 'mao' && acao === 'descartar') {
    if (online()) { await Sala.atualizarEstado({ mao: semId(minhaMao()) }); await Sala.devolverBaralho(cor, id); await Sala.logar('descartou "' + nome + '".'); }
    else { MesaEstado.mao = semId(MesaEstado.mao); devolverOffline(id); }
    persistirMesa();
  } else if (d.origem === 'campo' && acao === 'destruir') {
    if (online()) { await Sala.atualizarEstado({ campo: semId(meuCampo()) }); await Sala.devolverBaralho(cor, id); await Sala.logar('destruiu "' + nome + '".'); }
    else { MesaEstado.campo = semId(MesaEstado.campo); devolverOffline(id); }
    persistirMesa();
  } else if (acao === 'campo' || acao === 'mao') {
    await moverEntreZonas(id, d.origem, acao);
  }
  MesaEstado.detalhe = null;
  qm('#mesa-detalhe').hidden = true;
  renderMesa();
}

/* ==========================================================================
   DRAG-AND-DROP (mão ↔ campo) — Pointer Events (funciona com mouse e toque).
   Um toque sem arrastar (abaixo do limiar) é tratado como TAP e abre o detalhe.
   ========================================================================== */
const LIMIAR_ARRASTE = 8;   // px de movimento para virar "arrasto" em vez de "toque"

function iniciarArraste(e, id, origem, el) {
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  arraste = { id, origem, el, startX: e.clientX, startY: e.clientY, moveu: false, ghost: null };
  el.setPointerCapture(e.pointerId);
  el.addEventListener('pointermove', moverArraste);
  el.addEventListener('pointerup', soltarArraste);
  el.addEventListener('pointercancel', cancelarArraste);
}

function moverArraste(e) {
  if (!arraste) return;
  const dx = e.clientX - arraste.startX, dy = e.clientY - arraste.startY;
  if (!arraste.moveu && Math.hypot(dx, dy) > LIMIAR_ARRASTE) {
    arraste.moveu = true;
    criarGhostArraste(arraste);
    document.body.classList.add('arrastando-carta');
  }
  if (arraste.moveu) {
    e.preventDefault();
    posicionarGhost(e.clientX, e.clientY);
    destacarZonaAlvo(zonaEm(e.clientX, e.clientY));
  }
}

async function soltarArraste(e) {
  if (!arraste) return;
  const a = arraste; arraste = null;
  limparListenersArraste(a, e.pointerId);
  document.body.classList.remove('arrastando-carta');
  destacarZonaAlvo(null);
  if (a.ghost) a.ghost.remove();
  a.el.classList.remove('mesa-carta-arrastada');

  if (!a.moveu) { abrirDetalhe(a.id, a.origem); return; }   // foi um toque, não um arrasto

  const zona = zonaEm(e.clientX, e.clientY);
  if (zona && zona !== a.origem) await moverEntreZonas(a.id, a.origem, zona);
  renderMesa();
}

function cancelarArraste(e) {
  if (!arraste) return;
  const a = arraste; arraste = null;
  limparListenersArraste(a, e.pointerId);
  document.body.classList.remove('arrastando-carta');
  destacarZonaAlvo(null);
  if (a.ghost) a.ghost.remove();
  renderMesa();
}

function limparListenersArraste(a, pointerId) {
  a.el.removeEventListener('pointermove', moverArraste);
  a.el.removeEventListener('pointerup', soltarArraste);
  a.el.removeEventListener('pointercancel', cancelarArraste);
  try { a.el.releasePointerCapture(pointerId); } catch (err) { /* já liberado */ }
}

/** Miniatura "fantasma" da carta que segue o dedo/cursor durante o arrasto. */
function criarGhostArraste(a) {
  const carta = resolver(a.id); if (!carta) return;
  const ghost = document.createElement('div');
  ghost.className = 'mesa-drag-ghost';
  const inner = document.createElement('div');
  ghost.appendChild(inner);
  document.body.appendChild(ghost);
  renderizarCarta(carta, inner);
  ajustarFonte(inner, carta);
  a.ghost = ghost;
  a.el.classList.add('mesa-carta-arrastada');
  posicionarGhost(a.startX, a.startY);
}
function posicionarGhost(x, y) {
  if (!arraste || !arraste.ghost) return;
  arraste.ghost.style.left = x + 'px';
  arraste.ghost.style.top = y + 'px';
}
/** Zona (mão/campo) sob o ponto informado, ou null. */
function zonaEm(x, y) {
  const el = document.elementFromPoint(x, y);
  if (!el) return null;
  if (el.closest('#mesa-mao-secao')) return 'mao';
  if (el.closest('#mesa-campo-secao')) return 'campo';
  return null;
}
function destacarZonaAlvo(zona) {
  const campo = qm('#mesa-campo-secao'), mao = qm('#mesa-mao-secao');
  if (campo) campo.classList.toggle('zona-alvo', zona === 'campo');
  if (mao) mao.classList.toggle('zona-alvo', zona === 'mao');
}

/* ==========================================================================
   RENDER
   ========================================================================== */
/** Assinatura leve do que a mesa mostra — evita re-render a cada ping. */
function assinaturaMesa() {
  return BARALHOS.map(b => qtdMonte(b.cor)).join(',') + '|' + minhaMao().join(',') + '|' + meuCampo().join(',');
}

function renderMesa() {
  qm('#mesa-fichas-valor').textContent = (typeof Estado !== 'undefined' && Estado.ficha) ? Estado.ficha.fichas : 0;
  renderBaralhos();
  renderZona('#mesa-campo-cartas', meuCampo(), 'campo');
  renderZona('#mesa-mao-cartas', minhaMao(), 'mao');
  qm('#mesa-campo-contador').textContent = meuCampo().length + '/' + MAX_CAMPO;
  qm('#mesa-mao-contador').textContent = minhaMao().length + '/' + MAX_MAO;
}

function renderBaralhos() {
  const cont = qm('#mesa-baralhos'); cont.innerHTML = '';
  BARALHOS.forEach(b => {
    const n = qtdMonte(b.cor);
    const vazio = n === 0;
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'mesa-deck' + (vazio ? ' vazio' : '');
    el.disabled = vazio;
    el.style.setProperty('--deck-cor', b.corTema);
    el.innerHTML =
      `<div class="mesa-deck-carta">
         <span class="mesa-deck-ic">${b.icone}</span>
         <span class="mesa-deck-nome">${b.nome}</span>
       </div>
       <span class="mesa-deck-contador">${n}</span>`;
    if (!vazio) el.addEventListener('click', () => sacar(b.cor));
    cont.appendChild(el);
  });
}

function renderZona(sel, ids, origem) {
  const cont = qm(sel); cont.innerHTML = '';
  if (!ids || !ids.length) {
    cont.innerHTML = `<p class="mesa-vazia">${origem === 'mao' ? 'Mão vazia.' : 'Nenhuma carta em jogo.'}</p>`;
    return;
  }
  const emLeque = origem === 'mao';
  const meio = (ids.length - 1) / 2;
  ids.forEach((id, i) => {
    const carta = resolver(id); if (!carta) return;
    const outer = document.createElement('div');
    outer.className = 'mesa-carta-mini' + (emLeque ? ' mesa-carta-leque' : '');
    if (emLeque) {
      // Leque estilo "cartas na mão": arco com rotação crescente da borda ao centro.
      const off = i - meio;
      outer.style.setProperty('--dx', (off * 30) + 'px');
      outer.style.setProperty('--rot', (off * 6) + 'deg');
      outer.style.setProperty('--dy', (Math.abs(off) * 5) + 'px');
      outer.style.zIndex = 10 + i;
    }
    const inner = document.createElement('div');
    outer.appendChild(inner);
    cont.appendChild(outer);
    renderizarCarta(carta, inner);
    ajustarFonte(inner, carta);
    outer.addEventListener('pointerdown', (e) => iniciarArraste(e, id, origem, outer));
  });
}

function renderRevelacao() {
  const carta = resolver(MesaEstado.revelada); if (!carta) return;
  const alvo = qm('#mesa-revelacao-carta'); alvo.innerHTML = '';
  const inner = document.createElement('div'); alvo.appendChild(inner);
  renderizarCarta(carta, inner); ajustarFonte(inner, carta);
  qm('#mesa-revelacao').hidden = false;
}

function abrirDetalhe(id, origem) {
  const carta = resolver(id); if (!carta) return;
  MesaEstado.detalhe = { id, origem };
  const alvo = qm('#mesa-detalhe-carta'); alvo.innerHTML = '';
  const inner = document.createElement('div'); alvo.appendChild(inner);
  renderizarCarta(carta, inner); ajustarFonte(inner, carta);

  const acoes = qm('#mesa-detalhe-acoes'); acoes.innerHTML = '';
  const btn = (txt, acao) => { const b = document.createElement('button'); b.className = 'btn-pedra'; b.textContent = txt; b.addEventListener('click', () => acaoDetalhe(acao)); return b; };
  if (origem === 'mao') {
    acoes.appendChild(btn('▶ Jogar no campo', 'campo'));
    acoes.appendChild(btn('♻ Descartar (→ baralho)', 'descartar'));
  } else {
    acoes.appendChild(btn('↩ Voltar para a mão', 'mao'));
    acoes.appendChild(btn('💥 Destruir (→ baralho)', 'destruir'));
  }
  qm('#mesa-detalhe').hidden = false;
}

/* ==========================================================================
   WIRING
   ========================================================================== */
function configurarMesa() {
  const btnAbrir = qm('#btn-baralhos');
  if (btnAbrir) btnAbrir.addEventListener('click', abrirMesa);

  qm('#mesa-fechar').addEventListener('click', fecharMesa);
  qm('#mesa-btn-ficha').addEventListener('click', fecharMesa);
  qm('#mesa-btn-ouro').addEventListener('click', () => { if (typeof abrirModal === 'function') abrirModal('#modal-ouro'); });
  qm('#mesa-fichas-menos').addEventListener('click', () => { if (typeof alterarFichas === 'function') { alterarFichas(-1); renderMesa(); } });
  qm('#mesa-fichas-mais').addEventListener('click', () => { if (typeof alterarFichas === 'function') { alterarFichas(1); renderMesa(); } });
  qm('#mesa-reiniciar').addEventListener('click', reiniciarMesa);

  qm('#mesa-rev-mao').addEventListener('click', () => colocarRevelada('mao'));
  qm('#mesa-rev-campo').addEventListener('click', () => colocarRevelada('campo'));
  qm('#mesa-rev-devolver').addEventListener('click', () => colocarRevelada('devolver'));

  qm('#mesa-detalhe-fechar').addEventListener('click', () => { MesaEstado.detalhe = null; qm('#mesa-detalhe').hidden = true; });
  qm('#mesa-detalhe-fundo').addEventListener('click', () => { MesaEstado.detalhe = null; qm('#mesa-detalhe').hidden = true; });

  // ONLINE: re-renderiza quando o room muda algo relevante (não a cada ping de presença)
  if (typeof Sala !== 'undefined') {
    Sala.onAtualizar((sala) => {
      MesaEstado.salaAtual = sala;
      if (qm('#modal-mesa').hidden) return;
      const sig = assinaturaMesa();
      if (sig === MesaEstado._sig) return;
      MesaEstado._sig = sig;
      renderMesa();
    });
  }

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (!qm('#mesa-detalhe').hidden) { MesaEstado.detalhe = null; qm('#mesa-detalhe').hidden = true; }
    else if (!qm('#mesa-revelacao').hidden) { /* exige escolha */ }
    else if (document.querySelector('.modal-ficha:not([hidden])')) { /* deixa o ficha.js fechar */ }
    else if (!qm('#modal-mesa').hidden) fecharMesa();
  });
}

/* Exposto para o sala-ui inicializar os baralhos do room (host). */
window.mesaCarregarIndice = carregarIndice;
window.mesaBaralhosIniciais = baralhosIniciaisSet;

document.addEventListener('DOMContentLoaded', configurarMesa);
