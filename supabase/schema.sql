-- Torneo de Karate: base en la nube (Supabase).
-- Se pega entero en Supabase → SQL Editor → New query → Run. Se puede volver a correr.
--
-- Modelo: cada notebook guarda todo localmente (IndexedDB) y sincroniza acá.
-- Cada fila guarda el objeto completo de la app en `datos` y la fecha de su última
-- modificación en `actualizado`; gana siempre la versión más reciente.
-- Acceso: cada notebook entra con una sesión anónima y se une a un torneo con
-- su código y su contraseña (función `unirse`). Solo los miembros leen y escriben.
-- La pantalla del público lee `pantallas_publicas` sin sesión (solo nombres, dojos y puntajes).

create extension if not exists pgcrypto with schema extensions;

create table if not exists public.torneos (
  id text primary key,
  codigo text not null unique,
  clave_hash text not null,
  creador uuid not null default auth.uid(),
  actualizado bigint not null,
  datos jsonb not null
);

create table if not exists public.miembros (
  torneo_id text not null references public.torneos (id) on delete cascade,
  usuario uuid not null,
  unido timestamptz not null default now(),
  primary key (torneo_id, usuario)
);

create table if not exists public.categorias (
  id text primary key,
  torneo_id text not null references public.torneos (id) on delete cascade,
  actualizado bigint not null,
  datos jsonb not null
);
create index if not exists categorias_torneo on public.categorias (torneo_id);

create table if not exists public.competidores (
  id text primary key,
  torneo_id text not null references public.torneos (id) on delete cascade,
  actualizado bigint not null,
  datos jsonb not null
);
create index if not exists competidores_torneo on public.competidores (torneo_id);

create table if not exists public.pantallas_publicas (
  torneo_id text not null references public.torneos (id) on delete cascade,
  tatami int not null,
  actualizado bigint not null,
  datos jsonb not null,
  primary key (torneo_id, tatami)
);

-- ───────── Reglas automáticas ─────────

-- Gana la versión más reciente: una escritura más vieja que la guardada se ignora.
create or replace function public.solo_si_es_mas_nuevo() returns trigger language plpgsql as $$
begin
  if new.actualizado < old.actualizado then
    return null;
  end if;
  return new;
end $$;

-- La contraseña viaja dentro de los datos del torneo (solo su hash).
create or replace function public.copiar_clave() returns trigger language plpgsql as $$
begin
  if coalesce(new.datos ->> 'claveHash', '') = '' then
    raise exception 'El torneo necesita contraseña para usar la nube.';
  end if;
  new.clave_hash := new.datos ->> 'claveHash';
  return new;
end $$;

-- Quien crea el torneo queda como miembro.
create or replace function public.agregar_creador() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.miembros (torneo_id, usuario) values (new.id, auth.uid()) on conflict do nothing;
  return new;
end $$;

drop trigger if exists torneos_mas_nuevo on public.torneos;
create trigger torneos_mas_nuevo before update on public.torneos for each row execute function public.solo_si_es_mas_nuevo();
drop trigger if exists torneos_clave on public.torneos;
create trigger torneos_clave before insert or update on public.torneos for each row execute function public.copiar_clave();
drop trigger if exists torneos_creador on public.torneos;
create trigger torneos_creador after insert on public.torneos for each row execute function public.agregar_creador();
drop trigger if exists categorias_mas_nuevo on public.categorias;
create trigger categorias_mas_nuevo before update on public.categorias for each row execute function public.solo_si_es_mas_nuevo();
drop trigger if exists competidores_mas_nuevo on public.competidores;
create trigger competidores_mas_nuevo before update on public.competidores for each row execute function public.solo_si_es_mas_nuevo();
drop trigger if exists pantallas_mas_nuevo on public.pantallas_publicas;
create trigger pantallas_mas_nuevo before update on public.pantallas_publicas for each row execute function public.solo_si_es_mas_nuevo();

-- ───────── Acceso ─────────

create or replace function public.es_miembro(t text) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.miembros m where m.torneo_id = t and m.usuario = auth.uid());
$$;

-- Unirse con código y contraseña. Devuelve el id del torneo.
create or replace function public.unirse(p_codigo text, p_clave text) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare
  t public.torneos;
begin
  if auth.uid() is null then
    raise exception 'Sin sesión.';
  end if;
  select * into t from public.torneos where codigo = upper(trim(p_codigo));
  if t.id is null or encode(extensions.digest(t.id || ':' || p_clave, 'sha256'), 'hex') <> t.clave_hash then
    perform pg_sleep(1); -- frena intentos al azar
    raise exception 'Código o contraseña incorrectos.';
  end if;
  insert into public.miembros (torneo_id, usuario) values (t.id, auth.uid()) on conflict do nothing;
  return t.id;
end $$;

-- Nombre y logos del torneo para la pantalla del público (sin sesión).
create or replace function public.torneo_publico(p_id text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('nombre', datos ->> 'nombre', 'logoDojo', datos ->> 'logoDojo', 'logoTorneo', datos ->> 'logoTorneo')
  from public.torneos where id = p_id;
$$;

-- Los proyectos nuevos de Supabase no dan permisos sobre las tablas por defecto.
-- Igual nadie ve nada que las reglas de abajo (RLS) no permitan.
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on public.torneos, public.categorias, public.competidores, public.pantallas_publicas to authenticated;
grant select on public.miembros to authenticated;
grant select on public.pantallas_publicas to anon;

grant execute on function public.unirse(text, text) to authenticated;
grant execute on function public.torneo_publico(text) to anon, authenticated;
revoke execute on function public.es_miembro(text) from anon;

alter table public.torneos enable row level security;
alter table public.miembros enable row level security;
alter table public.categorias enable row level security;
alter table public.competidores enable row level security;
alter table public.pantallas_publicas enable row level security;

drop policy if exists torneos_leer on public.torneos;
create policy torneos_leer on public.torneos for select to authenticated using (public.es_miembro(id));
drop policy if exists torneos_crear on public.torneos;
create policy torneos_crear on public.torneos for insert to authenticated with check (creador = auth.uid());
drop policy if exists torneos_editar on public.torneos;
create policy torneos_editar on public.torneos for update to authenticated using (public.es_miembro(id)) with check (public.es_miembro(id));

drop policy if exists miembros_leer on public.miembros;
create policy miembros_leer on public.miembros for select to authenticated using (usuario = auth.uid());

drop policy if exists categorias_todo on public.categorias;
create policy categorias_todo on public.categorias for all to authenticated using (public.es_miembro(torneo_id)) with check (public.es_miembro(torneo_id));
drop policy if exists competidores_todo on public.competidores;
create policy competidores_todo on public.competidores for all to authenticated using (public.es_miembro(torneo_id)) with check (public.es_miembro(torneo_id));

drop policy if exists pantallas_leer on public.pantallas_publicas;
create policy pantallas_leer on public.pantallas_publicas for select to anon, authenticated using (true);
drop policy if exists pantallas_escribir on public.pantallas_publicas;
create policy pantallas_escribir on public.pantallas_publicas for insert to authenticated with check (public.es_miembro(torneo_id));
drop policy if exists pantallas_actualizar on public.pantallas_publicas;
create policy pantallas_actualizar on public.pantallas_publicas for update to authenticated using (public.es_miembro(torneo_id)) with check (public.es_miembro(torneo_id));

-- ───────── Tiempo real ─────────

alter table public.categorias replica identity full;
alter table public.competidores replica identity full;

do $$
declare
  t text;
begin
  foreach t in array array['torneos', 'categorias', 'competidores', 'pantallas_publicas'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;
