/* ==========================================================================
   GERAR BARALHOS — utilitário Node (offline)
   Gera data/baralhos/<cor>.json usando o MESMO motor do gerador (flavors.js +
   nomes.js + gerador.js), 1 carta por efeito (poolChecagem), com id único.
   Uso:  node scripts/gerar-baralhos.js
   Depois é só commitar os arquivos gerados. (Você também pode gerar/curar
   baralhos manualmente pelo botão "Salvar baralho (.json)" no gerador.)
   ========================================================================== */
const fs = require('fs');
const path = require('path');

const raiz = path.join(__dirname, '..');
const motor = JSON.parse(fs.readFileSync(path.join(raiz, 'data/cartas-motor.json'), 'utf8'));

// Concatena os 3 scripts do gerador (mesma ordem do HTML) dentro de uma função
// isolada. document é um stub — o addEventListener('DOMContentLoaded') vira no-op,
// então iniciar() nunca roda; só ficam disponíveis as funções puras do motor.
let src = '';
src += fs.readFileSync(path.join(raiz, 'flavors.js'), 'utf8') + '\n';
src += fs.readFileSync(path.join(raiz, 'nomes.js'), 'utf8') + '\n';
src += fs.readFileSync(path.join(raiz, 'gerador.js'), 'utf8') + '\n';
src += `
  Estado.motor = __MOTOR__;
  hidratarNomes(Estado.motor);
  var __out = {};
  Object.keys(Estado.motor.cores).forEach(function (cor) {
    var cfg = Estado.motor.cores[cor];
    var pool = poolChecagem(cfg);
    var cartas = pool.map(function (es, i) {
      var c = montarCarta(cor, cfg, es);
      enriquecerVisual(c);
      return Object.assign({ id: cor + '-' + String(i + 1).padStart(3, '0') }, c);
    });
    __out[cor] = { baralho: cor, total: cartas.length, geradoEm: new Date().toISOString(), cartas: cartas };
  });
  return __out;
`;

const docStub = { addEventListener: function () {}, querySelector: function () { return null; }, querySelectorAll: function () { return []; } };
const gerar = new Function('__MOTOR__', 'document', src);
const out = gerar(motor, docStub);

const dir = path.join(raiz, 'data/baralhos');
fs.mkdirSync(dir, { recursive: true });
const resumo = [];
Object.keys(out).forEach(function (cor) {
  fs.writeFileSync(path.join(dir, cor + '.json'), JSON.stringify(out[cor], null, 2), 'utf8');
  resumo.push(cor + '(' + out[cor].total + ')');
});
console.log('Baralhos gerados em data/baralhos/: ' + resumo.join(', '));
