-- RWA — Supabase schema（PRD §7 / W6 同步）
--
-- 本地 SQLite 係 source of truth；呢度只係備份同跨機同步。
-- 每張表都有 RLS，按 auth.uid() 隔離 —— 單人 app 都要，防止 anon key 洩漏變成全庫可讀。

create extension if not exists vector;

create table if not exists ideas (
  id text primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null,
  body text not null default '',
  status text not null default 'active',
  color_tag text not null default 'default',
  audio_path text,
  audio_ms integer,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  last_activity_at timestamptz not null,
  last_seen_at timestamptz,
  -- W5+：語意檢索候選卡，取代 src/ai/claude.ts 入面嘅關鍵詞版本
  embedding vector(1536),
  synced_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists updates (
  id text primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  idea_id text not null references ideas(id) on delete cascade,
  title text not null,
  body text not null default '',
  source_fragment_id text,
  state text not null default 'unread',
  created_at timestamptz not null,
  updated_at timestamptz not null,
  synced_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists idea_day_activity (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  idea_id text not null references ideas(id) on delete cascade,
  local_date date not null,
  kind text not null,
  primary key (idea_id, local_date)
);

create table if not exists fragments (
  id text primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  capture_id text,
  order_index integer not null,
  title text not null default '',
  body text not null default '',
  edited_by_user boolean not null default false,
  audio_path text,
  audio_ms integer,
  state text not null default 'inbox',
  created_at timestamptz not null,
  synced_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists captures (
  id text primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  mode text not null,
  audio_path text,
  duration_ms integer,
  transcript_raw text,
  transcript_cleaned text,
  asr_provider text,
  state text not null default 'draft',
  created_at timestamptz not null,
  synced_at timestamptz not null default now()
);

-- dogfood 指標（PRD §11）：override 率 = AI 準唔準嘅直接量度
create table if not exists merge_decisions (
  id text primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  fragment_id text not null,
  suggested_action text not null,
  suggested_target_id text,
  confidence real not null,
  final_action text not null,
  final_target_id text,
  user_overrode boolean not null default false,
  created_at timestamptz not null
);

create index if not exists idx_ideas_activity on ideas (user_id, last_activity_at desc);
create index if not exists idx_updates_idea on updates (idea_id);
create index if not exists idx_activity_date on idea_day_activity (user_id, local_date);
create index if not exists idx_fragments_state on fragments (user_id, state, order_index);

-- 語意檢索用（W5+）。資料少過幾千張卡嘅時候 seq scan 都夠快，index 遲啲先建。
-- create index on ideas using ivfflat (embedding vector_cosine_ops) with (lists = 100);

-- ---------------------------------------------------------------- RLS

do $$
declare t text;
begin
  foreach t in array array[
    'ideas', 'updates', 'idea_day_activity', 'fragments', 'captures', 'merge_decisions'
  ] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists own_rows on %I', t);
    execute format(
      'create policy own_rows on %I for all using (user_id = auth.uid()) with check (user_id = auth.uid())',
      t
    );
  end loop;
end $$;

-- 錄音檔 bucket（私有；預設只存本地，用戶開咗同步先上傳）
insert into storage.buckets (id, name, public)
values ('recordings', 'recordings', false)
on conflict (id) do nothing;

drop policy if exists own_recordings on storage.objects;
create policy own_recordings on storage.objects for all
  using (bucket_id = 'recordings' and owner = auth.uid())
  with check (bucket_id = 'recordings' and owner = auth.uid());
