import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { createClient } from '@supabase/supabase-js';
import { ArrowDown, ArrowUpRight, Check, Globe2, Hash, LoaderCircle, Send, ShieldCheck, Sparkles, WifiOff } from 'lucide-react';
import { mergeMessages, validateMessage, type Message } from './chat';
import './style.css';

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
const db = url && key ? createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } }) : null;
type Pending = { id: string; body: string; failed: boolean; error?: string };
function ChatMark({ size = 22, dotColor = '#7161c9' }: { size?: number; dotColor?: string }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none">
    <path d="M6.5 4A3.5 3.5 0 0 0 3 7.5v7A3.5 3.5 0 0 0 6.5 18H8v3l4-3h5.5a3.5 3.5 0 0 0 3.5-3.5v-7A3.5 3.5 0 0 0 17.5 4z" fill="currentColor"/>
    <circle cx="8" cy="11" r="1" fill={dotColor}/>
    <circle cx="12" cy="11" r="1" fill={dotColor}/>
    <circle cx="16" cy="11" r="1" fill={dotColor}/>
  </svg>;
}
function App() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [pending, setPending] = useState<Pending[]>([]);
  const [draft, setDraft] = useState(() => sessionStorage.getItem('chat-draft') ?? '');
  const [status, setStatus] = useState<'connecting' | 'connected' | 'offline'>('connecting');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [older, setOlder] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [unread, setUnread] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const nearBottom = useRef(true);
  const latest = useRef(0);
  const oldest = useRef(0);
  const initialized = useRef(false);
  const scrollBottom = () => { list.current?.scrollTo({ top: list.current.scrollHeight, behavior: 'smooth' }); setUnread(false); };
  const accept = (incoming: Message[]) => {
    if (!incoming.length) return;
    latest.current = Math.max(latest.current, ...incoming.map(m => m.id));
    oldest.current = Math.min(oldest.current || Infinity, ...incoming.map(m => m.id));
    setMessages(previous => mergeMessages(previous, incoming));
    setPending(previous => previous.filter(p => !incoming.some(m => m.submission_id === p.id)));
  };
  useEffect(() => { sessionStorage.setItem('chat-draft', draft); }, [draft]);
  useEffect(() => {
    if (!db) { setLoading(false); setStatus('offline'); setError('The room is not connected yet. Configure Supabase to open the conversation.'); return; }
    let active = true, syncing = false, subscribed = false, syncedCursor = 0;
    let buffer: Message[] = [];
    const sync = async () => {
      if (syncing || !active || !subscribed) return;
      syncing = true;
      try {
        if (!initialized.current) {
          const { data, error } = await db!.from('messages').select('*').order('id', { ascending: false }).limit(50);
          if (error) throw error;
          if (!active) return;
          accept((data ?? []) as Message[]); syncedCursor = Math.max(0, ...(data ?? []).map(m => m.id)); setOlder(data?.length === 50); initialized.current = true;
        } else {
          let cursor = syncedCursor;
          while (active) {
            const { data, error } = await db!.from('messages').select('*').gt('id', cursor).order('id').limit(500);
            if (error) throw error;
            if (!active) return;
            const rows = (data ?? []) as Message[]; accept(rows); if (rows.length) syncedCursor = rows[rows.length - 1].id;
            if (rows.length < 500) break;
            cursor = rows[rows.length - 1].id;
          }
        }
        if (active) { accept(buffer); buffer = []; setStatus(subscribed ? 'connected' : 'connecting'); setError(''); setLoading(false); }
      } catch { if (active) { setError('Could not load the conversation. We’ll keep trying.'); setStatus('connecting'); setLoading(false); } }
      finally { syncing = false; }
    };
    const channel = db.channel('common-room').on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, payload => {
      const message = payload.new as Message;
      if (syncing || !initialized.current) buffer.push(message); else accept([message]);
    }).subscribe(state => {
      if (!active) return;
      subscribed = state === 'SUBSCRIBED';
      if (subscribed) void sync(); else setStatus(navigator.onLine ? 'connecting' : 'offline');
    });
    const offline = () => setStatus('offline');
    const online = () => { setStatus('connecting'); void sync(); };
    const interval = window.setInterval(() => { if (navigator.onLine) void sync(); }, 15000);
    window.addEventListener('offline', offline); window.addEventListener('online', online);
    return () => { active = false; clearInterval(interval); window.removeEventListener('offline', offline); window.removeEventListener('online', online); void db!.removeChannel(channel); };
  }, []);
  useEffect(() => { if (nearBottom.current) requestAnimationFrame(scrollBottom); else setUnread(true); }, [messages.length, pending.length]);
  async function loadEarlier() {
    if (!db || loadingOlder) return;
    setLoadingOlder(true);
    const height = list.current?.scrollHeight ?? 0;
    const { data, error } = await db.from('messages').select('*').lt('id', oldest.current).order('id', { ascending: false }).limit(50);
    if (error) setError('Could not load earlier messages. Please try again.');
    else { accept((data ?? []) as Message[]); setOlder(data?.length === 50); requestAnimationFrame(() => { if (list.current) list.current.scrollTop += list.current.scrollHeight - height; }); }
    setLoadingOlder(false);
  }
  async function deliver(item: Pending) {
    if (!db) return;
    setPending(previous => previous.map(p => p.id === item.id ? { ...p, failed: false, error: undefined } : p));
    try {
      const { data, error } = await db.functions.invoke('send-message', { body: { body: item.body, submission_id: item.id } });
      if (error) { let detail = 'Could not send. Tap retry.'; try { detail = (await error.context.json()).error ?? detail; } catch { /* Network errors have no response. */ } throw new Error(detail); }
      if (!data?.message) throw new Error('Could not confirm delivery. Tap retry.');
      accept([data.message as Message]);
    } catch (cause) { setPending(previous => previous.map(p => p.id === item.id ? { ...p, failed: true, error: cause instanceof Error ? cause.message : 'Could not send.' } : p)); }
  }
  function send(event: React.FormEvent) {
    event.preventDefault();
    const issue = validateMessage(draft); if (issue) { setError(issue); return; }
    if (status !== 'connected') return;
    const item = { id: crypto.randomUUID(), body: draft.trim(), failed: false };
    setPending(previous => [...previous, item]); setDraft(''); setError(''); nearBottom.current = true; void deliver(item);
  }
  const day = (date: string) => new Date(date).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' });
  return <div className="app-shell">
    <header className="site-header"><a className="brand" href="/" aria-label="Common Room home"><span className="brand-icon"><ChatMark size={24}/></span>common<span className="brand-light">room</span><span className="brand-period">.</span></a><span className="header-note"><Globe2 size={15}/> Open to everyone</span></header>
    <main className="layout">
      <aside className="intro"><span className="eyebrow"><span/> A PLACE TO CONNECT</span><h1>Good conversations<br/>start with <span>hello.</span></h1><p className="intro-copy">One room. All of us.<br/>Drop a thought, share a little, or just listen.<br/>You’re welcome here.</p><div className="room-card"><div className="room-card-icon"><Hash size={22}/></div><div><strong>The common room</strong><p>One shared, public conversation</p></div><ArrowUpRight size={18}/></div><div className="room-details"><div><ShieldCheck size={19}/><p><strong>Just be yourself. Anonymously.</strong><span>No names, no accounts, no sign-up.</span></p></div><div><Sparkles size={19}/><p><strong>A little kindness goes a long way.</strong><span>Keep it friendly. There’s a person on the other side.</span></p></div></div><div className="intro-footer">A small corner of the internet.<br/>A little more human.</div></aside>
      <section className="chat-panel" aria-label="Public chat room"><div className="chat-header"><div className="channel-icon"><ChatMark size={24} dotColor="#f4f1fb"/></div><div className="channel-title"><h2>the-common-room</h2><p>Everyone belongs here</p></div><span className={`connection ${status}`} role="status">{status === 'offline' ? <WifiOff size={13}/> : <span/>}{status === 'connected' ? 'Live' : status === 'offline' ? 'Offline' : 'Connecting'}</span></div>
      <div className="conversation" ref={list} onScroll={() => { const el = list.current!; nearBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 90; if (nearBottom.current) setUnread(false); }}>
        <div className="welcome"><span className="welcome-icon"><ChatMark size={28} dotColor="#f6f3fc"/></span><h3>A shared space. A fresh thought.</h3><p>Messages are public and stay in the room.<br/>Say something kind. Start something interesting.</p><span className="welcome-label"><Globe2 size={12}/> PUBLIC ROOM</span></div>
        {older && <button className="load-earlier" onClick={() => void loadEarlier()} disabled={loadingOlder}>{loadingOlder ? 'Loading…' : 'Load earlier messages'}</button>}
        {loading && <div className="loading"><LoaderCircle className="spin" size={18}/> Opening the conversation…</div>}
        {!loading && !messages.length && !pending.length && <div className="empty"><span>There’s room for your first hello.</span><p>Be the one to start the conversation.</p></div>}
        <div role="log" aria-label="Messages" aria-live="polite" aria-relevant="additions">
        {messages.map((message, index) => <React.Fragment key={message.id}>{(index === 0 || day(messages[index - 1].created_at) !== day(message.created_at)) && <div className="date-separator"><span>{day(message.created_at)}</span></div>}<article className="message"><p>{message.body}</p><time dateTime={message.created_at} title={new Date(message.created_at).toLocaleString()}>{new Date(message.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time></article></React.Fragment>)}
        {pending.map(item => <article className={`message pending ${item.failed ? 'failed' : ''}`} key={item.id}><p>{item.body}</p><div className="pending-status">{item.failed ? <><span>{item.error}</span><button disabled={status !== 'connected'} onClick={() => void deliver(item)}>Retry</button></> : <><LoaderCircle size={12} className="spin"/> Sending…</>}</div></article>)}
        </div>
      </div>
      {unread && <button className="new-messages" onClick={scrollBottom}><ArrowDown size={14}/> New messages</button>}
      <div className="composer-area">{error && <p className="error" role="alert">{error}</p>}{status !== 'connected' && db && <p className="reconnecting">{status === 'offline' ? 'You’re offline. Your draft is safe.' : 'Connecting to the room. Your draft is safe.'}</p>}<form onSubmit={send}><label className="sr-only" htmlFor="message">Your message</label><textarea id="message" placeholder="Share a thought…" value={draft} rows={2} onChange={e => setDraft(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.form?.requestSubmit(); } }}/><div className="composer-bottom"><span><span className="desktop-hint">Enter to send · Shift + Enter for a new line</span><span className={draft.length > 2000 ? 'over-limit' : 'count'}>{[...draft].length.toLocaleString()} / 2,000</span></span><button className="send-button" type="submit" disabled={status !== 'connected' || !!validateMessage(draft)}><span>Send</span><Send size={15}/></button></div></form><p className="privacy-note"><Check size={12}/> No sign-up. No names. Just conversation.</p></div>
      </section>
    </main><footer className="site-footer"><span>COMMON ROOM</span><span>Come as you are. Leave a little kindness.</span></footer>
  </div>;
}
createRoot(document.getElementById('root')!).render(<App/>);
