-- NOTRE compo et NOS remplacements repris de la feuille de match FFF, après le match (Tristan, 29/11 : « la feuille FFF fait foi »).
-- Cas de la D du 15/11 : deux convoqués étaient montés en C, deux autres joueurs les ont remplacés, et la tâche du dimanche
-- ne savait que mettre des numéros sur les joueurs déjà présents. C'est scripts/compo-nous-fff.js qui compare notre compo
-- avec la feuille (ajouts, joueurs sans numéro qui n'ont pas joué, homonymes départagés par l'historique) ; cette fonction
-- ne fait qu'écrire :
--   - notre compo (match terminé, compo pas cachée), en gardant les autres champs de chaque joueur ;
--   - nos remplacements, SEULEMENT si aucun n'a été saisi pour ce match.
-- Jamais les buts, les cartons, ni l'équipe adverse. Clé des classements.
create or replace function public.compo_fff(p_secret text, p_match uuid, p_roster jsonb, p_subs jsonb, p_source text default null)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare v_side text; nc int := 0; ns int := 0; s jsonb; v_min text; v_sort numeric;
begin
  if encode(digest(p_secret, 'sha256'), 'hex') is distinct from (select hash from app_secrets where name = 'classements') then
    raise exception 'clé invalide';
  end if;
  select club_side into v_side from matches where id = p_match and status = 'termine' and not coalesce(compo_cachee, false);
  if v_side is null then return jsonb_build_object('compo', 0, 'remplacements', 0, 'info', 'match non terminé ou compo cachée'); end if;

  if jsonb_typeof(p_roster) = 'array' and jsonb_array_length(p_roster) between 1 and 30 then
    if exists (select 1 from jsonb_array_elements(p_roster) j
                where jsonb_typeof(j) <> 'object' or coalesce(trim(j->>'name'), '') = '' or length(j->>'name') > 60
                   or coalesce(j->>'n', '') !~ '^(\d{1,3})?$') then
      raise exception 'compo invalide';
    end if;
    update matches set rosters = jsonb_set(coalesce(rosters, '{"H":[],"A":[]}'::jsonb), array[v_side],
        (select jsonb_agg(x.j || jsonb_build_object('n', coalesce(x.j->>'n', ''), 'name', trim(x.j->>'name'),
                                                   'sub', coalesce((x.j->>'sub')::boolean, false)) order by x.o)
           from jsonb_array_elements(p_roster) with ordinality x(j, o))),
        compo_source = coalesce(nullif(left(p_source, 120), ''), compo_source)
     where id = p_match;
    get diagnostics nc = row_count;
  end if;

  if jsonb_typeof(p_subs) = 'array'
     and not exists (select 1 from events where match_id = p_match and t = v_side and k = 'sub') then
    for s in select * from jsonb_array_elements(p_subs) loop
      v_min := s->>'min';
      if coalesce(v_min, '') !~ '^\d{1,3}(\+\d{1,2})?''$' or coalesce(s->>'in_n', '') !~ '^\d{1,3}$'
         or coalesce(s->>'out_n', '') !~ '^\d{1,3}$' or coalesce(s->>'p', '') not in ('1', '2') then continue; end if;
      v_sort := (regexp_match(v_min, '^(\d+)'))[1]::numeric + coalesce((regexp_match(v_min, '\+(\d+)'))[1]::numeric / 100, 0);
      insert into events (id, match_id, t, k, out_n, in_n, min, sort, p, created_by)
      values (gen_random_uuid(), p_match, v_side, 'sub', s->>'out_n', s->>'in_n', v_min, v_sort, (s->>'p')::int,
              (select id from profiles where proprietaire limit 1));
      ns := ns + 1;
    end loop;
  end if;
  return jsonb_build_object('compo', nc, 'remplacements', ns);
end $$;
revoke all on function public.compo_fff(text, uuid, jsonb, jsonb, text) from public;
grant execute on function public.compo_fff(text, uuid, jsonb, jsonb, text) to anon, authenticated;
select 'ok' as compo_fff;
