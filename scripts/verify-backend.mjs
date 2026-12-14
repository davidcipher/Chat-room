import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
const env = Object.fromEntries(readFileSync('.env.local', 'utf8').trim().split(/\r?\n/).map(line => { const i = line.indexOf('='); return [line.slice(0, i), line.slice(i + 1)]; }));
const url = env.VITE_SUPABASE_URL, key = env.VITE_SUPABASE_PUBLISHABLE_KEY;
const headers = { apikey: key, 'Content-Type': 'application/json' };
const clients = [0, 1].map(() => createClient(url, key, { auth: { persistSession: false } }));
const submission_id = crypto.randomUUID();
const received = clients.map(() => []);
try {
  await Promise.all(clients.map((client, i) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Realtime subscription timed out')), 30000);
    client.channel(`verification-${i}`).on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, event => received[i].push(event.new)).subscribe(state => { if (state === 'SUBSCRIBED') { clearTimeout(timer); resolve(); } });
  })));
  const send = body => fetch(`${url}/functions/v1/send-message`, { method: 'POST', headers, body: JSON.stringify(body) });
  let response = await send({ body: ' ', submission_id }); assert.equal(response.status, 400);
  response = await send({ body: 'x'.repeat(2001), submission_id }); assert.equal(response.status, 400);
  const payload = { body: 'Hello, Common Room! A little space for everyone. 👋', submission_id };
  response = await send(payload); const saved = await response.json(); assert.equal(response.status, 200, JSON.stringify(saved)); assert.ok(saved.message.id);
  response = await send(payload); assert.equal((await response.json()).message.id, saved.message.id);
  response = await send({ ...payload, body: 'Different message' }); assert.equal(response.status, 409);
  const deadline = Date.now() + 10000;
  while (received.some(events => !events.some(event => event.submission_id === submission_id)) && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 100));
  for (const events of received) assert.equal(events.filter(event => event.submission_id === submission_id).length, 1, 'Both clients must receive the message exactly once');
  const history = await clients[1].from('messages').select('*').eq('submission_id', submission_id); assert.equal(history.data?.length, 1);
  const direct = await clients[0].from('messages').insert({ submission_id: crypto.randomUUID(), body: 'Must be denied' }); assert.ok(direct.error);
  const rpc = await clients[0].rpc('submit_message', { p_submission_id: crypto.randomUUID(), p_body: 'Must be denied', p_rate_key: 'test' }); assert.ok(rpc.error);
  console.log('PASS: validation, persistence, idempotency, conflict handling, two-client realtime delivery, and direct-write/RPC access restrictions.');
} finally { await Promise.all(clients.map(client => client.removeAllChannels())); }
