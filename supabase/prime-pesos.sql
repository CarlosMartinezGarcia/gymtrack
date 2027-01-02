-- Deja que GymTrack lea SOLO la fecha y el peso de los días de Prime, con una clave propia.
-- Se ejecuta en el proyecto de Supabase de PRIME (no en el de GymTrack): SQL Editor > New query > pegar entero > Run.
-- Al final muestra la clave: cópiala en GymTrack > Configuración > Conexión con Prime.
-- Se puede ejecutar otra vez sin problema: la clave no cambia.
create table if not exists public.prime_lectura_peso (token text primary key, user_id uuid not null unique references auth.users(id) on delete cascade);
alter table public.prime_lectura_peso enable row level security; -- sin políticas: nadie la lee desde fuera
revoke all on table public.prime_lectura_peso from anon, authenticated;

-- Cuenta de Prime: la primera que se creó, igual que en la clave del aviso diario.
insert into public.prime_lectura_peso (token, user_id)
  select replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''), id
  from auth.users order by created_at limit 1
  on conflict do nothing;

-- null = clave incorrecta; [] = clave buena sin pesajes.
create or replace function public.prime_pesos(clave text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select (
    select coalesce(jsonb_agg(jsonb_build_object('fecha', p.id, 'kg', p.kg) order by p.id), '[]'::jsonb)
    from (
      select d.id, case when replace(d.data->>'peso', ',', '.') ~ '^[0-9]{2,3}(\.[0-9]+)?$'
                        then replace(d.data->>'peso', ',', '.')::numeric end as kg
      from public.prime_docs d
      where d.user_id = l.user_id and d.col = 'dias'
    ) p where p.kg is not null
  )
  from public.prime_lectura_peso l where l.token = clave;
$$;
revoke all on function public.prime_pesos(text) from public;
grant execute on function public.prime_pesos(text) to anon;

notify pgrst, 'reload schema';
select token as "clave para GymTrack" from public.prime_lectura_peso;
