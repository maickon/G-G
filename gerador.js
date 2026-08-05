/* ==========================================================================
   GRIFOS E GÁRGULAS — gerador.js
   MOTOR DE TEMPLATES (novo modelo de 9 cores).
   Lê data/cartas-motor.json: uma tabela de `niveis` (valores por Leve→Extremo)
   e, por cor, `efeitos` com `template` contendo ${variáveis}. O motor
   substitui as variáveis pelo valor do nível (ou por `vars` inline) e gera
   lotes equilibrados por cor.

   Implementação em etapas — Etapa 1: fundação + Verde, Vermelho, Cinza.
   ========================================================================== */

'use strict';

/* --------------------------------------------------------------------------
   ESTADO
   -------------------------------------------------------------------------- */
const Estado = {
  motor: null,   // JSON completo (niveis, niveis_amplificados, cores)
  fila: []       // cartas na fila de impressão
};

const ESCALAS = ['leve', 'moderado', 'forte', 'extremo'];
const ESCALA_LABEL = { leve: 'Leve', moderado: 'Moderado', forte: 'Forte', extremo: 'Extremo' };

/* Raridade derivada do nível, com cor própria. */
const RARIDADE = {
  leve:     { label: 'Comum',    cor: '#8a8f98' },
  moderado: { label: 'Incomum',  cor: '#3ba55d' },
  forte:    { label: 'Raro',     cor: '#4f8bff' },
  extremo:  { label: 'Lendário', cor: '#e0902a' }
};

/* Identidade visual por cor (ícone, cor de destaque, nome curto). */
const COR_VISUAL = {
  verde:    { icone: '🍺', accent: '#4fd07a', nome: 'Estalagem' },
  vermelho: { icone: '💀', accent: '#ff6b6b', nome: 'Perigo' },
  azul:     { icone: '🧙', accent: '#5f9bff', nome: 'Magia' },
  amarelo:  { icone: '⚒️', accent: '#f0c65a', nome: 'Ferreiro' },
  dourado:  { icone: '💰', accent: '#e6c15a', nome: 'Espólio' },
  laranja:  { icone: '📜', accent: '#ff9a4a', nome: 'Missão' },
  cinza:    { icone: '🕞', accent: '#b9c0c7', nome: 'Contratempo' },
  roxo:     { icone: '👻', accent: '#b98cff', nome: 'Maldição' },
  centro:   { icone: '✨', accent: '#f0d67a', nome: 'Eldervair' },
  objetivo: { icone: '🏆', accent: '#e6c15a', nome: 'Objetivo' }
};

/* Quantidade base sugerida por cor (pré-preenchida ao escolher). */
const BASE_QTD = {
  verde: 12, vermelho: 12, azul: 14, amarelo: 12, dourado: 10,
  laranja: 10, cinza: 10, roxo: 10, centro: 8, objetivo: 18
};

/* Frases de ambientação (flavor) por cor. */
const FLAVORS = { 
  verde,
  vermelho,
  azul,
  amarelo,
  dourado,
  laranja,
  cinza,
  roxo,
  centro,
  objetivo
};

/* --------------------------------------------------------------------------
   UTILIDADES
   -------------------------------------------------------------------------- */
const $ = (sel) => document.querySelector(sel);
function sortear(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
function embaralhar(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
function cruzar(as, bs) {
  const out = [];
  as.forEach(a => bs.forEach(b => out.push([a, b])));
  return out;
}
function escHtml(s) {
  return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}
/** Deixa a primeira letra maiúscula (toda descrição começa com maiúscula). */
function capitalizar(s) { s = String(s); return s.charAt(0).toUpperCase() + s.slice(1); }

/** Converte "Espada Élfica" → "espada-elfica" (nome de arquivo de imagem por carta). */
function slug(s) {
  return String(s).toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')   // remove acentos
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

/** Clareia (delta>0) ou escurece (delta<0) uma cor hex. */
function ajustarCor(hex, delta) {
  hex = String(hex).replace('#', '');
  if (hex.length === 3) hex = hex.split('').map(c => c + c).join('');
  const clamp = (v) => Math.max(0, Math.min(255, Math.round(v + delta)));
  const h = (v) => v.toString(16).padStart(2, '0');
  return '#' + h(clamp(parseInt(hex.slice(0, 2), 16))) + h(clamp(parseInt(hex.slice(2, 4), 16))) + h(clamp(parseInt(hex.slice(4, 6), 16)));
}

/**
 * O CORAÇÃO DO MOTOR: resolve um template substituindo cada ${var}.
 * Prioridade: 1) `vars` inline do efeito (pode ser texto fixo ou mapa por nível);
 *             2) a tabela de níveis (valor numérico/string do nível atual).
 * Variáveis não encontradas ficam como estão (ex.: escolhas feitas em jogo).
 */
function resolverTemplate(template, nivel, vars, tabelaNiveis) {
  const resolvido = String(template).replace(/\$\{(\w+)\}/g, (match, chave) => {
    if (vars && vars[chave] != null) {
      const v = vars[chave];
      if (v && typeof v === 'object') return (v[nivel] != null ? v[nivel] : match);
      return v;
    }
    const linha = tabelaNiveis[nivel];
    if (linha && linha[chave] != null) return linha[chave];
    return match;
  });
  return pluralizar(resolvido);
}

/**
 * Resolve marcadores de plural "palavra(s)" / "palavra(is)" conforme o número
 * que os precede: "1 carta(s)" → "1 carta"; "2 carta(s)" → "2 cartas";
 * "1 nível(is)" → "1 nível"; "2 nível(is)" → "2 níveis". Números não-1 (ou
 * expressões como "todas as") vão para o plural.
 */
function pluralizar(texto) {
  return texto.replace(/(\d+|todas as|todos os)\s+([A-Za-zÀ-úçÇ]+)\((s|is)\)/g, (m, num, base, suf) => {
    if (parseInt(num, 10) === 1) return `${num} ${base}`;            // singular
    if (suf === 'is') return `${num} ${base.replace(/l$/, 'is')}`;    // nível → níveis
    return `${num} ${base}s`;                                        // carta → cartas
  });
}

/** Retorna o mapa de efeitos de uma cor — do pool compartilhado se `usa_pool`. */
function efeitosDe(cfg) {
  if (cfg.usa_pool && Estado.motor[cfg.usa_pool]) return Estado.motor[cfg.usa_pool].efeitos;
  return cfg.efeitos;
}

/**
 * Escolhe o nome da carta com consistência ao efeito: se a cor tem `nomes_tema`
 * e o efeito tem `tema`, sorteia um nome do grupo temático (ex.: efeito de arma
 * só recebe nome de arma). Senão, cai na lista `nomes` genérica.
 */
function nomeDaCarta(cfg, ef, efeitoKey) {
  // tema = ef.tema (agrupa vários efeitos) OU a própria chave do efeito (padrão)
  const tema = (ef && ef.tema) || efeitoKey;
  if (cfg.nomes_tema && tema && cfg.nomes_tema[tema]) return sortear(cfg.nomes_tema[tema]);
  if (cfg.nomes && cfg.nomes.length) return sortear(cfg.nomes);
  return '';
}

/**
 * Injeta as listas de nomes (declaradas em nomes.js) dentro do motor,
 * resolvendo os TOKENS do cartas-motor.json. Cada `nomes` (string) e cada
 * valor de `nomes_tema` (string) é trocado pela lista real do registro NOMES.
 */
function hidratarNomes(motor) {
  const reg = (typeof NOMES !== 'undefined') ? NOMES : {};
  Object.values(motor.cores).forEach(cfg => {
    if (typeof cfg.nomes === 'string') cfg.nomes = reg[cfg.nomes] || [];
    if (cfg.nomes_tema) {
      Object.keys(cfg.nomes_tema).forEach(k => {
        const tok = cfg.nomes_tema[k];
        if (typeof tok === 'string') cfg.nomes_tema[k] = reg[tok] || [];
      });
    }
  });
}

/* --------------------------------------------------------------------------
   INICIALIZAÇÃO
   -------------------------------------------------------------------------- */
async function iniciar() {
  try {
    const [motor, personagens] = await Promise.all([
      fetch('data/cartas-motor.json').then(r => r.json()),
      fetch('data/personagens.json').then(r => r.json())
    ]);
    Estado.motor = motor;
    Estado.personagens = personagens;
    hidratarNomes(Estado.motor);   // injeta as listas de nomes (nomes.js) nos tokens do JSON
    montarSeletorCores();
    configurarGerador();
  } catch (err) {
    const aviso = $('#aviso-erro');
    aviso.hidden = false;
    aviso.textContent =
      '⚠ Não foi possível carregar data/cartas-motor.json. Rode um servidor local ' +
      '("python -m http.server" ou Live Server) e acesse via http://localhost. Detalhe: ' + err.message;
    console.error(err);
  }
}

/** Popula o <select> de cores a partir do que existe no JSON (cresce por etapa). */
function montarSeletorCores() {
  const sel = $('#sel-tipo-carta');
  sel.innerHTML = '';
  Object.keys(Estado.motor.cores).forEach(cor => {
    const opt = document.createElement('option');
    opt.value = cor;
    opt.textContent = Estado.motor.cores[cor].rotulo;
    sel.appendChild(opt);
  });
  // baralhos especiais (estrutura própria)
  [['personagens', '👤 Personagens']].forEach(([v, t]) => {
    const opt = document.createElement('option');
    opt.value = v; opt.textContent = t; sel.appendChild(opt);
  });
}

/** Quantidade padrão sugerida por tipo (personagens = total de classes). */
function qtdPadrao(tipo) {
  if (tipo === 'personagens') return (Estado.personagens || []).length || 12;
  return BASE_QTD[tipo] || 10;
}

function configurarGerador() {
  const selTipo = $('#sel-tipo-carta');
  selTipo.addEventListener('change', () => { $('#qtd-cartas').value = qtdPadrao(selTipo.value); });
  $('#qtd-cartas').value = qtdPadrao(selTipo.value);

  // Modo de geração: em "checagem" a quantidade é definida pelos efeitos da cor.
  $('#sel-modo-geracao').addEventListener('change', aplicarModoGeracao);
  aplicarModoGeracao();

  $('#btn-gerar').addEventListener('click', gerarLote);
  $('#btn-exportar').addEventListener('click', exportarImpressao);
  $('#btn-salvar-json').addEventListener('click', exportarBaralhoJSON);
  $('#btn-limpar-fila').addEventListener('click', () => { Estado.fila = []; renderizarFila(); });

  $('#modal-fechar').addEventListener('click', fecharModal);
  $('#modal-fundo').addEventListener('click', fecharModal);
  $('#modal-prev').addEventListener('click', () => navModal(-1));
  $('#modal-next').addEventListener('click', () => navModal(1));
  document.addEventListener('keydown', (e) => {
    if ($('#modal-preview').hidden) return;
    if (e.key === 'Escape') fecharModal();
    else if (e.key === 'ArrowLeft') navModal(-1);
    else if (e.key === 'ArrowRight') navModal(1);
  });

  renderizarFila();
}

/* ==========================================================================
   GERAÇÃO EM LOTE (equilibrada) usando o motor de templates
   ========================================================================== */
/** Habilita/desabilita o campo de quantidade conforme o modo e ajusta a dica. */
function aplicarModoGeracao() {
  const checagem = $('#sel-modo-geracao').value === 'checagem';
  const qtd = $('#qtd-cartas');
  qtd.disabled = checagem;
  qtd.style.opacity = checagem ? 0.5 : 1;
  $('#dica-modo').textContent = checagem
    ? 'Checagem: gera exatamente 1 carta para cada tipo de efeito da cor selecionada (na escala mais forte), com uma etiqueta indicando qual efeito é — ideal para revisar as regras carta a carta.'
    : 'Gera o conjunto sorteando categorias e escalas de forma equilibrada e adiciona à Fila de Impressão. Você pode gerar várias cores e acumular tudo numa mesma impressão.';
}

function gerarLote() {
  const tipo = $('#sel-tipo-carta').value;
  const modo = $('#sel-modo-geracao').value;   // 'impressao' | 'checagem'
  let n = parseInt($('#qtd-cartas').value, 10);
  if (isNaN(n) || n < 1) n = qtdPadrao(tipo);
  n = Math.min(n, 90);

  Estado.fila = [];   // "Gerar Lote" sempre limpa a fila antes de gerar

  if (tipo === 'personagens') {
    const lista = Estado.personagens || [];
    for (let i = 0; i < n; i++) Estado.fila.push(cartaPersonagem(lista[i % lista.length]));
  } else if (tipo === 'passagem') {
    for (let i = 0; i < n; i++) Estado.fila.push({ tipoCartao: 'passagem' });
  } else {
    const cfg = Estado.motor.cores[tipo];
    const escolhas = (modo === 'checagem') ? poolChecagem(cfg) : enumerarEscolhas(tipo, cfg, n);
    escolhas.forEach(es => {
      const carta = montarCarta(tipo, cfg, es);
      enriquecerVisual(carta);
      if (modo === 'checagem') carta.etiqueta = etiquetaDe(cfg, es);
      Estado.fila.push(carta);
    });
  }
  renderizarFila();
}

/**
 * Pool de CHECAGEM: exatamente 1 carta por tipo de efeito (mecânica) da cor,
 * em ordem e sem embaralhar. Efeitos com escala variável usam a mais forte;
 * efeitos com `variantes` (eixo categórico) usam a 1ª variante como amostra.
 */
function poolChecagem(cfg) {
  if (cfg.modo === 'objetivo_recompensa') {
    const recKey = Object.keys(cfg.recompensas)[0];
    return Object.keys(cfg.objetivos).map(objKey => {
      const obj = cfg.objetivos[objKey];
      return { modo: 'objetivo_recompensa', objetivo: objKey, recompensa: recKey,
               variante: obj.variantes ? obj.variantes[0] : null, nivel: obj.tier };
    });
  }
  if (cfg.modo === 'alcance') {
    const alcKey = Object.keys(cfg.alcances)[0];
    const out = [];
    ['nocivos', 'positivos'].forEach(valencia => {
      Object.keys(cfg.efeitos[valencia] || {}).forEach(efKey =>
        out.push({ modo: 'alcance', valencia, efeito: efKey, alcance: alcKey, nivel: 'forte' }));
    });
    return out;
  }
  if (cfg.modo === 'objetivo_vitoria') return poolObjetivo(cfg);   // já é 1 por efeito

  const efeitos = efeitosDe(cfg);
  return Object.keys(efeitos).map(efKey => {
    const ef = efeitos[efKey];
    return { modo: 'generico', efeito: efKey, nivel: ef.severidade || 'forte',
             variante: ef.variantes ? ef.variantes[0] : null };
  });
}

/** Texto curto indicando o tipo de efeito da carta (usado no modo checagem). */
function etiquetaDe(cfg, es) {
  if (es.modo === 'objetivo_recompensa') {
    const o = cfg.objetivos[es.objetivo] || {};
    return o.label || es.objetivo;
  }
  if (es.modo === 'alcance') {
    const ef = (cfg.efeitos[es.valencia] || {})[es.efeito] || {};
    return (es.valencia === 'nocivos' ? '☠ ' : '✨ ') + (ef.label || es.efeito);
  }
  if (es.modo === 'objetivo_vitoria') {
    const ef = cfg.efeitos[es.efeito] || {};
    return (ef.grupo ? ef.grupo + ' · ' : '') + (ef.nome || es.efeito);
  }
  const ef = efeitosDe(cfg)[es.efeito] || {};
  return ef.label || es.efeito;
}

/**
 * FASE 0 — Exporta a fila atual como um baralho .json (um id por carta).
 * O arquivo baixado deve ser salvo em `data/baralhos/<cor>.json` e servirá de
 * base estática para o ambiente virtual (mesa/mão/campo), sem depender do motor.
 */
function exportarBaralhoJSON() {
  if (!Estado.fila.length) { alert('A fila está vazia. Gere um lote antes de salvar o baralho.'); return; }
  const tipo = $('#sel-tipo-carta').value;
  const cartas = Estado.fila.map((c, i) =>
    Object.assign({ id: `${tipo}-${String(i + 1).padStart(3, '0')}` }, c));
  const payload = {
    baralho: tipo,
    total: cartas.length,
    geradoEm: new Date().toISOString(),
    cartas
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${tipo}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** Monta o objeto de uma carta de personagem a partir do personagens.json. */
function cartaPersonagem(p) {
  return {
    tipoCartao: 'personagem',
    id: p.id, nome: p.nome, frase: p.frase || '', emoji: p.emoji,
    cor: p.cor || '#3a3a4a', imagem: p.imagem,
    pv: p.pv_base, defesa: p.defesa_base, dano: p.dado_dano, mov: p.dado_mov,
    habilidades: p.habilidades || []
  };
}

/**
 * Lista equilibrada para N cartas. Monta um "pool" com todos os átomos
 * (efeito × nível × variante) e cicla embaralhado, cobrindo tudo de forma
 * uniforme. Regras por efeito:
 *   - `severidade` fixa  → usa sempre esse nível (raridade intrínseca);
 *   - `variantes` (eixo categórico, ex.: cor do exílio) → gera 1 por variante.
 */
function enumerarEscolhas(cor, cfg, n) {
  let pool;
  if (cfg.modo === 'objetivo_recompensa') pool = poolLaranja(cfg);
  else if (cfg.modo === 'alcance') pool = poolCentro(cfg);
  else if (cfg.modo === 'objetivo_vitoria') pool = poolObjetivo(cfg);
  else pool = poolGenerico(cfg);
  const emb = embaralhar(pool);
  const out = [];
  for (let i = 0; i < n; i++) out.push(emb[i % emb.length]);
  return out;
}

/** Pool genérico: efeito × nível × variante (respeitando severidade fixa). */
function poolGenerico(cfg) {
  const efeitos = efeitosDe(cfg);
  const pool = [];
  Object.keys(efeitos).forEach(efeito => {
    const ef = efeitos[efeito];
    const niveis = ef.severidade ? [ef.severidade] : ESCALAS;
    const variantes = ef.variantes ? ef.variantes : [null];
    niveis.forEach(nivel => variantes.forEach(variante =>
      pool.push({ modo: 'generico', efeito, nivel, variante })));
  });
  return pool;
}

/** Pool da Missão: objetivo (com tier próprio) × recompensa × variante. */
function poolLaranja(cfg) {
  const pool = [];
  Object.keys(cfg.objetivos).forEach(objKey => {
    const obj = cfg.objetivos[objKey];
    const variantes = obj.variantes ? obj.variantes : [null];
    Object.keys(cfg.recompensas).forEach(recKey => {
      variantes.forEach(v => pool.push({ modo: 'objetivo_recompensa', objetivo: objKey, recompensa: recKey, variante: v, nivel: obj.tier }));
    });
  });
  return pool;
}

/** Pool do Eldervair: valência (nociva/positiva) × efeito × alcance × nível. */
function poolCentro(cfg) {
  const pool = [];
  ['nocivos', 'positivos'].forEach(valencia => {
    const efs = cfg.efeitos[valencia] || {};
    Object.keys(efs).forEach(efKey => {
      Object.keys(cfg.alcances).forEach(alcKey => {
        ESCALAS.forEach(nivel => pool.push({ modo: 'alcance', valencia, efeito: efKey, alcance: alcKey, nivel }));
      });
    });
  });
  return pool;
}

/** Pool dos Objetivos de vitória: cada objetivo é uma carta fixa. */
function poolObjetivo(cfg) {
  return Object.keys(cfg.efeitos).map(efKey => ({
    modo: 'objetivo_vitoria', efeito: efKey, nivel: cfg.efeitos[efKey].nivel || 'forte'
  }));
}

/* --- Montagem por modo --- */
function montarCarta(cor, cfg, es) {
  if (es.modo === 'objetivo_recompensa') return montarLaranja(cor, cfg, es);
  if (es.modo === 'alcance') return montarCentro(cor, cfg, es);
  if (es.modo === 'objetivo_vitoria') return montarObjetivo(cor, cfg, es);
  return montarGenerico(cor, cfg, es);
}

/** Carta de Objetivo de vitória: condição fixa + selo de turno 4. */
function montarObjetivo(cor, cfg, es) {
  const ef = cfg.efeitos[es.efeito];
  const texto = resolverTemplate(ef.template, es.nivel, ef.vars, Estado.motor.niveis);
  return {
    tipo: cor, corTema: cfg.cor_tema, bordaOuro: true,
    nome: ef.nome || es.efeito,
    subtipo: ef.grupo || '',
    gatilho: ef.grupo || null,
    tipoExibido: cfg.tipo_carta_fixo || cfg.rotulo,
    escalaLabel: ESCALA_LABEL[es.nivel] || '',
    texto: capitalizar(texto),
    rodapeFixo: cfg.rodape_fixo || null,
    corRodape: (COR_VISUAL[cor] ? COR_VISUAL[cor].nome : ''),
    chaveArte: [`${cor}/${slug(ef.nome || es.efeito)}`, `${cor}/${es.efeito}`, cor]
  };
}

/** Carta padrão: 1 efeito resolvido no nível (com custo e timing, se houver). */
function montarGenerico(cor, cfg, es) {
  const ef = efeitosDe(cfg)[es.efeito];
  const tabela = cfg.escala === 'amplificada' ? Estado.motor.niveis_amplificados : Estado.motor.niveis;

  let vars = ef.vars;
  if (es.variante != null && ef.eixo) vars = Object.assign({}, ef.vars, { [ef.eixo]: es.variante });

  let corpo = resolverTemplate(ef.template, es.nivel, vars, tabela);
  if (cfg.molde) corpo = cfg.molde.replace('${efeito}', corpo);

  // Custo: Amarelo usa "${preco} gold" (tabela comum/mágico por item); Dourado é "Grátis."
  let custo = null, mostraCusto = false;
  if (cfg.custo) {
    custo = cfg.custo;
    if (custo.includes('${preco}') && cfg.preco) {
      const grupo = ef.grupo_preco || 'comum';
      const tabelaPreco = cfg.preco[grupo] || cfg.preco.comum;
      custo = custo.replace('${preco}', tabelaPreco[es.nivel]);
    }
    mostraCusto = /gold/.test(custo);
  }

  // Timing (Azul): tipo exibido tipo "Instantânea · Azul"
  let tipoExibido = cfg.tipo_carta_fixo || cfg.rotulo;
  if (tipoExibido.includes('${timing}')) {
    const timing = ef.timing_fixo || sortear(['Instantânea', 'Espontânea']);
    tipoExibido = tipoExibido.replace('${timing}', timing);
  }

  const nome = nomeDaCarta(cfg, ef, es.efeito) || ef.label || cfg.rotulo || '';
  return {
    tipo: cor, corTema: cfg.cor_tema, bordaOuro: !!cfg.borda_ouro,
    nome, subtipo: ef.label || '', gatilho: ef.gatilho || null,
    tipoExibido, escalaLabel: ESCALA_LABEL[es.nivel] || '',
    texto: capitalizar(corpo), custo, mostraCusto,
    corRodape: (COR_VISUAL[cor] ? COR_VISUAL[cor].nome : ''),
    chaveArte: [`${cor}/${slug(nome)}`, `${cor}/${es.efeito}`, cor]
  };
}

/** Carta de Missão: objetivo + recompensa, ambos no tier do objetivo. */
function montarLaranja(cor, cfg, es) {
  const tabela = Estado.motor.niveis;
  const obj = cfg.objetivos[es.objetivo];
  const rec = cfg.recompensas[es.recompensa];
  let varsObj = obj.vars;
  if (es.variante != null && obj.eixo) varsObj = Object.assign({}, obj.vars, { [obj.eixo]: es.variante });
  const objTexto = capitalizar(resolverTemplate(obj.template, es.nivel, varsObj, tabela));
  const recTexto = capitalizar(resolverTemplate(rec.template, es.nivel, rec.vars, tabela));
  const nome = sortear(cfg.nomes) || cfg.rotulo || 'Missão';
  return {
    tipo: cor, corTema: cfg.cor_tema, bordaOuro: !!cfg.borda_ouro,
    nome, subtipo: obj.label || '', gatilho: null,
    tipoExibido: cfg.tipo_carta_fixo || cfg.rotulo, escalaLabel: ESCALA_LABEL[es.nivel] || '',
    linhas: [{ rotulo: 'OBJETIVO: ', texto: objTexto }, { rotulo: 'RECOMPENSA: ', texto: recTexto }],
    corRodape: (COR_VISUAL[cor] ? COR_VISUAL[cor].nome : ''),
    chaveArte: [`${cor}/${slug(nome)}`, `${cor}/${es.objetivo}`, cor]
  };
}

/** Carta do Eldervair: alcance + efeito (nocivo/positivo), escala amplificada. */
function montarCentro(cor, cfg, es) {
  const tabela = Estado.motor.niveis_amplificados;
  const ef = cfg.efeitos[es.valencia][es.efeito];
  const efTexto = resolverTemplate(ef.template, es.nivel, ef.vars, tabela);
  const alcanceTexto = cfg.alcances[es.alcance];
  const corpo = capitalizar(cfg.molde.replace('${alcance}', alcanceTexto).replace('${efeito}', efTexto));
  const nome = sortear(cfg.nomes) || cfg.rotulo || 'Eldervair';
  return {
    tipo: cor, corTema: cfg.cor_tema, bordaOuro: !!cfg.borda_ouro,
    nome, subtipo: ef.label || '',
    gatilho: es.valencia === 'nocivos' ? '☠ Nocivo' : '✨ Positivo',
    tipoExibido: cfg.tipo_carta_fixo || cfg.rotulo, escalaLabel: ESCALA_LABEL[es.nivel] || '',
    texto: corpo,
    corRodape: (COR_VISUAL[cor] ? COR_VISUAL[cor].nome : ''),
    chaveArte: [`${cor}/${slug(nome)}`, `${cor}/${es.valencia}`, cor]
  };
}

/** Metadados visuais: ícone, cor de destaque, gradiente, raridade, flavor. */
function enriquecerVisual(carta) {
  const vis = COR_VISUAL[carta.tipo] || { icone: '❓', accent: '#888', nome: '' };
  carta.iconeTipo = vis.icone;
  carta.nomeCurto = vis.nome.toUpperCase();
  carta.accent = vis.accent;
  carta.gradiente =
    `radial-gradient(circle at 50% 34%, ${vis.accent}66, ${carta.corTema} 62%), ` +
    `linear-gradient(160deg, rgba(255,255,255,.08), rgba(0,0,0,.55))`;
  const r = RARIDADE[(carta.escalaLabel || '').toLowerCase()] || RARIDADE.leve;
  carta.raridade = r.label;
  carta.raridadeCor = r.cor;
  carta.flavor = sortear(FLAVORS[carta.tipo] || ['']);
}

/* ==========================================================================
   RENDERIZAÇÃO DA CARTA (moldura ornamentada)
   ========================================================================== */
const CANTO_SVG =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E" +
  "%3Cg fill='none' stroke='%23e6c96a' stroke-width='3' stroke-linecap='round'%3E" +
  "%3Cpath d='M5 60 L5 22 Q5 5 22 5 L60 5'/%3E" +
  "%3Cpath d='M13 60 L13 26 Q13 13 26 13 L60 13' stroke='%23b8912f' stroke-width='2'/%3E" +
  "%3Cpath d='M5 22 Q12 20 13 27'/%3E%3Cpath d='M22 5 Q20 12 27 13'/%3E" +
  "%3C/g%3E%3Ccircle cx='7' cy='7' r='4.5' fill='%23e6c96a' stroke='%237a5c1e'/%3E%3C/svg%3E\")";

function renderizarCarta(carta, wrapper) {
  if (carta.tipoCartao === 'personagem') return renderizarPersonagem(carta, wrapper);
  if (carta.tipoCartao === 'passagem') return renderizarPassagem(carta, wrapper);
  wrapper.className = 'carta-wrapper';

  let corpo = '';
  if (carta.linhas) {
    corpo = carta.linhas
      .map(l => `<div><span class="linha-forte">${escHtml(l.rotulo)}</span>${escHtml(l.texto)}</div>`)
      .join('');
  } else if (carta.texto) {
    corpo = escHtml(carta.texto);
  }
  if (carta.rodapeFixo) corpo += `<div class="carta-selo">${escHtml(carta.rodapeFixo)}</div>`;
  if (carta.custo) corpo += `<div class="carta-custo">${escHtml(carta.custo)}</div>`;

  const tituloDivisor = carta.tipo === 'objetivo' ? 'CONDIÇÃO DE VITÓRIA' : 'EFEITO';
  const flavorHtml = carta.flavor
    ? `<div class="carta-flavor">${escHtml(carta.flavor)}</div>` : '';

  wrapper.innerHTML =
    `<div class="carta tipo-${carta.tipo}${carta.bordaOuro ? ' carta-epica' : ''}"
          style="--cor-tema:${carta.corTema}; --cor-accent:${carta.accent}; --cor-raridade:${carta.raridadeCor};">
       <span class="carta-canto canto-tl"></span>
       <span class="carta-canto canto-tr"></span>
       <span class="carta-canto canto-bl"></span>
       <span class="carta-canto canto-br"></span>

       <div class="carta-interior">
         <div class="carta-cabecalho">
           <div class="carta-icone-tipo">${carta.iconeTipo}</div>
           <div class="carta-titulo-bloco">
             <div class="carta-nome">${escHtml(carta.nome)}</div>
             <div class="carta-subtitulo">${escHtml(carta.nomeCurto)}</div>
           </div>
         </div>

         <div class="carta-arte" style="background-image:${carta.gradiente};">
           <span class="carta-arte-wm">${carta.iconeTipo}</span>
         </div>

         <div class="carta-tipo-linha">
           <span class="carta-tipo-gema">◈</span>
           <span>${escHtml(carta.tipoExibido)}</span>
         </div>

         <div class="carta-caixa-texto" style="--ft:${carta._ft || 1}">
           <div class="carta-divisor">${tituloDivisor}</div>
           <div class="carta-efeito">${corpo}</div>
           ${flavorHtml}
         </div>

         <div class="carta-rodape">
           <span>${escHtml(carta.escalaLabel || '')}</span>
           <span>${escHtml(carta.raridade)}</span>
           <span>${escHtml(carta.corRodape)}</span>
         </div>
       </div>
     </div>`;

  wrapper.querySelectorAll('.carta-canto').forEach(c => { c.style.backgroundImage = CANTO_SVG; });
  return carregarArte(wrapper.querySelector('.carta-arte'), carta.chaveArte);
}

/**
 * Ajusta a fonte da caixa de texto para o conteúdo caber SEM barra de rolagem
 * (na impressão a rolagem não funciona). Como a fonte usa cqw, o fator calculado
 * numa carta pequena vale proporcionalmente na prévia grande e na impressão.
 * Guarda o fator em carta._ft para reusar em todas as renderizações.
 */
function ajustarFonte(wrapper, carta) {
  const box = wrapper.querySelector('.carta-caixa-texto') || wrapper.querySelector('.pj-habilidades');
  if (!box) return;
  let ft = 1, guarda = 0;
  box.style.setProperty('--ft', ft);
  while (box.scrollHeight > box.clientHeight + 1 && ft > 0.5 && guarda < 24) {
    ft -= 0.05; guarda++;
    box.style.setProperty('--ft', ft.toFixed(2));
  }
  carta._ft = ft;
}

/* ==========================================================================
   CARTA DE PERSONAGEM (design próprio — atributos + habilidades)
   ========================================================================== */
function renderizarPersonagem(carta, wrapper) {
  wrapper.className = 'carta-wrapper';
  const accent = ajustarCor(carta.cor, 55);
  const escura = ajustarCor(carta.cor, -55);

  const habs = (carta.habilidades || []).map(h =>
    `<div class="pj-hab">
       <div class="pj-hab-top">
         <span class="pj-hab-nome">${escHtml(h.nome)}</span>
         <span class="pj-hab-badge t-${h.tipo.toLowerCase()}">${escHtml(h.tipo)}</span>
       </div>
       <div class="pj-hab-desc">${escHtml(h.descricao)}</div>
     </div>`).join('');

  wrapper.innerHTML =
    `<div class="carta carta-pj" style="--cor-tema:${carta.cor}; --cor-accent:${accent}; --cor-escura:${escura};">
       <span class="carta-canto canto-tl"></span>
       <span class="carta-canto canto-tr"></span>
       <span class="carta-canto canto-bl"></span>
       <span class="carta-canto canto-br"></span>
       <div class="carta-interior pj-interior">
         <div class="pj-cabecalho">
           <div class="pj-nome">${escHtml(carta.nome)}</div>
           <div class="pj-frase">${escHtml(carta.frase || '')}</div>
         </div>
         <div class="pj-arte">
           <span class="pj-fallback">${carta.emoji || '❓'}</span>
           <img class="pj-img" alt="${escHtml(carta.nome)}">
         </div>
         <div class="pj-stats">
           <div class="pj-stat"><span class="pj-stat-ic">❤️</span><span class="pj-stat-val">${carta.pv}</span><span class="pj-stat-lbl">VIDA</span></div>
           <div class="pj-stat"><span class="pj-stat-ic">🛡️</span><span class="pj-stat-val">${carta.defesa}</span><span class="pj-stat-lbl">DEFESA</span></div>
           <div class="pj-stat"><span class="pj-stat-ic">⚔️</span><span class="pj-stat-val">${carta.dano}</span><span class="pj-stat-lbl">DANO</span></div>
           <div class="pj-stat"><span class="pj-stat-ic">👣</span><span class="pj-stat-val">${carta.mov}</span><span class="pj-stat-lbl">MOV</span></div>
         </div>
         <div class="pj-habilidades" style="--ft:${carta._ft || 1}">${habs}</div>
       </div>
     </div>`;

  wrapper.querySelectorAll('.carta-canto').forEach(c => { c.style.backgroundImage = CANTO_SVG; });

  // Imagem do personagem (PNG transparente); fallback = emoji
  const arteEl = wrapper.querySelector('.pj-arte');
  const img = wrapper.querySelector('.pj-img');
  return new Promise((resolve) => {
    img.onload = () => { arteEl.classList.add('com-imagem'); resolve(); };
    img.onerror = () => { img.remove(); resolve(); };  // mantém o emoji
    img.src = 'assets/personagens/' + carta.imagem;
  });
}

/* ==========================================================================
   CARTA DE PASSAGEM (token de Ficha de Passagem)
   ========================================================================== */
function renderizarPassagem(carta, wrapper) {
  wrapper.className = 'carta-wrapper';
  wrapper.innerHTML =
    `<div class="carta carta-passagem">
       <span class="carta-canto canto-tl"></span>
       <span class="carta-canto canto-tr"></span>
       <span class="carta-canto canto-bl"></span>
       <span class="carta-canto canto-br"></span>
       <div class="carta-interior passagem-interior">
         <div class="passagem-nome">Ficha de Passagem</div>
         <svg class="passagem-moeda" viewBox="0 0 100 100" aria-hidden="true">
           <circle cx="50" cy="50" r="46" fill="#c9a84c" stroke="#6a4f16" stroke-width="3"/>
           <circle cx="42" cy="38" r="28" fill="#eecf74" opacity="0.55"/>
           <circle cx="50" cy="50" r="37" fill="none" stroke="#7a5c1e" stroke-width="2"/>
           <path d="M50 24 L56.5 40 L73 40 L59.5 51 L64.5 68 L50 58 L35.5 68 L40.5 51 L27 40 L43.5 40 Z" fill="#6a4f16"/>
           <circle cx="50" cy="49" r="6" fill="#3a2c0e"/>
         </svg>
         <div class="passagem-usos">
           <div>1 Ficha = 100 gold</div>
           <div>Booster de carta (+1 escala)</div>
           <div>Boost tático (máx 2/turno)</div>
         </div>
       </div>
     </div>`;
  wrapper.querySelectorAll('.carta-canto').forEach(c => { c.style.backgroundImage = CANTO_SVG; });
  return Promise.resolve();
}

/** Carrega a arte de assets/cartas/ em cascata; mantém o fundo procedural se falhar. */
function carregarArte(arteEl, chaves) {
  return new Promise((resolve) => {
    if (!arteEl || !chaves || !chaves.length) return resolve();
    let i = 0;
    const tentar = () => {
      if (i >= chaves.length) return resolve();   // esgotou: mantém o fundo procedural
      const src = 'assets/cartas/' + chaves[i] + '.png';
      const img = new Image();
      img.onload = () => {
        arteEl.style.backgroundImage = `url("${src}")`;
        arteEl.style.backgroundSize = 'cover';
        arteEl.style.backgroundPosition = 'center';
        arteEl.classList.add('com-imagem');
        resolve();
      };
      img.onerror = () => { i++; tentar(); };
      img.src = src;
    };
    tentar();
  });
}

/* ==========================================================================
   FILA DE IMPRESSÃO (folha branca) + MODAL
   ========================================================================== */
function renderizarFila() {
  const total = Estado.fila.length;
  const paginas = Math.max(1, Math.ceil(total / 9));
  $('#fila-contador').textContent =
    total === 0 ? '0 cartas na fila'
                : `${total} carta${total > 1 ? 's' : ''} na fila · ${paginas} folha${paginas > 1 ? 's' : ''} A4`;

  const grade = $('#grade-impressao');
  grade.innerHTML = '';
  if (total === 0) {
    grade.innerHTML = '<p class="grade-vazia">A fila está vazia. Gere um lote de cartas ao lado.</p>';
    return;
  }

  Estado.fila.forEach((carta, idx) => {
    const item = document.createElement('div');
    item.className = 'fila-item';

    const w = document.createElement('div');
    w.className = 'carta-wrapper';
    renderizarCarta(carta, w);
    item.appendChild(w);

    // Etiqueta do tipo de efeito (modo Checagem) — fora da carta, só para revisão
    if (carta.etiqueta) {
      const et = document.createElement('div');
      et.className = 'fila-etiqueta';
      et.textContent = carta.etiqueta;
      item.appendChild(et);
    }

    const lupa = document.createElement('button');
    lupa.className = 'btn-lupa';
    lupa.textContent = '🔍';
    lupa.title = 'Ver em tamanho grande';
    lupa.addEventListener('click', () => abrirModal(idx));
    item.appendChild(lupa);

    const rem = document.createElement('button');
    rem.className = 'btn-remover';
    rem.textContent = '✕';
    rem.title = 'Remover esta carta';
    rem.addEventListener('click', () => { Estado.fila.splice(idx, 1); renderizarFila(); });
    item.appendChild(rem);

    grade.appendChild(item);
    ajustarFonte(w, carta);   // agora que a carta está no DOM, ajusta a fonte pra caber
  });
}

/* --- Modal com navegação (setas ← →) --- */
function abrirModal(idx) {
  Estado.modalIdx = idx;
  renderModalAtual();
  $('#modal-preview').hidden = false;
}
function renderModalAtual() {
  const carta = Estado.fila[Estado.modalIdx];
  if (!carta) return;
  const alvo = $('#modal-carta');
  renderizarCarta(carta, alvo);
  ajustarFonte(alvo, carta);
  const cont = $('#modal-contador');
  if (cont) cont.textContent = `${Estado.modalIdx + 1} / ${Estado.fila.length}`;
}
function navModal(dir) {
  if ($('#modal-preview').hidden || Estado.fila.length === 0) return;
  Estado.modalIdx = (Estado.modalIdx + dir + Estado.fila.length) % Estado.fila.length;
  renderModalAtual();
}
function fecharModal() { $('#modal-preview').hidden = true; }

/* ==========================================================================
   EXPORTAÇÃO / IMPRESSÃO (9 cartas por A4)
   ========================================================================== */
async function exportarImpressao() {
  if (Estado.fila.length === 0) {
    alert('A fila de impressão está vazia. Gere um lote de cartas antes de exportar.');
    return;
  }
  const area = $('#area-impressao');
  area.innerHTML = '';
  const artes = [];   // promessas de carregamento das imagens
  for (let i = 0; i < Estado.fila.length; i += 9) {
    const grupo = Estado.fila.slice(i, i + 9);
    const pagina = document.createElement('div');
    pagina.className = 'pagina';
    grupo.forEach(carta => {
      const w = document.createElement('div');
      w.className = 'carta-wrapper';
      artes.push(renderizarCarta(carta, w));
      pagina.appendChild(w);
    });
    area.appendChild(pagina);
  }
  // Espera TODAS as artes carregarem antes de imprimir — senão o PDF sai só com o ícone
  await Promise.all(artes);
  window.print();
}

document.addEventListener('DOMContentLoaded', iniciar);
