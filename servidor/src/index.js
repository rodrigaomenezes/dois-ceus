// Quem cai sem se despedir (rede do celular, servidor atualizado) volta com ?papel=volta&id=N&chave=K e pega o mesmo lugar; os outros só ficam sabendo se ele não voltar.
// Salas por código. Cada sala é um objeto próprio: o anfitrião é o 1, os outros recebem 2, 3...
// Quadro binário: [destino, tipo, ...dados]; na entrega o primeiro byte vira quem mandou. Destino 0 = todos os outros.
// Texto: JSON de controle ("oi", "entrou", "saiu"), "p" para manter a ligação viva e {"t":"anuncio"} do anfitrião.
import { DurableObject } from 'cloudflare:workers';
const LETRAS = /^[2-9A-HJ-NP-Z]{4}$/, CABE = 6, MAIOR = 65536, POR_SEGUNDO = 3000, ESPERA = 14000; // ESPERA: quanto tempo o lugar de quem caiu fica guardado
const cab = { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' };
// Atalho para quem não consegue ligação direta (4G, rede fechada): o TURN da Cloudflare tem ponto no Brasil. Os objetos das salas, não: eles rodam nos Estados Unidos, e por isso a luta não deve passar por aqui.
// Só funciona com TURN_KEY_ID e TURN_KEY_API_TOKEN nas variáveis do Worker; sem elas, devolve lista vazia.
async function gelo(env) {
  if (!env.TURN_KEY_ID || !env.TURN_KEY_API_TOKEN) return [];
  try {
    const r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${env.TURN_KEY_ID}/credentials/generate-ice-servers`, { method: 'POST', signal: AbortSignal.timeout(2500), headers: { Authorization: `Bearer ${env.TURN_KEY_API_TOKEN}`, 'Content-Type': 'application/json' }, body: '{"ttl":14400}' });
    const l = r.ok ? (await r.json()).iceServers : []; return (Array.isArray(l) ? l : [l]).filter(x => x?.urls).map(x => ({ ...x, urls: [x.urls].flat().filter(u => !u.includes(':53')) }));
  } catch { return []; }
}
const texto = (v, n) => String(v ?? '').replace(/[\u0000-\u001f<>]/g, '').slice(0, n);

export default {
  async fetch(req, env) {
    const u = new URL(req.url), p = u.pathname.split('/').filter(Boolean);
    if (req.method === 'OPTIONS') return new Response(null, { headers: cab });
    if (p[0] === 'salas') return Response.json(await env.LISTA.getByName('todas').lista(), { headers: cab });
    if (p[0] === 'sala' && LETRAS.test(p[1] || '')) {
      if (req.headers.get('Upgrade') !== 'websocket') return new Response('só WebSocket', { status: 426, headers: cab });
      return env.SALA.getByName(p[1]).fetch(req);
    }
    return Response.json({ jogo: 'Eclipse of Fury', ok: true }, { headers: cab });
  },
};

export class Sala extends DurableObject {
  constructor(ctx, env) { super(ctx, env); ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('p', 'o')); this.ritmo = new Map(); }
  vivos() { return this.ctx.getWebSockets().filter(w => w.readyState === 1 && w.deserializeAttachment()); }
  async lugares() { return (await this.ctx.storage.get('lugares')) || {}; } // id -> {chave, caiu: hora em que caiu ou 0}
  async fetch(req) {
    const u = new URL(req.url), papel = u.searchParams.get('papel'), cria = papel === 'cria', codigo = u.pathname.split('/')[2], chave = texto(u.searchParams.get('chave'), 24);
    const [cliente, ws] = Object.values(new WebSocketPair()), agora = Date.now(), vivos = this.vivos(); let lug = await this.lugares(), falta = false;
    const nega = (n, m) => { ws.accept(); ws.close(n, m); return new Response(null, { status: 101, webSocket: cliente }); };
    for (const k of Object.keys(lug)) if (!vivos.some(w => w.deserializeAttachment().id === +k)) { falta = true; if (!lug[k].caiu) lug[k].caiu = agora; }
    if (lug[1]?.caiu && agora - lug[1].caiu > ESPERA) { delete lug[1]; await this.ctx.storage.deleteAll(); lug = {}; }
    if (!lug[1] && !cria) { await this.ctx.storage.deleteAll(); return nega(4004, 'sem sala'); }
    let id = 1;
    if (papel === 'volta') {
      id = +u.searchParams.get('id'); if (!lug[id] || !chave || lug[id].chave !== chave) return nega(4004, 'lugar perdido');
      for (const w of vivos) if (w.deserializeAttachment().id === id) { w.serializeAttachment(null); try { w.close(4009, 'voltou por outro caminho'); } catch {} }
    } else if (cria) { if (lug[1]) return nega(4001, 'ocupado'); } else {
      if (Object.keys(lug).length >= CABE) return nega(4003, 'cheia');
      id = 2; while (lug[id]) id++;
    }
    lug[id] = { chave, caiu: 0 }; await this.ctx.storage.put('lugares', lug); if (falta) await this.ctx.storage.setAlarm(agora + ESPERA + 500);
    const g = await gelo(this.env);
    this.ctx.acceptWebSocket(ws); ws.serializeAttachment({ id, codigo });
    ws.send(JSON.stringify({ t: papel === 'volta' ? 'voltou' : 'oi', id, gelo: g }));
    if (papel === 'volta') { const m = JSON.stringify({ t: 'devolta', id }); if (id === 1) { for (const w of this.vivos()) if (w !== ws) try { w.send(m); } catch {} } else this.para(1, m); }
    else if (!cria) this.para(1, JSON.stringify({ t: 'entrou', id }));
    return new Response(null, { status: 101, webSocket: cliente });
  }
  para(id, m) { for (const w of this.vivos()) if (w.deserializeAttachment().id === id) try { w.send(m); } catch {} }
  async webSocketMessage(ws, m) {
    const eu = ws.deserializeAttachment(); if (!eu) return;
    const agora = Math.floor(Date.now() / 1000), r = this.ritmo.get(eu.id); // freio folgado: o que passar disso é descartado, sem derrubar ninguém
    if (r && r[0] === agora) { if (++r[1] > POR_SEGUNDO) return; } else this.ritmo.set(eu.id, [agora, 1]);
    if (typeof m === 'string') {
      if (m.length > 1200 || eu.id !== 1) return;
      let j; try { j = JSON.parse(m); } catch { return; }
      if (j.t === 'anuncio') await this.env.LISTA.getByName('todas').anuncia(eu.codigo, j.s || null);
      return;
    }
    if (m.byteLength < 2 || m.byteLength > MAIOR) return;
    const b = new Uint8Array(m), dest = b[0]; b[0] = eu.id;
    if (eu.id !== 1) return this.para(1, b); // é uma estrela: todos falam com o anfitrião
    if (dest) this.para(dest, b); else for (const w of this.vivos()) if (w !== ws) try { w.send(b); } catch {}
  }
  async webSocketClose(ws, c) { await this.caiu(ws, c === 1000 || c === 1001); try { ws.close(c === 1005 || c === 1006 ? 1000 : c); } catch {} }
  async webSocketError(ws) { await this.caiu(ws, false); }
  async caiu(ws, despediu) { // código 1000: a pessoa saiu. Qualquer outro: a conexão caiu, e o lugar fica guardado
    const eu = ws.deserializeAttachment(); if (!eu) return; ws.serializeAttachment(null); this.ritmo.delete(eu.id);
    const lug = await this.lugares();
    if (despediu || !lug[eu.id]?.chave) return this.fora(eu.id, eu.codigo, lug);
    lug[eu.id].caiu = Date.now(); lug[eu.id].codigo = eu.codigo; await this.ctx.storage.put('lugares', lug); await this.ctx.storage.setAlarm(Date.now() + ESPERA + 500);
  }
  async alarm() {
    const lug = await this.lugares(), vivos = this.vivos().map(w => w.deserializeAttachment()), codigo = vivos[0]?.codigo; let falta = 0;
    for (const k of Object.keys(lug).sort()) {
      if (vivos.some(v => v.id === +k)) continue;
      if (!lug[k].caiu) lug[k].caiu = Date.now(); // o servidor reiniciou e ninguém avisou a queda
      if (Date.now() - lug[k].caiu >= ESPERA) { await this.fora(+k, lug[k].codigo || codigo, lug); if (+k === 1) return; } else falta = 1;
    }
    if (falta) await this.ctx.storage.setAlarm(Date.now() + ESPERA);
  }
  async fora(id, codigo, lug) {
    delete lug[id];
    if (id !== 1) { await this.ctx.storage.put('lugares', lug); return this.para(1, JSON.stringify({ t: 'saiu', id })); }
    for (const w of this.vivos()) { w.serializeAttachment(null); try { w.close(4000, 'anfitrião saiu'); } catch {} }
    await this.ctx.storage.deleteAll(); if (codigo) await this.env.LISTA.getByName('todas').anuncia(codigo, null);
  }
}

export class Lista extends DurableObject { // salas abertas para qualquer um; só na memória, e some quem não renova em 40 s
  constructor(ctx, env) { super(ctx, env); this.s = new Map(); }
  anuncia(codigo, s) {
    if (!s) return void this.s.delete(codigo);
    if (this.s.size > 300 && !this.s.has(codigo)) return;
    this.s.set(codigo, { em: Date.now(), d: { codigo, nome: texto(s.nome, 24), anfitriao: texto(s.anfitriao, 14), modo: texto(s.modo, 30), arena: texto(s.arena, 40), estado: s.estado === 'luta' ? 'luta' : 'aberta', tem: Math.min(+s.tem || 1, 6), cabe: Math.min(+s.cabe || 2, 6), v: texto(s.v, 40), versao: texto(s.versao, 8) } });
  }
  lista() { const t = Date.now(); for (const [k, x] of this.s) if (t - x.em > 40000) this.s.delete(k); return [...this.s.values()].slice(-60).map(x => x.d); }
}
