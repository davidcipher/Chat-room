create table public.messages (
  id bigint generated always as identity primary key,
  submission_id uuid not null unique,
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  created_at timestamptz not null default now()
);
alter table public.messages enable row level security;
revoke all on public.messages from anon, authenticated;
grant select on public.messages to anon, authenticated;
create policy "Anyone can read the public room" on public.messages for select to anon, authenticated using (true);
alter publication supabase_realtime add table public.messages;

create table public.chat_rate_limits (key text primary key, window_start timestamptz not null, count integer not null);
alter table public.chat_rate_limits enable row level security;
revoke all on public.chat_rate_limits from anon, authenticated;

create or replace function public.submit_message(p_submission_id uuid, p_body text, p_rate_key text)
returns public.messages language plpgsql security definer set search_path = public, pg_temp as $$
declare result public.messages; current_count integer;
begin
  if p_body is null or char_length(btrim(p_body)) not between 1 and 2000 then
    raise exception 'INVALID_MESSAGE';
  end if;
  -- One room: serialize inserts so cursor order matches commit order.
  perform pg_advisory_xact_lock(726001);
  select * into result from public.messages where submission_id = p_submission_id;
  if found then
    if result.body <> btrim(p_body) then raise exception 'SUBMISSION_CONFLICT'; end if;
    return result;
  end if;
  delete from public.chat_rate_limits where window_start < now() - interval '2 minutes';
  insert into public.chat_rate_limits as limits (key, window_start, count)
  values (p_rate_key, now(), 1)
  on conflict (key) do update set
    count = case when limits.window_start < now() - interval '1 minute' then 1 else limits.count + 1 end,
    window_start = case when limits.window_start < now() - interval '1 minute' then now() else limits.window_start end
  returning count into current_count;
  if current_count > 20 then raise exception 'RATE_LIMITED'; end if;
  insert into public.messages (submission_id, body) values (p_submission_id, btrim(p_body)) returning * into result;
  return result;
end $$;
revoke all on function public.submit_message(uuid, text, text) from public, anon, authenticated;
grant execute on function public.submit_message(uuid, text, text) to service_role;
