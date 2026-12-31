// Música de fundo no navegador: baixa só a do mapa, decodifica fora da linha do jogo e repete na amostra exata, sem emenda.
(function () {
  'use strict';
  let ctx = null, agora = null, quer = '', vol = 0, pausa = false; const guardadas = {}; // no máximo duas decodificadas: a que toca e a próxima
  const est = window.doisCeusMusica = { nome: '', erro: '' };
  function abre() {
    if (ctx) return ctx;
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    const acorda = () => { if (!pausa && !document.hidden && ctx.state !== 'running') ctx.resume(); };
    for (const e of ['pointerdown', 'touchend', 'keydown']) window.addEventListener(e, acorda, true); // o navegador só libera som depois de um toque
    document.addEventListener('visibilitychange', () => document.hidden ? ctx.suspend() : acorda());
    return ctx;
  }
  function busca(id) {
    if (guardadas[id]) return guardadas[id];
    for (const k of Object.keys(guardadas)) if (k !== quer && k !== est.nome && Object.keys(guardadas).length > 1) delete guardadas[k];
    return guardadas[id] = fetch('musicas/' + id + '.mp3').then(r => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); })
      .then(b => new Promise((ok, ruim) => abre().decodeAudioData(b, ok, ruim))).catch(e => { delete guardadas[id]; est.erro = id + ': ' + e; throw e; });
  }
  function cala(q, s) { if (!q) return; const t = ctx.currentTime; q.g.gain.cancelScheduledValues(t); q.g.gain.setValueAtTime(q.g.gain.value, t); q.g.gain.linearRampToValueAtTime(0, t + s); q.f.stop(t + s + 0.05); }
  est.prepara = id => { busca(id).catch(() => {}); };
  est.toca = (id, volta, fim) => {
    if (quer === id) return; quer = id;
    if (agora) { cala(agora, 0.7); agora = null; est.nome = ''; }
    busca(id).then(b => {
      if (quer !== id || agora) return;
      const f = ctx.createBufferSource(), g = ctx.createGain(); f.buffer = b; f.loop = true; f.loopStart = volta; f.loopEnd = fim; g.gain.value = vol; f.connect(g); g.connect(ctx.destination); f.start(); agora = { f, g }; est.nome = id;
    }).catch(() => { if (quer === id) quer = ''; });
  };
  est.volume = v => { vol = v; if (agora) agora.g.gain.setTargetAtTime(v, ctx.currentTime, 0.04); };
  // Faixa do minigame: toca uma vez, com o relógio do próprio áudio, para as notas caírem na batida
  let fx = null;
  est.faixaPrepara = id => { busca(id).then(b => { fx = { id, b, em: 0, t0: 0, f: null, g: null }; }).catch(() => {}); };
  est.faixaPronta = id => !!(fx && fx.id === id);
  est.faixaToca = v => { if (!fx || fx.f) return; abre(); if (ctx.state !== 'running') ctx.resume(); const f = ctx.createBufferSource(), g = ctx.createGain(); f.buffer = fx.b; g.gain.value = v; f.connect(g); g.connect(ctx.destination); fx.t0 = ctx.currentTime + 0.05 - fx.em; f.start(ctx.currentTime + 0.05, fx.em); fx.f = f; fx.g = g; };
  est.faixaPos = () => fx && fx.f ? ctx.currentTime - fx.t0 - (ctx.outputLatency || ctx.baseLatency || 0) : -1;
  est.faixaPausa = () => { if (fx && fx.f) { fx.em = Math.max(0, ctx.currentTime - fx.t0); try { fx.f.stop(); } catch (e) {} fx.f = null; } };
  est.faixaVolta = s => { if (fx) fx.em = s || 0; };
  est.faixaVolume = v => { if (fx && fx.g) fx.g.gain.setTargetAtTime(v, ctx.currentTime, 0.03); };
  est.cala = () => { quer = ''; if (agora) { cala(agora, 0.4); agora = null; est.nome = ''; } };
  est.estado = () => ({ nome: est.nome, erro: est.erro, ctx: ctx ? ctx.state : '', vol, guardadas: Object.keys(guardadas) });
})();
