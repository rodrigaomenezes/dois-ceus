// Partida em rede pelo navegador. Dois navegadores conversam direto (WebRTC), sem servidor do jogo no meio.
// O convite e a resposta levam só o necessário para um achar o outro; quem está no Radmin põe o IP 26.x e a conversa passa por ele.
(function () {
  'use strict';
  const STUN = [{ urls: 'stun:stun.l.google.com:19302' }];
  const b64 = a => btoa(String.fromCharCode.apply(null, a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const deb64 = t => Uint8Array.from(atob(t.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  const ip4 = t => { const p = t.split('.').map(Number); return p.length === 4 && p.every(n => Number.isInteger(n) && n >= 0 && n < 256) ? p : null; };

  // --- código curto: tipo, número do convite, senha da conversa, certificado e endereços
  function empacota(tipo, num, sdp, extra) {
    const um = r => (sdp.match(r) || [])[1] || '';
    const out = [tipo.charCodeAt(0), num], txt = t => { out.push(t.length); for (const c of t) out.push(c.charCodeAt(0)); };
    txt(um(/a=ice-ufrag:(\S+)/)); txt(um(/a=ice-pwd:(\S+)/));
    for (const h of um(/a=fingerprint:sha-256 (\S+)/i).split(':')) out.push(parseInt(h, 16));
    const vistos = {}, lista = []; let porta = 0;
    for (const m of sdp.matchAll(/a=candidate:\S+ 1 udp \d+ (\S+) (\d+) typ (\S+)/gi)) {
      const [, end, po, t] = m; const p = +po, k = end + p; if (vistos[k]) continue; vistos[k] = 1;
      if (t === 'host' && !porta) porta = p;
      const v4 = ip4(end), md = end.match(/^([0-9a-f-]{36})\.local$/i);
      if (v4) lista.push([t === 'host' ? 0 : 2, v4, p]);
      else if (md) lista.push([1, md[1].replace(/-/g, '').match(/../g).map(h => parseInt(h, 16)), p]);
    }
    const ex = ip4(extra || ''); if (ex && porta && !vistos[extra + porta]) lista.unshift([0, ex, porta]);
    const l = lista.slice(0, 8); out.push(l.length); for (const [t, e, p] of l) out.push(t, ...e, p >> 8, p & 255);
    return b64(out);
  }
  function abre(cod) {
    const a = deb64(cod); let i = 0; const n = () => { if (i >= a.length) throw 0; return a[i++]; }, txt = () => { let k = n(), s = ''; while (k--) s += String.fromCharCode(n()); return s; };
    const r = { tipo: String.fromCharCode(n()), num: n() }; if ('CR'.indexOf(r.tipo) < 0) throw 0; r.ufrag = txt(); r.pwd = txt();
    r.fp = Array.from({ length: 32 }, () => ('0' + n().toString(16)).slice(-2).toUpperCase()).join(':'); r.cand = [];
    for (let k = n(); k > 0; k--) {
      const t = n(); let e = Array.from({ length: t === 1 ? 16 : 4 }, n);
      e = t === 1 ? e.map(x => ('0' + x.toString(16)).slice(-2)).join('').replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/, '$1-$2-$3-$4-$5') + '.local' : e.join('.');
      r.cand.push([t, e, n() * 256 + n()]);
    }
    if (!/^[\x21-\x7e]{3,}$/.test(r.ufrag) || !/^[\x21-\x7e]{20,}$/.test(r.pwd)) throw 0;
    return r;
  }
  const linha = ([t, e, p], k, vez) => `candidate:${vez * 10 + k + 1} 1 udp ${(t === 2 ? 1686052607 : 2122260223) - k * 256 - vez % 200} ${e} ${p} typ ${t === 2 ? 'srflx raddr 0.0.0.0 rport 0' : 'host'} generation 0`;
  const sdpDe = (r, papel) => ['v=0', 'o=- 4611731400430051336 2 IN IP4 127.0.0.1', 's=-', 't=0 0', 'a=group:BUNDLE 0', 'm=application 9 UDP/DTLS/SCTP webrtc-datachannel', 'c=IN IP4 0.0.0.0',
    'a=ice-ufrag:' + r.ufrag, 'a=ice-pwd:' + r.pwd, 'a=ice-options:trickle', 'a=fingerprint:sha-256 ' + r.fp, 'a=setup:' + papel, 'a=mid:0', 'a=sctp-port:5000', 'a=max-message-size:262144', ''].join('\r\n');

  // --- ligação
  const R = window.doisCeusRede = { ligs: {}, fila: [], usados: {}, eu: 1, nome: '' };
  function liga(id, num) {
    const pc = new RTCPeerConnection({ iceServers: R.stun === false ? [] : STUN }); const L = { pc, id, num, ok: false, canais: [], espera: [], fim: false, remoto: null };
    ['certo', 'rapido'].forEach((nome, k) => {
      const c = pc.createDataChannel(nome, k ? { negotiated: true, id: 1, ordered: false, maxRetransmits: 0 } : { negotiated: true, id: 0 }); c.binaryType = 'arraybuffer'; L.canais.push(c);
      c.onmessage = e => { const t = 'm|' + id + '|' + k + '|' + b64(new Uint8Array(e.data)); if (!L.ok) L.espera.push(t); else if (R.fila.length < 4000) R.fila.push(t); };
      c.onopen = () => { if (!L.ok && L.canais.every(x => x.readyState === 'open')) { L.ok = true; R.fila.push('e|' + id, ...L.espera); L.espera = []; if (R.aoLigar) R.aoLigar(L); } };
      c.onclose = () => cai(L);
    });
    pc.onconnectionstatechange = () => { if (pc.connectionState === 'closed' || (L.ok && pc.connectionState === 'failed')) cai(L); };
    return L;
  }
  function cai(L) { if (L.fim) return; L.fim = true; clearInterval(L.insiste); if (L.ok) R.fila.push('s|' + L.id); if (R.ligs[L.id] === L) delete R.ligs[L.id]; setTimeout(() => { try { L.pc.close(); } catch (e) { } }, 50); if (R.aoCair) R.aoCair(L); }
  const junta = pc => new Promise(ok => { // espera os endereços; sem internet o STUN não responde, então há um limite
    let t; const fim = () => { clearTimeout(t); ok(); }; if (pc.iceGatheringState === 'complete') return ok();
    pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') fim(); }); t = setTimeout(fim, 2500);
  });
  // os dois lados insistem até se achar: a resposta pode levar minutos para voltar pelo WhatsApp
  // (o Chrome ignora um endereço repetido depois que ele falha; por isso cada tentativa sai com outra identificação)
  function insiste(L, r) { let vez = 0; const vai = () => { if (L.ok || L.fim) return clearInterval(L.insiste); vez++; r.cand.forEach((c, k) => L.pc.addIceCandidate({ candidate: linha(c, k, vez), sdpMid: '0', sdpMLineIndex: 0 }).catch(() => { })); }; vai(); L.insiste = setInterval(vai, 3000); }
  R.convida = async () => { let num; do num = 1 + Math.floor(Math.random() * 250); while (R.usados[num]); R.usados[num] = 1; const L = liga(num + 1, num); R.ligs[L.id] = L; await L.pc.setLocalDescription(await L.pc.createOffer()); await junta(L.pc); L.codigo = ip => empacota('C', L.num, L.pc.localDescription.sdp, ip); return L; };
  R.aceita = async (L, texto) => { const r = R.le(texto, 'R'); if (r.num !== L.num) throw 'Essa resposta é de outro convite. Peça a do último que você mandou.'; if (L.remoto) throw 'Essa resposta já foi usada.'; L.remoto = r; await L.pc.setRemoteDescription({ type: 'answer', sdp: sdpDe(r, 'active') }); insiste(L, r); };
  R.entra = async texto => { const r = R.le(texto, 'C'); const L = liga(1, r.num); R.eu = r.num + 1; R.ligs[1] = L; await L.pc.setRemoteDescription({ type: 'offer', sdp: sdpDe(r, 'actpass') }); await L.pc.setLocalDescription(await L.pc.createAnswer()); insiste(L, r); await junta(L.pc); L.codigo = ip => empacota('R', L.num, L.pc.localDescription.sdp, ip); return L; };
  R.le = (texto, tipo) => {
    for (const p of String(texto).split(/[^A-Za-z0-9_-]+/)) if (p.length > 80) { let r; try { r = abre(p); } catch (e) { continue; } if (r.tipo === tipo) return r; throw tipo === 'R' ? 'Isso é um convite. Aqui vai a resposta que o seu amigo mandou.' : 'Isso é uma resposta. Aqui vai o convite de quem criou a sala.'; }
    throw 'Não achei o código nesse texto. Copie a mensagem inteira.';
  };
  // --- o que o jogo chama
  R.manda = (id, k, t) => { const L = R.ligs[id]; if (!L || !L.ok) return; const c = L.canais[k]; if (c.readyState !== 'open' || (k && c.bufferedAmount > 16384)) return; try { c.send(deb64(t)); } catch (e) { } };
  R.puxa = () => { if (!R.fila.length) return ''; const t = R.fila.join('\n'); R.fila = []; return t; };
  R.solta = id => { const L = R.ligs[id]; if (!L) return; if (L.ok) setTimeout(() => cai(L), 200); else cai(L); }; // dá tempo de o último aviso sair
  R.zera = () => { fecha(); for (const k in R.ligs) R.solta(k); R.fila = []; };
  R.pendente = () => { const m = location.hash.match(/sala=([A-Za-z0-9_-]{80,})/); if (!m) return ''; history.replaceState(null, '', location.pathname + location.search); return m[1]; };

  // --- painel: é da página, não do jogo, para copiar, colar e digitar funcionarem no computador e no celular
  const guarda = () => { try { localStorage.setItem('doisceus_rede', JSON.stringify({ ip: R.ip, nome: R.nome })); } catch (e) { } };
  try { const g = JSON.parse(localStorage.getItem('doisceus_rede') || '{}'); R.ip = g.ip || ''; R.nome = g.nome || ''; } catch (e) { R.ip = ''; }
  const CSS = `#rede{position:fixed;inset:0;z-index:50;display:flex;align-items:safe center;justify-content:center;overflow:auto;background:#0a0616d9;font:17px/1.4 system-ui,Segoe UI,Roboto,sans-serif;color:#fff;touch-action:auto;padding:12px;box-sizing:border-box}
#rede [hidden]{display:none!important}#rede .cx{background:#1c1030;border:4px solid #ffe600;box-shadow:8px 8px 0 #000;width:min(620px,100%);box-sizing:border-box;padding:14px 20px}
#rede h2{margin:0 0 6px;font:italic 900 30px/1.1 Impact,system-ui,sans-serif;color:#ffe600;text-transform:uppercase}#rede p{margin:6px 0}#rede label{display:block;margin-top:9px;font-weight:700}
#rede small{color:#cfc3e6;font-weight:400;display:block;font-size:14px}#rede input,#rede textarea{width:100%;box-sizing:border-box;font:16px/1.3 ui-monospace,Consolas,monospace;color:#fff;background:#0d0719;border:2px solid #6a4bb5;padding:9px;margin-top:4px;border-radius:0;user-select:text;-webkit-user-select:text}
#rede textarea{height:58px;resize:none;word-break:break-all}#rede input:focus,#rede textarea:focus{outline:2px solid #ffe600;border-color:#ffe600}#rede .ln{display:flex;gap:10px;margin-top:8px;flex-wrap:wrap}#rede .dois{display:grid;grid-template-columns:1fr 1fr;gap:14px}
#rede button{font:700 17px system-ui,sans-serif;padding:10px 18px;border:3px solid #000;background:#5a2bb8;color:#fff;cursor:pointer;min-height:42px}#rede button.sim{background:#ffe600;color:#000}#rede button:focus-visible{outline:3px solid #fff}
#rede .av{min-height:1.4em;margin-top:8px;color:#7dffb0;font-weight:700}#rede .av.ruim{color:#ff9d7a}#rede:focus{outline:none}@media(max-height:460px){#rede{padding:4px;font-size:15px}#rede .cx{padding:6px 14px;box-shadow:none}#rede h2{font-size:21px;margin:0}#rede label{margin-top:4px}#rede input,#rede textarea{padding:5px 8px;font-size:16px}#rede textarea{height:50px}#rede button{min-height:40px;padding:6px 14px}#rede p{margin:3px 0}#rede .ln{margin-top:4px}#rede .av{margin-top:3px}}@media(max-width:520px){#rede .dois{grid-template-columns:1fr;gap:0}#rede [hidden]{display:none!important}#rede .cx{padding:12px 14px}}`;
  let caixa = null, L = null, relogio = 0;
  function fecha() { clearTimeout(relogio); if (caixa) caixa.remove(); caixa = null; const c = document.getElementById('canvas'); if (c) c.focus(); }
  const avisa = (t, ruim) => { if (!caixa) return; const a = caixa.querySelector('.av'); a.textContent = t; a.className = 'av' + (ruim ? ' ruim' : ''); };
  const copia = async (campo, dito) => { let ok = false; try { await navigator.clipboard.writeText(campo.value); ok = true; } catch (e) { campo.focus(); campo.select(); try { ok = document.execCommand('copy'); } catch (e2) { } } avisa(ok ? dito + (R.ip ? '' : ' Se estiverem no Radmin, preencha o IP antes e copie de novo.') : 'Selecione o texto e copie com Ctrl+C.', !ok); };
  function monta(html) {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => { });
    fecha(); if (!document.getElementById('rede-css')) { const st = document.createElement('style'); st.id = 'rede-css'; st.textContent = CSS; document.head.appendChild(st); }
    caixa = document.createElement('div'); caixa.id = 'rede'; caixa.setAttribute('role', 'dialog'); caixa.setAttribute('aria-modal', 'true'); caixa.innerHTML = '<div class="cx">' + html + '<div class="av" role="status"></div></div>'; document.body.appendChild(caixa);
    caixa.tabIndex = -1; caixa.focus();
    const $ = q => caixa.querySelector(q), nome = $('.nome'), ip = $('.ip'); nome.value = R.nome; ip.value = R.ip;
    nome.oninput = () => { R.nome = nome.value.trim(); guarda(); }; ip.oninput = () => { R.ip = ip.value.trim(); guarda(); if (R.ip && !ip4(R.ip)) avisa('Esse IP não parece certo. Exemplo: 26.10.20.30', true); else { avisa(''); mostra(); } };
    return $;
  }
  let mostra = () => { };
  for (const ev of ['keydown', 'keyup', 'keypress']) window.addEventListener(ev, e => { if (!caixa) return; e.stopImmediatePropagation(); if (ev === 'keydown' && e.key === 'Escape') { e.preventDefault(); caixa.querySelector('.sai').click(); } }, true); // com o painel aberto as teclas são dele, não do jogo
  const DADOS = `<div class="dois"><label>Seu nome<input class="nome" maxlength="14" autocomplete="off" placeholder="Jogador"></label><label>Seu IP do Radmin<input class="ip" inputmode="decimal" autocomplete="off" placeholder="26.10.20.30"></label></div><small>O IP aparece no alto da janela do Radmin VPN e começa com 26. Cada um põe o seu.</small>`;
  R.painelConvite = async nome => {
    if (!R.nome && nome !== 'Jogador') R.nome = nome; const $ = monta(`<h2>Convidar amigo</h2>${DADOS}<label>1. Mande este convite<textarea class="cod" readonly>Preparando o convite...</textarea></label><div class="ln"><button class="sim cp">Copiar convite</button><button class="sh" hidden>Compartilhar</button></div><label>2. Cole aqui a resposta dele<textarea class="re" placeholder="Seu amigo abre o convite, copia a resposta e manda para você"></textarea></label><div class="ln"><button class="sai">Fechar</button></div>`);
    const eu = caixa; $('.sai').onclick = fecha; let lig; try { lig = L && !L.ok && !L.fim && !L.remoto && L.id > 1 ? L : (L = await R.convida()); } catch (e) { avisa('Este navegador não consegue abrir conexão direta. Use o Chrome ou o Edge.', true); return; } if (caixa !== eu) return;
    mostra = () => { $('.cod').value = location.href.split('#')[0] + '#sala=' + lig.codigo(ip4(R.ip) ? R.ip : ''); }; mostra();
    $('.cp').onclick = () => copia($('.cod'), 'Convite copiado. Mande para o seu amigo.'); if (navigator.share) { $('.sh').hidden = false; $('.sh').onclick = () => navigator.share({ title: 'Eclipse of Fury', text: 'Bora lutar? Abra, copie a resposta e me mande:', url: $('.cod').value }).catch(() => { }); }
    $('.re').oninput = async () => {
      if (!$('.re').value.trim()) return avisa('');
      try { await R.aceita(lig, $('.re').value); avisa('Conectando...'); $('.re').disabled = true; relogio = setTimeout(() => avisa('Ainda tentando. Confira se os dois estão no Radmin, se os IPs estão certos e se a página dele continua aberta. Se não entrar, feche e mande outro convite.', true), 15000); } catch (e) { avisa(typeof e === 'string' ? e : 'Não deu para ler essa resposta.', true); }
    };
  };
  R.painelEntrar = async (nome, cod) => {
    if (!R.nome && nome !== 'Jogador') R.nome = nome; const $ = monta(`<h2>Entrar na sala</h2>${DADOS}<label class="p1">Cole aqui o convite<textarea class="re" placeholder="O link que o seu amigo mandou"></textarea></label><div class="p2" hidden><label>Mande esta resposta para ele<textarea class="cod" readonly></textarea></label><p>Deixe esta página aberta. A sala abre sozinha quando ele colar a resposta.</p></div><div class="ln"><button class="sim cp" hidden>Copiar resposta</button><button class="sh" hidden>Compartilhar</button><button class="sai">Cancelar</button></div>`);
    $('.sai').onclick = () => { fecha(); for (const k in R.ligs) R.solta(k); R.fila = ['x|1']; }; const eu = caixa; mostra = () => { };
    const abreConvite = async t => {
      if (!t.trim()) return avisa(''); let lig;
      try { lig = await R.entra(t); } catch (e) { return avisa(typeof e === 'string' ? e : 'Este navegador não consegue abrir conexão direta. Use o Chrome ou o Edge.', true); } if (caixa !== eu) return;
      $('.p1').hidden = true; $('.p2').hidden = $('.cp').hidden = false; if (navigator.share) $('.sh').hidden = false; avisa(''); mostra = () => { $('.cod').value = lig.codigo(ip4(R.ip) ? R.ip : ''); }; mostra();
    };
    $('.re').oninput = () => abreConvite($('.re').value); $('.cp').onclick = () => copia($('.cod'), 'Resposta copiada. Mande para o seu amigo e espere aqui.');
    $('.sh').onclick = () => navigator.share({ title: 'Eclipse of Fury', text: $('.cod').value }).catch(() => { });
    if (cod) abreConvite(cod); else $('.re').focus();
  };
  R.aoLigar = lig => { if (lig === L) L = null; fecha(); };
})();
