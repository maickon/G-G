/* ==========================================================================
   GRIFOS E GÁRGULAS — carta-render.js
   Renderizador de cartas AUTÔNOMO, usado pela MESA (index.html).
   Consome o JSON de carta já "enriquecido" (o mesmo que o gerador exporta):
   nome, tipo, corTema, accent, gradiente, iconeTipo, nomeCurto, tipoExibido,
   texto/linhas, custo, escalaLabel, raridade, raridadeCor, corRodape, chaveArte.
   Espelha o render do gerador para o visual ficar idêntico. Carregado só aqui,
   então não colide com o gerador.js (que tem a própria cópia).
   ========================================================================== */

'use strict';

function escHtml(s) {
  return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}
function slugCarta(s) {
  return String(s).toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}
function ajustarCor(hex, delta) {
  hex = String(hex).replace('#', '');
  if (hex.length === 3) hex = hex.split('').map(c => c + c).join('');
  const clamp = (v) => Math.max(0, Math.min(255, Math.round(v + delta)));
  const h = (v) => v.toString(16).padStart(2, '0');
  return '#' + h(clamp(parseInt(hex.slice(0, 2), 16))) + h(clamp(parseInt(hex.slice(2, 4), 16))) + h(clamp(parseInt(hex.slice(4, 6), 16)));
}

const CANTO_SVG =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E" +
  "%3Cg fill='none' stroke='%23e6c96a' stroke-width='3' stroke-linecap='round'%3E" +
  "%3Cpath d='M5 60 L5 22 Q5 5 22 5 L60 5'/%3E" +
  "%3Cpath d='M13 60 L13 26 Q13 13 26 13 L60 13' stroke='%23b8912f' stroke-width='2'/%3E" +
  "%3Cpath d='M5 22 Q12 20 13 27'/%3E%3Cpath d='M22 5 Q20 12 27 13'/%3E" +
  "%3C/g%3E%3Ccircle cx='7' cy='7' r='4.5' fill='%23e6c96a' stroke='%237a5c1e'/%3E%3C/svg%3E\")";

/** Renderiza uma carta (genérica/objetivo/missão) no wrapper informado. */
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
  const flavorHtml = carta.flavor ? `<div class="carta-flavor">${escHtml(carta.flavor)}</div>` : '';

  wrapper.innerHTML =
    `<div class="carta tipo-${carta.tipo}${carta.bordaOuro ? ' carta-epica' : ''}"
          style="--cor-tema:${carta.corTema}; --cor-accent:${carta.accent}; --cor-raridade:${carta.raridadeCor};">
       <span class="carta-canto canto-tl"></span>
       <span class="carta-canto canto-tr"></span>
       <span class="carta-canto canto-bl"></span>
       <span class="carta-canto canto-br"></span>
       <div class="carta-interior">
         <div class="carta-cabecalho">
           <div class="carta-icone-tipo">${carta.iconeTipo || ''}</div>
           <div class="carta-titulo-bloco">
             <div class="carta-nome">${escHtml(carta.nome)}</div>
             <div class="carta-subtitulo">${escHtml(carta.nomeCurto || '')}</div>
           </div>
         </div>
         <div class="carta-arte" style="background-image:${carta.gradiente || ''};">
           <span class="carta-arte-wm">${carta.iconeTipo || ''}</span>
         </div>
         <div class="carta-tipo-linha">
           <span class="carta-tipo-gema">◈</span>
           <span>${escHtml(carta.tipoExibido || '')}</span>
         </div>
         <div class="carta-caixa-texto" style="--ft:${carta._ft || 1}">
           <div class="carta-divisor">${tituloDivisor}</div>
           <div class="carta-efeito">${corpo}</div>
           ${flavorHtml}
         </div>
         <div class="carta-rodape">
           <span>${escHtml(carta.escalaLabel || '')}</span>
           <span>${escHtml(carta.raridade || '')}</span>
           <span>${escHtml(carta.corRodape || '')}</span>
         </div>
       </div>
     </div>`;

  wrapper.querySelectorAll('.carta-canto').forEach(c => { c.style.backgroundImage = CANTO_SVG; });
  return carregarArte(wrapper.querySelector('.carta-arte'), carta.chaveArte);
}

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
  const arteEl = wrapper.querySelector('.pj-arte');
  const img = wrapper.querySelector('.pj-img');
  return new Promise((resolve) => {
    img.onload = () => { arteEl.classList.add('com-imagem'); resolve(); };
    img.onerror = () => { img.remove(); resolve(); };
    img.src = 'assets/personagens/' + carta.imagem;
  });
}

function renderizarPassagem(carta, wrapper) {
  wrapper.className = 'carta-wrapper';
  wrapper.innerHTML =
    `<div class="carta carta-passagem">
       <div class="carta-interior passagem-interior">
         <div class="passagem-nome">Ficha de Passagem</div>
         <div class="passagem-usos"><div>1 Ficha = 100 gold</div></div>
       </div>
     </div>`;
  return Promise.resolve();
}

/** Carrega a arte de assets/cartas/ em cascata; mantém o fundo procedural se falhar. */
function carregarArte(arteEl, chaves) {
  return new Promise((resolve) => {
    if (!arteEl || !chaves || !chaves.length) return resolve();
    let i = 0;
    const tentar = () => {
      if (i >= chaves.length) return resolve();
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

/** Ajusta a fonte da caixa de texto para caber sem rolagem. */
function ajustarFonte(wrapper, carta) {
  const box = wrapper.querySelector('.carta-caixa-texto') || wrapper.querySelector('.pj-habilidades');
  if (!box) return;
  let ft = 1, guarda = 0;
  box.style.setProperty('--ft', ft);
  while (box.scrollHeight > box.clientHeight + 1 && ft > 0.5 && guarda < 24) {
    ft -= 0.05; guarda++;
    box.style.setProperty('--ft', ft.toFixed(2));
  }
  if (carta) carta._ft = ft;
}
