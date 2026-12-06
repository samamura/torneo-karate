-- Torneo de Karate: base en la nube (Supabase).
-- Se pega entero en Supabase → SQL Editor → New query → Run. Se puede volver a correr.
--
-- Modelo: cada notebook guarda todo localmente (IndexedDB) y sincroniza acá.
-- Cada fila guarda el objeto completo de la app en `datos` y un número de `version`
-- que solo la base incrementa. Las notebooks escriben con `guardar` / `borrar`
-- diciendo de qué versión partieron: si en el medio otra notebook cambió la fila,
-- la escritura se rechaza y la notebook fusiona los dos cambios antes de reintentar.
-- Así no se pierde nada aunque los relojes de las notebooks no coincidan.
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

-- Bases creadas antes del control de versiones.
alter table public.torneos add column if not exists version bigint not null default 1;
alter table public.categorias add column if not exists version bigint not null default 1;
alter table public.competidores add column if not exists version bigint not null default 1;

create table if not exists public.pantallas_publicas (
  torneo_id text not null references public.torneos (id) on delete cascade,
  tatami int not null,
  actualizado bigint not null,
  datos jsonb not null,
  primary key (torneo_id, tatami)
);

-- Historial: copia de cada fila antes de cambiarla o borrarla, para poder recuperarla.
-- Sin referencia a torneos: así sobrevive aunque se borre el torneo.
create table if not exists public.historial (
  id bigint generated always as identity primary key,
  torneo_id text not null,
  tabla text not null,
  fila_id text not null,
  version bigint not null,
  datos jsonb not null,
  borrado boolean not null default false,
  quien uuid default auth.uid(),
  cuando timestamptz not null default now()
);
create index if not exists historial_fila on public.historial (tabla, fila_id, cuando desc);
create index if not exists historial_torneo on public.historial (torneo_id, cuando desc);

-- ───────── Reglas automáticas ─────────

-- Pantalla del público: gana la escritura más reciente (solo la escribe la mesa abierta).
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

drop trigger if exists torneos_mas_nuevo on public.torneos; -- reemplazado por las versiones
drop trigger if exists torneos_clave on public.torneos;
create trigger torneos_clave before insert or update on public.torneos for each row execute function public.copiar_clave();
drop trigger if exists torneos_creador on public.torneos;
create trigger torneos_creador after insert on public.torneos for each row execute function public.agregar_creador();
drop trigger if exists categorias_mas_nuevo on public.categorias;
drop trigger if exists competidores_mas_nuevo on public.competidores;
drop trigger if exists pantallas_mas_nuevo on public.pantallas_publicas;
create trigger pantallas_mas_nuevo before update on public.pantallas_publicas for each row execute function public.solo_si_es_mas_nuevo();

-- Guarda en el historial la versión anterior de la fila. Mientras una mesa carga un
-- combate la fila cambia cada pocos segundos: para no llenar la base se guarda como
-- mucho una copia cada 30 segundos por fila. Las bajas se guardan siempre.
-- Para limpiar lo viejo: delete from public.historial where cuando < now() - interval '90 days';
create or replace function public.guardar_historial() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' then
    if old.datos is not distinct from new.datos then
      return null;
    end if;
    if exists (select 1 from public.historial h
               where h.tabla = tg_table_name and h.fila_id = old.id and h.cuando > now() - interval '30 seconds') then
      return null;
    end if;
  end if;
  insert into public.historial (torneo_id, tabla, fila_id, version, datos, borrado)
  values (coalesce(to_jsonb(old) ->> 'torneo_id', old.id), tg_table_name, old.id, old.version, old.datos, tg_op = 'DELETE');
  return null;
end $$;

drop trigger if exists torneos_historial on public.torneos;
create trigger torneos_historial after update on public.torneos for each row execute function public.guardar_historial();
drop trigger if exists categorias_historial on public.categorias;
create trigger categorias_historial after update or delete on public.categorias for each row execute function public.guardar_historial();
drop trigger if exists competidores_historial on public.competidores;
create trigger competidores_historial after update or delete on public.competidores for each row execute function public.guardar_historial();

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

-- ───────── Escribir con control de versiones ─────────

-- p_filas: [{id, torneoId, base, actualizado, datos}]. base 0 = fila nueva.
-- Devuelve por fila {id, ok: true, version} o {id, ok: false, version, datos} con lo
-- que hay en la nube (version y datos null si la fila no existe).
-- Corre con los permisos de quien llama: las reglas de acceso (RLS) siguen valiendo.
create or replace function public.guardar(p_tabla text, p_filas jsonb) returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  f jsonb;
  res jsonb := '[]'::jsonb;
  v bigint;
  d jsonb;
  n int;
begin
  if p_tabla not in ('torneos', 'categorias', 'competidores') then
    raise exception 'Tabla inválida: %', p_tabla;
  end if;
  for f in select * from jsonb_array_elements(p_filas) loop
    v := null;
    if (f ->> 'base')::bigint = 0 then
      if p_tabla = 'torneos' then
        insert into public.torneos (id, codigo, actualizado, datos, version)
        values (f ->> 'id', f -> 'datos' ->> 'codigoNube', (f ->> 'actualizado')::bigint, f -> 'datos', 1)
        on conflict (id) do nothing;
        -- Sin returning: quien crea el torneo recién queda como miembro después del insert.
        get diagnostics n = row_count;
        if n > 0 then v := 1; end if;
      else
        execute format('insert into public.%I (id, torneo_id, actualizado, datos, version) values ($1, $2, $3, $4, 1)
                        on conflict (id) do nothing returning version', p_tabla)
        into v using f ->> 'id', f ->> 'torneoId', (f ->> 'actualizado')::bigint, f -> 'datos';
      end if;
    else
      execute format('update public.%I set datos = $1, actualizado = $2, version = version + 1
                      where id = $3 and version = $4 returning version', p_tabla)
      into v using f -> 'datos', (f ->> 'actualizado')::bigint, f ->> 'id', (f ->> 'base')::bigint;
    end if;
    if v is not null then
      res := res || jsonb_build_object('id', f ->> 'id', 'ok', true, 'version', v);
    else
      d := null;
      execute format('select version, datos from public.%I where id = $1', p_tabla) into v, d using f ->> 'id';
      res := res || jsonb_build_object('id', f ->> 'id', 'ok', false, 'version', v, 'datos', d);
    end if;
  end loop;
  return res;
end $$;

-- p_items: [{id, base}]. Solo borra si nadie la cambió desde la versión `base`;
-- si ya no estaba, cuenta como borrada.
create or replace function public.borrar(p_tabla text, p_items jsonb) returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  it jsonb;
  res jsonb := '[]'::jsonb;
  v bigint;
  d jsonb;
begin
  if p_tabla not in ('categorias', 'competidores') then
    raise exception 'Tabla inválida: %', p_tabla;
  end if;
  for it in select * from jsonb_array_elements(p_items) loop
    v := null;
    d := null;
    execute format('delete from public.%I where id = $1 and version = $2 returning version', p_tabla)
    into v using it ->> 'id', (it ->> 'base')::bigint;
    if v is null then
      execute format('select version, datos from public.%I where id = $1', p_tabla) into v, d using it ->> 'id';
    end if;
    if d is null then
      res := res || jsonb_build_object('id', it ->> 'id', 'ok', true, 'version', 0);
    else
      res := res || jsonb_build_object('id', it ->> 'id', 'ok', false, 'version', v, 'datos', d);
    end if;
  end loop;
  return res;
end $$;

-- Los proyectos nuevos de Supabase no dan permisos sobre las tablas por defecto.
-- Igual nadie ve nada que las reglas de abajo (RLS) no permitan.
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on public.torneos, public.categorias, public.competidores, public.pantallas_publicas to authenticated;
grant select on public.miembros to authenticated;
grant select on public.historial to authenticated;
grant select on public.pantallas_publicas to anon;

grant execute on function public.unirse(text, text) to authenticated;
grant execute on function public.guardar(text, jsonb) to authenticated;
grant execute on function public.borrar(text, jsonb) to authenticated;
revoke execute on function public.guardar(text, jsonb) from anon, public;
revoke execute on function public.borrar(text, jsonb) from anon, public;
grant execute on function public.torneo_publico(text) to anon, authenticated;
revoke execute on function public.es_miembro(text) from anon;

alter table public.torneos enable row level security;
alter table public.miembros enable row level security;
alter table public.categorias enable row level security;
alter table public.competidores enable row level security;
alter table public.pantallas_publicas enable row level security;
alter table public.historial enable row level security;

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

-- El historial solo se lee: lo escribe la base sola (guardar_historial).
drop policy if exists historial_leer on public.historial;
create policy historial_leer on public.historial for select to authenticated using (public.es_miembro(torneo_id));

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
