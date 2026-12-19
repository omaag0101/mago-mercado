// ==UserScript==
// @name         Mago Mercado (PokeIdle)
// @namespace    mago-mercado
// @version      1.2.0
// @description  Painel de compra e venda para o PokeIdle: compara o preço de um Pokémon com o que parecidos realmente venderam. SÓ LÊ e SUGERE: não compra, não anuncia, não clica.
// @match        https://pokeidle.io/*
// @run-at       document-start
// @grant        none
// @noframes
// ==/UserScript==
/*
 * COMO SABER QUE ISTO É SEGURO (confira você mesmo, o código está todo neste arquivo):
 *  - Roda só em pokeidle.io. Não pede nenhuma permissão extra ao navegador.
 *  - Não lê nem guarda senha, e-mail ou cookie. Nunca vê a tela de login.
 *  - Não envia dados para fora: o único endereço que ele usa é o próprio pokeidle.io (o mesmo que o jogo usa).
 *    Procure aqui por "fetch(", "XMLHttpRequest" e "sendBeacon": só há o fetch de arquivos do próprio jogo.
 *  - Guarda só duas coisas, no seu navegador: os custos que você digitar e as vendas já lidas (chaves "mago-mercado:*").
 *  - Só faz pedidos de LEITURA (Tabela de preços e lista de anúncios), iguais aos que o próprio jogo faz.
 *  - Não compra, não anuncia, não cancela, não clica em nada do jogo. Quem decide é você.
 */

(function () {
  'use strict';
  if (window.top !== window) return;
  if (location.hostname !== 'pokeidle.io') return;
  if (window.__magoMercado) return;
  window.__magoMercado = 1;

  // ================= LEITOR DO JOGO (só escuta) =================
  // Observa o WebSocket que o próprio jogo já abre e guarda, na memória desta aba, o que o jogo recebeu:
  // sua coleção, os anúncios que ele mostrou e as receitas de Mega/Z-Move/AoE. Não envia nada a lugar nenhum.
  var meus = new Map(), anuncios = new Map(), receitas = null, medias = null, nick = '';
  function guardarMeus(e) {
    if (e.cheio || Array.isArray(e.pokemons)) { if (e.cheio || e.pokemons) meus = new Map(); (e.pokemons || []).forEach(function (k) { if (k && k.id != null) meus.set(k.id, k); }); }
    (e.pkMud || []).forEach(function (k) { if (k && k.id != null) meus.set(k.id, k); });
    (e.pkParcial || []).forEach(function (r) { var a = r && meus.get(r.id); if (a) meus.set(r.id, Object.assign({}, a, r)); });
    (e.pkFora || []).forEach(function (id) { meus.delete(id); });
  }
  function guardarAnuncios(m) {
    var ls = Array.isArray(m.linhas) ? m.linhas : (m.anuncio ? [m.anuncio] : []);
    for (var i = 0; i < ls.length; i++) {
      var a = ls[i];
      if (!a || a.tipo !== 'pokemon' || !a.ficha || !a.pokemonId) continue;
      anuncios.delete(a.pokemonId);
      anuncios.set(a.pokemonId, { id: a.id, pokemonId: a.pokemonId, preco: a.preco, moeda: a.moeda, vendedor: a.vendedor, criadoEm: a.criadoEm, expiraEm: a.expiraEm, estado: a.estado, ficha: a.ficha, visto: Date.now() });
    }
    while (anuncios.size > 3000) anuncios.delete(anuncios.keys().next().value);
  }
  function guardarReceitas(m) {
    var tm = m.tmResearcher || {}, mg = m.mega || {};
    receitas = {
      zmove: { item: tm.pieceElemental, qtd: tm.custoElemental },
      aoe: { item: tm.pieceAoe, qtd: tm.custoAoe },
      mega: { item: mg.fragmentoId, qtd: mg.custo },
      megaShiny: { item: mg.fragmentoShinyId, qtd: mg.custoShiny }
    };
  }
  window.__deckMercado = {
    meu: function (id) { var p = meus.get(Number(id)); return p ? JSON.parse(JSON.stringify(p)) : null; },
    anuncio: function (pid) { var a = anuncios.get(Number(pid)); return a ? JSON.parse(JSON.stringify(a)) : null; },
    anuncios: function () { return JSON.parse(JSON.stringify(Array.from(anuncios.values()))); },
    nMeus: function () { return meus.size; },
    receitas: function () { return receitas ? JSON.parse(JSON.stringify(receitas)) : null; },
    medias: function () { return medias ? JSON.parse(JSON.stringify(medias)) : null; },
    nick: function () { return nick; }
  };

  function ler(d) {
    if (typeof d !== 'string' || d.charCodeAt(0) !== 123) return;
    var cab = d.length > 40 ? d.slice(0, 40) : d;
    var semTipo = cab.indexOf('"t":"') < 0;
    function tem(t) { return cab.indexOf('"t":"' + t + '"') >= 0 || (semTipo && d.indexOf('"t":"' + t + '"') >= 0); }
    if (tem('market')) {
      if (d.indexOf('"aba":"medias"') >= 0) { try { var md = JSON.parse(d); medias = { em: Date.now(), itens: md.medias || {} }; } catch (e) {} return; }
      if (d.indexOf('"ficha"') < 0) return;
      try { var mk = JSON.parse(d); if (mk && mk.t === 'market' && mk.aba !== 'historico' && mk.aba !== 'historicoCompras' && mk.aba !== 'historicoGlobal') guardarAnuncios(mk); } catch (e) {}
      return;
    }
    if (tem('estado')) {
      var algum = d.indexOf('"cheio"') >= 0 || d.indexOf('"pkMud"') >= 0 || d.indexOf('"pkParcial"') >= 0 || d.indexOf('"pkFora"') >= 0 || d.indexOf('"nick"') >= 0;
      if (!algum) return;
    } else if (!tem('welcome')) return;
    var m;
    try { m = JSON.parse(d); } catch (e) { return; }
    if (!m || typeof m !== 'object') return;
    if (m.t !== 'welcome' && m.t !== 'estado') return;
    if (m.t === 'welcome') { try { guardarReceitas(m); } catch (err) {} }
    var e = m.estado && typeof m.estado === 'object' && !Array.isArray(m.estado) ? m.estado : null;
    if (!e) return;
    try { guardarMeus(m.t === 'welcome' ? Object.assign({ cheio: true }, e) : e); } catch (err) {}
    if (e.nick) nick = String(e.nick).slice(0, 40);
  }

  if (typeof window.WebSocket === 'function') {
    var Original = window.WebSocket;
    window.WebSocket = new Proxy(Original, {
      construct: function (alvo, args, novoAlvo) {
        var s = Reflect.construct(alvo, args, novoAlvo);
        try {
          var u = new URL(String(args[0]), location.href);
          if (u.hostname !== 'pokeidle.io' && !u.hostname.endsWith('.pokeidle.io')) return s;
        } catch (e) { return s; }
        window.__activeGameWs = s;   // o leitor usa este socket para pedir a Tabela de preços e a lista de anúncios (pedidos de LEITURA, iguais aos do jogo)
        s.addEventListener('message', function (ev) { if (s === window.__activeGameWs) ler(ev.data); });
        return s;
      }
    });
  }


  // ================= LEITOR DE PREÇOS (roda na página, só leitura) =================
// Mercado do Deck (aba Compra/Venda): roda DENTRO da página do jogo, por executeJavaScript. SÓ LEITURA.
// Nunca compra, anuncia, cancela nem clica em nada. Usa:
//  - os módulos do próprio jogo (/shared/*.mjs: fórmula de stats, megas, evoluções, taxas) — os mesmos que o jogo já carregou;
//  - o catálogo de espécies que o jogo baixa (/assets/creatures*.json);
//  - o que o leitor do Deck (hook-jogo.js) guardou: sua coleção e os anúncios que o jogo mostrou;
//  - pedidos de LEITURA ao servidor, iguais aos que o jogo faz ao abrir a Tabela de preços (market.historicoGlobal)
//    e a lista de anúncios (market.listar, só com o Mercado fechado, para não mexer na sua tela).
// O main.js lê este arquivo e chama: (FUNCAO)(argumentos).
async function mercadoDeck(ARG) {
  'use strict';
  const W = window, D = W.__deckMercado;
  if (!D) return { erro: 'O leitor do Mago Mercado ainda não viu o jogo abrir. Aperte F5 para recarregar a página (o Mago Mercado precisa estar ligado antes de o jogo carregar).' };
  const G = W.__deckMercG || (W.__deckMercG = {});
  const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
  const num = (v) => { v = Number(v); return isFinite(v) ? v : 0; };

  // ---------------- módulos do jogo ----------------
  if (!G.mods || !G.mods.nota) {
    const imp = (n) => import(location.origin + '/shared/' + n + '.mjs');
    const [megas, ram, gin, pot, taxa, mist, out, golp, herd, nota] = await Promise.all([
      imp('megas'), imp('evolucoes-ramificadas'), imp('ginasios'), imp('potencial-nota'), imp('taxa-mercado'),
      imp('mistico'), imp('outland'), imp('golpes-planilhas'), imp('herdar-base-outland'), imp('nota-pokemon')]);
    G.mods = { megas, ram, gin, pot, taxa, mist, out, golp, herd, nota };
  }
  const M = G.mods;
  // selos com a mesma escada de cor do jogo (t1 cinza … t5 dourado): P direto; Q, IV e nota pelos cortes do jogo
  const degrau = (v, cortes) => cortes.reduce((n, c) => (v >= c ? n + 1 : n), 1);
  const IVMIN = num(M.nota.IV_MIN) || 6, IVMAX = num(M.nota.IV_MAX) || 192;
  const notaMin = (M.nota.MERCADO_POKEMON_MIN && M.nota.MERCADO_POKEMON_MIN.nota) || 3.5;
  function notaEm(p, forma) { try { const n = M.nota.notaDePokemon({ ...p, speciesId: forma.pokeId }, forma); return n == null ? null : Number(n); } catch (_) { return null; } }
  function selosDe(p, forma) {
    const iv = KS.reduce((s, k) => s + num(p.ivs && p.ivs[k]), 0), Q = num(p.quality), P = num(p.potencia) || 1;
    const nt = forma ? notaEm(p, forma) : null, n = nt != null ? nt : num(p.nota);
    let pq = 0; try { pq = M.nota.percentilQualidade(Q); } catch (_) {}
    return { P, tP: Math.min(5, Math.max(1, P)), Q, tQ: degrau(pq, [0.44, 0.74, 0.94, 0.99]), iv, tIV: degrau((iv - IVMIN) / (IVMAX - IVMIN), [0.5, 0.7, 0.85, 0.95]), nota: n, tN: degrau(n, [notaMin, 5.5, 7, 8.5]) };
  }

  // ---------------- catálogo de espécies (como o jogo monta, nas partes que mudam stats e golpes) ----------------
  if (!G.esp) {
    const pegar = (u) => fetch(u).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    const [cr, novos, outl, formas, ovr] = await Promise.all(['/assets/creatures.json', '/assets/creatures-novos.json',
      '/assets/creatures-outland-novos.json', '/assets/creatures-formas.json', '/assets/creatures-audit-overrides.json'].map(pegar));
    let lista = [...((cr && cr.creatures) || []), ...((novos && novos.creatures) || []), ...((outl && outl.creatures) || []), ...((formas && formas.creatures) || [])];
    lista = lista.filter((c) => c && c.pokeId && !M.out.isEspelhoFantasmaPokeId(c.pokeId));
    try { M.out.aplicarRemapOutlandLista(lista); } catch (_) {}
    for (const o of (ovr && ovr.overrides) || []) {
      const c = lista.find((x) => x.pokeId === o.pokeId);
      if (!c) continue;
      for (const k of ['baseHp', 'baseAtk', 'baseDef', 'baseSpAtk', 'baseSpDef', 'baseSpeed']) if (typeof o[k] === 'number') c[k] = o[k];
      if (Array.isArray(o.attacks)) c.attacks = o.attacks.map((a) => ({ ...a }));
    }
    try { M.golp.aplicarGolpesDasPlanilhas((id) => lista.filter((c) => c.pokeId === id)); } catch (_) {}
    try { M.herd.herdarBaseOutland(lista); } catch (_) {}
    const mapa = new Map();
    for (const c of lista) {
      if (M.out.isOutlandPokeId(c.pokeId)) { c.evolvesToId = 0; c.evolveLevel = 0; }
      mapa.set(c.pokeId, c);
    }
    try { for (const e of M.megas.criarEspeciesMega(lista)) mapa.set(e.pokeId, e); } catch (_) {}
    const ant = new Map();   // espécie -> de quem ela evolui
    for (const c of mapa.values()) {
      if (c.evolvesToId) ant.set(c.evolvesToId, c.pokeId);
      for (const r of M.ram.EVOLUCOES_RAMIFICADAS[c.pokeId] || []) if (r && r.para) ant.set(r.para, c.pokeId);
    }
    G.esp = mapa; G.ant = ant;
  }
  const buscar = (id) => G.esp.get(Number(id)) || null;
  const ehMega = (id) => M.megas.isMegaPokeId(Number(id));
  function baseDaMega(id) { const m = M.megas.megaPorPokeId(id); return m ? Number(M.megas.especieBaseDaMega(m)) : null; }
  function raizDe(id) {
    id = Number(id);
    if (ehMega(id)) id = baseDaMega(id) || id;
    let n = 0;
    while (G.ant.has(id) && n++ < 8) id = G.ant.get(id);
    return id;
  }
  function familiaDe(raiz) {   // todas as espécies da linha, com o estágio de cada (0 = raiz) e as megas
    const fam = new Map([[raiz, 0]]), fila = [raiz];
    while (fila.length && fam.size < 40) {
      const id = fila.shift(), e = buscar(id), est = fam.get(id);
      if (!e) continue;
      for (const meta of M.megas.megasDaEspecie(id)) { const mid = M.megas.pokeIdDaMega(meta); if (buscar(mid) && !fam.has(mid)) fam.set(mid, est); }
      for (const d of M.ram.destinosDeEvolucao(e, buscar)) if (d.temArte && !fam.has(d.pokeId)) { fam.set(d.pokeId, est + 1); fila.push(d.pokeId); }
    }
    return fam;
  }
  // evoluções que faltam de uma espécie até uma forma final (sem contar a Mega)
  function evolFaltando(id, finalId) {
    if (ehMega(id)) return 0;
    let n = 0, cur = Number(id);
    const alvo = ehMega(finalId) ? baseDaMega(finalId) : Number(finalId);
    const vistos = new Set();
    while (cur !== alvo && n < 6) {
      vistos.add(cur);
      const e = buscar(cur); if (!e) break;
      const ds = M.ram.destinosDeEvolucao(e, buscar).filter((d) => d.temArte && !vistos.has(d.pokeId));
      if (!ds.length) break;
      // segue o ramo que leva ao alvo
      let prox = ds[0].pokeId;
      for (const d of ds) { let c = d.pokeId, k = 0; while (c && k++ < 6) { if (c === alvo) { prox = d.pokeId; break; } const ee = buscar(c); c = ee && ee.evolvesToId; } }
      cur = prox; n++;
    }
    return n;
  }

  // ---------------- papel: o que a espécie usa (pelos golpes e pelos stats base da forma final) ----------------
  const ROT = { hp: 'HP', atk: 'ATK', def: 'DEF', spAtk: 'SP.ATK', spDef: 'SP.DEF', speed: 'SPEED' };
  const KS = ['hp', 'atk', 'def', 'spAtk', 'spDef', 'speed'];
  function papelDe(e) {
    let f = 0, s = 0;
    for (const a of e.attacks || []) {
      const p = num(a.power); if (!p) continue;
      const dps = p / Math.max(1, num(a.cooldownMs || 20000) / 1000);
      if (a.category === 'PHYSICAL') f += dps; else if (a.category === 'SPECIAL') s += dps;
    }
    const fis = f + s > 0 ? f / (f + s) : (num(e.baseAtk) >= num(e.baseSpAtk) ? 1 : 0);
    const ataque = Math.max(num(e.baseAtk), num(e.baseSpAtk)), defesa = (num(e.baseDef) + num(e.baseSpDef)) / 2;
    const tanque = defesa > ataque * 1.05;
    const w = { hp: 0.8, atk: fis, spAtk: 1 - fis, speed: 0.55, def: tanque ? 0.6 : 0.3, spDef: tanque ? 0.6 : 0.3 };
    const tipo = (fis >= 0.7 ? 'Físico' : fis <= 0.3 ? 'Especial' : 'Misto') + (tanque ? ' tanque' : '');
    const usa = KS.filter((k) => w[k] >= 0.5), ignora = KS.filter((k) => w[k] < 0.15);
    return { w, tipo, usa, ignora, fis };
  }
  // stats na forma final (a fórmula do jogo: base + refino + 2·IV, × nível/100, × qualidade^expoente, × potência/shiny/lendário)
  function statsEm(pk, forma, nivel) {
    try { return M.gin.statsNoNivel({ ...pk, speciesId: forma.pokeId }, forma, nivel); } catch (_) { return null; }
  }
  // força REAL (para usar): mesmos pesos, mas no nível que o Pokémon tem hoje — nível alto é tempo de treino que você compra junto
  function forcaReal(p, forma, w) {
    const s = statsEm(p, forma, Math.max(1, num(p.level) || 1)); if (!s) return 0;
    let t = 0, q = 0; for (const k of KS) { t += w[k] * num(s[k]); q += w[k]; }
    return q ? t / q : 0;
  }
  function forca(pk, forma, w) {   // força útil: média ponderada dos stats que a forma usa, no nível 100
    const s = statsEm(pk, forma, 100); if (!s) return 0;
    let t = 0, p = 0; for (const k of KS) { t += w[k] * num(s[k]); p += w[k]; }
    return p ? t / p : 0;
  }

  // ---------------- o que está aberto na tela ----------------
  const fichaEl = document.getElementById('ficha');
  const fichaAberta = !!fichaEl && !fichaEl.classList.contains('hidden');
  let pid = null;
  if (fichaAberta) for (const b of document.querySelectorAll('#ficha-corpo .fi-placa b')) { const m = /^#\s*(\d{1,15})$/.exec(b.textContent.trim()); if (m) { pid = Number(m[1]); break; } }
  const rmtAberto = !!Array.from(document.querySelectorAll('.modal')).find((m) => !m.classList.contains('hidden') && m.querySelector('#cm-busca'));
  let meu = pid ? D.meu(pid) : null, anuncio = pid ? D.anuncio(pid) : null;
  if (ARG.teste) { meu = ARG.teste.meu || null; anuncio = ARG.teste.anuncio || null; }
  // sem ficha aberta e com o Mercado fechado: reusa o último Pokémon analisado (assim dá para fechar o Mercado e ler mais anúncios)
  let reusado = false;
  if (!meu && !anuncio && !fichaAberta && !rmtAberto && W.__deckMercUltimo) { meu = W.__deckMercUltimo.meu; anuncio = W.__deckMercUltimo.anuncio; reusado = true; }
  if (meu || anuncio) W.__deckMercUltimo = { meu, anuncio };
  const detectado = meu ? 'venda' : (anuncio || rmtAberto) ? 'compra' : 'venda';
  const modo = ARG.modo === 'venda' || ARG.modo === 'compra' ? ARG.modo : detectado;
  const pk = meu || (anuncio && anuncio.ficha) || null;
  if (!pk || !pk.ivs) {
    return { modo, detectado, precisa: true,
      texto: fichaAberta ? (pid ? 'Não achei a ficha deste Pokémon nos dados do jogo. Para COMPRA, abra pelo "Ver ficha" do anúncio no Mercado (RMT). Para VENDA, abra o Pokémon pela sua coleção.' : 'A ficha aberta não mostra a identidade do Pokémon (#número).')
        : rmtAberto ? 'Mercado aberto: clique em "Ver ficha" do anúncio que quer analisar e clique de novo no ícone do Mercado.'
        : 'Abra um Pokémon (da sua coleção para VENDA, ou o "Ver ficha" de um anúncio no RMT para COMPRA) e clique em ↻ na aba Mercado.' };
  }
  const espAlvo = buscar(pk.speciesId);
  if (!espAlvo) return { modo, erro: 'Espécie ' + pk.speciesId + ' não encontrada no catálogo do jogo.' };
  const raiz = raizDe(pk.speciesId), espRaiz = buscar(raiz), fam = familiaDe(raiz);
  if (ARG.so === 'contexto') return { modo, raiz, raizNome: espRaiz ? espRaiz.name : '' };

  // forma de referência: a forma final (sem Mega) com mais força útil para este Pokémon; e as Megas possíveis
  const finais = M.pot.formasFinaisDaEspecie(ehMega(pk.speciesId) ? espAlvo : espAlvo, buscar);
  const finaisSemMega = finais.filter((f) => !ehMega(f.pokeId));
  const megasPossiveis = ehMega(pk.speciesId) ? [espAlvo] : finais.filter((f) => ehMega(f.pokeId));
  let ref = finaisSemMega[0] || espAlvo, papel = papelDe(ref), melhorF = -1;
  for (const f of (finaisSemMega.length ? finaisSemMega : [espAlvo])) {
    const p = papelDe(f), fz = forca(pk, f, p.w);
    if (fz > melhorF) { melhorF = fz; ref = f; papel = p; }
  }
  const outland = M.out.isOutlandPokeId(pk.speciesId);
  const fAlvo = melhorF;

  // ---------------- custos dos recursos embutidos (em gemas; ouro pelo câmbio) ----------------
  // Mega, Z-Move e AoE: custo REAL = fragmentos/peças que o Professor Carvalho pede × preço médio (7 dias) de cada
  // fragmento no mercado de itens do RMT, na moeda escolhida. Um número digitado em "Custos" (gemas) substitui isso.
  const C = Object.assign({ mega: 0, zmove: 0, aoe: 0, evolucao: 300 }, ARG.custos || {});
  const PADRAO_REC = { zmove: { item: 59194, qtd: 10 }, aoe: { item: 40530, qtd: 10 }, mega: { item: 70014, qtd: 10 }, megaShiny: { item: 70015, qtd: 10 } };
  const recHook = D && D.receitas ? D.receitas() : null;
  const REC = {}; let receitasDoJogo = true;
  for (const k of Object.keys(PADRAO_REC)) {
    const h = recHook && recHook[k];
    if (h && num(h.item) > 0 && num(h.qtd) > 0) REC[k] = { item: num(h.item), qtd: num(h.qtd) };
    else { REC[k] = PADRAO_REC[k]; receitasDoJogo = false; }
  }

  // ---------------- vendas reais (Tabela de preços) ----------------
  const ws = W.__activeGameWs;
  function pedir(msg, combina, ms) {
    return new Promise((ok) => {
      if (!ws || ws.readyState !== 1) return ok(null);
      let t = 0;
      const f = (ev) => { if (typeof ev.data !== 'string' || !combina(ev.data)) return; ws.removeEventListener('message', f); clearTimeout(t); try { ok(JSON.parse(ev.data)); } catch (_) { ok(null); } };
      ws.addEventListener('message', f);
      t = setTimeout(() => { ws.removeEventListener('message', f); ok(null); }, ms || 7000);
      try { ws.send(JSON.stringify(msg)); } catch (_) { ws.removeEventListener('message', f); clearTimeout(t); ok(null); }
    });
  }
  const conhecidas = new Map((ARG.vendasCache || []).map((v) => [v.id, v]));
  const novas = [];
  const enxuta = (l) => ({ id: l.id, em: l.em, moeda: l.moeda, bruto: num(l.bruto), comprador: l.comprador, vendedor: l.vendedor, anterior: l.anterior == null ? null : num(l.anterior),
    f: { id: l.ficha.id, speciesId: l.ficha.speciesId, nome: l.ficha.nome, level: num(l.ficha.level), xp: num(l.ficha.xp), ivs: l.ficha.ivs, quality: num(l.ficha.quality), potencia: num(l.ficha.potencia) || 1,
      shiny: !!l.ficha.shiny, tmAoe: !!l.ficha.tmAoe, tmElemental: l.ficha.tmElemental || null, refino: l.ficha.refino || null, nota: num(l.ficha.nota) } });
  const maxPag = ARG.profundo ? 25 : 5;
  let paginasLidas = 0, falhaTabela = false;
  if (espRaiz) {
    for (let pag = 0; pag < maxPag; pag++) {
      const seq = 880000 + Math.floor(Math.random() * 99999);
      const filtros = { t: 'market.historicoGlobal', pagina: pag, seq, tipo: 'pokemon', busca: '+' + espRaiz.name };
      if (pk.shiny) filtros.soShiny = 1;
      const r = await pedir(filtros, (d) => d.indexOf('"seq":' + seq) >= 0 && d.indexOf('"historicoGlobal"') >= 0);
      if (!r || !Array.isArray(r.linhas)) { falhaTabela = pag === 0; break; }
      paginasLidas++;
      let jaConhecia = 0;
      for (const l of r.linhas) {
        if (!l || l.tipo !== 'pokemon' || !l.ficha || !l.ficha.ivs) continue;
        if (conhecidas.has(l.id)) { jaConhecia++; continue; }
        const v = enxuta(l); conhecidas.set(v.id, v); novas.push(v);
      }
      if (!r.temMais || (jaConhecia >= r.linhas.length * 0.8 && pag >= 1)) break;
      await esperar(350);
    }
    // shiny: lê também 1 página das vendas da família (todas) só para medir quanto o shiny vale a mais que o normal
    if (pk.shiny) {
      const seq = 880000 + Math.floor(Math.random() * 99999);
      const r = await pedir({ t: 'market.historicoGlobal', pagina: 0, seq, tipo: 'pokemon', busca: '+' + espRaiz.name }, (d) => d.indexOf('"seq":' + seq) >= 0 && d.indexOf('"historicoGlobal"') >= 0);
      if (r && Array.isArray(r.linhas)) for (const l of r.linhas) {
        if (!l || l.tipo !== 'pokemon' || !l.ficha || !l.ficha.ivs || conhecidas.has(l.id)) continue;
        const v = enxuta(l); conhecidas.set(v.id, v); novas.push(v);
      }
    }
  }
  // preço médio dos fragmentos no mercado de itens (o mesmo pedido que o jogo faz ao abrir a Bolsa)
  let mediasItens = D && D.medias ? D.medias() : null;
  if (W.__deckMercMedias && (!mediasItens || W.__deckMercMedias.em > mediasItens.em)) mediasItens = W.__deckMercMedias;
  if (!mediasItens || Date.now() - mediasItens.em > 3600e3) {
    const r = await pedir({ t: 'market.medias' }, (d) => d.indexOf('"aba":"medias"') >= 0);
    if (r && r.medias) mediasItens = W.__deckMercMedias = { em: Date.now(), itens: r.medias };
  }
  const agora = Date.now(), JANELA = 30 * 864e5;
  const vendas = Array.from(conhecidas.values()).filter((v) => v.f && fam.has(Number(v.f.speciesId)) && agora - v.em < JANELA && !!v.f.shiny === !!pk.shiny);
  // prêmio do Shiny (1 em ~24 mil): mediana das vendas em gemas de shiny ÷ normais da mesma família (30 dias, sem lixo < 20 gemas)
  const premioShiny = (() => {
    const medG = (sh) => { const a = Array.from(conhecidas.values()).filter((v) => v.f && fam.has(Number(v.f.speciesId)) && agora - v.em < JANELA && !!v.f.shiny === sh && v.moeda === 'orb' && num(v.bruto) >= 20).map((v) => num(v.bruto)).sort((x, y) => x - y); return a.length >= 3 ? { med: a[Math.floor(a.length / 2)], n: a.length } : null; };
    const s = medG(true), n = medG(false);
    return s && n && n.med > 0 ? { razao: s.med / n.med, nS: s.n, nN: n.n, medS: s.med, medN: n.med } : null;
  })();

  // ---------------- anúncios abertos da família ----------------
  let anuncios = [], listouAgora = false;
  if (!rmtAberto && espRaiz) {
    for (const moeda of ['gold', 'orb']) {
      if (pk.shiny && moeda === 'gold') continue;
      for (let pag = 0; pag < (ARG.profundo ? 6 : ARG.objetivo === 'uso' ? 4 : 2); pag++) {
        const r = await pedir({ t: 'market.listar', tipo: 'pokemon', moeda, busca: '+' + espRaiz.name, ordem: 'baratos', criterios: [], elementos: [], tiposUnidos: true,
          soShiny: !!pk.shiny, pagina: pag, especieId: 0 }, (d) => d.indexOf('"t":"market"') >= 0 && d.indexOf('"aba":"vitrine"') >= 0);
        if (!r || !Array.isArray(r.linhas)) break;
        listouAgora = true;
        r.linhas.forEach((a, i) => { if (a && a.tipo === 'pokemon' && a.ficha && a.ficha.ivs) anuncios.push({ ...a, _pos: pag * (r.porPagina || 24) + i + 1, _pag: pag + 1 }); });
        if (r.linhas.length < (r.porPagina || 24)) break;
        await esperar(350);
      }
    }
  }
  if (!listouAgora) anuncios = D.anuncios();
  const vistosAn = new Set();
  anuncios = anuncios.filter((a) => a && a.ficha && fam.has(Number(a.ficha.speciesId)) && !!a.ficha.shiny === !!pk.shiny && (a.estado == null || a.estado === 'aberto')
    && !vistosAn.has(a.pokemonId) && vistosAn.add(a.pokemonId));

  // ---------------- modelo de preço ----------------
  const L = (f) => Math.max(80, num(f.level) || 1);
  function recursosDe(f) {
    const m = ehMega(f.speciesId), ev = evolFaltando(f.speciesId, ref.pokeId);
    return { z: !!f.tmElemental, aoe: !!f.tmAoe, mega: m, evol: ev };
  }
  // custo de um recurso na moeda pedida: digitado pelo usuário (gemas) > fragmentos × preço médio > nada
  const precoItem = (id, moeda) => { const x = mediasItens && mediasItens.itens && mediasItens.itens[id]; return x && x[moeda] && num(x[moeda].media) > 0 ? num(x[moeda].media) : 0; };
  const detRec = {};
  function custoR(k, moeda) {
    if (num(C[k]) > 0) { detRec[k] = 'valor seu (Custos)'; return moeda === 'orb' ? num(C[k]) : num(C[k]) * cambio; }
    const rk = k === 'mega' && pk.shiny ? 'megaShiny' : k, rc = REC[rk];
    // fragmento quase só é negociado em gemas (milhares de unidades); em ouro são poucas vendas com preço sem sentido.
    // Por isso a base é a gema; em ouro vira gema × câmbio do mercado de Pokémon.
    const g = precoItem(rc.item, 'orb');
    if (!g) { detRec[k] = 'sem preço do fragmento no mercado'; return 0; }
    const gemas = rc.qtd * g;
    detRec[k] = `${rc.qtd} fragmentos × ${Math.round(g)} gemas (média 7 dias) = ${Math.round(gemas).toLocaleString('pt-BR')} gemas${receitasDoJogo ? '' : ' · qtd padrão até reabrir a conta'}`;
    return moeda === 'orb' ? gemas : gemas * cambio;
  }
  const valorRec = (r, moeda) => (r.z ? custoR('zmove', moeda) : 0) + (r.aoe ? custoR('aoe', moeda) : 0) + (r.mega ? custoR('mega', moeda) : 0);
  function aplicaModelo(moeda, cambio) {   // cambio: ouro por gema
    const conv = (g) => (moeda === 'orb' ? g : g * cambio);
    // comparáveis: preço "cru" (sem recursos embutidos), na escala final
    let cs = vendas.filter((v) => v.moeda === moeda && v.bruto > 0).map((v) => {
      const p = papel, fz = forca(v.f, ref, p.w), rc = recursosDe(v.f);
      const cru = v.bruto - valorRec(rc, moeda) + conv(rc.evol * C.evolucao);
      return { v, fz, rc, cru, nivel: L(v.f) };
    }).filter((c) => c.fz > 0);
    if (!cs.length) return null;
    // tira lixo (venda a 2 ouro, 3 gemas, transferência entre amigos) e exageros
    const ord = cs.map((c) => c.cru).sort((a, b) => a - b), medBruta = ord[Math.floor(ord.length / 2)];
    const descartadas = cs.filter((c) => !(c.cru >= medBruta * 0.2 && c.cru <= medBruta * 6)).length;
    cs = cs.filter((c) => c.cru >= medBruta * 0.2 && c.cru <= medBruta * 6);
    if (!cs.length) return null;
    // quanto o preço sobe com a força útil (γ) e com o nível (β): regressão nos próprios dados, com limites
    let gama = 0.8, beta = 0.3, ajustado = false;
    if (cs.length >= 12) {
      const X = cs.map((c) => [1, Math.log(c.fz / fAlvo), Math.log(c.nivel / L(pk))]), y = cs.map((c) => Math.log(Math.max(1, c.cru)));
      const wR = cs.map((c) => Math.pow(0.5, (agora - c.v.em) / (5 * 864e5)));
      const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], b = [0, 0, 0];
      for (let i = 0; i < X.length; i++) for (let r = 0; r < 3; r++) { b[r] += wR[i] * X[i][r] * y[i]; for (let s = 0; s < 3; s++) A[r][s] += wR[i] * X[i][r] * X[i][s]; }
      const sol = resolver3(A, b);
      const sprF = desvio(X.map((x) => x[1])), sprL = desvio(X.map((x) => x[2]));
      if (sol) {
        if (sprF > 0.04) gama = Math.min(3, Math.max(0.2, sol[1]));
        if (sprL > 0.15) beta = Math.min(0.9, Math.max(0.05, sol[2]));
        ajustado = true;
      }
    }
    for (const c of cs) {
      c.eq = c.cru * Math.pow(fAlvo / c.fz, gama) * Math.pow(L(pk) / c.nivel, beta);
      const dF = Math.abs(Math.log(c.fz / fAlvo)), dL = Math.abs(Math.log(c.nivel / L(pk)));
      c.peso = Math.exp(-dF / 0.12) * Math.exp(-dL / 0.6) * Math.pow(0.5, (agora - c.v.em) / (7 * 864e5)) * (num(c.v.f.potencia) === num(pk.potencia) ? 1 : num(pk.potencia) >= 4 || num(c.v.f.potencia) >= 4 ? 0.35 : 0.8);
    }
    const tw = cs.reduce((s, c) => s + c.peso, 0), tw2 = cs.reduce((s, c) => s + c.peso * c.peso, 0);
    const nEf = tw2 ? (tw * tw) / tw2 : 0;
    const cru = quantilP(cs, 0.5), p25 = quantilP(cs, 0.25), p75 = quantilP(cs, 0.75);
    const rcA = recursosDe(pk);
    const extra = valorRec(rcA, moeda) - conv(rcA.evol * C.evolucao);
    const justo = Math.max(1, cru + extra);
    return { moeda, cs, cru, justo, p25: Math.max(1, p25 + extra), p75: Math.max(1, p75 + extra), nEf, gama, beta, ajustado, descartadas, rcA, extra, conv };
  }
  // câmbio ouro/gema: pelas vendas da própria família nas duas moedas; senão, o configurado
  // (vendas em gemas abaixo de 20 são lixo/transferência e estragariam o câmbio)
  let cambio = num(ARG.cambio) || 0, cambioFonte = 'o seu (configurado)';
  if (!cambio) {
    const med = (a) => { a = a.slice().sort((x, y) => x - y); return a.length ? a[Math.floor(a.length / 2)] : 0; };
    const gs = vendas.filter((v) => v.moeda === 'gold' && v.bruto > 0).map((v) => v.bruto), os = vendas.filter((v) => v.moeda === 'orb' && v.bruto >= 20).map((v) => v.bruto);
    const mg = med(gs), mo = med(os);
    const gf = gs.filter((x) => x >= mg * 0.2 && x <= mg * 6), of = os.filter((x) => x >= mo * 0.2 && x <= mo * 6);
    if (gf.length >= 5 && of.length >= 5) { cambio = med(gf) / med(of); cambioFonte = 'estimado pelas vendas desta família nas duas moedas'; }
    else if (num(ARG.cambioGlobal) > 0) { cambio = num(ARG.cambioGlobal); cambioFonte = 'média das últimas famílias analisadas'; }
    else { cambio = 40000; cambioFonte = 'padrão (poucas vendas nas duas moedas; ajuste em Custos)'; }
  }
  const modelos = {};
  for (const m of ['gold', 'orb']) { if (pk.shiny && m === 'gold') continue; const r = aplicaModelo(m, cambio); if (r) modelos[m] = r; }
  const disponiveis = Object.keys(modelos);
  let moeda = ARG.moeda === 'gold' || ARG.moeda === 'orb' ? ARG.moeda : null;
  if (modo === 'compra' && anuncio && !moeda) moeda = anuncio.moeda;
  if (!moeda || !modelos[moeda]) moeda = disponiveis.sort((a, b) => modelos[b].cs.length - modelos[a].cs.length)[0] || (pk.shiny ? 'orb' : 'gold');
  const md = modelos[moeda] || null;

  // ---------------- liquidez e tendência ----------------
  function liquidez(m) {
    const vs = vendas.filter((v) => v.moeda === m).sort((a, b) => b.em - a.em);
    const d1 = vs.filter((v) => agora - v.em < 864e5).length, d7 = vs.filter((v) => agora - v.em < 7 * 864e5).length;
    // se só li as vendas mais recentes, o ritmo sai do intervalo coberto por elas
    const span = vs.length >= 5 ? (vs[0].em - vs[vs.length - 1].em) / 864e5 : 0;
    const porDia = Math.max(d1, d7 / 7, span > 0.02 && span < 1 ? vs.length / Math.max(span, 1 / 24) : 0);
    const mo = modelos[m], teto = mo ? mo.p75 * 1.1 : Infinity;
    const ofertas = anuncios.filter((a) => a.moeda === m && num(a.preco) <= teto).length;
    const dias = porDia > 0 ? ofertas / porDia : Infinity;
    const nivel = porDia >= 5 && dias <= 1.5 ? 'alta' : porDia >= 1 && dias <= 4 ? 'media' : 'baixa';
    let texto;
    if (nivel === 'alta') texto = `Vende rápido: ${fmtN(porDia)} vendas por dia da família e ${ofertas} anúncio(s) com preço competitivo (~${dias < 1 ? 'menos de 1 dia' : fmtN(dias) + ' dia(s)'} para o mercado girar). Dá para anunciar perto do justo e vender logo.`;
    else if (nivel === 'media') texto = `Giro médio: ${fmtN(porDia)} venda(s) por dia e ${ofertas} anúncio(s) disputando (~${fmtN(dias)} dia(s) para girar). Anuncie com folga e baixe aos poucos.`;
    else texto = porDia === 0 ? `Quase ninguém comprou esta família nos últimos 7 dias. Vender pode demorar dias; comprar agora prende dinheiro (é difícil revender).` : `Pouca saída: ${fmtN(porDia)} venda(s) por dia contra ${ofertas} anúncio(s) (~${isFinite(dias) ? fmtN(dias) : '∞'} dia(s) para girar). Venda demora; compra prende dinheiro.`;
    return { nivel, porDia, d1, d7, ofertas, dias: isFinite(dias) ? dias : null, texto };
  }
  function tendencia(mo) {
    if (!mo) return null;
    // compara as vendas recentes com as anteriores (48 h; se tudo for mais novo que isso, a metade mais nova com a mais velha)
    const ord = mo.cs.slice().sort((a, b) => b.v.em - a.v.em);
    let corte = agora - 2 * 864e5, janela = '48 h';
    if (ord.filter((c) => c.v.em < corte).length < 4 && ord.length >= 8) { corte = ord[Math.floor(ord.length / 2)].v.em; janela = Math.max(1, Math.round((agora - corte) / 36e5)) + ' h'; }
    const rec = ord.filter((c) => c.v.em >= corte), ant = ord.filter((c) => c.v.em < corte);
    if (rec.length < 4 || ant.length < 4) return { pct: null, texto: 'Sem vendas suficientes para medir se o preço sobe ou cai.' };
    const a = quantilP(rec, 0.5), b = quantilP(ant, 0.5), pct = b ? (a - b) / b * 100 : 0;
    return { pct, janela, texto: Math.abs(pct) < 5 ? `Preço estável (últimas ${janela} contra as anteriores).` : pct > 0 ? `Preço subindo: as vendas das últimas ${janela} saíram ${fmtN(pct)}% acima das anteriores.` : `Preço caindo: as vendas das últimas ${janela} saíram ${fmtN(-pct)}% abaixo das anteriores.` };
  }
  const liq = liquidez(moeda), tend = tendencia(md);

  // valor de um Pokémon qualquer (anúncio) pelo mesmo modelo, para comparar anúncios entre si
  function valorDe(f, mo) {
    if (!mo) return null;
    const fz = forca(f, ref, papel.w); if (!fz) return null;
    const rc = recursosDe(f);
    const cruAlvo = mo.cru * Math.pow(fz / fAlvo, mo.gama) * Math.pow(L(f) / L(pk), mo.beta);
    return Math.max(1, cruAlvo + valorRec(rc, mo.moeda) - mo.conv(rc.evol * C.evolucao));
  }
  const taxaDe = (v, m) => (m === 'orb' ? M.taxa.taxaOrbDaVenda(v, 'pokemon') : Math.ceil(v * M.taxa.TAXA_GOLD));

  // ---------------- montar a resposta ----------------
  const st100 = statsEm(pk, ref, 100);
  const statsUteis = KS.map((k) => {
    const meds = md ? md.cs.map((c) => { const s = statsEm(c.v.f, ref, 100); return s ? num(s[k]) : 0; }).filter(Boolean).sort((a, b) => a - b) : [];
    const valor = st100 ? num(st100[k]) : 0;
    const abaixo = meds.filter((x) => x < valor).length;
    return { k, rot: ROT[k], peso: papel.w[k], usa: papel.w[k] >= 0.5, conta: papel.w[k] >= 0.15, iv: num(pk.ivs[k]), valor, mediana: meds.length ? meds[Math.floor(meds.length / 2)] : null, pct: meds.length ? Math.round(abaixo / meds.length * 100) : null };
  });
  // projeção: TODAS as formas da linha (raiz → evoluções → Megas), no nível atual, com stats, nota e selos de cada uma
  const nivelProj = Math.max(L(pk), num(pk.level));
  const estPk = fam.get(Number(pk.speciesId)) || 0;
  const formasLinha = Array.from(fam.entries()).map(([id, est]) => ({ e: buscar(id), est })).filter((x) => x.e)
    .sort((a, b) => a.est - b.est || (ehMega(a.e.pokeId) ? 1 : 0) - (ehMega(b.e.pokeId) ? 1 : 0) || a.e.pokeId - b.e.pokeId);
  // só do estágio atual para frente (olhando o Charizard não mostra Charmander/Charmeleon)
  // (e só os ramos que ESTE Pokémon alcança: as evoluções dele e as Megas)
  const alcanca = new Set([Number(pk.speciesId)]);
  { const fila = [Number(pk.speciesId)]; while (fila.length && alcanca.size < 30) { const id = fila.shift(), e = buscar(id); if (!e) continue;
    for (const meta of M.megas.megasDaEspecie(id)) { const mid = M.megas.pokeIdDaMega(meta); if (!alcanca.has(mid)) alcanca.add(mid); }
    for (const d of M.ram.destinosDeEvolucao(e, buscar)) if (d.temArte && !alcanca.has(d.pokeId)) { alcanca.add(d.pokeId); fila.push(d.pokeId); } } }
  const projecao = formasLinha.filter((x) => alcanca.has(x.e.pokeId)).slice(0, 12).map(({ e: f, est }) => {
    const s = statsEm(pk, f, nivelProj), p = papelDe(f);
    return { nome: f.name, mega: ehMega(f.pokeId), ref: f.pokeId === ref.pokeId, atual: f.pokeId === Number(pk.speciesId), antes: est < estPk && !ehMega(f.pokeId),
      nivel: nivelProj, stats: s, usa: p.usa, tipo: p.tipo, evol: evolFaltando(pk.speciesId, f.pokeId), selos: selosDe(pk, f) };
  });
  const rcA = recursosDe(pk);
  const conv = md ? md.conv : (g) => g;
  const vZ = custoR('zmove', moeda), vA = custoR('aoe', moeda), vM = custoR('mega', moeda);
  const recursos = [
    { nome: 'Z-Move', tem: rcA.z, valor: vZ, det: (pk.tmElemental ? String(pk.tmElemental) + ' · ' : '') + detRec.zmove },
    { nome: 'TM AoE', tem: rcA.aoe, valor: vA, det: detRec.aoe },
    { nome: pk.shiny ? 'Mega Shiny' : 'Mega', tem: rcA.mega, valor: vM, det: (outland ? 'Outland não tem Mega' : megasPossiveis.length ? (rcA.mega ? 'já é Mega' : 'pode virar ' + megasPossiveis.map((m) => m.name).join(' / ')) : 'sem Mega na linha') + ' · ' + detRec.mega },
    { nome: 'Shiny', tem: !!pk.shiny, valor: pk.shiny && premioShiny && md && premioShiny.razao > 1 ? Math.round(md.justo - md.justo / premioShiny.razao) : null,
      det: (pk.shiny ? 'raro (1 em ~24 mil capturas), stats ×3; compara SÓ com shiny e só vende em gemas' : 'compara só com não shiny')
        + (premioShiny ? ` · na família, shiny vende ~${fmtN(premioShiny.razao, 1)}× o normal (mediana ${fmtN(premioShiny.medS)} vs ${fmtN(premioShiny.medN)} gemas; ${premioShiny.nS} e ${premioShiny.nN} vendas)${pk.shiny ? '; o valor ao lado é a parte do justo que vem de ser shiny (já está dentro do justo)' : ''}` : ` · ${pk.shiny ? 'poucas vendas normais lidas para medir o prêmio, mas o justo já vem só de shinies' : 'sem base para medir o prêmio do shiny'}`) },
    { nome: 'Evoluções que faltam', tem: rcA.evol > 0, valor: -conv(rcA.evol * C.evolucao), det: rcA.evol ? rcA.evol + ' até ' + ref.name : 'já está na forma final' },
  ];
  const somaRecursos = recursos.reduce((s, r) => s + (r.tem && r.valor && r.nome !== 'Shiny' ? r.valor : 0), 0);

  const ultima = vendas.filter((v) => v.moeda === moeda).sort((a, b) => b.em - a.em)[0] || null;
  const lista = md ? md.cs.slice().sort((a, b) => b.peso - a.peso).slice(0, 10).map((c) => ({
    nome: c.v.f.nome, nivel: c.v.f.level, P: c.v.f.potencia, Q: c.v.f.quality, iv: KS.reduce((s, k) => s + num(c.v.f.ivs[k]), 0), em: c.v.em, preco: c.v.bruto,
    z: c.rc.z, aoe: c.rc.aoe, mega: c.rc.mega, evol: c.rc.evol, cru: c.cru, eq: c.eq, peso: c.peso, forcaPct: Math.round((c.fz / fAlvo - 1) * 100), selos: selosDe(c.v.f, buscar(c.v.f.speciesId) || ref),
  })) : [];

  const confianca = !md ? 'nenhuma' : md.nEf >= 8 ? 'alta' : md.nEf >= 4 ? 'media' : 'baixa';
  const res = {
    modo, detectado, moeda, disponiveis, cambio, cambioFonte, raiz, raizNome: espRaiz ? espRaiz.name : '',
    pk: { id: pk.id, nome: pk.apelido || pk.nome, especie: espAlvo.name, shiny: !!pk.shiny, nivel: num(pk.level), P: num(pk.potencia) || 1, Q: num(pk.quality), iv: KS.reduce((s, k) => s + num(pk.ivs[k]), 0), ivs: pk.ivs, nota: num(pk.nota), outland, z: rcA.z, aoe: rcA.aoe, mega: rcA.mega, selos: selosDe(pk, espAlvo) },
    papel: { tipo: papel.tipo, usa: papel.usa.map((k) => ROT[k]), ignora: papel.ignora.map((k) => ROT[k]), forma: ref.name },
    stats: statsUteis, projecao, recursos, somaRecursos,
    historico: { ultima: ultima ? { preco: ultima.bruto, em: ultima.em, nome: ultima.f.nome, nivel: ultima.f.level } : null, n: md ? md.cs.length : 0, total: vendas.length, descartadas: md ? md.descartadas : 0, paginasLidas, falhaTabela, lista },
    liquidez: liq, tendencia: tend, avisos: [],
  };
  if (!md) {
    res.recomendacao = { cor: 'a', titulo: 'Sem vendas comparáveis', texto: `Não achei vendas de ${espRaiz ? espRaiz.name : 'esta família'}${pk.shiny ? ' shiny' : ''} em ${moeda === 'orb' ? 'gemas' : 'ouro'} nos últimos 30 dias. Use o botão "Analisar tudo" ou troque a moeda.` };
    return { ...res, vendasNovas: novas };
  }
  const justo = md.justo;
  res.preco = { justo, p25: md.p25, p75: md.p75, cru: md.cru, confianca, nEf: md.nEf, gama: md.gama, beta: md.beta, ajustado: md.ajustado };
  // A PROVA: as 3 vendas reais mais parecidas com este (mesmo peso que a conta usa), para conferir com os próprios olhos
  // (3 da moeda analisada + 1 da outra moeda, se houver; cada uma com a SUA moeda, sem converter)
  const statsReais = (f) => { const e = buscar(Number(f.speciesId)) || ref, s = statsEm(f, e, Math.max(1, num(f.level))); return s ? Object.fromEntries(KS.map((k) => [k, Math.round(num(s[k]))])) : null; };
  const provaDe = (mdx, n) => mdx.cs.slice().sort((a, b) => b.peso - a.peso).slice(0, n).map((c) => ({
    nome: c.v.f.nome, nivel: num(c.v.f.level), P: num(c.v.f.potencia) || 1, nota: num(c.v.f.nota), preco: c.v.bruto, em: c.v.em, moeda: mdx.moeda,
    iv: KS.reduce((s, k) => s + num(c.v.f.ivs && c.v.f.ivs[k]), 0), ivsUsa: KS.filter((k) => papel.w[k] >= 0.5).map((k) => ROT[k] + ' ' + num(c.v.f.ivs && c.v.f.ivs[k])),
    shiny: !!c.v.f.shiny, evol: c.rc.evol, st: statsReais(c.v.f), paraEste: Math.round(c.eq + mdx.extra), z: c.rc.z, aoe: c.rc.aoe, mega: c.rc.mega, forcaPct: Math.round((c.fz / fAlvo - 1) * 100) }));
  const outraM = moeda === 'orb' ? 'gold' : 'orb', mdOutra = modelos[outraM];
  res.parecidas = provaDe(md, mdOutra ? 3 : 4).concat(mdOutra ? provaDe(mdOutra, 1) : []);
  res.provaUsa = KS.filter((k) => papel.w[k] >= 0.5);
  res.pkSt = statsReais(pk);
  res.nComparaveis = md.cs.length;
  res.ivsUsa = KS.filter((k) => papel.w[k] >= 0.5).map((k) => ROT[k] + ' ' + num(pk.ivs[k]));
  // anúncios comparados pelo mesmo modelo
  // ficha resumida para comparar lado a lado: selos, stats que importam (na escala de ref, Nv 100) e recursos
  const usaK = KS.filter((k) => papel.w[k] >= 0.5);
  function cartao(f) {
    const s = statsEm(f, ref, ARG.objetivo === 'uso' ? Math.max(1, num(f.level) || 1) : 100), e = buscar(f.speciesId);
    return { nome: f.apelido || f.nome || (e && e.name) || '', especie: e ? e.name : '', nivel: num(f.level), selos: selosDe(f, e || ref),
      stats: usaK.map((k) => ({ k, rot: ROT[k], v: s ? num(s[k]) : 0 })), z: !!f.tmElemental, aoe: !!f.tmAoe, mega: ehMega(f.speciesId), evol: evolFaltando(f.speciesId, ref.pokeId) };
  }
  const ans = anuncios.filter((a) => a.moeda === moeda && num(a.preco) > 0).map((a) => {
    const v = valorDe(a.ficha, md);
    return v ? { id: a.id, pokemonId: a.pokemonId, nome: a.ficha.nome, nivel: num(a.ficha.level), P: num(a.ficha.potencia), Q: num(a.ficha.quality), iv: KS.reduce((s, k) => s + num(a.ficha.ivs[k]), 0), preco: num(a.preco), vendedor: a.vendedor, valor: v, razao: v / num(a.preco),
      z: !!a.ficha.tmElemental, aoe: !!a.ficha.tmAoe, mega: ehMega(a.ficha.speciesId), forcaPct: Math.round((forca(a.ficha, ref, papel.w) / fAlvo - 1) * 100),
      pos: a._pos || null, pag: a._pag || null, cartao: cartao(a.ficha), fz: forca(a.ficha, ref, papel.w), fzReal: forcaReal(a.ficha, ref, papel.w), rc: recursosDe(a.ficha) } : null;
  }).filter(Boolean);
  const fmtM = (v) => fmtMoeda(v, moeda);
  const porque = [];
  porque.push(`${md.cs.length} venda(s) reais de ${espRaiz.name} e evoluções em ${moeda === 'orb' ? 'gemas' : 'ouro'} (30 dias${md.descartadas ? `; ${md.descartadas} descartada(s) por preço fora da curva` : ''}).`);
  porque.push(`Tudo levado à escala de ${ref.name} no nível 100 e comparado só pelo que ele usa: ${papel.usa.map((k) => ROT[k]).join(', ')}${papel.ignora.length ? ` (ignora ${papel.ignora.map((k) => ROT[k]).join(', ')})` : ''}.`);
  porque.push(`Das vendas tirei Mega, Z-Move e AoE que vieram juntos e somei as evoluções que faltavam; o nível pesa ${md.ajustado ? 'pelo que os próprios dados mostram' : 'pelo padrão'} (β ${md.beta.toFixed(2)}).`);
  if (md.extra) porque.push(`Seus recursos: ${md.extra > 0 ? '+' : '−'}${fmtM(Math.abs(md.extra))} (${recursos.filter((r) => r.tem && r.valor).map((r) => r.nome).join(', ')}).`);
  porque.push(`Mediana ponderada (os mais parecidos e mais recentes pesam mais): ${fmtM(justo)}. Faixa ${fmtM(md.p25)}–${fmtM(md.p75)}. Confiança ${confianca} (${md.nEf.toFixed(1)} vendas efetivas).`);

  if (modo === 'venda') {
    const folga = liq.nivel === 'alta' ? 0.10 : liq.nivel === 'media' ? 0.18 : 0.25;
    let anunciar = arred(justo * (1 + folga), moeda);
    const minimo = arred(justo, moeda);
    const taxa = taxaDe(anunciar, moeda), liquido = anunciar - taxa;
    const maisBaratos = ans.filter((a) => a.preco < anunciar && a.razao >= 0.95).sort((a, b) => a.preco - b.preco);
    res.venda = { anunciar, minimo, taxa, liquido, liquidoMin: minimo - taxaDe(minimo, moeda), folga, concorrentes: maisBaratos.length, maisBarato: maisBaratos[0] || null, passo: moeda === 'orb' ? 100 : arred(justo * 0.01, moeda) };
    porque.push(`Anunciar ${Math.round(folga * 100)}% acima do justo (liquidez ${liq.nivel}) e baixar de ${fmtM(res.venda.passo)} em ${fmtM(res.venda.passo)} até o mínimo; abaixo de ${fmtM(minimo)} é prejuízo.`);
    let cor = 'v', titulo = 'Venda agora', texto;
    if (tend && tend.pct != null && tend.pct > 8) { cor = 'a'; titulo = 'Espere algumas horas'; texto = `O preço está subindo (${fmtN(tend.pct)}% nas últimas 48 h). Segure umas horas e anuncie a ${fmtM(arred(anunciar * (1 + Math.min(0.15, tend.pct / 200)), moeda))}.`; }
    else if (liq.nivel === 'baixa' && maisBaratos.length >= 3) { cor = 'a'; titulo = 'Espere ou anuncie no mínimo'; texto = `Há ${maisBaratos.length} anúncio(s) parecidos mais baratos e pouca saída. Ou espere eles venderem (1–3 dias), ou anuncie perto de ${fmtM(minimo)}.`; }
    else if (maisBaratos.length >= 5) { cor = 'a'; titulo = 'Venda, mas brigue no preço'; texto = `${maisBaratos.length} anúncio(s) parecidos abaixo de ${fmtM(anunciar)}. Anuncie a ${fmtM(arred(Math.max(minimo, maisBaratos[0].preco * 0.99), moeda))} para sair na frente.`; }
    else texto = `Anuncie a ${fmtM(anunciar)} (você recebe ${fmtM(liquido)} depois da taxa de ${fmtM(taxa)}). Se não vender, baixe aos poucos até ${fmtM(minimo)}.`;
    if (tend && tend.pct != null && tend.pct < -8 && cor === 'v') texto += ` O preço vem caindo (${fmtN(tend.pct)}%): não espere muito.`;
    res.recomendacao = { cor, titulo, texto };
  } else {
    const preco = anuncio ? num(anuncio.preco) : null;
    const moedaAn = anuncio ? anuncio.moeda : moeda;
    if (preco && moedaAn === moeda) {
      const diff = (preco - justo) / justo * 100;
      const liquidoRevenda = arred(justo, moeda) - taxaDe(arred(justo, moeda), moeda);
      res.compra = { preco, diff, lucroRevenda: liquidoRevenda - preco, taxaRevenda: taxaDe(arred(justo, moeda), moeda) };
      const forte = confianca !== 'baixa' && confianca !== 'nenhuma';
      if (diff <= -25 && (forte || diff <= -40)) res.alerta = { titulo: `OFERTA MUITO BAIXA: ${fmtN(-diff)}% abaixo do justo`, texto: `Vendas parecidas saíram a ${fmtM(justo)}. Este anúncio custa ${fmtM(preco)}.${res.compra.lucroRevenda > 0 ? ` Revendendo no justo, sobra ${fmtM(res.compra.lucroRevenda)} depois da taxa.` : ''}` };
      porque.push(`Anúncio a ${fmtM(preco)}: ${diff <= 0 ? fmtN(-diff) + '% abaixo' : fmtN(diff) + '% acima'} do justo.`);
    } else if (preco) res.avisos.push(`O anúncio está em ${moedaAn === 'orb' ? 'gemas' : 'ouro'}; a análise está em ${moeda === 'orb' ? 'gemas' : 'ouro'}. Troque a moeda para comparar o preço.`);
    else res.avisos.push('Não achei o preço deste anúncio (abra pelo "Ver ficha" no Mercado).');
    // melhor anúncio (inclusive de outro estágio da linha) pelo mesmo modelo
    const saldo = lerSaldo(moeda);
    const razaoAlvo = preco && moedaAn === moeda ? justo / preco : 0;
    const melhores = ans.filter((a) => a.pokemonId !== pk.id && (saldo == null || a.preco <= saldo)).sort((a, b) => b.razao - a.razao);
    const todosRz = ans.filter((a) => a.pokemonId !== pk.id).sort((a, b) => b.razao - a.razao);   // ranking SEM filtro de saldo: "o melhor" tem que ser o melhor de verdade
    const melhorGeral = razaoAlvo > 0 && todosRz[0] && todosRz[0].razao > razaoAlvo * 1.03 ? todosRz[0] : null;
    const melhor = razaoAlvo > 0 && melhores[0] && melhores[0].razao > razaoAlvo * 1.03 ? melhores[0] : (melhorGeral ? Object.assign(melhorGeral, { foraSaldo: true }) : null);   // sem preço deste, não há com o que comparar o negócio
    if (melhor) {
      melhor.comoAchar = melhor.pos
        ? `No Mercado (RMT): busque "+${espRaiz.name}", ordem "Mais baratos", moeda ${moeda === 'orb' ? 'Gemas' : 'Ouro'}. É o nº ${melhor.pos} da lista (página ${melhor.pag}), vendedor ${melhor.vendedor}, a ${fmtM(melhor.preco)}.`
        : `No Mercado (RMT): busque "+${espRaiz.name}" e procure o anúncio de ${melhor.vendedor} a ${fmtM(melhor.preco)}.`;
      // por que ele é melhor: diferença nos stats que importam (mesma escala)
      const ca = cartao(pk);
      melhor.porQue = melhor.cartao.stats.map((s, i) => ({ rot: s.rot, dif: ca.stats[i] && ca.stats[i].v ? Math.round((s.v / ca.stats[i].v - 1) * 100) : 0 }));
    }
    res.melhorAnuncio = melhor;
    res.esteEhMelhor = !melhor && razaoAlvo > 0 && todosRz.length >= 5; res.nComparados = todosRz.length;
    res.atual = { ...cartao(pk), preco: preco || null, vendedor: anuncio ? anuncio.vendedor : null, valor: justo };
    res.saldo = saldo;
    const diff = res.compra ? res.compra.diff : null;
    let cor, titulo, texto;
    if (diff == null) { cor = 'a'; titulo = 'Sem preço para comparar'; texto = `O justo para este Pokémon é ${fmtM(justo)}.`; }
    else if (diff <= -10 && res.compra.lucroRevenda > 0) { cor = 'v'; titulo = 'Compre este'; texto = `Está ${fmtN(-diff)}% abaixo do que parecidos venderam (${fmtM(justo)}).${liq.nivel === 'baixa' ? ' Atenção: pouca saída; compre se for usar.' : ''}`; }
    else if (diff <= 10) { cor = 'a'; titulo = 'Preço justo'; texto = `Está no preço (${diff >= 0 ? '+' : ''}${fmtN(diff)}%). Compre se precisa dele; para revenda a margem é curta (taxa de ${fmtM(res.compra.taxaRevenda)}).`; }
    else { cor = 'r'; titulo = 'Caro: não compre este'; texto = `Está ${fmtN(diff)}% acima do justo (${fmtM(justo)}). Só valeria perto de ${fmtM(arred(justo, moeda))}: espere baixar.`; }
    // trava de confiança: se o justo passa da venda mais cara que existe e a base é fraca, o "barato" é estimativa, não prova
    const nAcima = md.cs.filter((c) => c.v.bruto >= justo * 0.9).length, maxVenda = Math.max(0, ...md.cs.filter((c) => c.v.bruto < justo * 0.9).map((c) => c.v.bruto));
    if (cor === 'v' && nAcima < 2 && confianca === 'baixa') { cor = 'a'; titulo = 'Talvez barato (sem prova forte)'; texto = `A conta dá ${fmtM(justo)}, mas é estimativa: ${nAcima ? 'só 1 venda parecida chegou perto disso; as outras' : 'nenhuma venda parecida chegou perto disso; elas'} ficaram até ${fmtM(maxVenda)}, e quase todas eram mais fracas/de nível menor que este. ${preco > maxVenda ? `Pagar ${fmtM(preco)} ${nAcima ? 'é mais que quase todas as vendas reais' : 'é mais que qualquer venda real'}; compre se for usar, não para revender.` : 'Para revender, o lucro não está garantido.'}`; }
    if (melhor) {
      // a cor continua sendo a DESTE anúncio; a sugestão do outro vem separada, no cartão "Anúncio melhor"
      const maisFraco = melhor.fz < fAlvo * 0.97;
      titulo = (diff != null && diff > 10 ? 'Não compre este. ' : diff != null && diff > -10 ? 'Este está no preço. ' : '') + (maisFraco ? 'Negócio melhor (mas mais fraco): ' : 'Há um anúncio melhor: ') + melhor.vendedor;
      if (maisFraco) texto += ` Atenção: o de ${melhor.vendedor} é MAIS FRACO que este (${Math.round((1 - melhor.fz / fAlvo) * 100)}% menos força); ele só rende mais pelo que custa.`;
      texto += ` O de ${melhor.vendedor} custa ${fmtM(melhor.preco)} e vale ~${fmtM(melhor.valor)} (${Math.round((melhor.razao - 1) * 100)}% a mais do que custa). Veja a comparação logo acima.`;
      if (cor === 'r') cor = 'a';
    }
    if (res.compra) texto += ` Conta: compra ${fmtM(preco)} → revende no justo ${fmtM(arred(justo, moeda))} − taxa ${fmtM(res.compra.taxaRevenda)} = ${res.compra.lucroRevenda >= 0 ? 'lucro' : 'prejuízo'} de ${fmtM(Math.abs(res.compra.lucroRevenda))}. O justo vem de ${md ? md.cs.length : 0} venda(s) reais parecidas.`;
    res.recomendacao = { cor, titulo, texto };
    res.objetivo = ARG.objetivo === 'uso' ? 'uso' : 'revenda';
    if (!listouAgora) res.avisos.push(`A janela do Mercado está aberta, então comparei só com os ${anuncios.length} anúncio(s) desta linha que você já viu (buscar mais trocaria a lista na sua tela). Para comparar com mais: feche a janela do Mercado e clique em ↻ na aba; o Mago Mercado lembra deste Pokémon.`);
    if (reusado) res.avisos.push('Analisando o último Pokémon que você abriu (a ficha já foi fechada).');

    // ---------- PARA USAR ----------
    // Força REAL: os stats que a forma final usa, no nível que ele tem (P, Q, IV e nível já dentro).
    // Custo com o MESMO kit: preço + o que custaria pôr nele os recursos que este tem e ele não (Z-Move, AoE, Mega).
    // Assim um anúncio "pelado" barato não parece melhor só porque ainda falta comprar Mega/Z-Move/AoE.
    if (res.objetivo === 'uso') {
      const pctDe = (x, arr) => arr.length ? Math.round(arr.filter((y) => y < x).length / arr.length * 100) : null;
      const fR = forcaReal(pk, ref, papel.w);
      const kitFalta = (r) => (rcA.z && !r.z ? custoR('zmove', moeda) : 0) + (rcA.aoe && !r.aoe ? custoR('aoe', moeda) : 0) + (rcA.mega && !r.mega ? custoR('mega', moeda) : 0) + (r.evol > rcA.evol ? (r.evol - rcA.evol) * conv(C.evolucao) : 0);
      const fzVendas = md.cs.map((c) => forcaReal(c.v.f, ref, papel.w)).filter((x) => x > 0);
      const op = ans.filter((a) => a.pokemonId !== pk.id && a.fzReal > 0).map((a) => ({ ...a, kit: kitFalta(a.rc), custoTotal: a.preco + kitFalta(a.rc) }));
      op.forEach((a) => { a.custoF = a.custoTotal / a.fzReal; a.forcaRealPct = Math.round((a.fzReal / fR - 1) * 100); });
      const todos = fzVendas.concat(op.map((a) => a.fzReal));
      // GENÉTICA: a mesma força, mas no nível 100 para todos (só P, Q e IV). Mostra se é forte por genes ou só por estar upado.
      const fGen = forca(pk, ref, papel.w);
      const gens = (md ? md.cs.map((c) => c.fz) : []).concat(ans.filter((a) => a.pokemonId !== pk.id && a.fz > 0).map((a) => a.fz));
      const genPct = pctDe(fGen, gens);
      const pctF = pctDe(fR, todos), topo = todos.length ? Math.max(fR, ...todos) : fR;
      const S = selosDe(pk, ref);
      const custoF = preco && moedaAn === moeda ? preco / fR : null;
      const cs2 = op.map((a) => a.custoF).sort((x, y) => x - y), custoMed = cs2.length ? cs2[Math.floor(cs2.length / 2)] : null;
      // Alternativas. Z-Move e AoE são OPCIONAIS (golpes): um anúncio sem eles, mas com força parecida e bem mais barato, é recomendado,
      // dizendo o que falta e quanto custaria pôr depois. Mega e evoluções que faltam são NECESSÁRIAS para chegar nessa força
      // (a força é medida na forma de ${ref.name}), então o custo delas entra no preço do outro.
      const necessario = (r) => (ehMega(ref.pokeId) && !r.mega ? custoR('mega', moeda) : 0) + (r.evol > 0 ? r.evol * conv(C.evolucao) : 0);
      const opcional = (r) => (rcA.z && !r.z ? custoR('zmove', moeda) : 0) + (rcA.aoe && !r.aoe ? custoR('aoe', moeda) : 0);
      op.forEach((a) => { a.nec = necessario(a.rc); a.opc = opcional(a.rc); a.custoBase = a.preco + a.nec; a.custoComKit = a.custoBase + a.opc; a.pf = a.custoBase / a.fzReal;
        a.faltaNec = [ehMega(ref.pokeId) && !a.rc.mega ? 'Mega' : '', a.rc.evol > 0 ? a.rc.evol + ' evolução(ões)' : ''].filter(Boolean);
        a.faltaOpc = [rcA.z && !a.rc.z ? 'Z-Move' : '', rcA.aoe && !a.rc.aoe ? 'AoE' : ''].filter(Boolean); });
      const cabem = op.filter((a) => saldo == null || a.custoBase <= saldo);
      const pfEste = preco ? preco / fR : null;
      const maisBaratoParecido = preco ? cabem.filter((a) => (a.fzReal >= fR * 0.9 && a.custoBase <= preco * 0.85) || (a.fzReal >= fR * 0.8 && a.custoBase <= preco * 0.6)).sort((a, b) => a.pf - b.pf)[0] || null : null;
      const maisForte = cabem.filter((a) => a.fzReal > fR * 1.1 && pfEste && a.pf <= pfEste * 1.1).sort((a, b) => b.fzReal - a.fzReal)[0] || null;
      let alt = null, altPorque = '';
      if (maisBaratoParecido) { alt = maisBaratoParecido; altPorque = 'mais barato'; }
      else if (maisForte) { alt = maisForte; altPorque = 'mais forte'; }
      const topoPf = pfEste ? op.filter((a) => a.fzReal >= fR * 0.7 && a.pf < pfEste * 0.97).sort((a, b) => a.pf - b.pf)[0] : null;   // o melhor de TODOS, mesmo fora do saldo
      if (!alt && pfEste) { const cb = cabem.filter((a) => a.fzReal >= fR * 0.7 && a.pf < pfEste * 0.97).sort((a, b) => a.pf - b.pf)[0]; if (cb) { alt = cb; altPorque = 'custo-benefício'; } else if (topoPf) { alt = Object.assign(topoPf, { foraSaldo: true }); altPorque = 'custo-benefício'; } }
      if (alt) {
        alt.comoAchar = (alt.pos
          ? `No Mercado (RMT): busque "+${espRaiz.name}", ordem "Mais baratos", moeda ${moeda === 'orb' ? 'Gemas' : 'Ouro'}. É o nº ${alt.pos} da lista (página ${alt.pag}), vendedor ${alt.vendedor}, a ${fmtM(alt.preco)}.`
          : `No Mercado (RMT): busque "+${espRaiz.name}" e procure o anúncio de ${alt.vendedor} a ${fmtM(alt.preco)}.`)
          + (alt.nec > 0 ? ` Precisa de ${alt.faltaNec.join(' e ')} para ter essa força: +${fmtM(alt.nec)} (total ${fmtM(alt.custoBase)}).` : '')
          + (alt.opc > 0 ? ` Não tem ${alt.faltaOpc.join(' nem ')}; se quiser os mesmos golpes deste, +${fmtM(alt.opc)} (total ${fmtM(alt.custoComKit)}).` : '');
        const ca = cartao(pk);
        alt.porQue = alt.cartao.stats.map((s, i) => ({ rot: s.rot, dif: ca.stats[i] && ca.stats[i].v ? Math.round((s.v / ca.stats[i].v - 1) * 100) : 0 }));
        alt.valor = alt.custoBase;
        alt.genDif = fGen ? Math.round((alt.fz / fGen - 1) * 100) : null;
        const nA = num(alt.cartao.nivel), nE = num(pk.level);
        const hojeTxt = alt.forcaRealPct >= 0 ? `${alt.forcaRealPct}% mais forte hoje` : `${Math.abs(alt.forcaRealPct)}% mais fraco hoje`;
        const genTxt = alt.genDif == null ? '' : alt.genDif >= 3 ? `e com potencial melhor (+${alt.genDif}%, sem contar o nível)` : alt.genDif <= -3 ? `mas com potencial pior (${alt.genDif}%): a vantagem vem só do nível (${fmtN(nA)} contra ${fmtN(nE)})` : 'com potencial parecido';
        alt.motivo = `${alt.vendedor}: ${hojeTxt} ${genTxt}.`;
      }
      res.melhorAnuncio = alt;
      res.esteEhMelhor = !alt && !!pfEste && !topoPf && op.length >= 5; res.nComparados = op.length;
      if (preco) res.atual.valor = preco;
      const fraco = [];
      if (S.P <= 2) fraco.push(`Potência ${S.P} (P4 dá +25% em tudo, P5 dá +100%)`);
      if (S.tQ <= 2) fraco.push(`Qualidade ${S.Q.toLocaleString('pt-BR')} baixa`);
      if (S.tIV <= 2) fraco.push(`IV ${S.iv}/192 baixo`);
      const bons = statsUteis.filter((s) => s.usa && s.pct != null && s.pct >= 70).map((s) => s.rot);
      const kitTem = [rcA.z ? 'Z-Move' : '', rcA.aoe ? 'AoE' : '', rcA.mega ? 'Mega' : ''].filter(Boolean);
      const faltaTxt = (a) => [rcA.z && !a.rc.z ? 'Z-Move' : '', rcA.aoe && !a.rc.aoe ? 'AoE' : '', rcA.mega && !a.rc.mega ? 'Mega' : ''].filter(Boolean);
      // PREÇO JUSTO PARA USAR: quanto os anúncios parecidos (≥ 85% da força deste) cobram por ponto de força, já com o mesmo kit
      // o kit tem preço fixo (não cresce com a força): justo = kit deste + (preço do Pokémon "pelado" por ponto de força) × força deste
      const parecidos = op.filter((a) => a.fzReal >= fR * 0.85);
      const base = parecidos.length >= 3 ? parecidos : op;
      const bcf = base.map((a) => Math.max(0, a.preco - valorRec(a.rc, moeda)) / a.fzReal).filter((x) => x > 0).sort((x, y) => x - y);
      const bMed = bcf.length ? bcf[Math.floor(bcf.length / 2)] : null;
      // Preferência: o que REALMENTE vendeu (Tabela de preços), não o que os vendedores pedem. Anúncios só se faltar venda.
      const vSim = (md ? md.cs : []).map((c) => ({ c, fz: forcaReal(c.v.f, ref, papel.w) })).filter((x) => x.fz > 0 && x.c.cru > 0);
      const vPar = vSim.filter((x) => x.fz >= fR * 0.85);
      const vBase = vPar.length >= 3 ? vPar : vSim;
      const vcf = vBase.map((x) => x.c.cru / x.fz).sort((a, b) => a - b);
      const vMed = vcf.length >= 3 ? vcf[Math.floor(vcf.length / 2)] : null;
      const fonteUso = vMed ? 'vendas' : 'anuncios';
      // de quais espécies da família vieram os parecidos (vendas reais e anúncios), para a tela dizer com quem comparou
      const contaEsp = (ids) => { const m = new Map(); for (const id of ids) { const e = buscar(id); const n = e ? e.name : '?'; m.set(n, (m.get(n) || 0) + 1); } return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([n, q]) => `${q} ${n}`).join(', '); };
      const compVendas = contaEsp(vBase.map((x) => x.c.v.f.speciesId));
      const compAnuncios = contaEsp(op.map((a) => a.ficha ? a.ficha.speciesId : 0));
      const justoUso = vMed ? arred(valorRec(rcA, moeda) + vMed * fR, moeda) : bMed ? arred(valorRec(rcA, moeda) + bMed * fR, moeda) : null;
      const diffUso = justoUso && preco && moedaAn === moeda ? Math.round((preco / justoUso - 1) * 100) : null;
      // opções para usar no seu saldo: parecidas ou mais fortes, ordenadas pelo custo com o mesmo kit por ponto de força
      const opcoes = cabem.filter((a) => a.fzReal >= fR * 0.85).sort((a, b) => a.pf - b.pf).slice(0, 5).map((a) => ({
        vendedor: a.vendedor, preco: a.preco, custoBase: a.custoBase, custoComKit: a.custoComKit, nec: a.nec, opc: a.opc, faltaNec: a.faltaNec, faltaOpc: a.faltaOpc,
        forcaRealPct: a.forcaRealPct, nivel: a.nivel, selos: a.cartao.selos, pos: a.pos, pag: a.pag, kitDeles: [a.rc.z ? 'Z-Move' : '', a.rc.aoe ? 'AoE' : '', a.rc.mega ? 'Mega' : ''].filter(Boolean),
        maisBarato: preco ? Math.round((1 - a.custoBase / preco) * 100) : null }));
      res.uso = { pctForca: pctF, forcaPctTopo: Math.round((fR / topo - 1) * 100), custoF, custoMed, custoPct: custoF && custoMed ? Math.round((custoF / custoMed - 1) * 100) : null,
        fraco, bons, forma: ref.name, nivel: num(pk.level), kit: kitTem, nOp: op.length, nParecidos: parecidos.length, justoUso, diffUso, opcoes, buscar: espRaiz.name,
        revenda: { justo, diff: res.compra ? res.compra.diff : null } };
      // OUTLAND: não evolui, não aceita Mega, Z-Move nem AoE: o que ele tem hoje é o teto. Comparar só com outros Outland
      // (que costumam ser fracos) engana, então aqui o critério é absoluto: nota e IV dos stats que ele usa.
      let outInfo = null;
      if (outland) {
        const usados = KS.filter((k) => papel.w[k] >= 0.5);
        const ivBaixos = usados.filter((k) => num(pk.ivs[k]) <= 16).map((k) => ROT[k] + ' ' + num(pk.ivs[k]));
        const ivBons = usados.filter((k) => num(pk.ivs[k]) >= 26).map((k) => ROT[k] + ' ' + num(pk.ivs[k]));
        const nomeN = String(espAlvo.name || '').split(' ').slice(1).join(' ');
        let normal = null;
        if (nomeN) for (const e of G.esp.values()) if (e && e.name === nomeN && !M.out.isOutlandPokeId(e.pokeId)) { normal = e; break; }
        let topoN = null, fN = 0;
        if (normal) for (const f of M.pot.formasFinaisDaEspecie(normal, buscar)) { const z = forcaReal(pk, f, papelDe(f).w); if (z > fN) { fN = z; topoN = f; } }
        outInfo = { ivBaixos, ivBons, notaBaixa: S.tN <= 2, normal: topoN ? topoN.name : null, difNormal: topoN && fN ? Math.round((fR / fN - 1) * 100) : null,
          bom: S.tN >= 3 && ivBaixos.length === 0 };
      }
      // VEREDITO (prático): a força decide se serve; o preço contra os parecidos decide se compra este ou outro
      let c2, t2, x2;
      // RÉGUA (piso, não teto): a ideia é achar Pokémon BARATO que não seja ruim, não empurrar para os caros.
      // Ruim (descarta) = nota < 3,5, ou 2+ stats usados com IV ≤ 10, ou abaixo de 25% da linha.
      // Serve bem = não é ruim, no máximo 1 stat usado com IV ≤ 16 e pelo menos na metade de cima da linha (50%).
      // A partir daí quem decide é o PREÇO pela força, contra as vendas reais.
      // Julga o VALOR do stat (P, Q e IV juntos, no Nv 100, contra a linha), não o IV cru: um P5 dobra os stats,
      // então IV baixo num P5 pode dar stat alto. A nota do jogo é geral (todos os stats) e fica só como informação.
      const usadosS = statsUteis.filter((x) => x.usa && x.pct != null);
      const ivRuins = usadosS.filter((x) => x.pct < 35).map((x) => `${x.rot} (melhor que só ${x.pct}% da linha)`);
      const ivPessimos = usadosS.filter((x) => x.pct < 15);
      const notaN = num(S.nota);
      const fracoAbs = ivPessimos.length >= 2 || (pctF != null && pctF < 25);
      const regra = { iv: ivRuins.length <= 1, linha: pctF != null && pctF >= 50 };
      const forte = !fracoAbs && regra.iv && regra.linha, medio = !forte && !fracoAbs;
      const faltouRegra = [!regra.iv ? `stats importantes baixos: ${ivRuins.join(', ')}` : '', ivPessimos.length >= 2 ? 'dois stats importantes péssimos' : '', !regra.linha ? `mais forte hoje que só ${pctF}% da linha` : ''].filter(Boolean);
      const altBarato = alt && altPorque === 'mais barato';
      const forcaTxt = `No nível ${fmtN(num(pk.level))} é mais forte que ${pctF}% da linha nos stats que ${ref.name} usa${bons.length ? ` (${bons.join(', ')} muito bons)` : ''}${kitTem.length ? ` e já vem com ${kitTem.join(', ')}` : ''}.`;
      const deOnde = fonteUso === 'vendas' ? `o que parecidos da família realmente venderam (${vBase.length} venda(s): ${compVendas}; todos convertidos para a força de ${ref.name} no nível deste)` : 'o que anúncios parecidos pedem (faltam vendas)';
      const precoTxt = diffUso == null ? '' : diffUso <= -10 ? ` Está ${Math.abs(diffUso)}% abaixo do${deOnde.slice(1)}: ~${fmtM(justoUso)} com o mesmo kit.` : diffUso <= 25 ? ` O preço está dentro do${deOnde.slice(1)}: ~${fmtM(justoUso)} com o mesmo kit.` : ` Está ${diffUso >= 300 ? Math.round(diffUso / 100 + 1) + 'x o valor' : diffUso + '% acima'} do${deOnde.slice(1)}: ~${fmtM(justoUso)} com o mesmo kit.`;
      const semBase = fonteUso !== 'vendas' && parecidos.length < 3;   // com vendas reais o preço sempre tem com o que comparar   // quase ninguém com força parecida à venda: o preço não tem com o que ser comparado de verdade
      if (forte && !alt && semBase) { c2 = 'v'; t2 = 'Bom para usar: não há anúncio melhor à venda'; x2 = forcaTxt + ` Só ${parecidos.length} anúncio(s) à venda chegam perto dessa força, então não dá para dizer com segurança se o preço é alto: por estimativa a partir dos mais fracos, ficaria perto de ${fmtM(justoUso)}. Se ele é o que você quer, este é o melhor disponível agora.`; }
      else if (forte && !altBarato && (diffUso == null || diffUso <= 25)) { c2 = 'v'; t2 = diffUso != null && diffUso <= -10 ? 'Bom para usar e barato: pode comprar' : 'Bom para usar e preço justo: pode comprar'; x2 = forcaTxt + precoTxt; }
      else if ((forte || medio) && altBarato) { c2 = 'a'; t2 = `Há um anúncio melhor: ${alt.vendedor}`; x2 = forcaTxt + ` Mas o de ${alt.vendedor} tem ${alt.forcaRealPct >= 0 ? alt.forcaRealPct + '% mais' : Math.abs(alt.forcaRealPct) + '% menos'} força e sai ${fmtM(alt.custoBase)} (${Math.round((1 - alt.custoBase / preco) * 100)}% mais barato)${alt.opc > 0 ? `; não tem ${alt.faltaOpc.join(' nem ')} (pôr depois: +${fmtM(alt.opc)}, total ${fmtM(alt.custoComKit)}${alt.custoComKit <= preco ? ', ainda mais barato que este' : ', aí fica mais caro que este'})` : ''}. Veja a comparação abaixo.`; }
      else if (forte) { c2 = 'a'; t2 = 'Bom para usar, mas caro'; x2 = forcaTxt + precoTxt + ' Vale esperar baixar ou negociar.'; }
      else if (medio) { c2 = 'a'; t2 = 'Mediano para usar'; x2 = `Dá para usar, mas tem ponto fraco: ${faltouRegra.join('; ')}.` + precoTxt; }
      else { c2 = 'r'; t2 = 'Fraco para usar'; x2 = `Não recomendo: ${faltouRegra.join('; ')}.`; }
      if (outInfo) {
        const teto = `${espAlvo.name} é de Outland: não evolui e não aceita Mega, Z-Move nem AoE, então o que ele tem hoje é o máximo que vai ter.`;
        const normTxt = outInfo.normal && outInfo.difNormal != null ? (outInfo.difNormal < 0 ? ` Com os mesmos P, Q e IV, um ${outInfo.normal} da linha normal teria ${Math.abs(outInfo.difNormal)}% mais força.` : ` Mesmo comparado a um ${outInfo.normal} da linha normal com os mesmos P, Q e IV, ele é ${outInfo.difNormal}% ${outInfo.difNormal ? 'mais forte' : 'igual'}.`) : '';
        if (!outInfo.bom) {
          c2 = outInfo.notaBaixa || outInfo.ivBaixos.length >= 2 ? 'r' : 'a';
          t2 = 'Não recomendo para usar: Outland fraco';
          x2 = teto + ` Nota ${String(S.nota).replace('.', ',')}${outInfo.notaBaixa ? ' (baixa)' : ''}${outInfo.ivBaixos.length ? `; IV baixo em ${outInfo.ivBaixos.join(', ')}` : ''}${outInfo.ivBons.length ? `; bom só em ${outInfo.ivBons.join(', ')}` : ''}.`
            + ` "Mais forte que ${pctF}% da linha" aqui é só contra outros ${espAlvo.name} à venda, que também são fracos: não quer dizer que ele serve para o time.` + normTxt
            + (preco ? ` Por ${fmtM(preco)}, compre só para coleção/Dex, não para usar.` : '');
        } else {
          x2 = teto + ' ' + x2 + normTxt;
        }
      }
      res.uso.outland = outInfo;
      res.uso.genPct = genPct;
      res.uso.compVendas = compVendas; res.uso.compAnuncios = compAnuncios; res.uso.fonte = fonteUso; res.uso.nVendasUso = vBase.length;
      // Stats de HOJE: cada stat no nível real, contra vendidos e à venda no nível real deles (é a régua do veredito)
      const fichasOutros = (md ? md.cs.map((c) => c.v.f) : []).concat(anuncios.filter((a) => a.ficha && a.pokemonId !== pk.id).map((a) => a.ficha));
      const hojeOutros = fichasOutros.map((f) => statsEm(f, ref, Math.max(1, num(f.level) || 1))).filter(Boolean);
      const meuHoje = statsEm(pk, ref, Math.max(1, num(pk.level) || 1));
      for (const st of statsUteis) {
        const arr = hojeOutros.map((x) => num(x[st.k])).filter(Boolean).sort((a, b) => a - b);
        const v = meuHoje ? num(meuHoje[st.k]) : 0;
        st.hoje = { valor: v, mediana: arr.length ? arr[Math.floor(arr.length / 2)] : null, pct: arr.length ? Math.round(arr.filter((x) => x < v).length / arr.length * 100) : null };
      }
      if (pctF != null && genPct != null && pctF >= 50 && genPct < 40 && c2 !== 'r') x2 += ` Atenção: ele é forte hoje por estar no nível ${fmtN(num(pk.level))}, mas o potencial é fraco (potencial melhor que só ${genPct}% dos outros, sem contar o nível). Se você pretende upar muito, prefira um de potencial melhor.`;
      if (alt && alt.motivo) x2 = x2.replace('Veja a comparação abaixo.', alt.motivo + ' Veja a comparação abaixo.');
      res.uso.regra = { ...regra, faltou: faltouRegra, fonte: fonteUso, nVendas: vBase.length };
      if (alt && altPorque === 'custo-benefício') x2 += ` Melhor custo-benefício: o de ${alt.vendedor} (${fmtM(alt.custoBase)}, ${alt.forcaRealPct >= 0 ? alt.forcaRealPct + '% mais' : Math.abs(alt.forcaRealPct) + '% menos'} força): paga menos por ponto de força. Veja o quadro "Anúncio melhor" no topo.${alt.foraSaldo ? ' Está acima do seu saldo atual.' : ''}`;
      if (!altBarato && alt && altPorque === 'mais forte') x2 += ` Se quiser mais força: o de ${alt.vendedor} é ${alt.forcaRealPct}% mais forte por custo parecido.`;
      if (res.esteEhMelhor && !(outInfo && !outInfo.bom) && !(diffUso != null && diffUso > 25)) x2 += ` Entre os ${op.length} anúncios lidos, este está entre os melhores da faixa de preço dele em custo-benefício (menos ouro/gemas por ponto de força).`;
      res.uso.melhorQueEste = !!alt;
      res.uso.semBase = semBase;
      if (op.length < 5) x2 += !listouAgora
        ? ` Anúncios à venda: comparei com só ${op.length}, porque a janela do Mercado estava aberta e o Mago Mercado não busca com ela aberta. Feche a janela do Mercado e clique em ↻ na aba para comparar com todos os anúncios da família (${[...fam.keys()].map((id) => (buscar(id) || {}).name).filter(Boolean).join(', ')}).`
        : ` Anúncios à venda na família inteira: só ${op.length}${op.length ? ` (${compAnuncios})` : ''}.`;
      res.recomendacao = { cor: c2, titulo: t2, texto: x2 };
    }
  }
  // TRÊS OPÇÕES (compra): ouro: Econômico < 100M, Equilibrado 100M–500M, Topo ≥ 500M; gemas: < 1.000, 1.000–15.000, ≥ 15.000 (ajustáveis em Custos). Nota de cada anúncio:
  // 50% potencial (força no mesmo nível: o quanto escala), 30% força hoje, 20% custo-benefício; cada um contra todos os anúncios da linha.
  if (modo === 'compra' && ans.length >= 3) {
    const F = ARG.faixas || {};   // faixas de cada moeda, separadas: gemas se compram com dinheiro real, então NÃO são ouro convertido
    const lim = moeda === 'orb' ? { a: num(F.gemaA) || 1000, b: num(F.gemaB) || 15000 } : { a: num(F.ouroA) || 100e6, b: num(F.ouroB) || 500e6 };
    const fzE = forca(pk, ref, papel.w), fzRE = forcaReal(pk, ref, papel.w), precoE = anuncio ? num(anuncio.preco) : 0, moedaE = anuncio ? anuncio.moeda : moeda;
    const esteSt = cartao(pk).stats;
    const pool = ans.filter((a) => a.pokemonId !== pk.id).map((a) => ({ a, este: false }));
    if (precoE > 0 && moedaE === moeda) pool.push({ este: true, a: { pokemonId: pk.id, nome: pk.nome || espAlvo.name, nivel: num(pk.level), preco: precoE, vendedor: anuncio ? anuncio.vendedor : '', fz: fzE, fzReal: fzRE, cartao: cartao(pk), pos: null, pag: null } });
    const arrPot = pool.map((x) => x.a.fz).filter((x) => x > 0).sort((x, y) => x - y), arrReal = pool.map((x) => x.a.fzReal).filter((x) => x > 0).sort((x, y) => x - y);
    const arrCb = pool.map((x) => x.a.fzReal / x.a.preco).filter((x) => x > 0).sort((x, y) => x - y);
    const pc = (v, arr) => (arr.length ? arr.filter((y) => y < v).length / arr.length : 0);
    const medPot = arrPot.length ? arrPot[Math.floor(arrPot.length / 2)] : 0;
    for (const x of pool) x.nota = Math.round(100 * (0.5 * pc(x.a.fz, arrPot) + 0.3 * pc(x.a.fzReal, arrReal) + 0.2 * pc(x.a.fzReal / x.a.preco, arrCb)));
    const faixas = [['Econômico', 0, lim.a], ['Equilibrado', lim.a, lim.b], ['Topo', lim.b, Infinity]];
    const itens = faixas.map(([nome, de, ate]) => {
      const dentro = pool.filter((x) => x.a.preco >= de && x.a.preco < ate);
      const top = dentro.sort((x, y) => y.nota - x.nota)[0];
      if (!top) return { faixa: nome, de, ate, n: 0, item: null };
      const a = top.a;
      return { faixa: nome, de, ate, n: dentro.length, item: { vendedor: a.vendedor || '', preco: a.preco, nome: a.cartao ? a.cartao.nome : a.nome, nivel: a.cartao ? a.cartao.nivel : a.nivel, selos: a.cartao ? a.cartao.selos : null,
        z: a.cartao ? a.cartao.z : false, aoe: a.cartao ? a.cartao.aoe : false, mega: a.cartao ? a.cartao.mega : false, evol: a.cartao ? a.cartao.evol : 0,
        hojePct: fzRE ? Math.round((a.fzReal / fzRE - 1) * 100) : null, potPct: fzE ? Math.round((a.fz / fzE - 1) * 100) : null, escalaPct: medPot ? Math.round((a.fz / medPot - 1) * 100) : null,
        stats: (a.cartao ? a.cartao.stats : []).map((st, i) => ({ rot: st.rot, v: st.v, d: top.este ? null : (esteSt[i] && esteSt[i].v ? Math.round((st.v / esteSt[i].v - 1) * 100) : null) })),
        nota: top.nota, este: top.este, pos: a.pos || null, pag: a.pag || null } };
    });
    const rk = itens.filter((x) => x.item).sort((x, y) => y.item.nota - x.item.nota);
    rk.forEach((x, i) => { x.item.rank = i + 1; });
    res.tres = { lim, itens, total: pool.length };
  }
  // quadro didático da Mega: quanto custa transformar e o que muda (o preço justo é do Pokémon como está, sem a Mega)
  if (megasPossiveis.length && !rcA.mega && !outland) {
    const rk = pk.shiny ? 'megaShiny' : 'mega', rc = REC[rk], g = precoItem(rc.item, 'orb');
    const base = projecao.find((p) => p.ref) || projecao.find((p) => p.atual);
    res.megaInfo = {
      shiny: !!pk.shiny, qtd: rc.qtd, gemasFrag: g, gemas: rc.qtd * g, custo: custoR('mega', moeda), moeda, cambio, nivel: nivelProj,
      formas: projecao.filter((p) => p.mega).map((p) => ({ nome: p.nome, usa: p.usa.map((k) => ({ rot: ROT[k], v: num(p.stats && p.stats[k]), antes: num(base && base.stats && base.stats[k]) })) })),
      base: base ? base.nome : '', evol: rcA.evol,
    };
  }
  res.porque = porque;
  res.anunciosTop = ans.sort((a, b) => b.razao - a.razao).slice(0, 6);
  res.vendasNovas = novas;
  return res;

  // ---------------- utilitários ----------------
  function quantilP(cs, q) {
    const o = cs.slice().sort((a, b) => a.eq - b.eq), t = o.reduce((s, c) => s + c.peso, 0);
    if (!t) return o.length ? o[Math.floor(o.length * q)].eq : 0;
    let acc = 0; for (const c of o) { acc += c.peso; if (acc >= t * q) return c.eq; }
    return o[o.length - 1].eq;
  }
  function desvio(a) { const m = a.reduce((s, x) => s + x, 0) / a.length; return Math.sqrt(a.reduce((s, x) => s + (x - m) * (x - m), 0) / a.length); }
  function resolver3(A, b) {
    const m = A.map((r, i) => [...r, b[i]]);
    for (let c = 0; c < 3; c++) {
      let p = c; for (let r = c + 1; r < 3; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r;
      if (Math.abs(m[p][c]) < 1e-9) return null;
      [m[c], m[p]] = [m[p], m[c]];
      for (let r = 0; r < 3; r++) if (r !== c) { const f = m[r][c] / m[c][c]; for (let k = c; k < 4; k++) m[r][k] -= f * m[c][k]; }
    }
    return [m[0][3] / m[0][0], m[1][3] / m[1][1], m[2][3] / m[2][2]];
  }
  function arred(v, m) {
    if (m === 'orb') return Math.max(1, Math.round(v / (v >= 2000 ? 50 : 10)) * (v >= 2000 ? 50 : 10));
    const passo = v >= 1e8 ? 1e6 : v >= 1e7 ? 1e5 : v >= 1e6 ? 1e4 : 1e3;
    return Math.max(1, Math.round(v / passo) * passo);
  }
  function fmtN(v) { v = Number(v) || 0; return Math.abs(v) >= 100 ? Math.round(v).toLocaleString('pt-BR') : v.toLocaleString('pt-BR', { maximumFractionDigits: 1 }); }
  function fmtMoeda(v, m) {
    v = Number(v) || 0;
    if (m === 'orb') return Math.round(v).toLocaleString('pt-BR') + ' gemas';
    const a = Math.abs(v);
    return (a >= 1e9 ? (v / 1e9).toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + 'B' : a >= 1e6 ? (v / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + 'M' : a >= 1e3 ? (v / 1e3).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + 'k' : Math.round(v)) + ' ouro';
  }
  function lerSaldo(m) {
    const el = document.getElementById(m === 'orb' ? 'cm-gemas' : 'cm-gold');
    if (!el) return null;
    const t = el.textContent.replace(/\s/g, '').replace(/\./g, '').replace(',', '.');
    const x = /([\d.]+)([kKmMbB]?)/.exec(t); if (!x) return null;
    const mult = { k: 1e3, K: 1e3, m: 1e6, M: 1e6, b: 1e9, B: 1e9 }[x[2]] || 1;
    return Number(x[1]) * mult;
  }
}


  // ================= PEÇAS DO PAINEL =================
// Funções comuns às telas do Deck.
const ICONES = {
  inicio: '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h5v-6h4v6h5V10"/>',
  aviso: '<path d="M6 9a6 6 0 0112 0c0 6 2 7 2 7H4s2-1 2-7"/><path d="M10 20a2 2 0 004 0"/>',
  ext: '<path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4z"/><path d="M16.5 13v7M13 16.5h7"/>',
  boost: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>',
  diario: '<path d="M5 3h12a2 2 0 012 2v16H7a2 2 0 01-2-2z"/><path d="M9 8h6M9 12h6"/>',
  config: '<circle cx="12" cy="12" r="3"/><path d="M19 12a7 7 0 00-.1-1.2l2-1.5-2-3.4-2.3.9a7 7 0 00-2-1.2L14 3h-4l-.6 2.6a7 7 0 00-2 1.2l-2.3-.9-2 3.4 2 1.5a7 7 0 000 2.4l-2 1.5 2 3.4 2.3-.9a7 7 0 002 1.2L10 21h4l.6-2.6a7 7 0 002-1.2l2.3.9 2-3.4-2-1.5c.1-.4.1-.8.1-1.2z"/>',
  shiny: '<path d="M12 2l2.4 6.6L21 11l-6.6 2.4L12 20l-2.4-6.6L3 11l6.6-2.4z"/><path d="M19 3v4M17 5h4"/>',
  grafico: '<path d="M4 20V4M4 20h16"/><path d="M8 16v-5M12 16V8M16 16v-8"/>',
  leve: '<path d="M5 19c8 0 14-5 14-14C11 5 5 10 5 19z"/><path d="M5 19c3-6 6-8 9-10"/>',
  foco: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  voltar: '<path d="M10 6l-6 6 6 6M4 12h16"/>',
  recarregar: '<path d="M20 11a8 8 0 10-2.3 5.7"/><path d="M20 4v7h-7"/>',
  som: '<path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16.5 8.5a5 5 0 010 7"/>',
  mudo: '<path d="M4 9v6h4l5 4V5L8 9z"/><path d="M17 9l4 6M21 9l-4 6"/>',
  ligar: '<path d="M12 3v9"/><path d="M6.4 6.6a8 8 0 1011.2 0"/>',
  mais: '<circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/>',
  grade: '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>',
  colunas: '<rect x="3" y="5" width="4" height="14" rx="1"/><rect x="8.5" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="3" height="14" rx="1"/><rect x="18.5" y="5" width="2.5" height="14" rx="1"/>',
  linhas: '<rect x="4" y="3" width="16" height="4" rx="1"/><rect x="4" y="8.5" width="16" height="4" rx="1"/><rect x="4" y="14" width="16" height="3" rx="1"/><rect x="4" y="18.5" width="16" height="2.5" rx="1"/>',
  votar: '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
  jogo: '<rect x="3" y="7" width="18" height="11" rx="4"/><path d="M8 10v5M5.5 12.5h5M16 11h.01M18 14h.01"/>',
  imersivo: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M8 9l-2.5 3L8 15M16 9l2.5 3-2.5 3"/>',
  twitch:'<path d="M4 3h17v11l-4.5 4.5H13L10 21.5V18.5H4z"/><path d="M12 8v4M16.5 8v4"/>',
  hunts: '<path d="M12 21s7-6 7-11a7 7 0 10-14 0c0 5 7 11 7 11z"/><circle cx="12" cy="10" r="2.5"/>',
  moldura: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/><rect x="9" y="9" width="6" height="6" rx="1"/>',
  mercado: '<path d="M4 7h16l-1.5 8.5a2 2 0 01-2 1.5H7.5a2 2 0 01-2-1.5z"/><path d="M8 7V5a4 4 0 018 0v2"/><path d="M12 10.5v4M10 12.5h4"/>',
  fechar: '<path d="M6 6l12 12M18 6L6 18"/>',
};
const ic = (n) => `<svg class="ic" viewBox="0 0 24 24">${ICONES[n] || ''}</svg>`;
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function fmt(n) {
  n = Number(n) || 0;
  const a = Math.abs(n);
  if (a >= 1e9) return (n / 1e9).toFixed(2).replace('.', ',') + ' bi';
  if (a >= 1e6) return (n / 1e6).toFixed(2).replace('.', ',') + ' mi';
  if (a >= 1e4) return (n / 1e3).toFixed(1).replace('.', ',') + ' mil';
  return Math.round(n).toLocaleString('pt-BR');
}
function dur(ms) {
  const s = Math.floor(ms / 1000), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  return h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m ${String(s % 60).padStart(2, '0')}s`;
}
function hora(t) { return new Date(t).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }); }
function porHora(v, ms) { return ms > 60000 ? v / (ms / 3600000) : 0; }
const STATUS_TXT = { online: 'No ar', login: 'Pede login', carregando: 'Conectando', desligada: 'Desligada' };
function sparkline(vals, cor, max) {
  if (!vals.length) return '';
  const m = max || Math.max(1, ...vals), w = 100, h = 36;
  const pts = vals.map((v, i) => `${(i / Math.max(1, vals.length - 1) * w).toFixed(1)},${(h - Math.min(1, v / m) * (h - 3) - 1.5).toFixed(1)}`);
  return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none"><defs><linearGradient id="g${cor.slice(1)}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${cor}" stop-opacity=".45"/><stop offset="1" stop-color="${cor}" stop-opacity="0"/></linearGradient></defs>
  <polyline points="0,${h} ${pts.join(' ')} ${w},${h}" fill="url(#g${cor.slice(1)})" stroke="none"/><polyline points="${pts.join(' ')}" fill="none" stroke="${cor}" stroke-width="1.6" vector-effect="non-scaling-stroke"/></svg>`;
}
function umEm(s) {
  const c = s.shiny.chance * s.shiny.mult;
  return c > 0 ? `1 em ${Math.round(1 / c).toLocaleString('pt-BR')}` : '—';
}

  var CSS_PAINEL = ":host {\n  --bg: #07090f; --bg2: #0c1019; --card: rgba(18, 24, 38, .78); --borda: rgba(120, 140, 255, .16);\n  --txt: #e8ecff; --mut: #8a94b8; --ac: #9146ff; --ac2: #45f06b; --ouro: #ffc83d; --verm: #ff5d73; --verde: #35e08a;\n  --raio: 14px;\n}\n* { box-sizing: border-box; margin: 0; padding: 0; }\n:host { height: 100%; overflow: hidden; background: transparent; color: var(--txt);\n  font: 13px/1.35 \"Segoe UI Variable\", \"Segoe UI\", system-ui, sans-serif; user-select: none; }\nbutton { font: inherit; color: inherit; cursor: pointer; border: 0; background: none; }\n::-webkit-scrollbar { width: 8px; } ::-webkit-scrollbar-thumb { background: #27304d; border-radius: 8px; }\n\n/* ---------- fundo animado (s\u00f3 CSS, barato) ---------- */\n#fundo { position: fixed; inset: 0; background: var(--bg); overflow: hidden; z-index: 0; }\n#fundo::before, #fundo::after { content: \"\"; position: absolute; width: 70vmax; height: 70vmax; border-radius: 50%; filter: blur(90px); opacity: .32; }\n#fundo::before { background: radial-gradient(circle, #7a3cff, transparent 60%); left: -20vmax; top: -30vmax; animation: flutua1 26s ease-in-out infinite alternate; }\n#fundo::after { background: radial-gradient(circle, #2fe05a, transparent 60%); right: -25vmax; bottom: -35vmax; animation: flutua2 32s ease-in-out infinite alternate; }\n@keyframes flutua1 { to { transform: translate(18vmax, 12vmax) scale(1.15); } }\n@keyframes flutua2 { to { transform: translate(-16vmax, -10vmax) scale(1.2); } }\nbody.eco #fundo::before, body.eco #fundo::after, body.eco * { animation: none !important; }\n#grade { position: fixed; inset: 0; z-index: 0; opacity: .5;\n  background-image: linear-gradient(rgba(120,140,255,.05) 1px, transparent 1px), linear-gradient(90deg, rgba(120,140,255,.05) 1px, transparent 1px);\n  background-size: 44px 44px; mask-image: radial-gradient(circle at 50% 40%, #000, transparent 75%); }\n\n/* ---------- topo ---------- */\n#topo { position: fixed; left: 0; top: 0; right: 0; height: 44px; z-index: 2; display: flex; align-items: center; gap: 10px;\n  padding: 0 150px 0 14px; -webkit-app-region: drag; background: linear-gradient(180deg, rgba(8,11,18,.95), rgba(8,11,18,.6)); border-bottom: 1px solid var(--borda); }\n#topo button, #topo input, #topo .sem-arrasto { -webkit-app-region: no-drag; }\n.logo { display: flex; align-items: center; gap: 8px; font-weight: 700; letter-spacing: .3px; }\n.logo i { width: 22px; height: 22px; border-radius: 7px; background: conic-gradient(from 210deg, var(--ac), var(--ac2), var(--ac)); box-shadow: 0 0 14px rgba(145,70,255,.7); animation: gira 8s linear infinite; }\n@keyframes gira { to { filter: hue-rotate(360deg); } }\n.logo small { color: var(--mut); font-weight: 500; }\n.chip { display: inline-flex; align-items: center; gap: 6px; height: 28px; padding: 0 11px; border-radius: 9px; background: rgba(255,255,255,.04);\n  border: 1px solid var(--borda); transition: .18s; white-space: nowrap; }\n.chip:hover { background: rgba(145,70,255,.18); border-color: rgba(145,70,255,.5); transform: translateY(-1px); }\n.chip.on { background: linear-gradient(135deg, rgba(145,70,255,.35), rgba(69,240,107,.25)); border-color: rgba(145,70,255,.7); box-shadow: 0 0 14px rgba(145,70,255,.35); }\n.chip.ouro { background: linear-gradient(135deg, #ffc83d, #ff9a3d); color: #2b1b00; font-weight: 700; border: 0; box-shadow: 0 0 16px rgba(255,200,61,.35); }\n.sep { width: 1px; height: 20px; background: var(--borda); }\n#ticker { flex: 1; min-width: 0; text-align: center; overflow: hidden; }\n#ticker span { display: inline-block; max-width: 100%; padding: 4px 14px; border-radius: 20px; background: rgba(145,70,255,.15); border: 1px solid rgba(145,70,255,.4);\n  white-space: nowrap; text-overflow: ellipsis; overflow: hidden; animation: entra .45s cubic-bezier(.2,1.4,.4,1); }\n#ticker span.ok { background: rgba(255,200,61,.18); border-color: rgba(255,200,61,.7); color: #ffe39a; box-shadow: 0 0 18px rgba(255,200,61,.4); }\n#ticker span.alerta { background: rgba(255,93,115,.16); border-color: rgba(255,93,115,.55); color: #ffc0c9; }\n@keyframes entra { from { opacity: 0; transform: translateY(-14px) scale(.9); } }\n\n/* ---------- trilho esquerdo ---------- */\n#trilho { position: fixed; left: 0; top: 44px; bottom: 30px; width: 68px; z-index: 2; display: flex; flex-direction: column; align-items: center; gap: 8px;\n  padding: 12px 0; border-right: 1px solid var(--borda); background: rgba(8,11,18,.55); backdrop-filter: blur(8px); }\n.conta-btn { position: relative; width: 44px; height: 44px; border-radius: 14px; font-weight: 800; display: grid; place-items: center;\n  background: rgba(255,255,255,.05); border: 1px solid var(--borda); transition: .2s; }\n.conta-btn:hover { transform: scale(1.08); }\n.conta-btn.sel { box-shadow: 0 0 0 2px var(--ac), 0 0 18px rgba(145,70,255,.6); background: rgba(145,70,255,.2); }\n.conta-btn b { position: absolute; right: -2px; top: -2px; width: 12px; height: 12px; border-radius: 50%; border: 2px solid var(--bg); }\n.nav { width: 44px; height: 40px; border-radius: 12px; display: grid; place-items: center; color: var(--mut); transition: .18s; position: relative; }\n.nav:hover { color: #fff; background: rgba(255,255,255,.06); }\n.nav.on { color: #fff; background: linear-gradient(135deg, rgba(145,70,255,.5), rgba(69,240,107,.3)); box-shadow: 0 0 14px rgba(145,70,255,.4); }\n.nav .num { position: absolute; right: 2px; top: 1px; min-width: 15px; height: 15px; border-radius: 8px; background: var(--verm); color: #fff; font-size: 10px; display: grid; place-items: center; padding: 0 3px; }\n.espaco { flex: 1; }\nsvg.ic { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }\n\n/* ---------- tiles ---------- */\n.tile { position: absolute; z-index: 1; border-radius: var(--raio); background: var(--card); border: 1px solid var(--borda); overflow: hidden;\n  backdrop-filter: blur(10px); transition: left .3s, top .3s, width .3s, height .3s, box-shadow .3s; }\n.tile::before { content: \"\"; position: absolute; inset: 0; border-radius: inherit; padding: 1.5px; pointer-events: none; opacity: 0; transition: .4s;\n  background: conic-gradient(from var(--ang, 0deg), var(--ac), var(--ac2), var(--ac)); -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0); -webkit-mask-composite: xor; mask-composite: exclude; }\n.tile.online::before { opacity: .75; animation: borda 6s linear infinite; }\n.tile.sel { box-shadow: 0 0 0 1px rgba(145,70,255,.6), 0 0 26px rgba(145,70,255,.25); }\n.tile.shiny::before { opacity: 1; background: conic-gradient(from var(--ang, 0deg), #ffc83d, #fff3b0, #ff7ad9, #ffc83d); animation: borda 1.6s linear infinite; }\n.tile.shiny { box-shadow: 0 0 40px rgba(255,200,61,.45); }\n@property --ang { syntax: \"<angle>\"; inherits: false; initial-value: 0deg; }\n@keyframes borda { to { --ang: 360deg; } }\n.cab { height: 34px; display: flex; align-items: center; gap: 8px; padding: 0 8px 0 12px; background: rgba(8,11,18,.7); border-bottom: 1px solid var(--borda); }\n.pto { width: 9px; height: 9px; border-radius: 50%; flex: none; }\n.pto.online { background: var(--verde); box-shadow: 0 0 10px var(--verde); animation: pulsa 2s infinite; }\n.pto.login { background: var(--ouro); box-shadow: 0 0 10px var(--ouro); }\n.pto.carregando { background: #6f8cff; animation: pulsa 1s infinite; }\n.pto.desligada { background: #4a5170; }\n@keyframes pulsa { 50% { opacity: .35; transform: scale(.8); } }\n.cab .nm { font-weight: 700; cursor: pointer; } .cab .st { color: var(--mut); font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; flex: 1; min-width: 0; }\n.cab .ib { width: 28px; height: 28px; border-radius: 7px; display: grid; place-items: center; color: var(--mut); transition: .15s; flex: none; }\n.cab .ib:hover { background: rgba(145,70,255,.25); color: #fff; transform: translateY(-1px); }\n.cab .ib.on { color: var(--ac2); background: rgba(69,240,107,.15); }\n.cab .ib.vm:hover { background: rgba(255,93,115,.25); }\n.corpo { position: absolute; left: 0; right: 0; top: 34px; bottom: 0; display: grid; place-items: center; padding: 14px; overflow: auto; }\n\n/* cart\u00e3o do modo leve / desligada */\n.resumo { width: min(560px, 100%); border-radius: 18px; padding: 18px; background: linear-gradient(160deg, rgba(20,28,46,.95), rgba(12,16,28,.95)); border: 1px solid var(--borda); animation: sobe .5s ease; }\n@keyframes sobe { from { opacity: 0; transform: translateY(14px); } }\n.resumo h3 { display: flex; align-items: center; gap: 10px; font-size: 17px; }\n.tag { font-size: 10px; letter-spacing: .6px; padding: 2px 8px; border-radius: 20px; background: rgba(69,240,107,.18); color: var(--ac2); border: 1px solid rgba(69,240,107,.4); }\n.tag.d { background: rgba(255,255,255,.06); color: var(--mut); border-color: var(--borda); }\n.grade { display: grid; grid-template-columns: repeat(auto-fit, minmax(110px, 1fr)); gap: 8px; margin-top: 12px; }\n.num { }\n.st-c { padding: 10px 12px; border-radius: 12px; background: rgba(255,255,255,.04); border: 1px solid var(--borda); }\n.st-c small { color: var(--mut); font-size: 10.5px; text-transform: uppercase; letter-spacing: .5px; }\n.st-c b { display: block; font-size: 19px; margin-top: 2px; }\n.st-c i { font-style: normal; font-size: 11px; color: var(--ac2); }\n.nota { margin-top: 10px; color: var(--mut); font-size: 12px; }\n.btn { display: inline-flex; align-items: center; gap: 6px; height: 32px; padding: 0 14px; border-radius: 10px; font-weight: 600;\n  background: linear-gradient(135deg, var(--ac), #b36bff); box-shadow: 0 4px 18px rgba(145,70,255,.35); transition: .18s; }\n.btn:hover { transform: translateY(-2px); filter: brightness(1.12); }\n.btn.sec { background: rgba(255,255,255,.07); box-shadow: none; border: 1px solid var(--borda); }\n.btn.v { background: linear-gradient(135deg, #2fc455, #45f06b); color: #052018; }\n\n/* ---------- painel direito ---------- */\n#painel { position: fixed; right: 8px; top: 44px; bottom: 38px; width: 300px; z-index: 2; border-radius: var(--raio); background: var(--card);\n  border: 1px solid var(--borda); backdrop-filter: blur(12px); padding: 14px; overflow-y: auto; }\n#painel h2 { font-size: 16px; } #painel h4 { margin: 14px 0 6px; font-size: 10.5px; color: var(--mut); text-transform: uppercase; letter-spacing: .7px; }\n.acoes { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; margin-top: 10px; }\n.acoes button { display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 8px 0; border-radius: 10px; background: rgba(255,255,255,.04); border: 1px solid var(--borda); font-size: 11px; transition: .18s; }\n.acoes button:hover { background: rgba(145,70,255,.22); transform: translateY(-2px); }\n.acoes button.on { background: rgba(69,240,107,.18); border-color: rgba(69,240,107,.5); }\n.graf { height: 54px; border-radius: 10px; background: rgba(255,255,255,.035); border: 1px solid var(--borda); padding: 3px; }\n.graf svg { width: 100%; height: 100%; display: block; }\n.leg { display: flex; justify-content: space-between; color: var(--mut); font-size: 11.5px; margin-bottom: 3px; } .leg b { color: var(--txt); }\n.otim { width: 100%; margin-top: 10px; display: flex; align-items: center; gap: 10px; padding: 12px; border-radius: 12px; text-align: left;\n  background: linear-gradient(135deg, rgba(31,191,143,.25), rgba(69,240,107,.12)); border: 1px solid rgba(69,240,107,.4); transition: .2s; }\n.otim:hover { transform: translateY(-2px); box-shadow: 0 8px 22px rgba(69,240,107,.25); }\n.modos { display: grid; grid-template-columns: repeat(2, 1fr); gap: 6px; }\n.modos button { padding: 7px; border-radius: 9px; background: rgba(255,255,255,.04); border: 1px solid var(--borda); font-size: 12px; transition: .15s; }\n.modos button.on { background: linear-gradient(135deg, rgba(145,70,255,.5), rgba(79,139,255,.35)); border-color: rgba(145,70,255,.8); }\n.hist { font-size: 12px; color: var(--mut); } .hist div { padding: 4px 0; border-bottom: 1px dashed rgba(120,140,255,.1); } .hist b { color: var(--txt); font-weight: 500; }\n\n/* ---------- rodap\u00e9 ---------- */\n#rodape { position: fixed; left: 0; right: 0; bottom: 0; height: 30px; z-index: 2; display: flex; align-items: center; gap: 16px; padding: 0 14px 0 82px;\n  background: rgba(8,11,18,.85); border-top: 1px solid var(--borda); color: var(--mut); font-size: 12px; }\n#rodape b { color: var(--txt); } .barra { width: 70px; height: 6px; border-radius: 4px; background: rgba(255,255,255,.08); overflow: hidden; display: inline-block; vertical-align: middle; margin-left: 6px; }\n.barra i { display: block; height: 100%; background: linear-gradient(90deg, var(--ac2), var(--ac)); transition: width .6s; }\n.alerta-gta { color: var(--ouro); font-weight: 700; }\n\n/* ---------- logo, trilho rol\u00e1vel ---------- */\n.logo img { width: 30px; height: 30px; border-radius: 9px; object-fit: cover; box-shadow: 0 0 14px rgba(145,70,255,.65); }\n#trilho { overflow-y: auto; overflow-x: hidden; scrollbar-width: none; }\n.conta-btn.todas { color: var(--mut); }\n.conta-btn.todas.sel { color: #fff; }\n\n/* ---------- sem moldura: as contas ocupam a janela inteira ---------- */\nbody.sem-moldura #trilho, body.sem-moldura #rodape { display: none; }\nbody.sem-moldura .cab { display: none; }\nbody.sem-moldura .corpo { top: 0; }\nbody.sem-moldura .tile { border-radius: 0; border: 0; backdrop-filter: none; box-shadow: none; }\nbody.sem-moldura .tile::before { display: none; }\nbody.sem-moldura #painel { bottom: 2px; right: 2px; border-radius: 10px; }\n\n/* painel dourado de SHINIES */\n.cab .ib.ouro { color: #ffcf4a; }\n.cab .ib.ouro:hover { background: rgba(255,207,74,.22); color: #ffe38a; }\n.shn { border: 1px solid rgba(255,207,74,.45); background: linear-gradient(180deg, rgba(255,207,74,.12), rgba(255,207,74,.03)); border-radius: 12px; padding: 10px 11px; margin: 10px 0 12px; }\n.shn h3 { margin: 0 0 2px; color: #ffcf4a; font-size: 12px; letter-spacing: .12em; display: flex; gap: 6px; align-items: center; }\n.shn h3 svg { width: 15px; height: 15px; stroke: #ffcf4a; fill: none; stroke-width: 1.8; }\n.shn .gde { font-size: 17px; font-weight: 800; color: #ffe38a; margin: 2px 0 8px; line-height: 1.2; }\n.shn .gde small { display: block; font-size: 11px; font-weight: 500; color: var(--mut); }\n.shn .fat { display: grid; grid-template-columns: 14px 1fr; gap: 2px 7px; align-items: start; margin-bottom: 6px; font-size: 11.5px; }\n.shn .fat i { width: 10px; height: 10px; border-radius: 50%; margin-top: 4px; }\n.shn .fat i.v { background: #35e08a; box-shadow: 0 0 6px #35e08a; } .shn .fat i.a { background: #ffc83d; box-shadow: 0 0 6px #ffc83d; } .shn .fat i.r { background: #ff5d73; box-shadow: 0 0 6px #ff5d73; }\n.shn .fat b { color: #fff; } .shn .fat span { color: var(--mut); display: block; }\n.shn .bst { width: 100%; border-collapse: collapse; font-size: 11px; margin: 4px 0 6px; }\n.shn .bst th { color: var(--mut); font-weight: 500; text-align: center; padding: 2px; } .shn .bst td { text-align: center; padding: 3px 2px; border-top: 1px solid rgba(255,255,255,.06); }\n.shn .bst td:first-child { text-align: left; color: #ffe38a; font-weight: 600; }\n.shn .bst .of { opacity: .35; } .shn .bst .on { color: #35e08a; font-weight: 700; } .shn .bst small { display: block; color: var(--mut); font-size: 10px; }\n.shn h5 { margin: 8px 0 3px; font-size: 11px; color: #ffcf4a; letter-spacing: .08em; text-transform: uppercase; }\n.shn ul { margin: 0; padding-left: 16px; font-size: 11px; color: var(--mut); } .shn ul b { color: #fff; }\n.shn .cont { display: grid; grid-template-columns: repeat(4, 1fr); gap: 4px; margin-top: 6px; text-align: center; font-size: 10px; color: var(--mut); } .shn .cont b { display: block; color: #fff; font-size: 14px; }\n\n/* ---------- aba Mercado (Compra/Venda), na esquerda ---------- */\n.cab .ib.verde { color: #35e08a; }\n#mercado { position: fixed; left: 78px; top: 44px; bottom: 38px; width: 406px; z-index: 2; border-radius: var(--raio); background: var(--card);\n  border: 1px solid rgba(53,224,138,.35); backdrop-filter: blur(12px); padding: 12px 13px 16px; overflow-y: auto; display: none; font-size: 12.5px; }\nbody.sem-moldura #mercado { left: 2px; bottom: 2px; border-radius: 10px; }\n#mercado h4 { margin: 14px 0 6px; font-size: 10.5px; color: var(--mut); text-transform: uppercase; letter-spacing: .7px; display: flex; justify-content: space-between; gap: 8px; align-items: baseline; }\n#mercado h4 small { text-transform: none; letter-spacing: 0; font-weight: 400; font-size: 10.5px; text-align: right; }\n.mk-topo { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; }\n.mk-topo b { display: flex; gap: 6px; align-items: center; font-size: 14px; } .mk-topo .ic { width: 17px; height: 17px; stroke: #35e08a; fill: none; stroke-width: 1.8; }\n.mk-acoes { display: flex; gap: 4px; } .mk-ib { width: 26px; height: 26px; border-radius: 8px; display: grid; place-items: center; color: var(--mut); background: rgba(255,255,255,.04); border: 1px solid var(--borda); }\n.mk-ib:hover { color: #fff; background: rgba(145,70,255,.2); } .mk-ib .ic { width: 14px; height: 14px; stroke: currentColor; fill: none; stroke-width: 2; }\n.mk-abas, .mk-moedas { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; margin-bottom: 6px; }\n.mk-aba { height: 40px; border-radius: 10px; font-weight: 800; letter-spacing: .12em; font-size: 13px; background: rgba(255,255,255,.04); border: 1px solid var(--borda); color: var(--mut); display: flex; flex-direction: column; align-items: center; justify-content: center; }\n.mk-aba small { font-size: 9.5px; letter-spacing: .05em; font-weight: 500; opacity: .85; }\n.mk-aba.on.compra { background: linear-gradient(135deg, rgba(41,168,255,.35), rgba(41,168,255,.12)); border-color: #29a8ff; color: #fff; box-shadow: 0 0 14px rgba(41,168,255,.3); }\n.mk-aba.on.venda { background: linear-gradient(135deg, rgba(255,200,61,.38), rgba(255,154,61,.14)); border-color: #ffc83d; color: #fff; box-shadow: 0 0 14px rgba(255,200,61,.3); }\n.mk-moeda { height: 28px; border-radius: 8px; font-size: 12px; font-weight: 600; background: rgba(255,255,255,.04); border: 1px solid var(--borda); color: var(--mut); }\n.mk-moeda.on { background: rgba(145,70,255,.3); border-color: rgba(145,70,255,.7); color: #fff; } .mk-moeda.sem { opacity: .4; }\n.mk-carregando { display: flex; gap: 8px; align-items: center; color: var(--mut); padding: 8px 0; }\n.mk-carregando i { width: 14px; height: 14px; border-radius: 50%; border: 2px solid rgba(53,224,138,.3); border-top-color: #35e08a; animation: mkgira .8s linear infinite; }\n@keyframes mkgira { to { transform: rotate(360deg); } }\n.mk-vazio { color: var(--mut); margin-top: 10px; } .mk-vazio .ic { width: 13px; height: 13px; stroke: currentColor; fill: none; vertical-align: -2px; }\n.mk-msg { border-radius: 9px; padding: 8px 10px; margin: 6px 0; font-size: 12px; line-height: 1.4; }\n.mk-msg.a { background: rgba(255,200,61,.1); border: 1px solid rgba(255,200,61,.35); color: #ffe7a8; }\n.mk-msg.r { background: rgba(255,93,115,.12); border: 1px solid rgba(255,93,115,.4); color: #ffc2cb; }\n.mk-cab { margin-top: 8px; padding: 10px; border-radius: 11px; background: rgba(255,255,255,.035); border: 1px solid var(--borda); }\n.mk-nome { font-size: 17px; font-weight: 800; } .mk-nome small { color: var(--mut); font-weight: 500; font-size: 12px; }\n.mk-shiny { color: #ffcf4a; font-size: 11px; letter-spacing: .1em; vertical-align: 2px; }\n.mk-chips { display: flex; flex-wrap: wrap; gap: 4px; margin: 6px 0; } .mk-chips span { padding: 2px 7px; border-radius: 6px; background: rgba(255,255,255,.06); font-size: 11px; font-weight: 600; }\n.mk-chips span.v { background: rgba(53,224,138,.18); color: #8dffc0; }\n.mk-papel { font-size: 12px; } .mk-papel b { color: #fff; } .mk-papel small { display: block; color: var(--mut); font-size: 10.5px; margin-top: 2px; }\n.mk-stats { display: grid; gap: 4px; }\n.mk-st { display: grid; grid-template-columns: 62px 38px 1fr 62px; gap: 6px; align-items: center; font-size: 11.5px; position: relative; }\n.mk-st .k { font-weight: 700; } .mk-st .iv { color: var(--mut); font-size: 10.5px; } .mk-st .vl { text-align: right; font-weight: 700; } .mk-st .vl small { display: block; color: var(--mut); font-weight: 400; font-size: 9.5px; }\n.mk-st .bar { height: 8px; border-radius: 4px; background: rgba(255,255,255,.07); overflow: hidden; } .mk-st .bar i { display: block; height: 100%; border-radius: 4px; }\n.mk-st .bar i.v { background: #35e08a; box-shadow: 0 0 6px #35e08a; } .mk-st .bar i.a { background: #ffc83d; } .mk-st .bar i.r { background: #ff5d73; } .mk-st .bar i.x { background: #4a5170; }\n.mk-st.nao { opacity: .45; } .mk-st em { position: absolute; right: 70px; font-size: 9.5px; color: var(--mut); font-style: normal; top: -1px; }\n.mk-proj { display: grid; gap: 5px; } .mk-proj div { padding: 6px 8px; border-radius: 8px; background: rgba(255,255,255,.035); border: 1px solid var(--borda); }\n.mk-proj div.ref { border-color: rgba(53,224,138,.45); } .mk-proj div.mega { border-color: rgba(214,120,255,.5); background: rgba(214,120,255,.07); }\n.mk-proj b { color: #fff; } .mk-proj small { margin-left: 6px; color: var(--mut); font-size: 10px; } .mk-proj span { display: block; font-size: 11.5px; color: var(--mut); margin-top: 2px; }\n.mk-rec div { display: grid; grid-template-columns: 1fr 44px 96px; gap: 4px 8px; align-items: center; padding: 4px 0; border-bottom: 1px dashed rgba(120,140,255,.12); }\n.mk-rec div b { text-align: center; font-size: 11px; color: var(--mut); } .mk-rec div b.v { color: #35e08a; }\n.mk-rec div em { text-align: right; font-style: normal; font-weight: 700; } .mk-rec div em s { color: var(--mut); font-weight: 400; }\n.mk-rec div small { grid-column: 1 / -1; color: var(--mut); font-size: 10.5px; margin-top: -2px; }\n.mk-rec .soma { border-bottom: 0; font-weight: 700; } .mk-rec .soma b { color: #fff; text-align: right; grid-column: 2 / 4; font-size: 12.5px; }\n.mk-mini { color: var(--mut); font-size: 10.5px; margin-top: 6px; line-height: 1.4; }\n.mk-ult { margin-bottom: 6px; } .mk-ult b { color: #fff; }\n.mk-tab { display: grid; font-size: 11px; } .mk-tab > div { display: grid; grid-template-columns: 1.4fr 1fr 46px 1fr; gap: 6px; padding: 4px 0; border-bottom: 1px dashed rgba(120,140,255,.1); align-items: center; }\n.mk-tab .th { color: var(--mut); font-size: 10px; text-transform: uppercase; letter-spacing: .4px; } .mk-tab small { display: block; color: var(--mut); font-size: 9.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }\n.mk-tab span:nth-child(3), .mk-tab span:nth-child(4) { text-align: right; } .mk-tab .v { color: #35e08a; } .mk-tab .r { color: #ff7a8c; }\n.mk-liq { margin-top: 12px; padding: 9px 11px; border-radius: 11px; border: 1px solid; }\n.mk-liq b { display: block; font-size: 13px; letter-spacing: .04em; } .mk-liq span { display: block; margin-top: 3px; line-height: 1.4; } .mk-liq small { display: block; margin-top: 5px; color: var(--mut); }\n.mk-liq.v { background: rgba(53,224,138,.1); border-color: rgba(53,224,138,.5); } .mk-liq.v b { color: #35e08a; }\n.mk-liq.a { background: rgba(255,200,61,.1); border-color: rgba(255,200,61,.45); } .mk-liq.a b { color: #ffc83d; }\n.mk-liq.r { background: rgba(255,93,115,.1); border-color: rgba(255,93,115,.5); } .mk-liq.r b { color: #ff5d73; }\n.mk-alerta { margin-top: 10px; padding: 12px; border-radius: 12px; background: linear-gradient(135deg, rgba(53,224,138,.35), rgba(53,224,138,.12)); border: 2px solid #35e08a;\n  box-shadow: 0 0 22px rgba(53,224,138,.45); animation: mkpulsa 1.6s ease-in-out infinite; }\n.mk-alerta b { display: block; font-size: 15px; font-weight: 900; color: #b8ffd6; letter-spacing: .03em; } .mk-alerta span { display: block; margin-top: 4px; color: #e8fff2; line-height: 1.4; }\n@keyframes mkpulsa { 50% { box-shadow: 0 0 34px rgba(53,224,138,.75); } }\n.mk-preco { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }\n.mk-preco div { padding: 8px 9px; border-radius: 10px; background: rgba(255,255,255,.04); border: 1px solid var(--borda); }\n.mk-preco small { color: var(--mut); font-size: 10px; text-transform: uppercase; letter-spacing: .5px; } .mk-preco b { display: block; font-size: 15px; color: #fff; margin: 2px 0; } .mk-preco em { font-style: normal; color: var(--mut); font-size: 10.5px; }\n.mk-preco div.v { border-color: rgba(53,224,138,.5); background: rgba(53,224,138,.08); } .mk-preco div.v b { color: #5cf0a0; }\n.mk-preco div.a { border-color: rgba(255,200,61,.45); background: rgba(255,200,61,.07); } .mk-preco div.a b { color: #ffd66b; }\n.mk-preco div.r { border-color: rgba(255,93,115,.5); background: rgba(255,93,115,.08); } .mk-preco div.r b { color: #ff8796; }\n.mk-pq { margin-top: 10px; } .mk-pq summary, .mk-custos summary { cursor: pointer; color: var(--mut); font-size: 10.5px; text-transform: uppercase; letter-spacing: .7px; }\n.mk-pq ul { margin: 6px 0 0; padding-left: 16px; color: #cdd3ef; font-size: 11.5px; line-height: 1.45; } .mk-pq li { margin-bottom: 3px; }\n.mk-rec-final { margin-top: 12px; padding: 13px; border-radius: 13px; border: 2px solid; }\n.mk-rec-final b { display: block; font-size: 17px; font-weight: 900; } .mk-rec-final span { display: block; margin-top: 5px; line-height: 1.45; } .mk-rec-final small { display: block; margin-top: 7px; color: var(--mut); font-size: 10px; }\n.mk-rec-final.v { background: rgba(53,224,138,.13); border-color: #35e08a; } .mk-rec-final.v b { color: #35e08a; }\n.mk-rec-final.a { background: rgba(255,200,61,.12); border-color: #ffc83d; } .mk-rec-final.a b { color: #ffc83d; }\n.mk-rec-final.r { background: rgba(255,93,115,.13); border-color: #ff5d73; } .mk-rec-final.r b { color: #ff5d73; }\n.mk-custos { margin-top: 14px; } .mk-form { display: grid; gap: 6px; margin-top: 8px; }\n.mk-form label { display: grid; grid-template-columns: 1fr 110px; align-items: center; gap: 8px; font-size: 11.5px; color: var(--mut); }\n.mk-form input { height: 26px; border-radius: 7px; background: rgba(0,0,0,.3); border: 1px solid var(--borda); color: #fff; padding: 0 7px; font: inherit; }\n.mk-tudo { width: 100%; justify-content: center; margin-top: 10px; }\n\n/* ---- Mercado v2: t\u00edtulo dourado, selos na cor do jogo, stats com check, proje\u00e7\u00e3o da linha, compara\u00e7\u00e3o ---- */\n.mk-cab { background: linear-gradient(160deg, rgba(255,200,61,.16), rgba(255,154,61,.05) 55%, rgba(255,255,255,.02)); border: 1px solid rgba(255,200,61,.55);\n  box-shadow: 0 0 18px rgba(255,200,61,.22), inset 0 0 22px rgba(255,200,61,.07); }\n.mk-nome { background: linear-gradient(180deg, #fff6d6, #ffc83d 60%, #e89a1e); -webkit-background-clip: text; background-clip: text; color: transparent; text-shadow: 0 0 14px rgba(255,200,61,.25); font-size: 19px; }\n.mk-nome small, .mk-nome .mk-shiny { -webkit-text-fill-color: initial; }\n.mk-chips .mk-nv { background: rgba(255,255,255,.1); }\n.mk-sl { padding: 2px 7px; border-radius: 6px; font-size: 11px; font-weight: 800; font-style: normal; border: 1px solid transparent; }\ni.mk-sl { padding: 0 4px; font-size: 10px; }\n.mk-sl.t1 { background: rgba(150,158,180,.18); color: #c4c9d8; border-color: rgba(150,158,180,.4); }\n.mk-sl.t2 { background: rgba(53,224,138,.16); color: #6ff0a8; border-color: rgba(53,224,138,.45); }\n.mk-sl.t3 { background: rgba(41,168,255,.18); color: #7cc8ff; border-color: rgba(41,168,255,.5); }\n.mk-sl.t4 { background: rgba(176,102,255,.2); color: #d3a6ff; border-color: rgba(176,102,255,.55); }\n.mk-sl.t5 { background: linear-gradient(135deg, rgba(255,214,90,.35), rgba(255,160,40,.2)); color: #ffe08a; border-color: #ffc83d; box-shadow: 0 0 8px rgba(255,200,61,.45); }\n.mk-st { grid-template-columns: 52px 34px 1fr 54px 74px; }\n.mk-st.ouro .k { color: #ffc83d; text-shadow: 0 0 8px rgba(255,200,61,.4); }\n.mk-st.ouro { background: rgba(255,200,61,.05); border-radius: 6px; }\n.mk-st .nv { font-size: 10.5px; text-align: right; } .mk-st .nv b.ok { color: #35e08a; } .mk-st .nv b.med { color: #ffc83d; font-weight: 600; } .mk-st .nv b.bx { color: #ff7a8c; font-weight: 600; }\n.mk-st .nv em { position: static; }\n.mk-proj div.atual { border-color: rgba(255,200,61,.6); }\n.mk-proj .pt small { margin-left: 6px; } .mk-proj .pt small.at { color: #ffc83d; } .mk-proj .pt small.mg { color: #d678ff; } .mk-proj .pt small.rf { color: #35e08a; }\n.mk-proj .mk-chips { margin: 4px 0; } .mk-proj .mk-chips .mk-sl { font-size: 10px; padding: 1px 5px; }\n.mk-proj .g6 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 2px 8px; }\n.mk-proj .g6 span { display: flex; justify-content: space-between; font-size: 11px; color: var(--mut); margin: 0; }\n.mk-proj .g6 span b { color: #cfd5ee; } .mk-proj .g6 span.u { color: #ffc83d; } .mk-proj .g6 span.u b { color: #ffd96b; }\n.mk-mega { margin-top: 8px; padding: 10px; border-radius: 10px; background: rgba(214,120,255,.08); border: 1px solid rgba(214,120,255,.45); line-height: 1.45; }\n.mk-mega > b { display: block; color: #e2a6ff; font-size: 13px; margin-bottom: 3px; } .mk-mega span { display: block; font-size: 11.5px; margin-top: 3px; } .mk-mega span b { color: #fff; }\n.mk-mega small { display: block; margin-top: 6px; color: var(--mut); font-size: 10.5px; }\n.mk-mais summary { cursor: pointer; color: var(--mut); font-size: 10.5px; padding: 4px 0; }\n.mk-comp { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }\n.mk-comp .cc { padding: 8px; border-radius: 10px; background: rgba(255,255,255,.04); border: 1px solid var(--borda); font-size: 11px; }\n.mk-comp .cc.este { border-color: rgba(255,93,115,.45); } .mk-comp .cc.melhor { border-color: rgba(53,224,138,.6); background: rgba(53,224,138,.07); }\n.mk-comp small { color: var(--mut); font-size: 10px; text-transform: uppercase; letter-spacing: .4px; } .mk-comp .pr { display: block; font-size: 14px; color: #fff; }\n.mk-comp em { font-style: normal; color: var(--mut); font-size: 10.5px; } .mk-comp .nm { margin: 4px 0 2px; font-weight: 700; }\n.mk-comp .mk-chips .mk-sl { font-size: 9.5px; padding: 1px 4px; }\n.mk-comp .sr { display: grid; grid-template-columns: 1fr auto 40px; gap: 4px; } .mk-comp .sr span { color: #ffc83d; } .mk-comp .sr i { font-style: normal; text-align: right; font-weight: 700; }\n.mk-comp .sr i.v { color: #35e08a; } .mk-comp .sr i.r { color: #ff7a8c; } .mk-comp .rcs { margin-top: 3px; color: #8dffc0; font-size: 10px; }\n.mk-achar { margin-top: 6px; padding: 8px 10px; border-radius: 9px; background: rgba(41,168,255,.1); border: 1px solid rgba(41,168,255,.4); font-size: 11.5px; line-height: 1.4; } .mk-achar b { color: #7cc8ff; }\n.mk-obj { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; margin-bottom: 6px; }\n.mk-obj button { padding: 6px 4px; border-radius: 9px; font-size: 12px; font-weight: 700; background: rgba(255,255,255,.04); border: 1px solid var(--borda); color: var(--mut); display: flex; flex-direction: column; align-items: center; }\n.mk-obj button small { font-size: 9.5px; font-weight: 400; opacity: .85; } .mk-obj button.on { background: rgba(53,224,138,.18); border-color: #35e08a; color: #fff; }\n.mk-uso { display: grid; grid-template-columns: repeat(3, 1fr); gap: 5px; }\n.mk-uso div { padding: 7px; border-radius: 9px; background: rgba(255,255,255,.04); border: 1px solid var(--borda); }\n.mk-uso small { color: var(--mut); font-size: 9.5px; text-transform: uppercase; } .mk-uso b { display: block; font-size: 16px; } .mk-uso em { font-style: normal; color: var(--mut); font-size: 10px; }\n.mk-uso div.v { border-color: rgba(53,224,138,.5); } .mk-uso div.v b { color: #5cf0a0; } .mk-uso div.a { border-color: rgba(255,200,61,.45); } .mk-uso div.a b { color: #ffd66b; } .mk-uso div.r { border-color: rgba(255,93,115,.5); } .mk-uso div.r b { color: #ff8796; }\n.mk-rec-final.topo { margin: 10px 0 4px; }\n.mk-ops { display: grid; gap: 5px; } .mk-ops > div { padding: 7px 8px; border-radius: 9px; background: rgba(255,255,255,.04); border: 1px solid var(--borda); font-size: 11.5px; }\n.mk-ops .l1 { display: flex; flex-wrap: wrap; gap: 4px 8px; align-items: baseline; } .mk-ops .l1 > b { color: #fff; } .mk-ops .l1 em { font-style: normal; color: var(--mut); font-size: 10.5px; } .mk-ops .l1 em b { color: #ffd96b; }\n.mk-ops .l2 { margin-top: 3px; display: flex; flex-wrap: wrap; gap: 4px; align-items: center; color: var(--mut); } .mk-ops .l2 .mk-sl { font-size: 9.5px; padding: 1px 4px; }\n.mk-ops .l2 i { font-style: normal; font-weight: 700; } .mk-ops .l2 i.v { color: #35e08a; } .mk-ops .l2 i.r { color: #ff7a8c; } .mk-ops .l2 small { font-size: 9.5px; }\n\n/* \u00edcones dos cabe\u00e7alhos das contas um pouco maiores */\n.cab .ib svg.ic { width: 21px; height: 21px; }\n\n/* A prova: vendas reais mais parecidas, lado a lado */\n.mk-prova { display: grid; gap: 5px; }\n.mk-prova .pv { display: grid; grid-template-columns: 1fr auto; gap: 1px 8px; padding: 7px 9px; border-radius: 8px; background: rgba(255,255,255,.04); border: 1px solid rgba(255,255,255,.06); }\n.mk-prova .pv.este { border-color: rgba(255,207,74,.45); background: rgba(255,207,74,.07); }\n.mk-prova .pv b { font-size: 12px; } .mk-prova .pv span { font-size: 11px; color: var(--mut); text-align: right; }\n.mk-prova .pv em { grid-column: 1 / -1; font-style: normal; font-size: 11.5px; } .mk-prova .pv em b { color: #ffcf4a; }\n.mk-prova .pv small { grid-column: 1 / -1; font-size: 10.5px; color: var(--mut); }\n.mk-det { margin-top: 12px; border-top: 1px solid rgba(255,255,255,.08); padding-top: 8px; }\n.mk-det > summary { cursor: pointer; color: var(--mut); font-size: 11.5px; }\n\n.mk-ajuda-b{width:30px;height:30px;border-radius:50%;border:2px solid #7dffa8;background:#1fbf5a;color:#fff;font:800 18px/1 system-ui;cursor:pointer;box-shadow:0 0 10px #1fbf5a99;margin-right:6px;animation:mkPulso 2.4s ease-in-out infinite}\n.mk-ajuda-b:hover{background:#28d968}\n@keyframes mkPulso{0%,100%{box-shadow:0 0 6px #1fbf5a88}50%{box-shadow:0 0 16px #2bff7acc}}\n.mk-ajuda{margin:8px 0;padding:12px;border:1px solid #1fbf5a;border-radius:10px;background:#0f2a1a;font-size:12.5px;line-height:1.45}\n.mk-ajuda>b{display:block;font-size:14px;color:#7dffa8;margin-bottom:6px}\n.mk-ajuda p{margin:0 0 7px}\n.mk-ajuda p b{color:#c9ffd9}\n.mk-ajuda .seg{color:#ffd84a;font-weight:700}\n/* melhor an\u00fancio compacto, logo abaixo do veredito */\n.mk-melhor { margin: 6px 0 8px; padding: 7px; border-radius: 11px; border: 1px solid rgba(53,224,138,.45); background: rgba(53,224,138,.06); }\n.mk-melhor-t { display: flex; justify-content: space-between; align-items: baseline; gap: 6px; margin-bottom: 5px; font-size: 11.5px; }\n.mk-melhor-t b { color: #35e08a; } .mk-melhor-t i { font-style: normal; font-weight: 800; font-size: 11px; } .mk-melhor-t i.v { color: #35e08a; } .mk-melhor-t i.r { color: #ff7a8c; }\n.mk-melhor .cc { padding: 5px 7px; } .mk-melhor .cc em { display: block; font-size: 10px; line-height: 1.3; } .mk-melhor .cc .mk-chips { display: flex; flex-wrap: wrap; gap: 2px; margin-top: 3px; }\n.mk-melhor .mk-achar-c { display: block; margin-top: 5px; color: var(--mut); font-size: 10px; line-height: 1.35; }\n\n/* comparador de dois an\u00fancios (teste) */\n.mk-fixar.on { color: #ffc83d; }\n.mk-cmp { margin: 6px 0 8px; padding: 7px; border-radius: 11px; border: 1px solid rgba(120,160,255,.5); background: rgba(120,160,255,.07); }\n.mk-cmp-t { display: flex; flex-direction: column; gap: 2px; margin-bottom: 5px; font-size: 11.5px; } .mk-cmp-t b { color: #8fb4ff; } .mk-cmp-t span { color: var(--mut); font-size: 10.5px; }\n.mk-cmp-st { margin-top: 6px; font-size: 11px; } .mk-cmp-st > div { display: grid; grid-template-columns: 52px 1fr 1fr 44px; gap: 4px; padding: 1px 0; } .mk-cmp-st .n { opacity: .45; } .mk-cmp-st .u span { color: #f5c542; font-weight: 700; }\n.mk-cmp-st i { font-style: normal; text-align: right; font-weight: 700; } .mk-cmp-st i.v { color: #35e08a; } .mk-cmp-st i.r { color: #ff7a8c; }\n.mk-cmp-f { margin-top: 5px; font-size: 11.5px; font-weight: 700; } .mk-cmp-f.v { color: #35e08a; } .mk-cmp-f.r { color: #ff7a8c; }\n\n/* tr\u00eas op\u00e7\u00f5es: econ\u00f4mico / equilibrado / topo */\n.mk-tres { display: flex; flex-direction: column; gap: 6px; } .mk-tres .t { padding: 7px 8px; border-radius: 10px; border: 1.5px solid; background: rgba(255,255,255,.035); font-size: 11px; }\n.mk-tres .t.este { background: rgba(120,160,255,.09); } .mk-tres .t.vazio { opacity: .55; } .mk-tres .th { display: flex; align-items: baseline; gap: 6px; } .mk-tres .th small { color: var(--mut); font-size: 10px; flex: 1; }\n.mk-tres .nt { font-weight: 900; font-size: 12px; padding: 1px 6px; border-radius: 8px; background: rgba(255,255,255,.1); } .mk-tres .pr { font-size: 15px; font-weight: 800; color: #fff; margin-top: 2px; }\n.mk-tres .pr i.este { font-size: 10px; font-style: normal; color: #8fb4ff; font-weight: 700; } .mk-tres .nm { font-weight: 700; margin: 2px 0; } .mk-tres .ln { margin-top: 3px; color: var(--mut); font-size: 10.5px; } .mk-tres .ln .v { color: #35e08a; } .mk-tres .ln .r { color: #ff7a8c; } .mk-tres .ach { display: block; margin-top: 3px; color: var(--mut); font-size: 10px; }\n\n/* tr\u00eas op\u00e7\u00f5es, vers\u00e3o compacta */\n.mk-tres { gap: 4px; } .mk-tres .t { padding: 4px 7px; border-radius: 9px; font-size: 10.5px; line-height: 1.3; }\n.mk-tres .th { gap: 5px; } .mk-tres .th b { font-size: 11px; } .mk-tres .th .pr { margin: 0 0 0 auto; font-size: 12.5px; } .mk-tres .nt { font-size: 10.5px; padding: 0 5px; }\n.mk-tres .l2 { display: flex; justify-content: space-between; align-items: center; gap: 6px; } .mk-tres .l2 .nm { margin: 0; font-weight: 700; font-size: 10.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }\n.mk-tres .l2 .mk-chips { display: flex; gap: 2px; flex-shrink: 0; } .mk-tres .l2 .mk-chips .mk-sl { font-size: 9px; padding: 0 3px; } .mk-tres .ln { margin-top: 1px; font-size: 10px; } .mk-tres .ln small { font-size: 9.5px; }\n.mk-tres .t.vazio .th small { flex: 1; } .mk-tres .nm i.este { font-size: 9px; color: #8fb4ff; font-style: normal; }\n\n/* layout enxuto: mais coisa na tela sem descer (cabe\u00e7alho, veredito e stats menores; tr\u00eas op\u00e7\u00f5es maiores, com os stats) */\n#mercado h4 { margin: 8px 0 4px; font-size: 10px; }\n.mk-cab { margin-top: 5px; padding: 6px 8px; } .mk-nome { font-size: 15px; } .mk-cab .mk-chips { margin: 3px 0; } .mk-papel { font-size: 11px; } .mk-papel small { display: none; }\n.mk-rec-final.topo { margin: 6px 0 3px; padding: 6px 9px; border-radius: 10px; border-width: 1.5px; }\n.mk-rec-final.topo b { font-size: 12.5px; } .mk-rec-final.topo span { margin-top: 2px; font-size: 10px; line-height: 1.3; } .mk-rec-final.topo small { margin-top: 3px; font-size: 8.5px; }\n.mk-melhor { margin: 4px 0 5px; padding: 6px 8px; border-width: 2px; border-color: #35e08a; background: rgba(53,224,138,.1); }\n.mk-melhor-t b { font-size: 12.5px; letter-spacing: .1px; } .mk-melhor-t i { font-size: 11.5px; } .mk-melhor .mk-achar-c { font-size: 10.5px; color: #cfeedd; }\n.mk-melhor.ok { background: rgba(53,224,138,.14); }\n.mk-stats { gap: 2px; } .mk-st { font-size: 10.5px; gap: 4px; } .mk-st .bar { height: 5px; } .mk-st .iv, .mk-st .nv { font-size: 9.5px; } .mk-st .vl small { display: none; } .mk-st .nv small { display: none; }\n.mk-tres .t { padding: 5px 8px; font-size: 11px; } .mk-tres .th b { font-size: 12px; } .mk-tres .th .pr { font-size: 13.5px; } .mk-tres .l2 .nm { font-size: 11.5px; } .mk-tres .l2 .nm small { font-weight: 400; color: var(--mut); font-size: 10px; }\n.mk-tres .sts { display: flex; flex-wrap: wrap; gap: 2px 8px; margin-top: 2px; font-size: 10.5px; color: var(--mut); } .mk-tres .sts b { color: #f5c542; font-weight: 700; } .mk-tres .sts i { font-style: normal; font-size: 9.5px; margin-left: 2px; } .mk-tres .sts i.v { color: #35e08a; } .mk-tres .sts i.r { color: #ff7a8c; }\n.mk-prova .pv { padding: 5px 8px; }\n\n/* vendedor em destaque: \u00e9 o nome que o usu\u00e1rio procura no Mercado */\n.mk-tres .vend { margin-top: 3px; padding: 2px 6px; border-radius: 6px; background: rgba(255,255,255,.07); font-size: 14px; font-weight: 900; letter-spacing: .2px; } .mk-tres .vend small { font-size: 10.5px; font-weight: 600; color: var(--mut); margin-left: 6px; }\n\n/* bot\u00e3o Atualizar: o mais usado da aba, por isso chamativo */\n.mk-atualizar { display: inline-flex; align-items: center; gap: 5px; padding: 5px 12px; border-radius: 9px; border: 1.5px solid #35e08a; background: linear-gradient(180deg, #2fd27f, #1b9e5b); color: #04140b; font-size: 12.5px; font-weight: 900; letter-spacing: .3px; cursor: pointer; box-shadow: 0 0 10px rgba(53,224,138,.55); }\n.mk-atualizar:hover { filter: brightness(1.12); box-shadow: 0 0 14px rgba(53,224,138,.85); } .mk-atualizar:active { transform: translateY(1px); } .mk-atualizar .ic { width: 15px; height: 15px; stroke: #04140b; fill: none; stroke-width: 2.4; }\n\n/* ---------- vers\u00e3o navegador: painel encaixado na direita do jogo ---------- */\n:host { all: initial; }\n:host { color: var(--txt); font: 13px/1.35 \"Segoe UI Variable\", \"Segoe UI\", system-ui, sans-serif; }\n#mercado { position: fixed !important; left: auto !important; right: 0 !important; top: 0 !important; bottom: 0 !important; width: 430px !important; max-width: 96vw;\n  z-index: 2147483646; border-radius: 0 !important; background: #0c1019 !important; user-select: text; box-shadow: -8px 0 28px rgba(0,0,0,.55); overflow-y: auto; }\n#reabrir { position: fixed; right: 0; top: 38%; z-index: 2147483646; display: none; border: 0; border-radius: 10px 0 0 10px; padding: 14px 8px; background: #0c1019; color: #35e08a;\n  cursor: pointer; writing-mode: vertical-rl; font-weight: 700; letter-spacing: 1px; box-shadow: -4px 0 16px rgba(0,0,0,.5); }\n";

  // ================= COLA: estado, custos, vendas guardadas e painel =================
  var CHAVE_CFG = 'mago-mercado:cfg', CHAVE_V = 'mago-mercado:vendas';
  function lerLS(k, pad) { try { var v = JSON.parse(localStorage.getItem(k)); return v && typeof v === 'object' ? v : pad; } catch (_) { return pad; } }
  var cfg = lerLS(CHAVE_CFG, {});
  function salvarCfg() { try { localStorage.setItem(CHAVE_CFG, JSON.stringify(cfg)); } catch (_) {} }
  var vendas = lerLS(CHAVE_V, {});
  if (!vendas.porRaiz) vendas.porRaiz = {};
  if (!vendas.cambios) vendas.cambios = {};
  function podar() {
    var rs = Object.keys(vendas.porRaiz); if (!rs.length) return;
    rs.sort(function (a, b) { return ((vendas.porRaiz[a][0] || {}).em || 0) - ((vendas.porRaiz[b][0] || {}).em || 0); });
    delete vendas.porRaiz[rs[0]];
  }
  var salvarVT = null;
  function salvarVendas() {
    clearTimeout(salvarVT);
    salvarVT = setTimeout(function () {
      for (var t = 0; t < 5; t++) { try { localStorage.setItem(CHAVE_V, JSON.stringify(vendas)); return; } catch (_) { podar(); } }
    }, 1000);
  }

  var mercado = { aberto: true, modo: 'auto', objetivo: 'revenda', moeda: null, res: null, ocupado: false, em: 0, denovo: null };
  function custosMercado() { return Object.assign({ mega: 0, zmove: 0, aoe: 0, evolucao: 300, cambio: 0, ouroA: 100e6, ouroB: 500e6, gemaA: 1000, gemaB: 15000 }, cfg.mercadoCustos || {}); }
  function estado() {
    var nk = (window.__deckMercado && window.__deckMercado.nick()) || '';
    return {
      contas: [{ i: 0, nome: nk || 'PokeIdle', nick: nk }],
      mercado: { aberto: mercado.aberto, i: 0, modo: mercado.modo, objetivo: mercado.objetivo, moeda: mercado.moeda, ocupado: mercado.ocupado, em: mercado.em, res: mercado.res, custos: custosMercado() }
    };
  }
  var transT = null;
  function transmitir() { if (transT) return; transT = setTimeout(function () { transT = null; try { window.desenharMercado(estado()); aplicarVisual(); } catch (e) { console.error('[Mago Mercado]', e); } }, 100); }

  async function analisarMercado(opc) {
    opc = opc || {};
    if (mercado.ocupado) { mercado.denovo = opc; return mercado.res; }
    mercado.ocupado = true; transmitir();
    try {
      var cu = custosMercado();
      var base = { modo: mercado.modo, objetivo: mercado.objetivo, moeda: mercado.moeda, custos: { mega: cu.mega, zmove: cu.zmove, aoe: cu.aoe, evolucao: cu.evolucao }, cambio: cu.cambio || 0, faixas: { ouroA: cu.ouroA, ouroB: cu.ouroB, gemaA: cu.gemaA, gemaB: cu.gemaB } };
      var ctx = await mercadoDeck(Object.assign({}, base, { so: 'contexto' }));
      if (!ctx || ctx.erro || ctx.precisa || !ctx.raiz) { mercado.res = ctx || { erro: 'Sem resposta do jogo. Faça login e abra um Pokémon.' }; return mercado.res; }
      var corte = Date.now() - 30 * 864e5;
      var guardadas = (vendas.porRaiz[ctx.raiz] || []).filter(function (v) { return v.em >= corte; });
      var cambios = Object.keys(vendas.cambios).map(function (k) { return vendas.cambios[k]; }).filter(function (x) { return x > 0; }).sort(function (a, b) { return a - b; });
      var cambioGlobal = cambios.length ? cambios[Math.floor(cambios.length / 2)] : 0;
      var r = await mercadoDeck(Object.assign({}, base, { vendasCache: guardadas, cambioGlobal: cambioGlobal, profundo: !!opc.profundo }));
      if (r && Array.isArray(r.vendasNovas)) {
        if (r.vendasNovas.length) {
          var todas = new Map(guardadas.map(function (v) { return [v.id, v]; }));
          r.vendasNovas.forEach(function (v) { todas.set(v.id, v); });
          vendas.porRaiz[ctx.raiz] = Array.from(todas.values()).sort(function (a, b) { return b.em - a.em; }).slice(0, 1500);
        }
        if (r.cambio > 0 && /estimado/.test(r.cambioFonte || '')) vendas.cambios[ctx.raiz] = r.cambio;
        salvarVendas();
        delete r.vendasNovas;
      }
      mercado.res = r || { erro: 'Sem resposta do jogo.' };
      mercado.em = Date.now();
      return mercado.res;
    } catch (e) {
      mercado.res = { erro: 'Falhou: ' + String((e && e.message) || e).slice(0, 200) };
      return mercado.res;
    } finally {
      mercado.ocupado = false; transmitir();
      if (mercado.denovo) { var o = mercado.denovo; mercado.denovo = null; setTimeout(function () { analisarMercado(o); }, 50); }
    }
  }

  // comandos do painel (nenhum mexe no jogo)
  var deck = {
    cmd: function (nome, a) {
      a = a || {};
      switch (nome) {
        case 'mercadoAbrir': mercado.aberto = true; analisarMercado(); break;
        case 'mercadoFechar': mercado.aberto = false; break;
        case 'mercadoModo': mercado.modo = a.valor === 'venda' || a.valor === 'compra' ? a.valor : 'auto'; analisarMercado(); break;
        case 'mercadoObjetivo': mercado.objetivo = a.valor === 'uso' ? 'uso' : 'revenda'; analisarMercado(); break;
        case 'mercadoMoeda': mercado.moeda = a.valor === 'gold' || a.valor === 'orb' ? a.valor : null; analisarMercado(); break;
        case 'mercadoAnalisar': analisarMercado({ profundo: !!a.profundo }); break;
        case 'mercadoCustos': {
          var n = {}; ['mega', 'zmove', 'aoe', 'evolucao', 'cambio', 'ouroA', 'ouroB', 'gemaA', 'gemaB'].forEach(function (k) { if (a[k] != null && isFinite(Number(a[k])) && Number(a[k]) >= 0) n[k] = Number(a[k]); });
          cfg.mercadoCustos = Object.assign({}, cfg.mercadoCustos || {}, n); salvarCfg(); analisarMercado(); break;
        }
      }
      transmitir();
      return true;
    }
  };
  function A(o) { return esc(JSON.stringify(o)); }
  function pôr(el, html) { if (el._h !== html) { el._h = html; el.innerHTML = html; } }

  // ---- painel: fica num Shadow DOM, então o estilo dele não mexe no jogo e o do jogo não mexe nele ----
  var HOST = document.createElement('div');
  HOST.id = 'mago-mercado-host';
  var ROOT = HOST.attachShadow({ mode: 'open' });
  ROOT.innerHTML = '<style>' + CSS_PAINEL + '</style><aside id="mercado"></aside><button id="reabrir" data-c="mercadoAbrir" title="Abrir o painel do Mercado">MERCADO ▸</button>';
  function aplicarVisual() {
    var rb = ROOT.getElementById('reabrir');
    if (rb) rb.style.display = mercado.aberto ? 'none' : 'block';
  }
  ROOT.addEventListener('mousedown', function (e) {
    if (e.button !== 0) return;
    var b = e.target.closest('[data-c]');
    if (!b) return;
    deck.cmd(b.dataset.c, b.dataset.a ? JSON.parse(b.dataset.a) : {});
  });
  function montar() { if (!HOST.isConnected) (document.body || document.documentElement).appendChild(HOST); }
  if (document.body) montar(); else document.addEventListener('DOMContentLoaded', montar);
  setInterval(montar, 3000);   // se o jogo trocar o conteúdo da página, o painel volta
  transmitir();


  // ================= PAINEL =================
// Aba Mercado (Compra/Venda) do Deck, na esquerda. Só mostra a análise: não existe botão de comprar nem de anunciar.
// Ordem: cabeçalho, veredito, STATS, A PROVA, oferta, família, Mega/Shiny/AoE, para usar, anúncio x vendidos; custos em "Detalhes".
(function () {
  const el = () => ROOT.getElementById('mercado');
  const pct = (v) => (v > 0 ? '+' : '') + Math.round(v) + '%';
  const nBr = (v, d = 0) => (Number(v) || 0).toLocaleString('pt-BR', { maximumFractionDigits: d });
  function din(v, m) {
    v = Number(v) || 0;
    if (m === 'orb') return nBr(v) + ' gemas';
    const a = Math.abs(v), s = v < 0 ? '−' : '';
    return s + (a >= 1e9 ? nBr(a / 1e9, 2) + 'B' : a >= 1e6 ? nBr(a / 1e6, 2) + 'M' : a >= 1e3 ? nBr(a / 1e3, 1) + 'k' : nBr(a)) + ' ouro';
  }
  // data fixa (não "há X min"): o painel só é redesenhado quando algo muda, e o que você digita nos custos não se perde
  const quando = (t) => { const d = new Date(t), hoje = new Date(); const hm = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }); return d.toDateString() === hoje.toDateString() ? 'hoje ' + hm : d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) + ' ' + hm; };
  // selos na escada de cor do jogo: t1 cinza, t2 verde, t3 azul, t4 roxo, t5 dourado
  const selosHtml = (x, curto) => !x ? '' : `<span class="mk-sl t${x.tP}" title="Potência">P${x.P}</span><span class="mk-sl t${x.tQ}" title="Qualidade">Q ${nBr(x.Q, curto ? 2 : 3)}</span><span class="mk-sl t${x.tIV}" title="IV total (máx. 192)">IV ${x.iv}</span><span class="mk-sl t${x.tN}" title="Nota do jogo">N ${nBr(x.nota, 2)}</span>`;
  const ROTC = { hp: 'HP', atk: 'ATK', def: 'DEF', spAtk: 'SP.ATK', spDef: 'SP.DEF', speed: 'SPD' };
  const corPct = (p) => (p == null ? '' : p >= 60 ? 'v' : p >= 30 ? 'a' : 'r');

  window.desenharMercado = function (s) {
    const m = s.mercado, box = el();
    if (!box) return;
    
    if (!m || !m.aberto) { box.style.display = 'none'; return; }
    box.style.display = 'block';
    window.__mkUltS = s;
    const conta = s.contas[m.i] || {};
    const r = m.res;
    const A = (o) => esc(JSON.stringify(o));
    const modoAtual = r && r.modo ? r.modo : (m.modo === 'auto' ? null : m.modo);
    const auto = m.modo === 'auto';
    const aba = (v, rot) => `<button class="mk-aba ${modoAtual === v ? 'on ' + v : ''}" data-c="mercadoModo" data-a='${A({ valor: v })}'>${rot}${auto && r && r.detectado === v ? '<small>automático</small>' : ''}</button>`;
    const moedaAtual = r && r.moeda;
    const disp = (r && r.disponiveis) || [];
    const mo = (v, rot) => `<button class="mk-moeda ${moedaAtual === v ? 'on' : ''} ${disp.length && !disp.includes(v) ? 'sem' : ''}" data-c="mercadoMoeda" data-a='${A({ valor: v })}' title="${disp.length && !disp.includes(v) ? 'Sem vendas nesta moeda' : ''}">${rot}</button>`;
    let h = `<div class="mk-topo"><b>${ic('mercado')} Mercado · ${esc(conta.nome || '')}</b>
      <span class="mk-acoes">${r && r.atual && r.modo === 'compra' ? `<button class="mk-ib mk-fixar${window.__mkFixo ? ' on' : ''}" data-fixar="1" title="${window.__mkFixo ? 'Tirar o anúncio fixado' : 'Fixar este anúncio para comparar com outro (abra o outro e a aba compara os dois)'}">${window.__mkFixo ? '📌✕' : '📌'}</button>` : ''}<button class="mk-ajuda-b" data-ajuda="1" title="Como usar">?</button><button class="mk-atualizar" data-c="mercadoAnalisar" data-a='${A({})}' title="Ler de novo o que está aberto no jogo (use sempre que abrir outro anúncio)">${ic('recarregar')} Atualizar</button>
      <button class="mk-ib" data-c="mercadoFechar" title="Fechar">${ic('fechar')}</button></span></div>
      <div class="mk-ajuda" style="display:${window.__mkAjuda ? 'block' : 'none'}"><b>Como usar o Mercado</b>
        <p><b>1. Abra um Pokémon no jogo.</b> Para COMPRAR: no Mercado (RMT), clique em "Ver ficha" do anúncio. Para VENDER: abra um Pokémon seu. Depois clique em ↻ aqui em cima. A aba escolhe COMPRA ou VENDA sozinha.</p>
        <p><b>2. Para revender ou para usar?</b> "Para revender" compara o preço com o que parecidos <u>realmente venderam</u> (lucro depois da taxa). "Para usar" olha a força nos stats que ele usa e diz se o preço é bom para ter o Pokémon.</p>
        <p><b>3. Moeda.</b> Ouro e Gema são contas separadas: vendas em gemas só comparam com gemas, e em ouro só com ouro. Shiny só vende em gemas.</p>
        <p><b>4. Leia o veredito.</b> Verde = bom negócio · Amarelo = justo ou sem prova forte · Vermelho = caro/fraco. "Talvez barato" quer dizer que há poucas vendas parecidas: compre se for usar, não para revender.</p>
        <p><b>5. Confira na prova.</b> "A prova" mostra as vendas reais mais parecidas: preço, data, nível, P, nota, IV e os stats (dourado = os que ele usa). ✦ = Shiny; ✔/✘ = tem ou não Z-Move, AoE, Mega. Em laranja, o que é diferente do seu. Assim você vê por que uma saiu mais cara ou mais barata.</p>
        <p><b>6. Shiny é raro</b> (1 em ~24 mil): só é comparado com Shiny. Em "Recursos" aparece quanto o Shiny vale a mais que um normal.</p>
        <p><b>7. Dica.</b> Com a janela do Mercado do jogo aberta, a aba só compara com os anúncios que você já viu. Feche a janela e clique em ↻ para comparar com todos. "Analisar tudo" (no fim) lê mais páginas de vendas.</p>
        <p><b>8. Três opções (Econômico, Equilibrado, Topo).</b> Dividem os anúncios da linha por preço: em ouro, abaixo de 100M, de 100M a 500M e acima de 500M; em gemas, abaixo de 1.000, de 1.000 a 15.000 e acima de 15.000 (as faixas se ajustam em Detalhes da conta, Custos). Cada moeda tem as suas faixas, sem converter ouro em gema. Em cada faixa a aba mostra o MELHOR anúncio, com o vendedor em destaque (é o nome que você procura no Mercado), o nº e a página na busca "Mais baratos", os stats que importam e a diferença contra o seu. A nota (0 a 100) é 50% potencial (quanto ele escala se upar), 30% força hoje e 20% custo-benefício; as medalhas 🥇🥈🥉 ranqueiam os três. Assim você escolhe entre um barato com potencial de upar ou um topo de linha mais caro.</p>
        <p><b>9. Comparar dois anúncios (📌).</b> Com um anúncio analisado, clique em 📌 no topo para fixá-lo. Abra outro anúncio e clique em Atualizar: o quadro "Comparador" mostra os dois lado a lado, stat a stat, SEM o preço no centro: primeiro a força nos stats que importam, depois "o mais caro é X% mais forte e custa N× mais; cada 1% a mais custa ~Y". Serve para saber se o de 200M é muito superior ao de 29M. Clique em 📌✕ para soltar.</p>
        <p><b>10. Atualizar.</b> O botão verde Atualizar lê de novo o que está aberto no jogo. Use sempre que abrir outro Pokémon ou anúncio.</p>
        <p><b>Palavras:</b> P = Potência · Q = Qualidade · IV = genética (máx. 192) · N = nota do jogo · Justo = o que parecidos venderam, ajustado para este · Liquidez = se vende rápido.</p>
        <p class="seg">A ferramenta SÓ LÊ E SUGERE: nunca compra, anuncia nem clica no jogo. Quem decide é você.</p>
        <button class="btn sec" data-ajuda="1">Entendi, fechar</button></div>
      <div class="mk-abas">${aba('compra', 'COMPRA')}${aba('venda', 'VENDA')}</div>
      <div class="mk-moedas">${mo('gold', 'Moeda (ouro)')}${mo('orb', 'Gema')}</div>
      ${modoAtual === 'compra' ? `<div class="mk-obj"><button class="${(m.objetivo || 'revenda') === 'revenda' ? 'on' : ''}" data-c="mercadoObjetivo" data-a='${A({ valor: 'revenda' })}'>Para revender<small>preço contra o que vendeu</small></button><button class="${m.objetivo === 'uso' ? 'on' : ''}" data-c="mercadoObjetivo" data-a='${A({ valor: 'uso' })}'>Para usar<small>força: P, Q, IV e stats que usa</small></button></div>` : ''}`;
    if (m.ocupado) h += `<div class="mk-carregando"><i></i>Lendo o jogo e a Tabela de preços…</div>`;
    if (!r) { h += m.ocupado ? '' : `<p class="mk-vazio">Abra um Pokémon no jogo e clique em ${ic('recarregar')}.</p>`; pôr(box, h); return; }
    if (r.erro) { h += `<div class="mk-msg r">${esc(r.erro)}</div>`; pôr(box, h); return; }
    if (r.precisa) { h += `<div class="mk-msg a">${esc(r.texto)}</div>`; pôr(box, h); return; }
    const md = r.moeda, p = r.pk;

    // 3) cabeçalho
    h += `<div class="mk-cab"><div class="mk-nome">${p.shiny ? '<span class="mk-shiny">✦ SHINY</span> ' : ''}${esc(p.nome)}${p.nome !== p.especie ? ` <small>${esc(p.especie)}</small>` : ''}</div>
      <div class="mk-chips"><span class="mk-nv">Nv ${nBr(p.nivel)}</span>${p.selos ? selosHtml(p.selos) : `<span>P${p.P}</span><span>Q ${nBr(p.Q, 3)}</span><span>IV ${p.iv}/192</span>`}${p.z ? '<span class="v">Z-Move</span>' : ''}${p.aoe ? '<span class="v">AoE</span>' : ''}${p.mega ? '<span class="v">Mega</span>' : ''}${p.outland ? '<span>Outland</span>' : ''}</div>
      <div class="mk-papel">Usa <b>${esc(r.papel.usa.join(', '))}</b>${r.papel.ignora.length ? ` · não usa ${esc(r.papel.ignora.join(', '))}` : ''}<small>o preço e a força olham só os stats que ele usa (na forma ${esc(r.papel.forma)})</small></div></div>`;
    // VEREDITO primeiro: a resposta para o objetivo escolhido, antes dos detalhes
    if (r.recomendacao) h += `<div class="mk-rec-final topo ${r.recomendacao.cor}"><b>${esc(r.recomendacao.titulo)}</b><span>${esc(r.recomendacao.texto)}</span><small>Só sugestão: quem compra ou anuncia é você, no jogo.</small></div>`;
    // MELHOR ANÚNCIO, compacto, logo abaixo do veredito: este anúncio x a melhor opção (a comparação completa continua mais abaixo)
    if (r.modo === 'compra' && r.melhorAnuncio && r.atual) {
      const a = r.atual, b = r.melhorAnuncio, cb = b.cartao || {};
      const dif = a.preco > 0 && b.preco > 0 ? Math.round((a.preco - b.preco) / a.preco * 100) : null;
      const linha = (cls, rot, x, nome, preco, valor) => `<div class="cc ${cls}"><small>${rot}</small><b class="pr">${preco ? din(preco, md) : '—'}</b><em>${nome} · Nv ${nBr(x.nivel)} · vale ~${din(valor, md)}</em><span class="mk-chips">${selosHtml(x.selos, true)}${x.z ? '<span class="v">Z</span>' : ''}${x.aoe ? '<span class="v">AoE</span>' : ''}${x.mega ? '<span class="v">Mega</span>' : ''}</span></div>`;
      h += `<div class="mk-melhor"><div class="mk-melhor-t"><b>${r.uso ? 'Opção melhor no seu saldo' : (b.preco > a.preco ? 'Melhor custo-benefício' : 'Anúncio melhor')}</b>${dif != null && dif > 0 ? `<i class="v">${dif}% mais barato que este</i>` : dif != null && dif < 0 ? `<i class="r">${-dif}% mais caro que este</i>` : ''}</div>
        <div class="mk-comp">${linha('este', 'Este anúncio', a, esc(a.nome || ''), a.preco, a.valor)}${linha('melhor', esc(b.vendedor || 'Melhor'), cb.stats ? cb : b, esc((cb && cb.nome) || b.nome || ''), b.preco, b.valor)}</div>
        ${b.foraSaldo ? '<small class="mk-achar-c" style="color:#ffc83d">Está acima do seu saldo atual: serve de referência do que seria melhor.</small>' : ''}${b.comoAchar ? `<small class="mk-achar-c">${esc(b.comoAchar)}</small>` : ''}</div>`;
    }
    else if (r.modo === 'compra' && r.esteEhMelhor && r.atual && (r.uso ? (r.uso.diffUso != null && r.uso.diffUso > 25) : (r.recomendacao && r.recomendacao.cor === 'r'))) {
      // melhor entre os lidos, mas acima do preço real de venda: NÃO é selo de compra
      const dfc = r.uso && r.uso.diffUso != null ? r.uso.diffUso : null;
      h += `<div class="mk-melhor"><div class="mk-melhor-t"><b style="color:#ffc83d">⚠ Menos pior entre os lidos, mas está caro</b></div>
        <small class="mk-achar-c" style="color:#ffc83d">${dfc != null ? 'Está ' + dfc + '% acima do que parecidos realmente venderam. ' : 'O preço está acima do que parecidos venderam. '}Entre os ${r.nComparados} anúncios lidos nenhum tem custo-benefício melhor, mas todos estão acima do preço de venda real. Vale esperar baixar ou procurar mais barato.</small></div>`;
    }
    else if (r.modo === 'compra' && r.esteEhMelhor && r.atual) {
      const T0 = r.tres, pe = r.atual.preco || 0;
      const faixaE = T0 && pe ? (pe < T0.lim.a ? 'econômica' : pe < T0.lim.b ? 'equilibrada' : 'topo de linha') : '';
      h += `<div class="mk-melhor ok"><div class="mk-melhor-t"><b>✔ Este é um dos melhores anúncios${faixaE ? ' da faixa ' + faixaE : ' para o preço'}</b></div>
        <small class="mk-achar-c">Entre os ${r.nComparados} anúncios lidos da linha, nenhum tem custo-benefício melhor para esse preço. Para comparar com outras faixas, veja as três opções.</small></div>`;
    }
    // 4) stats que importam + projeção
    const hojeOn = r.uso && r.stats.some((st) => st.hoje);
    const rotNv = (p) => p == null ? '' : p >= 70 ? '<b class="ok">✔ muito bom</b>' : p >= 35 ? '<b class="med">aceitável</b>' : '<b class="bx">baixo</b>';
    const rotTx = (p) => p == null ? '—' : p >= 70 ? 'muito bom' : p >= 35 ? 'aceitável' : 'baixo';
    h += hojeOn
      ? `<h4>Stats que importam <small>agora, no nível dele (Nv ${nBr(r.uso.nivel)}) · embaixo: potencial se upar</small></h4><div class="mk-stats">`
      : `<h4>Stats que importam <small>potencial: todos comparados no mesmo nível · dourado = o que precisa ser alto</small></h4><div class="mk-stats">`;
    for (const st of r.stats) {
      const x = hojeOn && st.hoje ? st.hoje : st;
      const c = st.conta ? corPct(x.pct) : 'x';
      h += `<div class="mk-st ${st.usa ? 'ouro' : ''} ${st.conta ? '' : 'nao'}"><span class="k">${st.rot}</span><span class="iv">IV ${st.iv}</span>
        <span class="bar"><i class="${c}" style="width:${x.pct == null ? 0 : Math.max(4, x.pct)}%"></i></span>
        <span class="vl">${nBr(x.valor)}${x.mediana ? `<small>méd ${nBr(x.mediana)}</small>` : ''}</span><span class="nv">${st.conta ? rotNv(x.pct) + (hojeOn ? `<small style="display:block;opacity:.65">potencial: ${rotTx(st.pct)}</small>` : '') : '<em>não conta</em>'}</span></div>`;
    }
    h += `</div>`;
    // TRÊS OPÇÕES: econômico / equilibrado / topo, ranqueadas pela nota (potencial 50% · força hoje 30% · custo-benefício 20%)
    if (r.modo === 'compra' && r.tres && r.tres.itens.some((x) => x.item)) {
      const T = r.tres, cor = { Econômico: '#35e08a', Equilibrado: '#ffc83d', Topo: '#b58bff' };
      const sg = (v) => (v == null ? '' : (v > 0 ? '+' : '') + v + '%');
      const cl = (v) => (v == null ? '' : v > 3 ? 'v' : v < -3 ? 'r' : '');
      const rot = (x) => x.faixa === 'Econômico' ? 'abaixo de ' + din(T.lim.a, md) : x.faixa === 'Equilibrado' ? din(T.lim.a, md) + ' a ' + din(T.lim.b, md) : 'acima de ' + din(T.lim.b, md);
      h += `<h4>Três opções <small>${T.total} anúncios lidos · ranking: potencial 50% · força hoje 30% · custo-benefício 20%</small></h4><div class="mk-tres">`;
      for (const x of T.itens) {
        if (!x.item) { h += `<div class="t vazio" style="border-color:${cor[x.faixa]}55"><div class="th"><b style="color:${cor[x.faixa]}">${x.faixa}</b><small>${rot(x)}: nenhum anúncio</small></div></div>`; continue; }
        const i = x.item;
        h += `<div class="t${i.este ? ' este' : ''}" style="border-color:${cor[x.faixa]}" title="${i.este ? '' : esc(i.pos ? 'Nº ' + i.pos + ' em +' + (r.raizNome || '') + ', ordem Mais baratos (pág. ' + i.pag + ') · ' : '') + esc(i.vendedor)}">
          <div class="th"><b style="color:${cor[x.faixa]}">${i.rank === 1 ? '🥇' : i.rank === 2 ? '🥈' : '🥉'} ${x.faixa}</b><span class="pr">${din(i.preco, md)}</span><span class="nt" title="Nota de 0 a 100">${i.nota}</span></div>
          <div class="l2"><span class="nm">${esc(i.nome)} · Nv ${nBr(i.nivel)}${i.este ? ' <i class="este">este</i>' : ''}</span><span class="mk-chips">${i.selos ? selosHtml(i.selos, true) : ''}${i.z ? '<span class="v">Z</span>' : ''}${i.aoe ? '<span class="v">AoE</span>' : ''}${i.mega ? '<span class="v">Mega</span>' : ''}${i.evol ? `<span>−${i.evol}</span>` : ''}</span></div>
          <div class="vend" style="color:${cor[x.faixa]}">${i.este ? '👤 este anúncio' : '👤 ' + esc(i.vendedor || '?')}${!i.este && i.pos ? ` <small>nº ${i.pos} · pág ${i.pag}</small>` : ''}</div>
          <div class="sts">${(i.stats || []).map((st) => `<span>${st.rot} <b>${nBr(st.v)}</b>${st.d != null && Math.abs(st.d) >= 1 ? `<i class="${st.d > 3 ? 'v' : st.d < -3 ? 'r' : ''}">${sg(st.d)}</i>` : ''}</span>`).join('')}</div>
          <div class="ln">${i.este ? '' : `<span class="${cl(i.hojePct)}">hoje ${sg(i.hojePct)}</span> · `}<span class="${cl(i.escalaPct)}">escala ${sg(i.escalaPct)}</span>${i.este ? '' : ` · <span class="${cl(i.potPct)}">pot. ${sg(i.potPct)}</span>`}</div></div>`;
      }
      h += `</div><p class="mk-mini">Potencial = força no mesmo nível (quanto ele escala se upar). "Hoje" = força no nível atual. Só sugestão: quem decide é você.</p>`;
    }
    // COMPARADOR (teste): o anúncio fixado x o que está aberto, sem o preço no centro: força nos stats que importam, depois o preço
    if (r.modo === 'compra' && r.atual && window.__mkFixo) {
      const fx = window.__mkFixo, A = fx.atual, B = r.atual;
      const mesmo = A.preco === B.preco && A.nome === B.nome && A.nivel === B.nivel && JSON.stringify(A.stats) === JSON.stringify(B.stats);
      if (mesmo) h += `<div class="mk-cmp"><div class="mk-cmp-t"><b>📌 Fixado</b><span>${esc(A.nome)} · ${din(A.preco, fx.moeda)}. Abra outro anúncio para comparar.</span></div></div>`;
      else if (fx.moeda !== md) h += `<div class="mk-cmp"><div class="mk-cmp-t"><b>📌 Comparador</b><span>O fixado está em ${fx.moeda === 'orb' ? 'gemas' : 'ouro'} e este em ${md === 'orb' ? 'gemas' : 'ouro'}: troque a moeda para comparar o preço. Força comparada abaixo.</span></div></div>`;
      if (!mesmo) {
        const usa = new Set(r.stats.filter((st) => st.usa).map((st) => st.rot));
        const linhas = B.stats.map((st, i) => { const a = A.stats[i] ? A.stats[i].v : 0, d = a ? Math.round((st.v / a - 1) * 100) : 0; return { rot: st.rot, a, b: st.v, d, u: usa.has(st.rot) }; });
        const us = linhas.filter((x) => x.u && x.a), forca = us.length ? Math.round(us.reduce((t, x) => t + x.d, 0) / us.length) : 0;
        const mesmaMoeda = fx.moeda === md && A.preco > 0 && B.preco > 0;
        const razao = mesmaMoeda ? B.preco / A.preco : null;
        let veredito = '';
        if (mesmaMoeda) {
          const maisCaro = B.preco >= A.preco ? { n: 'Este', p: B.preco, f: forca } : { n: 'O fixado', p: A.preco, f: -forca };
          const baratoN = B.preco >= A.preco ? 'o fixado' : 'este', dif = Math.abs(B.preco - A.preco);
          if (maisCaro.f <= 2) veredito = `${maisCaro.n} custa ${nBr(Math.max(razao, 1 / razao), 1)}× mais e NÃO é mais forte nos stats que importam: ${baratoN} é a escolha.`;
          else veredito = `${maisCaro.n} é ${maisCaro.f}% mais forte nos stats que importam e custa ${nBr(Math.max(razao, 1 / razao), 1)}× mais (+${din(dif, md)}): cada 1% de força a mais custa ~${din(dif / maisCaro.f, md)}.${Math.max(razao, 1 / razao) >= 2 && maisCaro.f < 25 ? ' Pouca força para o preço extra.' : ''}`;
        }
        const col = (t, x, preco) => `<div class="cc"><small>${t}</small><b class="pr">${preco ? din(preco, t === 'Este' ? md : fx.moeda) : '—'}</b><div class="nm">${esc(x.nome)} · Nv ${nBr(x.nivel)}</div><div class="mk-chips">${selosHtml(x.selos, true)}</div><div class="rcs">${x.z ? 'Z-Move ' : ''}${x.aoe ? 'AoE ' : ''}${x.mega ? 'Mega ' : ''}${x.evol ? '−' + x.evol + ' evo' : ''}</div></div>`;
        h += `<div class="mk-cmp"><div class="mk-cmp-t"><b>📌 Comparador</b><span>só pelos stats que importam, antes do preço</span></div>
          <div class="mk-comp">${col('Fixado', A, A.preco)}${col('Este', B, B.preco)}</div>
          <div class="mk-cmp-st">${linhas.map((x) => `<div class="${x.u ? 'u' : 'n'}"><span>${x.rot}</span><b>${nBr(x.a)}</b><b>${nBr(x.b)}</b><i class="${x.d > 3 ? 'v' : x.d < -3 ? 'r' : ''}">${x.d > 0 ? '+' : ''}${x.d}%</i></div>`).join('')}</div>
          <div class="mk-cmp-f ${forca > 3 ? 'v' : forca < -3 ? 'r' : ''}">Força nos stats que importam: este está ${forca === 0 ? 'igual ao' : Math.abs(forca) + '% ' + (forca > 0 ? 'acima do' : 'abaixo do')} fixado.</div>
          ${veredito ? `<div class="mk-msg a">${veredito}</div>` : ''}</div>`;
      }
    }
    // A PROVA: as vendas reais mais parecidas, lado a lado com este
    if (r.parecidas && r.parecidas.length) {
      const stL = (s) => !s ? '' : `<small class="sts">${['hp', 'atk', 'def', 'spAtk', 'spDef', 'speed'].map((k) => `<span style="${(r.provaUsa || []).includes(k) ? 'color:#f5c542;font-weight:700' : 'opacity:.4'}">${ROTC[k]} ${nBr(s[k])}</span>`).join(' · ')}</small>`;
      const nM = (x) => x === 'orb' ? 'gemas' : 'coins';
      const kit = (x) => `<small class="kit">${x.shiny ? '<b style="color:#ffd84a">✦ Shiny</b> · ' : ''}${[['z', 'Z-Move'], ['aoe', 'AoE'], ['mega', 'Mega']].map(([k, n]) => `<span style="${x[k] ? 'color:#5fd38a;font-weight:700' : 'opacity:.45'}">${x[k] ? '✔' : '✘'} ${n}</span>`).join(' · ')}${x.evol ? ` · −${x.evol} evo` : ''}${x !== p ? (() => { const d = [['z', 'Z-Move'], ['aoe', 'AoE'], ['mega', 'Mega']].filter(([k]) => !!x[k] !== !!p[k]).map(([k, n]) => (p[k] ? 'sem ' : 'com ') + n); return d.length ? ` <i style="color:#f0a040">(diferente do seu: ${d.join(', ')})</i>` : ' <i style="opacity:.6">(mesmo kit do seu)</i>'; })() : ''}</small>`;
      h += `<h4>A prova <small>vendas reais mais parecidas (de ${r.nComparaveis || r.parecidas.length} em ${nM(md)}) · stats reais no nível de cada um, dourado = o que ${esc(r.papel.forma)} usa</small></h4><div class="mk-prova">
        <div class="pv este"><b>${p.shiny ? '<span style="color:#ffd84a">✦</span> ' : ''}Este</b><span>Nv ${nBr(p.nivel)} · P${p.P} · N ${nBr(p.nota, 2)} · IV ${p.iv}/192</span>${kit(p)}${stL(r.pkSt)}<em>${r.compra ? 'pede ' + din(r.compra.preco, r.compra.moeda || md) : 'seu'}</em></div>`;
      for (const v of r.parecidas) h += `<div class="pv${v.moeda !== md ? ' outra' : ''}"><b>${v.shiny ? '<span style="color:#ffd84a">✦</span> ' : ''}${esc(v.nome)}</b><span>Nv ${nBr(v.nivel)} · P${v.P} · N ${nBr(v.nota, 2)}${v.z ? ' · Z' : ''}${v.aoe ? ' · AoE' : ''} · IV ${v.iv}/192</span>${kit(v)}${stL(v.st)}<em>vendeu por <b>${din(v.preco, v.moeda || md)}</b> · ${quando(v.em).split(' ')[0]}${v.moeda !== md ? ` <small>(em ${nM(v.moeda)}: só para você ver, não entra na conta em ${nM(md)})</small>` : ''}</em><small>genética ${v.forcaPct > 3 ? 'melhor que a deste' : v.forcaPct < -3 ? 'pior que a deste' : 'parecida com a deste'} (no mesmo nível) → ajustando nível e genética, para o seu: ~${din(v.paraEste, v.moeda || md)}</small></div>`;
      h += `</div>`;
    }
    // 8) alerta de oferta muito baixa (compra)
    if (r.alerta) h += `<div class="mk-alerta"><b>${esc(r.alerta.titulo)}</b><span>${esc(r.alerta.texto)}</span></div>`;
    for (const a of r.avisos || []) h += `<div class="mk-msg a">${esc(a)}</div>`;
    // preço
    if (r.preco && !r.uso) {
      const pr = r.preco;
      h += `<h4>Preço <small>confiança ${pr.confianca === 'media' ? 'média' : pr.confianca}</small></h4><div class="mk-preco">`;
      h += `<div><small>Justo</small><b>${din(pr.justo, md)}</b><em>parecidos saem entre ${din(pr.p25, md)} e ${din(pr.p75, md)}</em></div>`;
      if (r.venda) {
        const v = r.venda;
        h += `<div class="v"><small>Anunciar a</small><b>${din(v.anunciar, md)}</b><em>recebe ${din(v.liquido, md)} (taxa ${din(v.taxa, md)})</em></div>
          <div class="r"><small>Mínimo</small><b>${din(v.minimo, md)}</b><em>abaixo disso é prejuízo · recebe ${din(v.liquidoMin, md)}</em></div>
          <div><small>Baixar de</small><b>${din(v.passo, md)}</b><em>${v.concorrentes} anúncio(s) parecidos mais baratos</em></div>`;
      }
      if (r.compra) {
        const c = r.compra;
        h += `<div class="${c.diff <= -10 ? 'v' : c.diff <= 10 ? 'a' : 'r'}"><small>Anúncio</small><b>${din(c.preco, md)}</b><em>${c.diff <= 0 ? nBr(-c.diff, 1) + '% mais barato' : nBr(c.diff, 1) + '% mais caro'} que o justo</em></div>
          <div class="${c.lucroRevenda > 0 ? 'v' : 'r'}"><small>Revenda no justo</small><b>${din(c.lucroRevenda, md)}</b><em>${c.lucroRevenda > 0 ? 'lucro' : 'prejuízo'} depois da taxa (${din(c.taxaRevenda, md)})</em></div>`;
      }
      h += `</div>`;
    }
    // 7) liquidez
    const lq = r.liquidez;
    if (lq) h += `<div class="mk-liq ${lq.nivel === 'alta' ? 'v' : lq.nivel === 'media' ? 'a' : 'r'}"><b>Liquidez ${lq.nivel === 'media' ? 'média' : lq.nivel}</b><span>${esc(lq.texto)}</span>${r.tendencia ? `<small>${esc(r.tendencia.texto)}</small>` : ''}</div>`;
    if (r.projecao && r.projecao.length) {
      h += `<h4>Projeção da linha inteira <small>no nível ${nBr(r.projecao[0].nivel)} · dourado = stat que a forma usa</small></h4><div class="mk-proj">`;
      for (const f of r.projecao) {
        if (!f.stats) continue;
        const tag = f.atual ? '<small class="at">é este</small>' : f.antes ? '<small>forma anterior</small>' : f.mega ? '<small class="mg">Mega</small>' : f.evol ? `<small>+${f.evol} evolução(ões)</small>` : '';
        h += `<div class="${f.mega ? 'mega' : ''}${f.ref ? ' ref' : ''}${f.atual ? ' atual' : ''}"><div class="pt"><b>${esc(f.nome)}</b>${tag}${f.ref ? '<small class="rf">referência do preço</small>' : ''}</div>
          <div class="mk-chips">${selosHtml(f.selos, true)}</div>
          <div class="g6">${['hp', 'atk', 'def', 'spAtk', 'spDef', 'speed'].map((k) => `<span class="${f.usa.includes(k) ? 'u' : ''}">${ROTC[k]}<b>${nBr(f.stats[k])}</b></span>`).join('')}</div></div>`;
      }
      h += `</div><p class="mk-mini">Potência, Qualidade e IV não mudam ao evoluir; a nota muda porque cada forma tem stats base diferentes.</p>`;
    }
    if (r.megaInfo) {
      const mi = r.megaInfo;
      h += `<div class="mk-mega"><b>E se virar Mega?</b>
        <span>Custo para transformar: <b>${mi.qtd} fragmentos de Pedra Mega${mi.shiny ? ' Shiny' : ''}</b> × ${nBr(mi.gemasFrag)} gemas (preço médio de 7 dias) = <b>${nBr(mi.gemas)} gemas</b>${mi.moeda === 'gold' ? `, que em ouro dá cerca de <b>${din(mi.custo, 'gold')}</b> (câmbio dos Pokémon: ${nBr(mi.cambio)} ouro por gema)` : ''}.</span>
        ${mi.formas.map((fm) => `<span class="lin"><b>${esc(fm.nome)}</b>: ${fm.usa.map((u) => `${u.rot} ${nBr(u.antes)} → <b>${nBr(u.v)}</b>`).join(' · ')}</span>`).join('')}
        <small>O preço justo lá embaixo é do Pokémon como ele está, sem a Mega${mi.evol ? ` (já contando as ${mi.evol} evolução(ões) que faltam)` : ''}. Se você comprar e transformar, some esse custo.</small></div>`;
    }
    // 5) recursos embutidos
    h += `<h4>Recursos embutidos</h4><div class="mk-rec">`;
    for (const x of r.recursos) {
      h += `<div><span>${esc(x.nome)}?</span><b class="${x.tem ? 'v' : ''}">${x.tem ? 'Tem' : 'Não'}</b><em>${x.valor != null && x.tem ? din(x.valor, md) : x.valor != null ? '<s>' + din(Math.abs(x.valor), md) + '</s>' : ''}</em>${x.det ? `<small>${esc(x.det)}</small>` : ''}</div>`;
    }
    h += `<div class="soma"><span>Soma dos recursos</span><b>${din(r.somaRecursos, md)}</b></div>
      <p class="mk-mini">Nas vendas comparadas, o que veio embutido (Mega, Z-Move, AoE) é descontado e as evoluções que faltavam são somadas, para comparar tudo "cru". Câmbio ${nBr(r.cambio)} ouro/gema (${esc(r.cambioFonte)}).</p></div>`;
    if (r.uso) {
      const u = r.uso;
      h += `<h4>Para usar <small>nos stats que ${esc(u.forma)} usa</small></h4>
        <div class="mk-uso"><div class="${u.pctForca >= 75 ? 'v' : u.pctForca >= 40 ? 'a' : 'r'}"><small>Força agora</small><b>${u.pctForca == null ? '—' : u.pctForca + '%'}</b><em>mais forte que essa parte da linha, no nível em que está</em></div>
        ${u.genPct != null ? `<div class="${u.genPct >= 60 ? 'v' : u.genPct >= 40 ? 'a' : 'r'}"><small>Potencial (se upar)</small><b>${u.genPct}%</b><em>melhor que essa parte, se todos tivessem o mesmo nível</em></div>` : ''}</div>
        ${u.fraco.length ? `<div class="mk-msg a">Pesa contra: ${esc(u.fraco.join('; '))}</div>` : ''}`;
      if (u.justoUso) {
        const d = u.diffUso;
        h += `<h4>Preço para usar <small>${u.fonte === 'vendas' ? `contra ${u.nVendasUso} vendas reais da família (${esc(u.compVendas || '')}), convertidas para a força de ${esc(u.forma)}` : `contra ${u.nParecidos >= 3 ? u.nParecidos + ' anúncios parecidos' : u.nOp + ' anúncios da família'}`}, com o mesmo kit</small></h4>
          <div class="mk-preco"><div class="${u.semBase || d == null ? '' : d <= 15 ? 'v' : d <= 35 ? 'a' : 'r'}"><small>Anúncio</small><b>${r.compra ? din(r.compra.preco, md) : '—'}</b><em>${u.semBase ? 'quase nenhum parecido à venda para comparar' : d == null ? '' : d <= -10 ? Math.abs(d) + '% abaixo dos parecidos' : d <= 15 ? 'no preço dos parecidos' : d + '% acima dos parecidos'}</em></div>
          <div><small>${u.semBase ? 'Estimativa (pelos mais fracos)' : u.fonte === 'vendas' ? 'Parecidos venderam por' : 'Parecidos pedem'}</small><b>${din(u.justoUso, md)}</b><em>${u.fonte === 'vendas' ? 'vendas reais da família, mesmo kit e mesma força' : 'já somando o kit que falta neles'}</em></div></div>`;
      }
      if (u.opcoes && u.opcoes.length) {
        h += `<h4>Opções para usar no seu saldo <small>força parecida ou maior, do mais barato por força; Z-Move/AoE à parte</small></h4><div class="mk-ops">`;
        for (const o of u.opcoes) h += `<div><div class="l1"><b>${esc(o.vendedor || '')}</b><span>${din(o.preco, md)}</span>${o.nec > 0 ? `<em>+ ${esc(o.faltaNec.join(' e '))} ~${din(o.nec, md)} = <b>${din(o.custoBase, md)}</b></em>` : ''}${o.maisBarato != null ? ` <i class="${o.maisBarato > 0 ? 'v' : 'r'}">${o.maisBarato > 0 ? o.maisBarato + '% mais barato' : Math.abs(o.maisBarato) + '% mais caro'}</i>` : ''}</div>
          <div class="l2">Nv ${nBr(o.nivel)} ${selosHtml(o.selos, true)} <i class="${o.forcaRealPct >= 0 ? 'v' : 'r'}">força ${pct(o.forcaRealPct)}</i> <small>${o.kitDeles.length ? 'tem ' + esc(o.kitDeles.join(', ')) : 'sem recursos'}${o.opc > 0 ? ` · sem ${esc(o.faltaOpc.join(', '))} (pôr: +${din(o.opc, md)} = ${din(o.custoComKit, md)})` : ''}</small>${o.pos ? ` <small>· nº ${o.pos} em "+${esc(u.buscar)}"</small>` : ''}</div></div>`;
        h += `</div>`;
      }
      if (u.revenda && u.revenda.justo) h += `<p class="mk-mini">Para revender (outra conta): vendas parecidas saíram a ~${din(u.revenda.justo, md)}. Na revenda o mercado quase não paga o kit cheio; por isso essa conta não entra aqui.</p>`;
    }
    // anúncio comparado aos vendidos
    if (r.modo === 'compra' && r.melhorAnuncio && r.atual) {
      const a = r.atual, b = r.melhorAnuncio, cb = b.cartao;
      const col = (t, x, preco, valor, cls, difs) => `<div class="cc ${cls}"><small>${t}</small><b class="pr">${preco ? din(preco, md) : '—'}</b><em>${r.uso ? (cls === 'melhor' ? 'com o mesmo kit ~' : 'pedido ') : 'vale ~'}${din(valor, md)}</em>
        <div class="nm">${esc(x.nome)} · Nv ${nBr(x.nivel)}</div><div class="mk-chips">${selosHtml(x.selos, true)}</div>
        ${x.stats.map((st, i) => `<div class="sr"><span>${st.rot}</span><b>${nBr(st.v)}</b>${difs && difs[i] && difs[i].dif ? `<i class="${difs[i].dif > 0 ? 'v' : 'r'}">${difs[i].dif > 0 ? '+' : ''}${difs[i].dif}%</i>` : ''}</div>`).join('')}
        <div class="rcs">${x.z ? 'Z-Move ' : ''}${x.aoe ? 'AoE ' : ''}${x.mega ? 'Mega ' : ''}${x.evol ? '−' + x.evol + ' evo' : ''}</div></div>`;
      h += `<h4>Comparação <small>${r.uso ? 'stats reais no nível de cada um' : 'potencial: os dois comparados no mesmo nível'}</small></h4>
        <div class="mk-comp">${col('Este anúncio' + (a.vendedor ? ' · ' + esc(a.vendedor) : ''), a, a.preco, a.valor, 'este', null)}${col((r.uso ? 'Opção no saldo · ' : 'Anúncio melhor · ') + esc(b.vendedor || ''), cb, b.preco, b.valor, 'melhor', b.porQue)}</div>
        ${b.motivo ? `<div class="mk-msg a">${esc(b.motivo)}</div>` : ''}<div class="mk-achar"><b>Como achar:</b> ${esc(b.comoAchar || '')}</div>`;
    }
    // 6) histórico
    const hi = r.historico;
    h += `<h4>Histórico de vendas <small>${hi.n} comparáveis · ${hi.total} vendas da linha ${esc(r.raizNome)} em 30 dias</small></h4>`;
    if (hi.falhaTabela) h += `<div class="mk-msg a">Não consegui ler a Tabela de preços agora. Usei só o histórico guardado.</div>`;
    if (hi.ultima) h += `<div class="mk-ult">Última venda: <b>${din(hi.ultima.preco, md)}</b> · ${esc(hi.ultima.nome)} Nv ${nBr(hi.ultima.nivel)} · ${quando(hi.ultima.em)}</div>`;
    if (hi.lista && hi.lista.length) {
      h += `<div class="mk-tab"><div class="th"><span>Vendido</span><span>Nv · P · Nota</span><span>Força</span><span>Ajustado</span></div>`;
      hi.lista.forEach((l, i) => {
        if (i === 6) h += `</div><details class="mk-mais"><summary>ver mais ${hi.lista.length - 6}</summary><div class="mk-tab">`;
        h += `<div title="${esc(l.nome)} · pago ${din(l.preco, md)} · cru ${din(l.cru, md)} · peso ${nBr(l.peso, 2)}"><span>${din(l.preco, md)}<small>${esc(l.nome)}${l.z ? ' · Z' : ''}${l.aoe ? ' · AoE' : ''}${l.mega ? ' · Mega' : ''}${l.evol ? ' · −' + l.evol + ' evo' : ''}</small></span>
          <span>${nBr(l.nivel)} · ${l.selos ? `<i class="mk-sl t${l.selos.tP}">P${l.P}</i> <i class="mk-sl t${l.selos.tN}">N ${nBr(l.selos.nota, 1)}</i>` : 'P' + l.P}</span><span class="${l.forcaPct > 3 ? 'v' : l.forcaPct < -3 ? 'r' : ''}">${pct(l.forcaPct)}</span><span><b>${din(l.eq, md)}</b></span></div>`;
      });
      h += hi.lista.length > 6 ? `</div></details>` : `</div>`;
    }
    if (r.anunciosTop && r.anunciosTop.length && r.modo === 'compra' && !r.uso) {
      h += `<h4>Anúncios da linha <small>valor estimado ÷ preço</small></h4><div class="mk-tab">`;
      for (const a of r.anunciosTop) h += `<div><span>${din(a.preco, md)}<small>${esc(a.nome)} · ${esc(a.vendedor || '')}</small></span><span>${nBr(a.nivel)} · ${a.cartao ? `<i class="mk-sl t${a.cartao.selos.tP}">P${a.P}</i> <i class="mk-sl t${a.cartao.selos.tN}">N ${nBr(a.cartao.selos.nota, 1)}</i>` : 'P' + a.P}${a.pos ? ` · nº ${a.pos}` : ''}</span><span class="${a.forcaPct > 3 ? 'v' : a.forcaPct < -3 ? 'r' : ''}">${pct(a.forcaPct)}</span><span class="${a.razao >= 1.1 ? 'v' : a.razao < 0.9 ? 'r' : ''}"><b>${nBr(a.razao, 2)}×</b></span></div>`;
      h += `</div>`;
    }
    h += `<details class="mk-det"${window.__mkDet ? ' open' : ''}><summary>Detalhes da conta (por que esse preço e custos)</summary>`;
    if (r.porque && r.porque.length && !r.uso) h += `<details class="mk-pq"><summary>Por que esse preço</summary><ul>${r.porque.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></details>`;
    // custos editáveis
    const cu = m.custos || {};
    h += `<details class="mk-custos"><summary>Custos dos recursos e câmbio</summary>
      <div class="mk-form">${[['mega', 'Mega (gemas; 0 = fragmentos × mercado)'], ['zmove', 'Z-Move (gemas; 0 = fragmentos × mercado)'], ['aoe', 'TM AoE (gemas; 0 = fragmentos × mercado)'], ['evolucao', 'Cada evolução (gemas)'], ['cambio', 'Câmbio ouro por gema (0 = automático)'], ['ouroA', 'Faixas em OURO: econômico abaixo de'], ['ouroB', 'Faixas em OURO: topo a partir de'], ['gemaA', 'Faixas em GEMAS: econômico abaixo de'], ['gemaB', 'Faixas em GEMAS: topo a partir de']].map(([k, rot]) => `<label>${rot}<input data-custo="${k}" type="number" min="0" value="${Number(cu[k]) || 0}"></label>`).join('')}
      <button class="btn sec" data-salvar-custos="1">Salvar e recalcular</button></div></details>`;
    h += `</details>`;
    h += `<button class="btn sec mk-tudo" data-c="mercadoAnalisar" data-a='${A({ profundo: true })}'>Analisar tudo (lê mais páginas)</button>
      <p class="mk-mini">Analisado ${m.em ? quando(m.em) : '—'}. A Tabela de preços guarda 30 dias; o Mago Mercado junta o que já leu neste navegador.</p>`;
    pôr(box, h);
  };

  ROOT.addEventListener('mousedown', (e) => {
    const q = e.target.closest('[data-ajuda]');
    if (!q || e.button !== 0) return;
    window.__mkAjuda = !window.__mkAjuda;
    const pn = ROOT.querySelector('#mercado .mk-ajuda'); if (pn) pn.style.display = window.__mkAjuda ? 'block' : 'none';
  });
  ROOT.addEventListener('mousedown', (e) => {
    const f = e.target.closest('[data-fixar]');
    if (!f || e.button !== 0) return;
    if (window.__mkFixo) window.__mkFixo = null;
    else { const st = window.__mkUltS, rr = st && st.mercado && st.mercado.res; if (rr && rr.atual) window.__mkFixo = { atual: JSON.parse(JSON.stringify(rr.atual)), moeda: rr.moeda }; }
    if (window.__mkUltS) window.desenharMercado(window.__mkUltS);
  });
  ROOT.addEventListener('mousedown', (e) => {
    const b = e.target.closest('[data-salvar-custos]');
    if (!b || e.button !== 0) return;
    const o = {};
    for (const i of ROOT.querySelectorAll('#mercado [data-custo]')) o[i.dataset.custo] = Number(i.value) || 0;
    deck.cmd('mercadoCustos', o);
  });
  // lembra se "Detalhes da conta" está aberto (a aba é redesenhada a cada análise)
  ROOT.addEventListener('toggle', (e) => { if (e.target && e.target.classList && e.target.classList.contains('mk-det')) window.__mkDet = e.target.open; }, true);
})();

})();
