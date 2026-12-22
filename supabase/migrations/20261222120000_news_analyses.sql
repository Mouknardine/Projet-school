-- L'analyse des news : une ligne par soir, avec tout ce qui a été envoyé au modèle et ce qu'il a répondu.
create table if not exists news_analyses (
  day        text primary key,
  time       bigint           not null,
  status     text             not null,
  model      text             not null,
  attempts   integer          not null default 1,
  news       jsonb            not null default '[]'::jsonb,
  warnings   jsonb            not null default '[]'::jsonb,
  notes      jsonb            not null default '[]'::jsonb,
  question   text,
  answer     text,
  tokens_in  integer          not null default 0,
  tokens_out integer          not null default 0,
  cost_chf   double precision,
  error      text
);

-- Accessible seulement au serveur, comme les autres tables.
alter table news_analyses enable row level security;
