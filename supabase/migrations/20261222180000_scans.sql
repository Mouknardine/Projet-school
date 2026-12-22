-- Le tri du soir : une ligne par jour de bourse, avec les mesures de toutes les actions suivies par le bot de trading.
create table if not exists public.scans (
  day     text primary key,
  time    bigint not null,
  status  text   not null,
  market  jsonb,
  rows    jsonb  not null default '[]'::jsonb,
  missing jsonb  not null default '[]'::jsonb
);

-- Comme les autres tables : lisible seulement par le serveur, jamais directement depuis le navigateur.
alter table public.scans enable row level security;
