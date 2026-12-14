begin;

create extension if not exists vector with schema extensions;

create table public.rag_chunks (
  id text primary key,
  topic text not null,
  version text not null,
  body text not null check (char_length(body) between 1 and 1000),
  keywords text not null default '',
  source jsonb not null check (
    coalesce(source->>'title', '') <> '' and (
      coalesce(source->>'url', '') like 'https://%' or
      (coalesce(source->>'url', '') like '/%' and left(source->>'url', 2) not in ('//', '/' || chr(92)))
    )
  ),
  reviewed text not null,
  hash text not null check (hash ~ '^[a-f0-9]{64}$'),
  approved boolean not null default false,
  embedding_model text,
  embedding extensions.vector(768),
  check ((embedding_model is null) = (embedding is null))
);

alter table public.rag_chunks enable row level security;
revoke all on public.rag_chunks from public, anon, authenticated;
grant select, insert, update on public.rag_chunks to authenticated;

create policy rag_read on public.rag_chunks for select to authenticated using (
  approved or exists (select 1 from public.admin_memberships where user_id = auth.uid())
);
create policy rag_insert on public.rag_chunks for insert to authenticated with check (
  exists (select 1 from public.admin_memberships where user_id = auth.uid())
);
create policy rag_update on public.rag_chunks for update to authenticated using (
  exists (select 1 from public.admin_memberships where user_id = auth.uid())
) with check (
  exists (select 1 from public.admin_memberships where user_id = auth.uid())
);

create function public.search_rag_chunks(
  query_embedding extensions.vector(768), embedding_model text, dataset_version text,
  match_count integer, minimum_similarity double precision, match_category text default null
) returns table(id text, topic text, body text, source jsonb, hash text, similarity double precision)
language sql stable security invoker set search_path = public, extensions
as $$
  select chunk.id, chunk.topic, chunk.body, chunk.source, chunk.hash,
         1 - (chunk.embedding <=> $1)
  from public.rag_chunks chunk
  where chunk.approved and chunk.embedding is not null
    and chunk.embedding_model = $2 and chunk.version = $3
    and ($6 is null or chunk.topic = $6)
    and 1 - (chunk.embedding <=> $1) >= greatest(0, least(1, $5))
  order by chunk.embedding <=> $1, chunk.id
  limit greatest(1, least(10, $4));
$$;

revoke all on function public.search_rag_chunks(extensions.vector,text,text,integer,double precision,text)
  from public, anon, authenticated;
grant execute on function public.search_rag_chunks(extensions.vector,text,text,integer,double precision,text)
  to authenticated;

commit;
