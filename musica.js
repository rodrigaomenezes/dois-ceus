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
  est.estado = () => ({ nome: est.nome, erro: est.erro, ctx: ctx ? ctx.state : '', vol, guardadas: Object.keys(guardadas) });
})();
