// Salas por código. Cada sala é um objeto próprio: o anfitrião é o 1, os outros recebem 2, 3...
// Quadro binário: [destino, tipo, ...dados]; na entrega o primeiro byte vira quem mandou. Destino 0 = todos os outros.
// Texto: JSON de controle ("oi", "entrou", "saiu"), "p" para manter a ligação viva e {"t":"anuncio"} do anfitrião.
import { DurableObject } from 'cloudflare:workers';
const LETRAS = /^[2-9A-HJ-NP-Z]{4}$/, CABE = 6, MAIOR = 65536, POR_SEGUNDO = 400;
const cab = { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' };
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
  async fetch(req) {
    const u = new URL(req.url), cria = u.searchParams.get('papel') === 'cria', codigo = u.pathname.split('/')[2];
    const [cliente, ws] = Object.values(new WebSocketPair()), fica = this.vivos(), ids = fica.map(w => w.deserializeAttachment().id);
    const nega = (n, m) => { ws.accept(); ws.close(n, m); return new Response(null, { status: 101, webSocket: cliente }); };
    if (cria && fica.length) return nega(4001, 'ocupado');
    if (!cria && !ids.includes(1)) return nega(4004, 'sem sala');
    if (ids.length >= CABE) return nega(4003, 'cheia');
    let id = 1; if (!cria) { id = 2; while (ids.includes(id)) id++; }
    this.ctx.acceptWebSocket(ws); ws.serializeAttachment({ id, codigo });
    ws.send(JSON.stringify({ t: 'oi', id }));
    if (!cria) this.para(1, JSON.stringify({ t: 'entrou', id }));
    return new Response(null, { status: 101, webSocket: cliente });
  }
  para(id, m) { for (const w of this.vivos()) if (w.deserializeAttachment().id === id) try { w.send(m); } catch {} }
  async webSocketMessage(ws, m) {
    const eu = ws.deserializeAttachment(); if (!eu) return;
    const agora = Math.floor(Date.now() / 1000), r = this.ritmo.get(eu.id); // freio: ninguém precisa de mais que isto para lutar
    if (r && r[0] === agora) { if (++r[1] > POR_SEGUNDO) return ws.close(4008, 'rápido demais'); } else this.ritmo.set(eu.id, [agora, 1]);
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
  async webSocketClose(ws, c) { await this.sai(ws); try { ws.close(c === 1005 || c === 1006 ? 1000 : c); } catch {} }
  async webSocketError(ws) { await this.sai(ws); }
  async sai(ws) {
    const eu = ws.deserializeAttachment(); if (!eu) return; ws.serializeAttachment(null); this.ritmo.delete(eu.id);
    if (eu.id !== 1) return this.para(1, JSON.stringify({ t: 'saiu', id: eu.id }));
    for (const w of this.vivos()) try { w.close(4000, 'anfitrião saiu'); } catch {}
    await this.env.LISTA.getByName('todas').anuncia(eu.codigo, null);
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
