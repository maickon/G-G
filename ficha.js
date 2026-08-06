/* ==========================================================================
   GRIFOS E GÁRGULAS — ficha.js
   Lógica da Ficha do Personagem (página index.html).
   Layout otimizado para celular: tela única + modais (ouro, habilidades, regras).
   JavaScript puro (ES6+). Estado em memória (sem localStorage).
   ========================================================================== */

'use strict';

/* --------------------------------------------------------------------------
   ESTADO
   -------------------------------------------------------------------------- */
const Estado = {
  personagens: [],
  ficha: {
    id: null, classe: 'Nenhum', emoji: '❓',
    pvMaxBase: 0, defesaBase: 0,
    pvMax: 0, pvAtual: 0, defesa: 0,
    dadoDano: 'd6', dadoMov: 'd6',
    danoMod: 0, movMod: 0,
    nivel: 0, gold: 300, fichas: 0,
    habilidades: []
  }
};

const CUSTO_DADO = { d4: 1, d6: 2, d8: 3, d10: 5, d12: 7 };

/* --------------------------------------------------------------------------
   UTILIDADES
   -------------------------------------------------------------------------- */
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

/** Aplica animação de "flash" (feedback visual de mudança de valor). */
function flash(el) {
  if (!el) return;
  el.classList.remove('flash');
  void el.offsetWidth;
  el.classList.add('flash');
}

/* --------------------------------------------------------------------------
   INICIALIZAÇÃO
   -------------------------------------------------------------------------- */
async function iniciar() {
  montarReferenciaRegras();
  configurarModais();
  configurarApp();          // PWA: service worker, instalar, resetar
  try {
    Estado.personagens = await fetch('data/personagens.json').then(r => r.json());
    montarListaPersonagens();
    configurarFicha();
    const salvo = carregarSalvo();   // restaura a última ficha salva neste aparelho
    if (salvo && salvo.id) restaurarFicha(salvo);
  } catch (err) {
    const aviso = $('#aviso-erro');
    aviso.hidden = false;
    aviso.textContent =
      '⚠ Não foi possível carregar data/personagens.json. Rode um servidor local ' +
      '("python -m http.server" ou Live Server) e acesse via http://localhost. Detalhe: ' + err.message;
    console.error(err);
  }
}

/* ==========================================================================
   PWA + PERSISTÊNCIA (localStorage)
   ========================================================================== */
const CHAVE_SALVAR = 'geg-ficha';
let promptInstalar = null;   // guarda o evento beforeinstallprompt

/** Salva a ficha atual no aparelho (chamado após cada mudança) e, se em sala, no room. */
function persistir() {
  try { localStorage.setItem(CHAVE_SALVAR, JSON.stringify(Estado.ficha)); } catch (e) { /* storage cheio/indisponível */ }
  if (typeof Sala !== 'undefined' && Sala.emSala()) {
    const f = Estado.ficha;
    const nome = (f.classe && f.classe !== 'Nenhum') ? f.classe : 'Jogador';
    Sala.nome = nome;
    Sala.atualizarEstado({
      nome, personagem: f.id, classe: f.classe,
      pv: f.pvAtual, pvMax: f.pvMax, defesa: f.defesa,
      dadoDano: f.dadoDano, dadoMov: f.dadoMov, danoMod: f.danoMod, movMod: f.movMod,
      gold: f.gold, fichas: f.fichas, nivel: f.nivel
    });
  }
}
/** Lê a ficha salva (ou null). */
function carregarSalvo() {
  try { return JSON.parse(localStorage.getItem(CHAVE_SALVAR)); } catch (e) { return null; }
}

/** Reaplica uma ficha salva na tela (personagem + valores editados). */
function restaurarFicha(s) {
  const p = Estado.personagens.find(x => x.id === s.id);
  Object.assign(Estado.ficha, s);
  if (p) {
    Estado.ficha.habilidades = p.habilidades || [];   // habilidades sempre vêm do JSON (frescas)
    $('#hero-sel-texto').textContent = p.nome;
    $('#classe-personagem').textContent = Estado.ficha.classe || p.nome;
    const avatar = $('#avatar-personagem');
    avatar.innerHTML = ''; avatar.textContent = p.emoji;
    const img = new Image();
    img.onload = () => { avatar.innerHTML = ''; avatar.appendChild(img); };
    img.onerror = () => { avatar.textContent = p.emoji; };
    img.alt = p.nome;
    img.src = 'assets/personagens/' + (p.imagem || p.id + '.png');
    renderizarHabilidades(Estado.ficha.habilidades);
  }
  $('#stat-defesa').textContent = Estado.ficha.defesa;
  $('#stat-dado-dano').value = Estado.ficha.dadoDano;
  $('#stat-dado-mov').value = Estado.ficha.dadoMov;
  $('#nivel-valor').textContent = Estado.ficha.nivel;
  atualizarPV();
  atualizarNivelBonus();
  atualizarDanoBonus();
  atualizarMovEfetivo();
  atualizarGold(false);
  atualizarFichas();
  atualizarPP();
}

/** Configura service worker, botão de instalar e botão de resetar. */
function configurarApp() {
  // Service worker (offline + instalação) — só funciona em https ou localhost
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  }

  // Botão de instalar (aparece quando o navegador permite instalar)
  const btnInst = $('#btn-instalar');
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    promptInstalar = e;
    if (btnInst) btnInst.hidden = false;
  });
  window.addEventListener('appinstalled', () => {
    promptInstalar = null;
    if (btnInst) btnInst.hidden = true;
  });
  if (btnInst) btnInst.addEventListener('click', async () => {
    if (!promptInstalar) {
      alert('Para instalar: abra o menu do navegador e toque em "Adicionar à tela inicial".');
      return;
    }
    promptInstalar.prompt();
    await promptInstalar.userChoice;
    promptInstalar = null;
    btnInst.hidden = true;
  });

  // Botão de resetar (apaga os dados salvos e recarrega)
  const btnReset = $('#btn-resetar');
  if (btnReset) btnReset.addEventListener('click', async () => {
    if (!(await confirmar('Resetar a ficha? Isso apaga os dados salvos neste aparelho.'))) return;
    try { localStorage.removeItem(CHAVE_SALVAR); } catch (e) {}
    location.reload();
  });
}

/* ==========================================================================
   SELETOR DE PERSONAGEM
   ========================================================================== */
/** Monta a listagem visual de personagens (cards) dentro do modal de seleção. */
function montarListaPersonagens() {
  const cont = $('#lista-personagens');
  cont.innerHTML = '';
  Estado.personagens.forEach(p => {
    const habs = (p.habilidades || []).map(h =>
      `<button class="pj-hab-toggle" type="button">
         <span class="pj-hab-nome">${h.nome}</span>
         <span class="badge badge-${h.tipo.toLowerCase()}">${h.tipo}</span>
         <span class="pj-hab-seta" aria-hidden="true">▾</span>
       </button>
       <div class="pj-hab-desc" hidden>${h.descricao}</div>`
    ).join('');
    const card = document.createElement('div');
    card.className = 'pj-card';
    card.dataset.id = p.id;
    card.innerHTML =
      `<div class="pj-card-nome">${p.nome}</div>
       <div class="pj-card-img"><span class="pj-card-emoji">${p.emoji}</span></div>
       <div class="pj-card-stats4">
         <div class="pj-stat4"><span class="v">${p.pv_base}</span><span class="l">PV</span></div>
         <div class="pj-stat4"><span class="v">${p.defesa_base}</span><span class="l">Def</span></div>
         <div class="pj-stat4"><span class="v">${p.dado_dano}</span><span class="l">Dano</span></div>
         <div class="pj-stat4"><span class="v">${p.dado_mov}</span><span class="l">Mov</span></div>
       </div>
       <div class="pj-card-habs">${habs}</div>`;
    const img = new Image();
    img.onload = () => { const box = card.querySelector('.pj-card-img'); if (box) { box.innerHTML = ''; box.appendChild(img); img.classList.add('pj-card-foto'); } };
    img.alt = p.nome;
    img.src = 'assets/personagens/' + (p.imagem || p.id + '.png');
    cont.appendChild(card);
  });
}

function configurarFicha() {
  // Cards de personagem: clicar no nome da habilidade expande/encolhe;
  // clicar em qualquer outra parte do card seleciona o personagem.
  $('#lista-personagens').addEventListener('click', (e) => {
    const toggle = e.target.closest('.pj-hab-toggle');
    if (toggle) {
      const desc = toggle.nextElementSibling;
      const abrir = desc.hasAttribute('hidden');
      desc.toggleAttribute('hidden', !abrir);
      toggle.classList.toggle('aberto', abrir);
      return;
    }
    const card = e.target.closest('.pj-card');
    if (card && card.dataset.id) { selecionarPersonagem(card.dataset.id); fecharModais(); }
  });

  $$('.btn-pedra[data-attr]').forEach(btn => {
    btn.addEventListener('click', () => {
      const attr = btn.dataset.attr;
      const delta = parseInt(btn.dataset.delta, 10);
      if (attr === 'pvMax') {
        Estado.ficha.pvMax = Math.max(0, Estado.ficha.pvMax + delta);
        Estado.ficha.pvAtual = Math.min(Estado.ficha.pvAtual, Estado.ficha.pvMax);
        atualizarPV();
        flash($('#stat-pvmax'));
      } else if (attr === 'defesa') {
        Estado.ficha.defesa = Math.max(0, Estado.ficha.defesa + delta);
        $('#stat-defesa').textContent = Estado.ficha.defesa;
        flash($('#stat-defesa'));
      }
      atualizarPP();
      persistir();
    });
  });

  $('#stat-dado-dano').addEventListener('change', (e) => {
    Estado.ficha.dadoDano = e.target.value;
    atualizarDanoBonus();
    atualizarPP();
    persistir();
  });
  $('#stat-dado-mov').addEventListener('change', (e) => {
    Estado.ficha.dadoMov = e.target.value;
    atualizarMovEfetivo();
    atualizarPP();
    persistir();
  });

  // Modificadores permanentes de Dado (dano/movimento) — magias azuis, etc.
  $$('.btn-mod').forEach(btn => {
    btn.addEventListener('click', () => alterarMod(btn.dataset.mod, parseInt(btn.dataset.delta, 10)));
  });

  // Controles de PV (dano/cura rápidos)
  $$('.btn-pv').forEach(btn => {
    btn.addEventListener('click', () => ajustarPV(parseInt(btn.dataset.delta, 10)));
  });

  // Elevação (aplica o bônus automaticamente à ficha)
  $('#nivel-menos').addEventListener('click', () => alterarNivel(-1));
  $('#nivel-mais').addEventListener('click', () => alterarNivel(1));

  // Ouro
  $('#gold-add').addEventListener('click', () => ajustarGold(+lerGoldInput()));
  $('#gold-gastar').addEventListener('click', () => ajustarGold(-lerGoldInput()));
  $$('.btn-pedra[data-gold]').forEach(btn => {
    btn.addEventListener('click', () => ajustarGold(parseInt(btn.dataset.gold, 10)));
  });

  // Fichas
  $('#fichas-menos').addEventListener('click', () => alterarFichas(-1));
  $('#fichas-mais').addEventListener('click', () => alterarFichas(1));

  atualizarFichas();
  atualizarGold(false);
}

/** Carrega os dados base de um personagem e preenche a ficha. */
function selecionarPersonagem(id) {
  const p = Estado.personagens.find(x => x.id === id);
  if (!p) return;

  const f = Estado.ficha;
  f.id = p.id;
  f.classe = p.nome;
  f.emoji = p.emoji;
  f.pvMaxBase = p.pv_base;
  f.defesaBase = p.defesa_base;
  f.pvMax = p.pv_base;
  f.pvAtual = p.pv_base;
  f.defesa = p.defesa_base;
  f.dadoDano = p.dado_dano;
  f.dadoMov = p.dado_mov;
  f.habilidades = p.habilidades || [];

  // Resets ao trocar de personagem
  f.nivel = 0;
  f.gold = 300;
  f.fichas = 0;
  f.danoMod = 0;
  f.movMod = 0;

  $('#classe-personagem').textContent = p.nome;
  $('#hero-sel-texto').textContent = p.nome;
  const avatar = $('#avatar-personagem');
  avatar.innerHTML = '';
  avatar.textContent = p.emoji;   // fallback imediato
  const img = new Image();
  img.onload = () => { avatar.innerHTML = ''; avatar.appendChild(img); };
  img.onerror = () => { avatar.textContent = p.emoji; };
  img.alt = p.nome;
  img.src = 'assets/personagens/' + (p.imagem || p.id + '.png');

  $('#stat-defesa').textContent = f.defesa;
  $('#stat-dado-dano').value = f.dadoDano;
  $('#stat-dado-mov').value = f.dadoMov;
  $('#nivel-valor').textContent = f.nivel;

  atualizarPV();
  atualizarNivelBonus();
  atualizarDanoBonus();
  atualizarMovEfetivo();
  atualizarGold(false);
  atualizarFichas();
  renderizarHabilidades(f.habilidades);
  atualizarPP();
  persistir();
}

/* ---------- PV ---------- */
function atualizarPV() {
  const f = Estado.ficha;
  $('#stat-pvmax').textContent = f.pvMax;
  atualizarBarraPV();
}
function atualizarBarraPV() {
  const f = Estado.ficha;
  const pct = f.pvMax > 0 ? (f.pvAtual / f.pvMax) * 100 : 0;
  const barra = $('#pv-barra');
  barra.style.width = pct + '%';
  if (pct > 50) barra.style.background = 'var(--verde-vida)';
  else if (pct >= 25) barra.style.background = 'var(--amarelo-vida)';
  else barra.style.background = 'var(--vermelho-vida)';
  $('#pv-texto').textContent = f.pvAtual + ' / ' + f.pvMax;
}
/** Dano/cura rápidos: ajusta o PV atual entre 0 e o máximo. */
function ajustarPV(delta) {
  const f = Estado.ficha;
  f.pvAtual = Math.max(0, Math.min(f.pvMax, f.pvAtual + delta));
  atualizarBarraPV();
  flash($('#pv-texto'));
  persistir();
}

/* ---------- PP ---------- */
const CUSTO_TIER = { 1: 2, 2: 4, 3: 7, 4: 11 };   // custo de PP por Tier de habilidade
function atualizarPP() {
  const f = Estado.ficha;
  const custoHab = f.habilidades.reduce((s, h) => s + (CUSTO_TIER[h.tier] || 0), 0);
  const pp =
    (f.pvMax - 40) / 10 +
    (f.defesa - 2) +
    (CUSTO_DADO[f.dadoDano] || 0) +
    (CUSTO_DADO[f.dadoMov] || 0) +
    custoHab;
  const el = $('#stat-pp');
  el.textContent = Math.round(pp);
  flash(el);
}

/* ---------- Modificadores permanentes de Dado (dano/movimento) ---------- */
/** Formata um inteiro com sinal explícito: 0 → "+0", 2 → "+2", -1 → "−1". */
function fmtMod(n) { return (n < 0 ? '−' : '+') + Math.abs(n); }

/** Ajusta o modificador permanente de dano ou de movimento (magias azuis etc.). */
function alterarMod(tipo, delta) {
  const f = Estado.ficha;
  if (tipo === 'dano') { f.danoMod += delta; atualizarDanoBonus(); flash($('#dano-mod')); }
  else                 { f.movMod  += delta; atualizarMovEfetivo(); flash($('#mov-mod')); }
  persistir();
}

/** Movimento efetivo = dado + modificador. */
function atualizarMovEfetivo() {
  const f = Estado.ficha;
  $('#mov-mod').textContent = fmtMod(f.movMod);
  const el = $('#mov-efetivo');
  el.textContent = f.movMod !== 0 ? `= ${f.dadoMov} ${fmtMod(f.movMod)}` : '';
}

/* ---------- Elevação (auto-aplicada à ficha) + modificador de dano ---------- */
/** Dano efetivo = dado + bônus de Elevação (nível×2, máx 10) + modificador permanente. */
function atualizarDanoBonus() {
  const f = Estado.ficha;
  $('#dano-mod').textContent = fmtMod(f.danoMod);
  const flat = Math.min(f.nivel * 2, 10) + f.danoMod;
  const el = $('#dano-bonus');
  el.textContent = flat !== 0 ? `= ${f.dadoDano} ${fmtMod(flat)}` : '';
}
function alterarNivel(delta) {
  const f = Estado.ficha;
  f.nivel = Math.max(0, f.nivel + delta);
  $('#nivel-valor').textContent = f.nivel;
  flash($('#nivel-valor'));
  // Aplica o bônus de PV máximo imediatamente à ficha
  f.pvMax = f.pvMaxBase + f.nivel * 10;
  f.pvAtual = Math.min(f.pvAtual, f.pvMax);
  atualizarPV();
  atualizarNivelBonus();
  atualizarDanoBonus();
  atualizarPP();
  flash($('#stat-pvmax'));
  persistir();
}
function atualizarNivelBonus() {
  const f = Estado.ficha;
  const bonusDano = Math.min(f.nivel * 2, 10);
  const bonusPv = f.nivel * 10;
  const el = $('#nivel-bonus');
  el.textContent = f.nivel > 0 ? `+${bonusDano}d · +${bonusPv}pv` : 'Elevação';
}

/* ---------- Ouro ---------- */
function lerGoldInput() {
  const v = parseInt($('#gold-input').value, 10);
  return isNaN(v) ? 0 : v;
}
function ajustarGold(delta) {
  const f = Estado.ficha;
  const novo = f.gold + delta;
  if (novo < 0) { piscarGold(); return; }   // não pode ficar negativo
  f.gold = novo;
  atualizarGold(true);
  persistir();
}
function atualizarGold(anima) {
  const v = Estado.ficha.gold;
  const tile = $('#gold-valor');
  const modal = $('#gold-valor-modal');
  if (tile) tile.textContent = v;
  if (modal) modal.textContent = v;
  if (anima) { flash(tile); flash(modal); }
}
function piscarGold() {
  [$('#gold-valor'), $('#gold-valor-modal')].forEach(el => {
    if (!el) return;
    el.classList.remove('piscar');
    void el.offsetWidth;
    el.classList.add('piscar');
  });
}

/* ---------- Fichas ---------- */
function alterarFichas(delta) {
  Estado.ficha.fichas = Math.max(0, Estado.ficha.fichas + delta);
  atualizarFichas();
  flash($('#fichas-valor'));
  persistir();
}
function atualizarFichas() {
  $('#fichas-valor').textContent = Estado.ficha.fichas;
}

/* ---------- Habilidades ---------- */
function renderizarHabilidades(habs) {
  const cont = $('#lista-habilidades');
  cont.innerHTML = '';
  if (!habs || habs.length === 0) {
    cont.innerHTML = '<p class="vazio">Sem habilidades.</p>';
    return;
  }
  habs.forEach(h => {
    const div = document.createElement('div');
    div.className = 'habilidade';
    const badgeClasse = 'badge-' + h.tipo.toLowerCase();
    div.innerHTML =
      `<div class="habilidade-nome">${h.nome}
         <span class="badge ${badgeClasse}">${h.tipo}</span>
       </div>
       <div class="habilidade-desc">${h.descricao}</div>`;
    cont.appendChild(div);
  });
}

/* ==========================================================================
   MODAIS (ouro, habilidades, regras)
   ========================================================================== */
function configurarModais() {
  $('#btn-abrir-personagens').addEventListener('click', () => abrirModal('#modal-personagens'));
  $('#btn-ouro').addEventListener('click', () => abrirModal('#modal-ouro'));
  $('#btn-habilidades').addEventListener('click', () => abrirModal('#modal-habilidades'));
  $('#btn-regras').addEventListener('click', () => abrirModal('#modal-regras'));

  // Fechar: clique no ✕, no fundo escuro, ou tecla ESC
  $$('.modal-ficha [data-fechar]').forEach(el => {
    el.addEventListener('click', () => fecharModais());
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') fecharModais();
  });
}
function abrirModal(sel) {
  fecharModais();
  const m = $(sel);
  if (!m) return;
  m.hidden = false;
  document.body.classList.add('modal-aberto');
}
function fecharModais() {
  $$('.modal-ficha').forEach(m => { m.hidden = true; });
  document.body.classList.remove('modal-aberto');
}

/* ---------- Referência rápida (acordeão) ---------- */
function montarReferenciaRegras() {
  const regras = [
    [
      'Como começar',
      `
      <p>Para iniciar uma partida, primeiro:</p>
      <p>1. <b>Personagem</b>: Escolha uma das cartas de personagem para jogar.</p>
      <p>2. <b>Selecione um pino</b>: Use um pino para representar o seu personagem no tabuleiro.</p>
      <p>3. <b>Posicione</b>: Todos os personagens começam na casa de número 1.</p>
      <p>4. <b>Iniciativa</b>: Role 1 d20 para decidir a ordem em que cada jogador começa o seu turno.</p>
      <p><b>Observação</b>: Nenhum jogador pode atacar outro jogador antes de realizar o primeiro movimento do jogo.</p>
      `
    ],
    [
      'Estrutura do Turno',
      `
      <p>No seu turno você faz:</p>
      <p>1. <b>Movimento</b>: Role o dado de movimento e avance as casas.</p>
      <p>2. <b>Ação de ataque</b>: Use o ataque comum (dano descrito na ficha) ou sua habilidade especial.</p>
      <p>3. <b>Efeito da Casa</b>: Resolva a carta da cor da casa onde parou.</p>
      <p><b>Observação</b>: Você pode se mover antes ou depois do ataque. Só pode atacar oponentes na mesma casa ou adjacentes.</p>
      `
    ],

    [
      'Como o Combate Funciona',
      `
      <p>Atacante rola o dado de dano. A defesa do alvo reduz o valor.</p>
      <p>Resultado = PV perdidos (mínimo 1).</p>
      <p><b>Dano</b> passa pela defesa. <b>Perda de vida</b> ignora a defesa.</p>
      <p>Alcance padrão: mesma casa ou adjacente (1 casa), salvo habilidades.</p>
      `
    ],

    [
      'Usando Habilidades',
      `
      <p><b>Passiva</b>: Sempre ativa, sem necessidade de declarar.</p>
      <p><b>Especial</b>: Substitui o ataque normal e consome 2 fichas de passagem.</p>
      `
    ],

    [
      'Cartas — Tipos',
      `
      <p><b>Instantânea</b>: Pode ser usada a qualquer momento.</p>
      <p><b>Espontânea</b>: Apenas no seu turno.</p>
      <p><b>Resolução</b>: Ativa ao parar na casa e retorna ao baralho.</p>
      <p><b>Permanente</b>: Permanece em campo após uso.</p>
      `
    ],

    [
      'Limite de Cartas na Mão',
      `
      <p>Máximo de 7 cartas na mão (exceto Missões e Maldições).</p>
      <p>Máximo de 3 cartas permanentes em campo.</p>
      <p>Se exceder mais de 7 cartas nas mãos, descarte 1 carta imediatamente.</p>
      `
    ],

    [
      'Cartas em Campo',
      `
      <p>Cartas permanentes permanecem em campo após uso.</p>
      <p>Ativam efeito imediatamente ao entrar.</p>
      <p>Máximo de 3 permanentes de cada tipo.</p>
      <p><b>Troca</b>: Devolva para a mão (exceto maldição e missão) e jogue outra (apenas no seu turno).</p>
      <p><b>OBSERVAÇÃO</b>: Se você não tiver cartas nas mãos para trocar, não poderá devolver a parmanete para a sua mão.</p>
      `
    ],

    [
      'Fichas de Passagem — Usos',
      `
      <p>1 ficha = 100 gold (troca livre).</p>
      <p>Habilidades especiais custam 2 fichas.</p>
      <p>Entrada em Eldervair custa 3 fichas.</p>
      `
    ],

    [
      'Entrada e Saída em Eldervair',
      `
      <p>Entrada só na jogada seguinte após cair em casa vermelha.</p>
      <p>Custo: 3 fichas de passagem.</p>
      <p>Ao sair, recebe +1 de elevação.</p>
      `
    ],

    [
      'Regra de Cobrança (Dívida)',
      `
      <p>Se não puder pagar:</p>
      <p>1. Converta fichas (1 = 100 gold).</p>
      <p>2. Descarte 1 carta aleatória por 100 gold restante.</p>
      <p>3. <b>Sem cartas</b>: cada 100 gold vira 1d6 de dano direto (ignora defesa).</p>
      `
    ],

    [
      'Elevação — Subir de Nível',
      `
      <p><b>Cada volta</b>: +1 elevação = +2 dano permanente e +10 PV máximo.</p>
      <p><b>Retroceder a volta</b>: -1 elevação = -2 dano permanente e -10 PV máximo.</p>
      <p><b>Máximo de dano:</b> +10 (5 voltas).</p>
      <p>PV máximo não tem limite.</p>
      `
    ],

    [
      'Negociações entre jogadores',
      `
      <p>Qualquer jogador a qualquer momento pode trocar ou fechar negócios com outro jogador.</p>
      <p><b>O que pode ser negociado</b></p>
      <p>Compra e venda de fichas de passagem.</p>
      <p>Compra e venda de cartas de espólios ou equipamentos.</p>
      <p><b>OBSERVAÇÃO</b>: As cartas a serem negociadas precisam estar nas mãos dos jogadores e não em campo.</p>
      `
    ],

    [
      'Regras especiais',
      `
      <p>Após fazer o seu movimento e parar numa casa, se alguma habilidade lhe colocar em outra casa você não desencadeia nenhum ganho por parar na nova casa exceto se a carta que faz a habilidade diz explicitamente ao contrário.</p>
      <p><b>Ataque corpor a corpo</b>: É qualquer ataque onde o seu alvo está na mesma casa que você ou uma casa visinha (adjacente) a frente ou atrás de você.</p>
      <p><b>Ataque a distância X</b>: É qualquer ataque que afeta um alvo até X quadrados de distância.</p>
      <p><b>Imunidade a Maldição</b>: Caso um personagem seja imune a maldição, mesmo assim as cartas de madição ficam com ele, elas apenas não funcionam contra ele.</p>
      <p><b>Oponentes adjacentes</b>: São oponentes que estão a apenas uma casa ao lado da sua, seja na sua frente ou atrás.</p>
      <p><b>1x/turno</b>: São habilidades que você usa uma única vez a qualquer momento e só pode usar novamente a partir do seu próximo turno.</p>
      <p><b>Roubo entre personagens</b>: Quando um personagem roubar gold do outro. Caso o personagem não tenha gold, o roubo não da em nada. Pois o alvo não tem gold.</p>
      `
    ],

    [
      'Objetivos — Vitória',
      `
      <p>Objetivos só podem ser concluídos após o 4º turno.</p>
      <p><b>Ao cumprir</b>: revele e declare vitória.</p>
      <p><b>Alternativa</b>: último sobrevivente vence.</p>
      `
    ]
  ];

  const cont = $('#referencia-regras');
  regras.forEach(([titulo, texto]) => {
    const det = document.createElement('details');
    det.innerHTML = `<summary>${titulo}</summary><div class="conteudo-regra">${texto}</div>`;
    cont.appendChild(det);
  });
}

document.addEventListener('DOMContentLoaded', iniciar);
