-- Individual animal re-identification storage (pgvector + MegaDescriptor-L-384 embeddings).
create extension if not exists vector with schema extensions;

create table if not exists public.report_embeddings (
  report_id  uuid primary key references public.reports(id) on delete cascade,
  embedding  extensions.vector(1536) not null,
  model      text not null default 'BVRA/MegaDescriptor-L-384',
  created_at timestamptz not null default now()
);
alter table public.report_embeddings enable row level security;
revoke all on public.report_embeddings from anon, authenticated;

-- Researcher-only cosine similarity lookup for potential returning individuals (same taxon group).
create or replace function public.match_individual_animal(
  p_embedding extensions.vector(1536),
  p_taxon_group text,
  p_limit int default 3,
  p_exclude_report_id uuid default null
) returns table (
  report_id uuid,
  organism_id text,
  species_label text,
  site_name text,
  captured_at timestamptz,
  similarity double precision
)
language sql stable security definer set search_path = '' as $$
  select r.id as report_id,
         r.organism_id,
         coalesce(r.expert_choice, r.user_choice, r.species_text, r.taxon_group) as species_label,
         s.name_en as site_name,
         r.captured_at,
         1 - (e.embedding operator(extensions.<=>) p_embedding) as similarity
  from public.report_embeddings e
  join public.reports r on r.id = e.report_id
  left join public.sites s on s.id = r.site_id
  where public.is_researcher()
    and r.kind = 'sighting'
    and r.status <> 'hidden'
    and r.taxon_group = p_taxon_group
    and r.organism_id is not null
    and (p_exclude_report_id is null or r.id <> p_exclude_report_id)
  order by e.embedding operator(extensions.<=>) p_embedding
  limit greatest(1, least(p_limit, 10))
$$;

revoke execute on function public.match_individual_animal(extensions.vector, text, int, uuid) from public, anon;
grant  execute on function public.match_individual_animal(extensions.vector, text, int, uuid) to authenticated;
