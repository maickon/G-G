/* ==========================================================================
   GRIFOS E GÁRGULAS — sala.js  (FASE 2 — multiplayer)
   Gerencia SALAS (criar/entrar/sair/excluir com senha), PRESENÇA (ping) e LOG.
   Backend abstraído: hoje usa o LOCAL (multi-aba via BroadcastChannel), que
   sincroniza abas do mesmo navegador — ótimo para testar. O adaptador do
   Firebase (cross-device) entra depois, implementando a mesma interface Backend,
   e é escolhido automaticamente quando window.firebaseConfig existir.
   ========================================================================== */
'use strict';

/* --------------------------------------------------------------------------
   IDENTIDADE do jogador (id estável por aparelho/navegador)
   -------------------------------------------------------------------------- */
function meuId() {
  // sessionStorage = id por ABA (permite testar vários jogadores em abas diferentes
  // do mesmo navegador no modo local). Com Firebase, a identidade vira o auth.uid.
  let id = null;
  try { id = sessionStorage.getItem('geg-playerId'); } catch (e) {}
  if (!id) {
    id = 'p-' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
    try { sessionStorage.setItem('geg-playerId', id); } catch (e) {}
  }
  return id;
}

function codigoAleatorio() {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';   // sem 0/O/1/I
  let s = '';
  for (let i = 0; i < 5; i++) s += abc[Math.floor(Math.random() * abc.length)];
  return s;
}

/* ==========================================================================
   BACKEND LOCAL (multi-aba) — sincroniza abas do mesmo navegador.
   Estrutura da sala:
   { codigo, meta:{host,senha,criadoEm}, players:{pid:{nome,personagem,lastSeen,...}},
     log:[{id,jogador,nome,texto,ts}] }
   ========================================================================== */
const BackendLocal = {
  nome: 'local',
  bc: (typeof BroadcastChannel !== 'undefined') ? new BroadcastChannel('geg-salas') : null,
  _obs: [],   // observadores da MESMA aba ({ codigo, cb })
  _chave(codigo) { return 'geg-sala:' + codigo; },
  _ler(codigo) { try { return JSON.parse(localStorage.getItem(this._chave(codigo))); } catch (e) { return null; } },
  _notificar(codigo) { this._obs.forEach(o => { if (o.codigo === codigo) o.cb(this._ler(codigo)); }); },
  _salvar(sala) {
    try { localStorage.setItem(this._chave(sala.codigo), JSON.stringify(sala)); } catch (e) {}
    this._notificar(sala.codigo);                                 // mesma aba
    if (this.bc) this.bc.postMessage({ codigo: sala.codigo });    // outras abas
  },
  _apagar(codigo) {
    try { localStorage.removeItem(this._chave(codigo)); } catch (e) {}
    this._notificar(codigo);                                      // cb(null) → encerra
    if (this.bc) this.bc.postMessage({ codigo, apagada: true });
  },

  async criar(codigo, senha, pid, nome, personagem) {
    const sala = {
      codigo, meta: { host: pid, senha: senha || '', criadoEm: Date.now() },
      players: {}, log: []
    };
    sala.players[pid] = { nome, personagem: personagem || null, lastSeen: Date.now() };
    this._salvar(sala);
    return sala;
  },
  async entrar(codigo, senha, pid, nome, personagem) {
    const sala = this._ler(codigo);
    if (!sala) throw new Error('Sala não encontrada.');
    if ((sala.meta.senha || '') !== (senha || '')) throw new Error('Senha incorreta.');
    sala.players[pid] = Object.assign(sala.players[pid] || {}, { nome, personagem: personagem || null, lastSeen: Date.now() });
    this._salvar(sala);
    return sala;
  },
  async sair(codigo, pid) {
    const sala = this._ler(codigo);
    if (!sala) return;
    delete sala.players[pid];
    this._salvar(sala);
  },
  async excluir(codigo) { this._apagar(codigo); },
  async patchJogador(codigo, pid, patch) {
    const sala = this._ler(codigo);
    if (!sala) return;
    sala.players[pid] = Object.assign(sala.players[pid] || {}, patch, { lastSeen: Date.now() });
    this._salvar(sala);
  },
  async logar(codigo, entrada) {
    const sala = this._ler(codigo);
    if (!sala) return;
    sala.log = sala.log || [];
    sala.log.push(entrada);
    if (sala.log.length > 200) sala.log = sala.log.slice(-200);
    this._salvar(sala);
  },
  async initBaralhos(codigo, decks) { const s = this._ler(codigo); if (!s) return; s.decks = decks; this._salvar(s); },
  async sacarBaralho(codigo, cor) {
    const s = this._ler(codigo); if (!s || !s.decks || !s.decks[cor]) return null;
    const ids = Object.keys(s.decks[cor]); if (!ids.length) return null;
    const id = ids[Math.floor(Math.random() * ids.length)];
    delete s.decks[cor][id]; this._salvar(s); return id;
  },
  async devolverBaralho(codigo, cor, id) {
    const s = this._ler(codigo); if (!s) return;
    s.decks = s.decks || {}; s.decks[cor] = s.decks[cor] || {}; s.decks[cor][id] = true; this._salvar(s);
  },
  async existe(codigo) { return !!this._ler(codigo); },
  observar(codigo, cb) {
    const o = { codigo, cb };
    this._obs.push(o);
    const handler = (ev) => { if (ev.data && ev.data.codigo === codigo) cb(this._ler(codigo)); };
    if (this.bc) this.bc.addEventListener('message', handler);
    cb(this._ler(codigo));   // estado inicial
    return () => {
      this._obs = this._obs.filter(x => x !== o);
      if (this.bc) this.bc.removeEventListener('message', handler);
    };
  }
};

/* ==========================================================================
   BACKEND FIREBASE (Realtime Database + Auth Anônima) — cross-device.
   Mesma interface do BackendLocal. Escreve nos filhos (meta / players/<uid> /
   log) individualmente, para respeitar as Regras de Segurança. A identidade
   (pid) é o auth.uid (definido na inicialização).
   ========================================================================== */
const BackendFirebase = {
  nome: 'firebase',
  db: null,
  _ref(codigo) { return this.db.ref('rooms/' + codigo); },

  async criar(codigo, senha, pid, nome, personagem) {
    const ref = this._ref(codigo);
    await ref.child('meta').set({ host: pid, senha: senha || '', criadoEm: Date.now() });
    await ref.child('players/' + pid).set({ nome, personagem: personagem || null, lastSeen: Date.now() });
    return codigo;
  },
  async entrar(codigo, senha, pid, nome, personagem) {
    const ref = this._ref(codigo);
    const meta = (await ref.child('meta').once('value')).val();
    if (!meta) throw new Error('Sala não encontrada.');
    if ((meta.senha || '') !== (senha || '')) throw new Error('Senha incorreta.');
    await ref.child('players/' + pid).update({ nome, personagem: personagem || null, lastSeen: Date.now() });
  },
  async sair(codigo, pid) { await this._ref(codigo).child('players/' + pid).remove(); },
  async excluir(codigo) { await this._ref(codigo).remove(); },
  async patchJogador(codigo, pid, patch) {
    await this._ref(codigo).child('players/' + pid).update(Object.assign({}, patch, { lastSeen: Date.now() }));
  },
  async logar(codigo, entrada) { await this._ref(codigo).child('log').push(entrada); },
  async initBaralhos(codigo, decks) { await this._ref(codigo).child('decks').set(decks); },
  async sacarBaralho(codigo, cor) {
    const ref = this._ref(codigo).child('decks/' + cor);
    let drawn = null;
    const res = await ref.transaction(m => {
      if (!m) return m;
      const ids = Object.keys(m); if (!ids.length) return m;
      drawn = ids[Math.floor(Math.random() * ids.length)];
      delete m[drawn]; return m;
    });
    return res.committed ? drawn : null;
  },
  async devolverBaralho(codigo, cor, id) { await this._ref(codigo).child('decks/' + cor + '/' + id).set(true); },
  async existe(codigo) { return (await this._ref(codigo).child('meta').once('value')).exists(); },
  observar(codigo, cb) {
    const ref = this._ref(codigo);
    const handler = ref.on('value', (snap) => {
      const sala = snap.val();
      // No Firebase o log é um objeto de push-ids; normaliza para array ordenado.
      if (sala && sala.log) sala.log = Object.keys(sala.log).map(k => sala.log[k]).sort((a, b) => (a.ts || 0) - (b.ts || 0));
      cb(sala);
    });
    return () => ref.off('value', handler);
  }
};

/* ==========================================================================
   API pública — Sala
   ========================================================================== */
const Sala = {
  backend: BackendLocal,   // Firebase substitui aqui quando configurado
  pid: meuId(),
  nome: 'Jogador',
  personagem: null,
  codigo: null,
  souHostFlag: false,
  _unsub: null,
  _pingTimer: null,
  _ouvintes: [],           // callbacks de UI

  emSala() { return !!this.codigo; },
  souHost() { return this.souHostFlag; },

  defina(nome, personagem) { this.nome = nome || this.nome; this.personagem = personagem || this.personagem; },

  onAtualizar(cb) { this._ouvintes.push(cb); },
  _emitir(sala) { this._ouvintes.forEach(cb => { try { cb(sala); } catch (e) {} }); },

  async criar(senha) {
    const codigo = codigoAleatorio();
    this.codigo = codigo; this.souHostFlag = true;
    await this.backend.criar(codigo, senha, this.pid, this.nome, this.personagem);
    await this.logar('criou a sala.');
    this._assinar();
    this._iniciarPing();
    this._salvarSessao();
    return codigo;
  },
  async entrar(codigo, senha) {
    codigo = String(codigo || '').trim().toUpperCase();
    await this.backend.entrar(codigo, senha, this.pid, this.nome, this.personagem);
    this.codigo = codigo; this.souHostFlag = false;
    await this.logar('entrou na sala.');
    this._assinar();
    this._iniciarPing();
    this._salvarSessao();
  },
  async sair() {
    if (!this.codigo) return;
    await this.logar('saiu da sala.');
    await this.backend.sair(this.codigo, this.pid);
    this._encerrar();
  },
  async excluir() {
    if (!this.codigo || !this.souHostFlag) return;
    await this.backend.excluir(this.codigo);
    this._encerrar();
  },
  _encerrar() {
    if (this._unsub) { this._unsub(); this._unsub = null; }
    if (this._pingTimer) { clearInterval(this._pingTimer); this._pingTimer = null; }
    this.codigo = null; this.souHostFlag = false;
    this._limparSessao();
    this._emitir(null);
  },

  async atualizarEstado(patch) {
    if (!this.codigo) return;
    await this.backend.patchJogador(this.codigo, this.pid, patch);
  },
  async logar(texto) {
    if (!this.codigo) return;
    // O log é secundário: NUNCA pode derrubar entrar/criar (ex.: regra de ts com relógio adiantado).
    try {
      await this.backend.logar(this.codigo, {
        id: this.pid + '-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
        jogador: this.pid, nome: this.nome, texto, ts: Date.now()
      });
    } catch (e) { console.warn('log falhou (ignorado):', e && (e.code || e.message)); }
  },

  /* --- Sessão: lembra a sala ativa para reconectar ao atualizar a tela --- */
  _salvarSessao() { try { sessionStorage.setItem('geg-sala-ativa', JSON.stringify({ codigo: this.codigo, souHost: this.souHostFlag })); } catch (e) {} },
  _limparSessao() { try { sessionStorage.removeItem('geg-sala-ativa'); } catch (e) {} },
  /** Reconecta a uma sala já existente (após refresh) sem re-checar senha. */
  async reconectar(codigo, souHost) {
    let ok = false;
    try { ok = await this.backend.existe(codigo); } catch (e) { ok = false; }
    if (!ok) { this._limparSessao(); return; }   // sala foi excluída
    this.codigo = codigo; this.souHostFlag = !!souHost;
    this._assinar();
    this._iniciarPing();
    this._salvarSessao();
  },

  async initBaralhos(decks) { if (!this.codigo) return; await this.backend.initBaralhos(this.codigo, decks); },
  async sacarBaralho(cor) { if (!this.codigo) return null; return await this.backend.sacarBaralho(this.codigo, cor); },
  async devolverBaralho(cor, id) { if (!this.codigo) return; await this.backend.devolverBaralho(this.codigo, cor, id); },

  _assinar() {
    if (this._unsub) this._unsub();
    this._unsub = this.backend.observar(this.codigo, (sala) => {
      if (!sala) { this._encerrar(); return; }   // sala excluída pelo host
      this._emitir(sala);
    });
  },
  _iniciarPing() {
    const ping = () => this.backend.patchJogador(this.codigo, this.pid, {});
    ping();
    this._pingTimer = setInterval(ping, 2000);
  }
};

/* Presença: jogador é "online" se pingou nos últimos ~6s. */
function jogadorOnline(p) { return p && p.lastSeen && (Date.now() - p.lastSeen < 6000); }

/* --------------------------------------------------------------------------
   INICIALIZAÇÃO — Firebase se houver config válida + SDK; senão, modo Local.
   Sala._pronto resolve quando a identidade/backend estão prontos.
   -------------------------------------------------------------------------- */
Sala.modo = 'local';
Sala._pronto = (async function iniciarSala() {
  const cfg = (typeof window !== 'undefined') ? window.firebaseConfig : null;
  if (cfg && cfg.apiKey && typeof firebase !== 'undefined') {
    try {
      if (!firebase.apps.length) firebase.initializeApp(cfg);
      const cred = await firebase.auth().signInAnonymously();
      Sala.pid = cred.user.uid;                 // identidade = uid anônimo
      BackendFirebase.db = firebase.database();
      Sala.backend = BackendFirebase;
      Sala.modo = 'firebase';
    } catch (e) {
      console.error('Firebase indisponível — usando modo local:', e);
      Sala.modo = 'local';
    }
  } else {
    Sala.modo = 'local';
  }

  // Reconecta automaticamente à sala salva na sessão (se ainda existir).
  try {
    const salvo = JSON.parse(sessionStorage.getItem('geg-sala-ativa') || 'null');
    if (salvo && salvo.codigo) await Sala.reconectar(salvo.codigo, salvo.souHost);
  } catch (e) { /* ignora */ }

  return Sala.modo;
})();

window.Sala = Sala;
window.jogadorOnline = jogadorOnline;
