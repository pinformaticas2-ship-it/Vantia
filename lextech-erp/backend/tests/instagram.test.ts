// Ejecutar con: TEST_DATABASE_URL=postgres://... npm test   (desde lextech-erp/backend)
//
// Instagram (02/11/2026): firma del webhook, mensajes repartidos por despacho
// según la cuenta conectada, ecos sin duplicar, no leídos, ventana de 24 h,
// aislamiento entre despachos y envío (API de Meta simulada).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';

const TEST_DB = process.env.TEST_DATABASE_URL;
const skip = !TEST_DB && 'TEST_DATABASE_URL no definida (base de datos de pruebas desechable)';
if (TEST_DB) {
  process.env.DATABASE_URL = TEST_DB;
  process.env.PGSSL = process.env.PGSSL || 'false';
  process.env.META_APP_ID = 'app_test';
  process.env.META_APP_SECRET = 'secreto_test';
  process.env.INSTAGRAM_CONFIG_ID = 'config_test';
  process.env.INSTAGRAM_WEBHOOK_VERIFY_TOKEN = 'verifica_test';
  process.env.INSTAGRAM_SYNC_AUTO = '0'; // la sincronización con Meta se prueba aparte, con la API simulada
}

let pool: any;
let org: string;
let otraOrg: string;
let ig: any;
let utils: any;

function call(handler: any, opts: { params?: any; body?: any; query?: any; org?: string; headers?: any; rol?: string; file?: any } = {}): Promise<{ status: number; body: any }> {
  return new Promise((resolve) => {
    let status = 200;
    const res: any = {
      status(s: number) { status = s; return res; },
      json(b: any) { resolve({ status, body: b }); return res; },
      send(b: any) { resolve({ status, body: b }); return res; },
      sendStatus(s: number) { resolve({ status: s, body: null }); return res; },
      setHeader() {}, sendFile() { resolve({ status, body: 'file' }); },
    };
    Promise.resolve(handler({
      headers: opts.headers || {}, socket: {}, query: opts.query || {}, params: opts.params || {}, body: opts.body ?? {},
      auth: { userId: 'ig_ana' }, organizacionId: opts.org || org, organizacionRol: opts.rol || 'propietario', file: opts.file,
    }, res));
  });
}

const firmar = (cuerpo: Buffer) => 'sha256=' + crypto.createHmac('sha256', 'secreto_test').update(cuerpo).digest('hex');
const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));

before(async () => {
  if (skip) return;
  ({ default: pool } = await import('../src/config/database'));
  const { runMigrations } = await import('../src/config/migrations');
  await runMigrations();
  org = (await pool.query(`INSERT INTO organizaciones (nombre) VALUES ('IG despacho') RETURNING id`)).rows[0].id;
  otraOrg = (await pool.query(`INSERT INTO organizaciones (nombre) VALUES ('IG otro') RETURNING id`)).rows[0].id;
  const act = await import('../src/controllers/activityController');
  (act.getClerk().users as any).getUser = async (id: string) => ({ id, firstName: 'Ana', lastName: 'Test', emailAddresses: [] });
  ig = await import('../src/controllers/instagramController');
  utils = await import('../src/utils/instagram');
  await utils.guardarCuentaInstagram(org, 'ig_ana', { accessToken: 'tok_org', expiresIn: 5184000, clientBusinessId: 'bm' }, { id: '1784000', username: 'despacho' });
  await utils.guardarCuentaInstagram(otraOrg, 'ig_ana', { accessToken: 'tok_otra', expiresIn: 5184000, clientBusinessId: 'bm' }, { id: '1785000', username: 'otro' });
});

after(async () => { if (pool) await pool.end(); });

test('instagram: verificación del webhook y firma', { skip }, async () => {
  assert.equal((await call(ig.verificarWebhook, { query: { 'hub.mode': 'subscribe', 'hub.verify_token': 'verifica_test', 'hub.challenge': '42' } })).body, '42');
  assert.equal((await call(ig.verificarWebhook, { query: { 'hub.mode': 'subscribe', 'hub.verify_token': 'otro', 'hub.challenge': '42' } })).status, 403);
  const cuerpo = Buffer.from(JSON.stringify({ object: 'instagram', entry: [] }));
  assert.equal((await call(ig.recibirWebhook, { body: cuerpo, headers: { 'x-hub-signature-256': 'sha256=00' } })).status, 401);
  assert.equal((await call(ig.recibirWebhook, { body: cuerpo, headers: {} })).status, 401);
  assert.equal((await call(ig.recibirWebhook, { body: cuerpo, headers: { 'x-hub-signature-256': firmar(cuerpo) } })).status, 200);
});

test('instagram: los mensajes llegan al despacho de la cuenta, sin duplicar ecos', { skip }, async () => {
  const realFetch = global.fetch;
  (global as any).fetch = async () => new Response(JSON.stringify({ name: 'Marta Coll', username: 'marta.coll', profile_pic: 'https://x/p.jpg' }), { status: 200 });
  try {
    const ahora = Date.now();
    await ig.procesarWebhook({ object: 'instagram', entry: [{ id: '1784000', messaging: [
      { sender: { id: 'cliente1' }, recipient: { id: '1784000' }, timestamp: ahora - 1000, message: { mid: 'm1', text: 'Hola, necesito ayuda con una herencia' } },
      { sender: { id: 'cliente1' }, recipient: { id: '1784000' }, timestamp: ahora - 900, message: { mid: 'm1', text: 'duplicado' } },
      { sender: { id: '1784000' }, recipient: { id: 'cliente1' }, timestamp: ahora - 500, message: { mid: 'm2', text: 'Te respondo desde el móvil', is_echo: true } },
      { sender: { id: 'cliente1' }, recipient: { id: '1784000' }, timestamp: ahora - 400, message: { mid: 'm3', attachments: [{ type: 'image', payload: { url: 'https://x/i.jpg' } }] } },
    ] }, { id: 'cuenta-desconocida', messaging: [{ sender: { id: 'z' }, recipient: { id: 'x' }, timestamp: ahora, message: { mid: 'mz', text: 'nadie' } }] }] });
  } finally { (global as any).fetch = realFetch; }

  const lista = (await call(ig.listarConversaciones)).body.data;
  assert.equal(lista.length, 1);
  assert.equal(lista[0].igsid, 'cliente1');
  assert.equal(lista[0].noLeidos, 2, 'el eco no cuenta como no leído');
  assert.equal(lista[0].nombre, 'Marta Coll');
  assert.equal(lista[0].ultimoMensaje, '[Imagen]');
  assert.equal(lista[0].ventanaAbierta, true);
  assert.equal((await call(ig.listarConversaciones, { org: otraOrg })).body.data.length, 0, 'otro despacho no la ve');
  assert.equal((await call(ig.verConversacion, { params: { igsid: 'cliente1' }, org: otraOrg })).status, 404);

  const hilo = (await call(ig.verConversacion, { params: { igsid: 'cliente1' } })).body.data;
  assert.deepEqual(hilo.mensajes.map((m: any) => m.direccion), ['entrante', 'saliente', 'entrante']);
  assert.equal((await call(ig.listarConversaciones)).body.data[0].noLeidos, 0, 'abrir la marca como leída');
});

test('instagram: responder desde Dominica', { skip }, async () => {
  const realFetch = global.fetch;
  const llamadas: any[] = [];
  (global as any).fetch = async (url: string, init: any) => {
    llamadas.push({ url, init });
    return new Response(JSON.stringify({ recipient_id: 'cliente1', message_id: 'm-salida' }), { status: 200 });
  };
  try {
    assert.equal((await call(ig.enviarMensaje, { params: { igsid: 'cliente1' }, body: { texto: '  ' } })).status, 400);
    assert.equal((await call(ig.enviarMensaje, { params: { igsid: 'cliente1' }, body: { texto: 'Hola' }, org: otraOrg })).status, 404);
    const r = await call(ig.enviarMensaje, { params: { igsid: 'cliente1' }, body: { texto: 'Buenos días, Marta. ¿Cuándo te viene bien hablar?' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.data.enviado_por, 'Ana Test');
    assert.match(llamadas[0].url, /graph\.facebook\.com\/v\d+\.0\/1784000\/messages/);
    assert.equal(llamadas[0].init.headers.Authorization, 'Bearer tok_org');
    assert.deepEqual(JSON.parse(llamadas[0].init.body), { recipient: { id: 'cliente1' }, message: { text: 'Buenos días, Marta. ¿Cuándo te viene bien hablar?' } });
    // El eco que manda Meta después no se duplica
    await ig.procesarWebhook({ object: 'instagram', entry: [{ id: '1784000', messaging: [
      { sender: { id: '1784000' }, recipient: { id: 'cliente1' }, timestamp: Date.now(), message: { mid: 'm-salida', text: 'Buenos días, Marta. ¿Cuándo te viene bien hablar?', is_echo: true } }] }] });
    const hilo = (await call(ig.verConversacion, { params: { igsid: 'cliente1' } })).body.data;
    assert.equal(hilo.mensajes.filter((m: any) => m.texto?.startsWith('Buenos días')).length, 1);
  } finally { (global as any).fetch = realFetch; }
});

test('instagram: ventana de 24 h cerrada y errores de Meta en castellano', { skip }, async () => {
  const realFetch = global.fetch;
  // Entre 24 h y 7 días: se contesta como agente humano.
  await pool.query(`UPDATE instagram_contactos SET last_inbound_at = NOW() - INTERVAL '30 hours' WHERE organizacion_id=$1`, [org]);
  const h = (await call(ig.verConversacion, { params: { igsid: 'cliente1' } })).body.data;
  assert.equal(h.ventanaAbierta, true);
  assert.equal(h.agenteHumano, true);
  const cuerpos: any[] = [];
  (global as any).fetch = async (_u: string, init: any) => { cuerpos.push(JSON.parse(init.body)); return new Response(JSON.stringify({ message_id: 'm-agente' }), { status: 200 }); };
  try {
    assert.equal((await call(ig.enviarMensaje, { params: { igsid: 'cliente1' }, body: { texto: 'Ya tengo la respuesta del juzgado' } })).status, 200);
    assert.equal(cuerpos[0].messaging_type, 'MESSAGE_TAG');
    assert.equal(cuerpos[0].tag, 'HUMAN_AGENT');
  } finally { (global as any).fetch = realFetch; }
  // Más de 7 días: bloqueado sin llamar a Meta.
  await pool.query(`UPDATE instagram_contactos SET last_inbound_at = NOW() - INTERVAL '8 days' WHERE organizacion_id=$1`, [org]);
  assert.equal((await call(ig.verConversacion, { params: { igsid: 'cliente1' } })).body.data.ventanaAbierta, false);
  const bloqueado = await call(ig.enviarMensaje, { params: { igsid: 'cliente1' }, body: { texto: 'Hola' } });
  assert.equal(bloqueado.status, 400);
  assert.match(bloqueado.body.error, /7 días/);
  await pool.query(`UPDATE instagram_contactos SET last_inbound_at = NOW() - INTERVAL '30 hours' WHERE organizacion_id=$1`, [org]);
  (global as any).fetch = async () => new Response(JSON.stringify({ error: { message: 'This message is sent outside of allowed window.', code: 10, error_subcode: 2534022 } }), { status: 400 });
  try {
    const r = await call(ig.enviarMensaje, { params: { igsid: 'cliente1' }, body: { texto: 'Hola' } });
    assert.equal(r.status, 400);
    assert.match(r.body.error, /24 horas/);
  } finally { (global as any).fetch = realFetch; }
});

test('instagram: solo gestores conectan; una cuenta no puede estar en dos despachos', { skip }, async () => {
  assert.equal((await call(ig.startInstagramConnect, { rol: 'miembro' })).status, 403);
  const r = await call(ig.startInstagramConnect, { headers: { origin: 'https://app.vantia.test' } });
  assert.equal(r.status, 200);
  const url = new URL(r.body.data.url);
  assert.equal(url.origin + url.pathname, 'https://www.facebook.com/v26.0/dialog/oauth');
  assert.equal(url.searchParams.get('config_id'), 'config_test');
  assert.equal(url.searchParams.get('response_type'), 'code');
  const state = url.searchParams.get('state')!;
  // Simula que la otra organización conecta la cuenta que ya tiene este despacho
  await pool.query(`UPDATE instagram_oauth_states SET organizacion_id=$1 WHERE state=$2`, [otraOrg, state]);
  const realFetch = global.fetch;
  (global as any).fetch = async (u: string) => {
    if (u.includes('/oauth/access_token')) return new Response(JSON.stringify({ access_token: 'suat', token_type: 'bearer' }), { status: 200 });
    if (u.includes('me?fields=id,client_business_id')) return new Response(JSON.stringify({ id: 'su1', client_business_id: 'bm1' }), { status: 200 });
    if (u.includes('assigned_instagram_accounts')) return new Response(JSON.stringify({ data: [{ id: '1784000', username: 'despacho' }] }), { status: 200 });
    return new Response(JSON.stringify({ id: '1784000', username: 'despacho' }), { status: 200 });
  };
  let destino = '';
  try {
    await new Promise<void>((resolve) => {
      ig.instagramCallback({ query: { state, code: 'abc#_' }, headers: {} }, { redirect(u: string) { destino = u; resolve(); }, status() { return this; }, send() { resolve(); } });
    });
  } finally { (global as any).fetch = realFetch; }
  assert.match(new URL(destino).searchParams.get('mensaje') || '', /ya está conectada en otro despacho/);
  const { rows } = await pool.query(`SELECT ig_user_id FROM instagram_cuentas WHERE organizacion_id=$1`, [otraOrg]);
  assert.equal(rows[0].ig_user_id, '1785000', 'la otra organización conserva su cuenta');
});

test('instagram: el archivo público solo se sirve mientras se publica', { skip }, async () => {
  const token = crypto.randomBytes(24).toString('hex');
  await pool.query(`INSERT INTO instagram_subidas (token, organizacion_id, archivo, mimetype, estado) VALUES ($1,$2,$3,'video/mp4','procesando')`, [token, org, __filename]);
  assert.equal((await call(ig.servirArchivo, { params: { token } })).body, 'file');
  await pool.query(`UPDATE instagram_subidas SET estado='publicado' WHERE token=$1`, [token]);
  assert.equal((await call(ig.servirArchivo, { params: { token } })).status, 404);
  assert.equal((await call(ig.servirArchivo, { params: { token: '../../etc/passwd' } })).status, 404);
  assert.equal((await call(ig.estadoPublicacion, { params: { token }, org: otraOrg })).status, 404);
  await espera(1);
});

test('instagram: si Meta no lista las cuentas, se sacan de los permisos del token', { skip }, async () => {
  const realFetch = global.fetch;
  (global as any).fetch = async (u: string) => {
    if (u.includes('me?fields=id,client_business_id')) return new Response(JSON.stringify({ id: 'su1', client_business_id: 'bm1' }), { status: 200 });
    if (u.includes('assigned_instagram_accounts')) return new Response(JSON.stringify({ data: [] }), { status: 200 });
    if (u.includes('debug_token')) return new Response(JSON.stringify({ data: { scopes: ['instagram_basic', 'instagram_manage_messages'], granular_scopes: [
      { scope: 'instagram_basic', target_ids: ['1786000'] }, { scope: 'instagram_manage_messages', target_ids: ['1786000'] }] } }), { status: 200 });
    return new Response(JSON.stringify({ error: { message: 'no', code: 100 } }), { status: 400 });
  };
  try {
    const r = await utils.cuentasCompartidasInstagram('suat');
    assert.deepEqual(r.cuentas, [{ id: '1786000' }]);
    assert.equal(r.clientBusinessId, 'bm1');
  } finally { (global as any).fetch = realFetch; }
});

test('instagram: conectar con un identificador pegado (pruebas)', { skip }, async () => {
  const nueva = (await pool.query(`INSERT INTO organizaciones (nombre) VALUES ('IG token') RETURNING id`)).rows[0].id;
  assert.equal((await call(ig.conectarConToken, { org: nueva, rol: 'miembro', body: { token: 'x'.repeat(30) } })).status, 403);
  assert.equal((await call(ig.conectarConToken, { org: nueva, body: { token: 'corto' } })).status, 400);
  const realFetch = global.fetch;
  const llamadas: string[] = [];
  (global as any).fetch = async (u: string) => {
    llamadas.push(u);
    if (u.includes('subscribed_apps')) return new Response(JSON.stringify({ success: true }), { status: 200 });
    return new Response(JSON.stringify({ id: '1787000', username: 'despacho.token' }), { status: 200 });
  };
  try {
    const r = await call(ig.conectarConToken, { org: nueva, body: { token: 'EAA' + 'x'.repeat(40), igUserId: '1787000' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.data.username, 'despacho.token');
    assert.ok(llamadas.some((u) => u.includes('/1787000/subscribed_apps')));
    // Una cuenta ya conectada en otro despacho no se puede volver a usar
    assert.equal((await call(ig.conectarConToken, { org: nueva, body: { token: 'EAA' + 'x'.repeat(40), igUserId: '1784000' } })).status, 409);
  } finally { (global as any).fetch = realFetch; }
  const { rows } = await pool.query(`SELECT ig_user_id, webhook_ok FROM instagram_cuentas WHERE organizacion_id=$1`, [nueva]);
  assert.deepEqual(rows[0], { ig_user_id: '1787000', webhook_ok: true });
});

test('instagram: los mensajes se traen de Meta aunque no llegue el webhook (01/12/2026)', { skip }, async () => {
  const realFetch = global.fetch;
  const ahora = Date.now();
  const iso = (min: number) => new Date(ahora - min * 60000).toISOString();
  let falla = false;
  const llamadas: string[] = [];
  (global as any).fetch = async (u: string) => {
    llamadas.push(u);
    if (falla) return new Response(JSON.stringify({ error: { message: 'Permisos insuficientes', code: 200 } }), { status: 400 });
    if (u.includes('/conversations')) {
      return new Response(JSON.stringify({ data: [{
        id: 'conv9', participants: { data: [{ id: '1784000', username: 'despacho' }, { id: 'cliente9', username: 'pepe.lopez' }] },
        // Meta los devuelve del más reciente al más antiguo.
        messages: { data: [
          { id: 'mx3', message: '¿Me podéis llamar?', from: { id: 'cliente9', username: 'pepe.lopez' }, created_time: iso(1) },
          { id: 'mx2', message: 'Hola Pepe, ¿en qué te ayudamos?', from: { id: '1784000', username: 'despacho' }, created_time: iso(2) },
          { id: 'mx1', from: { id: 'cliente9' }, created_time: iso(3), attachments: { data: [{ video_data: { url: 'https://x/v.mp4' } }] } },
        ] },
      }] }), { status: 200 });
    }
    return new Response(JSON.stringify({ name: 'Pepe López', username: 'pepe.lopez' }), { status: 200 });
  };
  try {
    await ig.sincronizarMensajesInstagram(org, { forzar: true });
    await ig.sincronizarMensajesInstagram(org, { forzar: true }); // dos pasadas: sin duplicar
    assert.ok(llamadas.some((u) => /\/1784000\/conversations\?platform=instagram/.test(u)));
    // El webhook del mismo mensaje tampoco lo duplica.
    await ig.procesarWebhook({ object: 'instagram', entry: [{ id: '1784000', messaging: [
      { sender: { id: 'cliente9' }, recipient: { id: '1784000' }, timestamp: ahora - 60000, message: { mid: 'mx3', text: '¿Me podéis llamar?' } }] }] });

    const lista = (await call(ig.listarConversaciones, { query: { conEstado: '1' } })).body.data;
    assert.equal(lista.errorSincronizacion, null);
    const c = lista.conversaciones.find((x: any) => x.igsid === 'cliente9');
    assert.ok(c, 'la conversación aparece en la bandeja');
    assert.equal(c.noLeidos, 2, 'los dos mensajes del cliente, no el del despacho');
    assert.equal(c.ultimoMensaje, '¿Me podéis llamar?');
    assert.equal(c.nombre, 'Pepe López');
    const hilo = (await call(ig.verConversacion, { params: { igsid: 'cliente9' } })).body.data;
    assert.deepEqual(hilo.mensajes.map((m: any) => [m.direccion, m.texto]), [
      ['entrante', null], ['saliente', 'Hola Pepe, ¿en qué te ayudamos?'], ['entrante', '¿Me podéis llamar?']]);
    assert.equal(hilo.mensajes[0].adjuntos[0].tipo, 'video');
    assert.equal(hilo.ventanaAbierta, true);
    assert.equal((await call(ig.verConversacion, { params: { igsid: 'cliente9' }, org: otraOrg })).status, 404, 'otro despacho no la ve');

    // Si Meta rechaza la consulta, la bandeja lo dice (y sigue enseñando lo que ya había).
    falla = true;
    await ig.sincronizarMensajesInstagram(org, { forzar: true });
    const conError = (await call(ig.listarConversaciones, { query: { conEstado: '1' } })).body.data;
    assert.match(conError.errorSincronizacion, /Permisos insuficientes|permiso/i);
    assert.ok(conError.conversaciones.some((x: any) => x.igsid === 'cliente9'));
    // Sin ?conEstado, la respuesta sigue siendo la lista de siempre.
    assert.ok(Array.isArray((await call(ig.listarConversaciones)).body.data));
  } finally { (global as any).fetch = realFetch; }
});

test('instagram: borrar una publicación desde el perfil (02/12/2026)', { skip }, async () => {
  const realFetch = global.fetch;
  const llamadas: { url: string; metodo: string }[] = [];
  (global as any).fetch = async (url: string, init?: any) => {
    const metodo = init?.method || 'GET';
    llamadas.push({ url: String(url), metodo });
    // media_propio pertenece a la cuenta del despacho; media_ajeno, a otra cuenta.
    if (metodo === 'GET' && String(url).includes('media_propio')) return new Response(JSON.stringify({ id: 'media_propio', owner: { id: '1784000' } }), { status: 200 });
    if (metodo === 'GET' && String(url).includes('media_ajeno')) return new Response(JSON.stringify({ id: 'media_ajeno', owner: { id: '9999999' } }), { status: 200 });
    if (metodo === 'DELETE') return new Response(JSON.stringify({ success: true }), { status: 200 });
    return new Response(JSON.stringify({ error: { message: 'no' } }), { status: 400 });
  };
  try {
    // Un usuario normal no puede borrar.
    const r403 = await call(ig.borrarMedio, { params: { mediaId: 'media_propio' }, rol: 'usuario' });
    assert.equal(r403.status, 403);
    assert.equal(llamadas.filter((l) => l.metodo === 'DELETE').length, 0);

    // De otra cuenta: no se borra nada en Meta.
    const ajeno = await call(ig.borrarMedio, { params: { mediaId: 'media_ajeno' } });
    assert.equal(ajeno.status, 200);
    assert.equal(ajeno.body.data.yaNoExistia, true);
    assert.equal(llamadas.filter((l) => l.metodo === 'DELETE').length, 0);

    // La propia: DELETE a Meta con el token del despacho.
    const propio = await call(ig.borrarMedio, { params: { mediaId: 'media_propio' } });
    assert.equal(propio.status, 200, JSON.stringify(propio.body));
    const del = llamadas.filter((l) => l.metodo === 'DELETE');
    assert.equal(del.length, 1);
    assert.match(del[0].url, /\/media_propio$/);
  } finally { (global as any).fetch = realFetch; }
});

test('instagram: adjuntos, corazón, GIF, reacciones, «visto» y avisos (02/12/2026)', { skip }, async () => {
  const realFetch = global.fetch;
  const llamadas: { url: string; body: any }[] = [];
  let n = 0;
  (global as any).fetch = async (url: string, init?: any) => {
    llamadas.push({ url: String(url), body: init?.body ? JSON.parse(init.body) : null });
    return new Response(JSON.stringify({ recipient_id: 'cliente_adj', message_id: `m-adj-${++n}` }), { status: 200 });
  };
  try {
    await ig.procesarWebhook({ object: 'instagram', entry: [{ id: '1784000', messaging: [
      { sender: { id: 'cliente_adj' }, recipient: { id: '1784000' }, timestamp: Date.now(), message: { mid: 'm-adj-entrante', text: '¿Me mandáis la hoja de encargo?' } }] }] });

    // Tipo no admitido por Instagram: no se guarda ni se envía.
    const malo = await call(ig.enviarAdjunto, { params: { igsid: 'cliente_adj' }, file: { mimetype: 'application/zip', size: 10, buffer: Buffer.from('x'), originalname: 'a.zip' } });
    assert.equal(malo.status, 400);

    // PDF: se guarda en la base de datos, Meta recibe una URL pública y se puede descargar.
    const pdf = Buffer.from('%PDF-1.4 prueba');
    const r = await call(ig.enviarAdjunto, { params: { igsid: 'cliente_adj' }, file: { mimetype: 'application/pdf', size: pdf.length, buffer: pdf, originalname: 'Hoja de encargo.pdf' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const enviado = llamadas.at(-1)!;
    assert.equal(enviado.body.message.attachment.type, 'file');
    const url: string = enviado.body.message.attachment.payload.url;
    assert.match(url, /\/api\/instagram\/dm-archivo\/[a-f0-9]{48}$/);
    assert.equal(r.body.data.adjuntos[0].nombre, 'Hoja de encargo.pdf');
    const servido = await call(ig.servirArchivoMensaje, { params: { token: url.split('/').pop() } });
    assert.ok(Buffer.isBuffer(servido.body) && servido.body.equals(pdf));
    assert.equal((await call(ig.servirArchivoMensaje, { params: { token: 'f'.repeat(48) } })).status, 404);

    // GIF (URL) y corazón.
    await call(ig.enviarAdjunto, { params: { igsid: 'cliente_adj' }, body: { gifUrl: 'https://media.giphy.com/media/x/giphy.gif' } });
    assert.deepEqual(llamadas.at(-1)!.body.message, { attachment: { type: 'image', payload: { url: 'https://media.giphy.com/media/x/giphy.gif' } } });
    assert.equal((await call(ig.enviarAdjunto, { params: { igsid: 'cliente_adj' }, body: { gifUrl: 'javascript:alert(1)' } })).status, 400);
    await call(ig.enviarAdjunto, { params: { igsid: 'cliente_adj' }, body: { corazon: true } });
    assert.deepEqual(llamadas.at(-1)!.body.message, { attachment: { type: 'like_heart' } });

    // Otro despacho no puede enviar en esta conversación.
    assert.equal((await call(ig.enviarAdjunto, { params: { igsid: 'cliente_adj' }, body: { corazon: true }, org: otraOrg })).status, 404);

    // Avisos: hay un mensaje sin leer; al abrir la conversación desaparece.
    const avisos = (await call(ig.avisosInstagram)).body.data;
    assert.ok(avisos.some((a: any) => a.igsid === 'cliente_adj' && a.noLeidos === 1));
    assert.equal((await call(ig.avisosInstagram, { org: otraOrg })).body.data.some((a: any) => a.igsid === 'cliente_adj'), false);
    let hilo = (await call(ig.verConversacion, { params: { igsid: 'cliente_adj' } })).body.data;
    assert.equal((await call(ig.avisosInstagram)).body.data.some((a: any) => a.igsid === 'cliente_adj'), false);

    // Reaccionar a su mensaje.
    const suyo = hilo.mensajes.find((m: any) => m.direccion === 'entrante');
    assert.equal((await call(ig.reaccionarMensaje, { params: { igsid: 'cliente_adj', id: suyo.id }, body: { reaccionar: true } })).status, 200);
    assert.deepEqual(llamadas.at(-1)!.body, { recipient: { id: 'cliente_adj' }, sender_action: 'react', payload: { message_id: 'm-adj-entrante', reaction: 'love' } });

    // Webhook: «visto», su reacción a nuestro PDF y un mensaje anulado.
    const midPdf = (await pool.query(`SELECT mid FROM instagram_mensajes WHERE organizacion_id=$1 AND igsid='cliente_adj' AND adjuntos->0->>'tipo'='file'`, [org])).rows[0].mid;
    await ig.procesarWebhook({ object: 'instagram', entry: [{ id: '1784000', messaging: [
      { sender: { id: 'cliente_adj' }, recipient: { id: '1784000' }, timestamp: Date.now(), read: { mid: midPdf } },
      { sender: { id: 'cliente_adj' }, recipient: { id: '1784000' }, timestamp: Date.now(), reaction: { mid: midPdf, action: 'react', reaction: 'love', emoji: '❤️' } },
      { sender: { id: 'cliente_adj' }, recipient: { id: '1784000' }, timestamp: Date.now(), message: { mid: 'm-adj-entrante', is_deleted: true } },
    ] }] });
    hilo = (await call(ig.verConversacion, { params: { igsid: 'cliente_adj' } })).body.data;
    assert.ok(hilo.vistoHasta);
    assert.equal(hilo.mensajes.find((m: any) => m.adjuntos?.[0]?.tipo === 'file').reaccion_cliente, '❤️');
    // El mensaje que borró ya no se ve (02/12/2026: antes salía «Mensaje anulado»).
    assert.equal(hilo.mensajes.some((m: any) => m.direccion === 'entrante'), false);
    const { rows: anul } = await pool.query(`SELECT estado, texto FROM instagram_mensajes WHERE organizacion_id=$1 AND mid='m-adj-entrante'`, [org]);
    assert.deepEqual(anul[0], { estado: 'anulado', texto: null });
  } finally { (global as any).fetch = realFetch; }
});

test('instagram: las cuentas ya conectadas se suscriben solas al «visto» y a las reacciones (02/12/2026)', { skip }, async () => {
  const realFetch = global.fetch;
  const suscripciones: string[] = [];
  (global as any).fetch = async (url: string, init?: any) => {
    if (String(url).includes('subscribed_apps')) suscripciones.push(String(init?.body || ''));
    return new Response(JSON.stringify({ success: true, id: '1784000', username: 'despacho' }), { status: 200 });
  };
  try {
    await pool.query(`UPDATE instagram_cuentas SET webhook_campos=NULL WHERE organizacion_id=$1`, [org]);
    await Promise.all([call(ig.getInstagramStatus), call(ig.getInstagramStatus)]); // dos personas a la vez
    for (let i = 0; i < 50 && !suscripciones.length; i++) await espera(20);
    await espera(100);
    const deCuenta = suscripciones.filter((s) => s.includes('comments'));
    assert.equal(deCuenta.length, 1, 'se suscribe una sola vez');
    assert.match(decodeURIComponent(deCuenta[0]), /messaging_seen/);
    assert.match(decodeURIComponent(deCuenta[0]), /message_reactions/);
    const { rows } = await pool.query(`SELECT webhook_campos FROM instagram_cuentas WHERE organizacion_id=$1`, [org]);
    assert.equal(rows[0].webhook_campos, 'v2-completo');
    // Ya renovada: no se vuelve a pedir.
    suscripciones.length = 0;
    await call(ig.getInstagramStatus); await espera(100);
    assert.equal(suscripciones.length, 0);
  } finally { (global as any).fetch = realFetch; }
});

test('instagram: responder a un mensaje, reacciones del cliente y borrados (02/12/2026)', { skip }, async () => {
  const realFetch = global.fetch;
  const llamadas: { url: string; body: any }[] = [];
  const ahora = Date.now();
  const iso = (min: number) => new Date(ahora - min * 60000).toISOString();
  let conversacion: any[] = [];
  let n = 0;
  (global as any).fetch = async (url: string, init?: any) => {
    llamadas.push({ url: String(url), body: init?.body ? JSON.parse(init.body) : null });
    if (String(url).includes('/conversations')) {
      return new Response(JSON.stringify({ data: [{ id: 'convR', participants: { data: [{ id: '1784000', username: 'despacho' }, { id: 'cliente_r' }] },
        messages: { data: conversacion } }] }), { status: 200 });
    }
    return new Response(JSON.stringify({ recipient_id: 'cliente_r', message_id: `m-r-${++n}` }), { status: 200 });
  };
  try {
    // Llega un mensaje que responde a otro (webhook con reply_to).
    await ig.procesarWebhook({ object: 'instagram', entry: [{ id: '1784000', messaging: [
      { sender: { id: 'cliente_r' }, recipient: { id: '1784000' }, timestamp: ahora - 120000, message: { mid: 'r1', text: '¿Qué documentos llevo?' } },
      { sender: { id: 'cliente_r' }, recipient: { id: '1784000' }, timestamp: ahora - 60000, message: { mid: 'r2', text: 'Y otra cosa', reply_to: { mid: 'r1' } } },
    ] }] });
    let hilo = (await call(ig.verConversacion, { params: { igsid: 'cliente_r' } })).body.data;
    const r1 = hilo.mensajes.find((m: any) => m.texto === '¿Qué documentos llevo?');
    const r2 = hilo.mensajes.find((m: any) => m.texto === 'Y otra cosa');
    assert.equal(r1.responde_a, null);
    assert.equal(r2.responde_a.id, r1.id);
    assert.equal(r2.responde_a.texto, '¿Qué documentos llevo?');
    assert.equal(r2.responde_a.direccion, 'entrante');

    // Contestar a su primer mensaje: Meta recibe reply_to con su mid.
    const env = await call(ig.enviarMensaje, { params: { igsid: 'cliente_r' }, body: { texto: 'El DNI y la carta', respondeA: r1.id } });
    assert.equal(env.status, 200, JSON.stringify(env.body));
    assert.deepEqual(llamadas.at(-1)!.body.reply_to, { mid: 'r1' });
    assert.equal(env.body.data.responde_a.texto, '¿Qué documentos llevo?');
    // También con un archivo (GIF).
    await call(ig.enviarAdjunto, { params: { igsid: 'cliente_r' }, body: { gifUrl: 'https://media.giphy.com/x.gif', respondeA: r2.id } });
    assert.deepEqual(llamadas.at(-1)!.body.reply_to, { mid: 'r2' });
    // Un mensaje de otra conversación no se puede citar.
    const otro = (await pool.query(`SELECT id FROM instagram_mensajes WHERE organizacion_id=$1 AND igsid<>'cliente_r' AND mid IS NOT NULL LIMIT 1`, [org])).rows[0];
    const llamadasAntes = llamadas.length;
    assert.equal((await call(ig.enviarMensaje, { params: { igsid: 'cliente_r' }, body: { texto: 'x', respondeA: otro.id } })).status, 400);
    assert.equal(llamadas.length, llamadasAntes, 'no se manda nada a Meta');

    // Su reacción a nuestro mensaje: se ve en el hilo y en la lista.
    const midNuestro = (await pool.query(`SELECT mid FROM instagram_mensajes WHERE organizacion_id=$1 AND igsid='cliente_r' AND texto='El DNI y la carta'`, [org])).rows[0].mid;
    await ig.procesarWebhook({ object: 'instagram', entry: [{ id: '1784000', messaging: [
      { sender: { id: 'cliente_r' }, recipient: { id: '1784000' }, timestamp: Date.now(), reaction: { mid: midNuestro, action: 'react', reaction: 'other', emoji: '😂' } }] }] });
    hilo = (await call(ig.verConversacion, { params: { igsid: 'cliente_r' } })).body.data;
    assert.equal(hilo.mensajes.find((m: any) => m.texto === 'El DNI y la carta').reaccion_cliente, '😂');
    let c = (await call(ig.listarConversaciones)).body.data.find((x: any) => x.igsid === 'cliente_r');
    assert.equal(c.ultimoMensaje, 'Ha reaccionado 😂 a tu mensaje');

    // Lo borra en Instagram (webhook): desaparece aquí y la cita lo dice.
    await ig.procesarWebhook({ object: 'instagram', entry: [{ id: '1784000', messaging: [
      { sender: { id: 'cliente_r' }, recipient: { id: '1784000' }, timestamp: Date.now(), message: { mid: 'r1', is_deleted: true } }] }] });
    hilo = (await call(ig.verConversacion, { params: { igsid: 'cliente_r' } })).body.data;
    assert.equal(hilo.mensajes.some((m: any) => m.id === r1.id), false);
    assert.equal(hilo.mensajes.find((m: any) => m.texto === 'El DNI y la carta').responde_a.anulado, true);
    assert.equal((await call(ig.enviarMensaje, { params: { igsid: 'cliente_r' }, body: { texto: 'x', respondeA: r1.id } })).status, 400);

    // Sin webhook: la sincronización trae respuestas y reacciones, y detecta lo borrado.
    conversacion = [
      { id: 's3', message: 'Gracias', from: { id: 'cliente_r' }, created_time: iso(1), reply_to: { mid: 's1' }, reactions: { data: [{ reaction: 'love', users: [{ id: '1784000' }] }] } },
      { id: 's2', message: 'Llevo también la nómina', from: { id: 'cliente_r' }, created_time: iso(2) },
      { id: 's1', message: 'Perfecto', from: { id: 'cliente_r' }, created_time: iso(3), reactions: { data: [{ reaction: 'love', users: [{ id: 'cliente_r' }] }] } },
    ];
    await ig.sincronizarMensajesInstagram(org, { forzar: true });
    assert.ok(llamadas.some((l) => l.url.includes('/conversations') && decodeURIComponent(l.url).includes('reply_to,reactions')));
    hilo = (await call(ig.verConversacion, { params: { igsid: 'cliente_r' } })).body.data;
    const s3 = hilo.mensajes.find((m: any) => m.texto === 'Gracias');
    assert.equal(s3.responde_a.texto, 'Perfecto');
    assert.equal(s3.reaccion_nuestra, '❤️');
    assert.equal(hilo.mensajes.find((m: any) => m.texto === 'Perfecto').reaccion_cliente, '❤️');
    // s2 desaparece de Meta (lo ha anulado): aquí también.
    conversacion = conversacion.filter((m) => m.id !== 's2');
    await ig.sincronizarMensajesInstagram(org, { forzar: true });
    hilo = (await call(ig.verConversacion, { params: { igsid: 'cliente_r' } })).body.data;
    assert.equal(hilo.mensajes.some((m: any) => m.texto === 'Llevo también la nómina'), false);
    assert.ok(hilo.mensajes.some((m: any) => m.texto === 'Gracias'));
    // Lo enviado desde Dominica (no visto por la sincronización) no se toca aunque no esté en la respuesta.
    assert.ok(hilo.mensajes.some((m: any) => m.texto === 'El DNI y la carta'));

    // Si Meta no acepta reply_to/reactions, se sigue con los campos básicos.
    // (se prueba aparte: aquí basta con que la consulta completa se haya hecho)
  } finally { (global as any).fetch = realFetch; }
});

test('instagram: asistente con IA — contesta lo básico, deriva siempre y no se pisa con nadie (03/12/2026)', { skip }, async () => {
  const bot = await import('../src/services/instagramBot');
  const realFetch = global.fetch;
  const metas: any[] = [];
  const prompts: string[] = [];
  // Lo que pasa «mientras la IA piensa» (para probar que no se pisa con una persona).
  let mientrasPiensa: (() => Promise<void>) | null = null;
  let respuestaIA: any = { responder: true, respuesta: 'Hola, soy el asistente automático. Nuestro horario es de 9 a 14.', derivacion: 'Lo revisará un abogado.', motivo: 'horario' };
  let n = 0;
  (global as any).fetch = async (url: string, init?: any) => {
    const body = init?.body ? JSON.parse(init.body) : null;
    if (String(url).includes('generativelanguage')) {
      prompts.push(JSON.stringify(body));
      if (mientrasPiensa) { const f = mientrasPiensa; mientrasPiensa = null; await f(); }
      await espera(30); // para que dos a la vez se solapen de verdad
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(respuestaIA) }] } }] }), { status: 200 });
    }
    if (String(url).includes('/messages') && body?.message) metas.push({ url: String(url), body }); // solo los envíos (no el perfil ni el «visto»)
    return new Response(JSON.stringify({ recipient_id: 'cli_bot', message_id: `m-bot-${++n}` }), { status: 200 });
  };
  const llega = (mid: string, texto: string) => ig.procesarWebhook({ object: 'instagram', entry: [{ id: '1784000', messaging: [
    { sender: { id: 'cli_bot' }, recipient: { id: '1784000' }, timestamp: Date.now(), message: { mid, text: texto } }] }] });
  const ponerConfig = (c: any) => pool.query(
    `UPDATE organizaciones SET automatizaciones = COALESCE(automatizaciones, '{}'::jsonb) || jsonb_build_object('instagramBot', $2::jsonb) WHERE id=$1`,
    [org, JSON.stringify(bot.normalizarBot(c))]);
  process.env.GEMINI_API_KEY = 'clave_test';
  process.env.INSTAGRAM_BOT_AUTO = '0'; // sin temporizadores: se llama a mano
  try {
    // Apagado por defecto.
    await llega('b1', '¿Qué horario tenéis?');
    assert.equal(await bot.responderConBot(org, 'cli_bot'), 'apagado');
    assert.equal(metas.length, 0);

    await pool.query(`INSERT INTO organizacion_miembros (organizacion_id, user_id, rol) VALUES ($1,'abog_1','miembro'), ($1,'abog_2','miembro') ON CONFLICT DO NOTHING`, [org]).catch(() => {});
    await ponerConfig({ activo: true, faq: [{ pregunta: '¿Precio primera consulta?', respuesta: '50 euros' }], abogados: ['abog_1', 'abog_2'], derivacion: 'Lo revisará un abogado.' });

    // Dos a la vez (webhook y sincronización): contesta uno solo.
    const [r1, r2] = await Promise.all([bot.responderConBot(org, 'cli_bot'), bot.responderConBot(org, 'cli_bot')]);
    assert.deepEqual([r1, r2].sort(), ['respondido', 'ya_respondido']);
    assert.equal(metas.length, 1);
    const enviado = metas[0].body;
    assert.equal(enviado.recipient.id, 'cli_bot');
    assert.match(enviado.message.text, /Nuestro horario/);
    assert.match(enviado.message.text, /Lo revisará un abogado\.$/, 'siempre termina derivando al abogado');
    assert.equal(enviado.tag, undefined, 'nunca como agente humano');
    // Lo que se le dice a la IA: sus preguntas frecuentes y la prohibición de asesorar.
    assert.match(prompts[0], /50 euros/);
    assert.match(prompts[0], /NUNCA des asesoramiento jur/);
    const hilo = (await call(ig.verConversacion, { params: { igsid: 'cli_bot' } })).body.data;
    const auto = hilo.mensajes.find((m: any) => m.direccion === 'saliente');
    assert.equal(auto.automatico, true);
    assert.equal(hilo.asistente.activo, true);
    const { rows: [c1] } = await pool.query(`SELECT abogado_turno FROM instagram_contactos WHERE organizacion_id=$1 AND igsid='cli_bot'`, [org]);
    assert.equal(c1.abogado_turno, 'abog_1');
    assert.equal((await pool.query(`SELECT COUNT(*)::int AS n FROM automatizaciones_registro WHERE organizacion_id=$1 AND clave='instagramBot' AND ok`, [org])).rows[0].n, 1);

    // El eco del webhook de su propio mensaje no lo cuenta como respuesta de una persona.
    const midBot = (await pool.query(`SELECT mid FROM instagram_mensajes WHERE organizacion_id=$1 AND igsid='cli_bot' AND automatico`, [org])).rows[0].mid;
    await ig.procesarWebhook({ object: 'instagram', entry: [{ id: '1784000', messaging: [
      { sender: { id: '1784000' }, recipient: { id: 'cli_bot' }, timestamp: Date.now(), message: { mid: midBot, text: enviado.message.text, is_echo: true } }] }] });
    await llega('b2', '¿Y cuánto cuesta la primera consulta?');
    assert.equal(await bot.responderConBot(org, 'cli_bot'), 'respondido');
    // Misma conversación → mismo abogado (no rota).
    assert.equal((await pool.query(`SELECT abogado_turno FROM instagram_contactos WHERE organizacion_id=$1 AND igsid='cli_bot'`, [org])).rows[0].abogado_turno, 'abog_1');

    // Si contesta una persona del despacho, el asistente se calla.
    await call(ig.enviarMensaje, { params: { igsid: 'cli_bot' }, body: { texto: 'Te llamo yo ahora, Ana.' } });
    await espera(30); // el cliente escribe después (que no caiga en el mismo milisegundo)
    await llega('b3', 'Vale, gracias');
    assert.equal(await bot.responderConBot(org, 'cli_bot'), 'humano');
    // Horas después (más que la antigua pausa de 12 h) sigue siendo suya: por defecto, hasta reactivarlo.
    assert.equal(await bot.responderConBot(org, 'cli_bot', new Date(Date.now() + 20 * 3600 * 1000)), 'humano');
    let estado = (await call(ig.verConversacion, { params: { igsid: 'cli_bot' } })).body.data.asistente;
    assert.equal(estado.loLlevaElEquipo, true);
    assert.equal(estado.activo, false);
    // Se la devuelven al asistente desde el chat: contesta al mensaje pendiente.
    estado = (await call(ig.cambiarAsistenteConversacion, { params: { igsid: 'cli_bot' }, body: { activo: true } })).body.data;
    assert.equal(estado.activo, true);
    assert.equal(estado.loLlevaElEquipo, false);
    assert.equal(await bot.responderConBot(org, 'cli_bot'), 'respondido');

    // Alguien del despacho está escribiendo: no se adelanta.
    await llega('b4', '¿Me podéis llamar?');
    await call(ig.equipoEscribiendo, { params: { igsid: 'cli_bot' } });
    assert.equal(await bot.responderConBot(org, 'cli_bot'), 'escribiendo');
    await pool.query(`UPDATE instagram_contactos SET equipo_escribiendo_at = NOW() - INTERVAL '5 minutes' WHERE organizacion_id=$1 AND igsid='cli_bot'`, [org]);

    // Una persona contesta MIENTRAS la IA prepara la respuesta: la del asistente no sale.
    const enviadosAntes = metas.length;
    mientrasPiensa = async () => { await call(ig.enviarMensaje, { params: { igsid: 'cli_bot' }, body: { texto: 'Te llamo en 5 minutos.' } }); };
    assert.equal(await bot.responderConBot(org, 'cli_bot'), 'adelantado');
    assert.equal(metas.length, enviadosAntes + 1, 'solo sale el mensaje de la persona');
    assert.equal(metas.at(-1).body.message.text, 'Te llamo en 5 minutos.');
    assert.equal(await bot.responderConBot(org, 'cli_bot'), 'ya_respondido');

    // Otra conversación: el siguiente abogado de turno. Pausada a mano: no contesta.
    await ig.procesarWebhook({ object: 'instagram', entry: [{ id: '1784000', messaging: [
      { sender: { id: 'cli_bot2' }, recipient: { id: '1784000' }, timestamp: Date.now(), message: { mid: 'c2', text: 'Hola' } }] }] });
    assert.equal((await call(ig.cambiarAsistenteConversacion, { params: { igsid: 'cli_bot2' }, body: { activo: false } })).body.data.pausadoAqui, true);
    assert.equal(await bot.responderConBot(org, 'cli_bot2'), 'pausado');
    await call(ig.cambiarAsistenteConversacion, { params: { igsid: 'cli_bot2' }, body: { activo: true } });
    assert.equal(await bot.responderConBot(org, 'cli_bot2'), 'respondido');
    assert.equal((await pool.query(`SELECT abogado_turno FROM instagram_contactos WHERE organizacion_id=$1 AND igsid='cli_bot2'`, [org])).rows[0].abogado_turno, 'abog_2');
    // Otro despacho no puede pausarla.
    assert.equal((await call(ig.cambiarAsistenteConversacion, { params: { igsid: 'cli_bot2' }, org: otraOrg, body: { activo: false } })).status, 404);

    // Límite diario por conversación.
    await ponerConfig({ activo: true, maxRespuestasDia: 2, abogados: ['abog_1'] });
    await ig.procesarWebhook({ object: 'instagram', entry: [{ id: '1784000', messaging: [
      { sender: { id: 'cli_bot2' }, recipient: { id: '1784000' }, timestamp: Date.now(), message: { mid: 'c3', text: '¿Dónde estáis?' } }] }] });
    assert.equal(await bot.responderConBot(org, 'cli_bot2'), 'respondido');
    await ig.procesarWebhook({ object: 'instagram', entry: [{ id: '1784000', messaging: [
      { sender: { id: 'cli_bot2' }, recipient: { id: '1784000' }, timestamp: Date.now(), message: { mid: 'c4', text: '¿Y el teléfono?' } }] }] });
    assert.equal(await bot.responderConBot(org, 'cli_bot2'), 'limite');

    // Si la IA falla, no se envía nada, queda registrado y se puede reintentar.
    await pool.query(`UPDATE instagram_contactos SET bot_respuestas_dia=0 WHERE organizacion_id=$1 AND igsid='cli_bot2'`, [org]);
    respuestaIA = { responder: true, respuesta: '' };
    const antes = metas.length;
    await assert.rejects(bot.responderConBot(org, 'cli_bot2'));
    assert.equal(metas.length, antes);
    respuestaIA = { responder: true, respuesta: 'Estamos en Calle Mayor 1.', derivacion: 'Lo revisará un abogado.' };
    assert.equal(await bot.responderConBot(org, 'cli_bot2'), 'respondido');

    // Horario: «solo fuera de horario» no contesta un martes a las 11 (Madrid) y sí a las 22.
    const h = bot.normalizarBot({ horario: { modo: 'fuera_horario', dias: [1, 2, 3, 4, 5], desde: '09:00', hasta: '19:00' } }).horario;
    assert.equal(bot.tocaPorHorario(h, new Date('2026-12-01T10:00:00Z')), false);
    assert.equal(bot.tocaPorHorario(h, new Date('2026-12-01T21:00:00Z')), true);
    assert.equal(bot.tocaPorHorario(h, new Date('2026-12-05T10:00:00Z')), true, 'sábado');
    // La respuesta se recorta para Instagram, pero el cierre nunca se pierde.
    respuestaIA = { responder: true, respuesta: 'x '.repeat(900), derivacion: 'Lo revisará un abogado.' };
    const largo = await bot.generarRespuestaBot(bot.normalizarBot({}), 'D', {}, [{ quien: 'cliente', texto: 'hola' }], false);
    assert.ok(Buffer.byteLength(largo.texto, 'utf8') <= 1000);
    assert.match(largo.texto, /Lo revisará un abogado\.$/);
  } finally {
    (global as any).fetch = realFetch;
    delete process.env.GEMINI_API_KEY;
    await pool.query(`UPDATE organizaciones SET automatizaciones = automatizaciones - 'instagramBot' WHERE id=$1`, [org]);
  }
});

test('instagram: las fotos de perfil caducadas se renuevan al abrir la bandeja (23/12/2026)', { skip }, async () => {
  const hex = (ms: number) => Math.floor(ms / 1000).toString(16).toUpperCase();
  const vieja = `https://scontent.cdninstagram.com/v/p.jpg?_nc_ht=x&oe=${hex(Date.now() - 17 * 86400000)}`;
  const nueva = `https://scontent.cdninstagram.com/v/p2.jpg?oe=${hex(Date.now() + 5 * 86400000)}`;
  assert.equal(ig.fotoInstagramCaducada(vieja), true);
  assert.equal(ig.fotoInstagramCaducada(nueva), false);
  assert.equal(ig.fotoInstagramCaducada('https://x/sin-caducidad.jpg'), false);
  await pool.query(`INSERT INTO instagram_contactos (organizacion_id, igsid, name, profile_pic, perfil_leido_at, last_message_at)
                    VALUES ($1, 'foto_vieja', 'Ksenia', $2, NOW() - INTERVAL '20 days', NOW() - INTERVAL '20 days')`, [org, vieja]);
  const realFetch = global.fetch;
  let perfiles = 0;
  (global as any).fetch = async (u: string) => {
    if (String(u).includes('foto_vieja?fields=')) { perfiles++; return new Response(JSON.stringify({ name: 'Ksenia', profile_pic: nueva }), { status: 200 }); }
    return new Response(JSON.stringify({ data: [] }), { status: 200 });
  };
  try {
    const fila = () => call(ig.listarConversaciones).then((r) => r.body.data.find((c: any) => c.igsid === 'foto_vieja'));
    assert.equal((await fila()).foto, null, 'el enlace caducado no se manda (se vería roto)');
    await espera(300);
    assert.equal((await fila()).foto, nueva, 'ya con la foto nueva');
    await fila(); await espera(100);
    assert.equal(perfiles, 1, 'no se vuelve a pedir el perfil en cada recarga');
  } finally { (global as any).fetch = realFetch; }
});
