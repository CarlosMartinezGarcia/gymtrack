-- Deja que GymTrack apunte en Prime las calorías de cada entreno, con la misma clave que ya usa para leer el peso.
-- Se ejecuta en el proyecto de Supabase de PRIME (no en el de GymTrack), después de prime-pesos.sql: SQL Editor > New query > pegar entero > Run.
-- La clave solo permite eso: escribir hora, duración y calorías de los entrenos en un único registro. No da acceso a nada más.
-- Se puede ejecutar otra vez sin problema.

-- datos = {"AAAA-MM-DD": [{ini, fin, kcal, min}]}; una lista vacía borra los entrenos de ese día. false = clave incorrecta.
create or replace function public.prime_gym(clave text, datos jsonb)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  u uuid;
  limpio jsonb;
begin
  select l.user_id into u from public.prime_lectura_peso l where l.token = clave;
  if u is null then return false; end if;
  if datos is null or jsonb_typeof(datos) <> 'object' or length(datos::text) > 500000 then raise exception 'datos no validos'; end if;
  -- solo pasan fechas y números: cualquier otra cosa se descarta
  select coalesce(jsonb_object_agg(d.key, (
    select coalesce(jsonb_agg(jsonb_build_object('ini', e->'ini', 'fin', e->'fin', 'kcal', e->'kcal', 'min', e->'min') order by (e->>'ini')::numeric), '[]'::jsonb)
    from jsonb_array_elements(d.value) e
    where jsonb_typeof(e->'ini') = 'number' and jsonb_typeof(e->'fin') = 'number' and jsonb_typeof(e->'kcal') = 'number' and jsonb_typeof(e->'min') = 'number'
  )), '{}'::jsonb) into limpio
  from jsonb_each(case when jsonb_typeof(datos) = 'object' then datos else '{}'::jsonb end) d
  where d.key ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' and jsonb_typeof(d.value) = 'array';
  insert into public.prime_docs as p (user_id, col, id, data) values (u, 'gym', 'gymtrack', limpio)
    on conflict (user_id, col, id) do update set data = p.data || excluded.data, updated_at = now();
  return true;
end;
$$;
revoke all on function public.prime_gym(text, jsonb) from public;
grant execute on function public.prime_gym(text, jsonb) to anon;

notify pgrst, 'reload schema';
select 'Listo: GymTrack ya puede enviar las calorías' as resultado;
