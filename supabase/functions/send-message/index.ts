import { createClient } from 'npm:@supabase/supabase-js@2';

Deno.serve(async (request: Request) => {
  const allowedOrigins = (Deno.env.get('ALLOWED_ORIGINS') ?? 'http://localhost:5173').split(',').map(s => s.trim());
  const origin = request.headers.get('origin') ?? '';
  const headers = { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': allowedOrigins.includes(origin) ? origin : allowedOrigins[0], 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Vary': 'Origin' };
  const reply = (status: number, data: unknown) => new Response(JSON.stringify(data), { status, headers });
  if (origin && !allowedOrigins.includes(origin)) return reply(403, { error: 'Origin not allowed.' });
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (request.method !== 'POST') return reply(405, { error: 'Method not allowed.' });
  try {
    const reader = request.body?.getReader();
    if (!reader) return reply(400, { error: 'Message body required.' });
    const chunks: Uint8Array[] = []; let length = 0;
    while (true) { const { value, done } = await reader.read(); if (done) break; length += value.length; if (length > 16384) { await reader.cancel(); return reply(413, { error: 'Message is too large.' }); } chunks.push(value); }
    const bytes = new Uint8Array(length); let offset = 0; for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
    let payload; try { payload = JSON.parse(new TextDecoder().decode(bytes)); } catch { return reply(400, { error: 'Invalid JSON.' }); }
    const body = typeof payload?.body === 'string' ? payload.body.trim() : '';
    const submissionId = payload?.submission_id;
    if (!body || [...body].length > 2000 || typeof submissionId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(submissionId)) return reply(400, { error: 'Send 1–2,000 characters with a valid submission ID.' });
    const secret = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown';
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${secret}:${ip}`));
    const rateKey = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
    const supabase = createClient(Deno.env.get('SUPABASE_URL')!, secret, { auth: { persistSession: false } });
    const { data, error } = await supabase.rpc('submit_message', { p_submission_id: submissionId, p_body: body, p_rate_key: rateKey });
    if (error) {
      if (error.message.includes('RATE_LIMITED')) return reply(429, { error: 'A little breather. Please wait a minute before sending more.' });
      if (error.message.includes('SUBMISSION_CONFLICT')) return reply(409, { error: 'This submission ID was already used.' });
      console.error('Message persistence failed', error.code);
      return reply(503, { error: 'Could not save your message. Please retry.' });
    }
    return reply(200, { message: data });
  } catch { return reply(503, { error: 'Unable to send right now. Please retry.' }); }
});
