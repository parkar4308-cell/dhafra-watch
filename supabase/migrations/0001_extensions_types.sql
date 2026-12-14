create extension if not exists postgis with schema extensions;

create type public.app_role       as enum ('member','researcher','moderator','admin');
create type public.report_kind    as enum ('litter','sighting');
create type public.report_status  as enum ('new','confirmed','closed','hidden');
create type public.trip_result    as enum ('open','pass','fail','needs_check','expired');
create type public.record_quality as enum ('casual','needs_id','reviewed');
