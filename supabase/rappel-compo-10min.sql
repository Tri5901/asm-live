-- Rappel de compo toutes les 10 min (Tristan, 29/11) : dans l'heure avant le coup d'envoi, tant que la compo n'est pas
-- complète (assez de titulaires numérotés, tout le monde numéroté : compo_complete), les responsables de l'équipe reçoivent
-- un rappel toutes les 10 min. Uniquement les responsables d'équipe (plus le responsable score ni les admins à leur place).
-- Avant : un seul rappel, entre 20 et 5 min avant le match.
-- Le minuteur alerte-score passe toutes les 10 min le week-end (et chaque minute dans certains cas) : 9 min d'écart minimum.
-- Même adresse de notification à chaque rappel : le nouveau remplace l'ancien sur le téléphone (il vibre quand même).
create or replace function public.compo_targets(p_cle text)
returns table(endpoint text, p256dh text, auth text, titre text, texte text, url text)
language plpgsql security definer set search_path = public, extensions as $$
declare m record; v_rosters jsonb; v_roster jsonb; v_total int; v_sans int; v_tit int; v_besoin int; v_titre text; v_texte text;
begin
  if encode(digest(p_cle, 'sha256'), 'hex') is distinct from (select hash from app_secrets where name = 'alerte') then
    raise exception 'clé invalide';
  end if;
  for m in select x.id, x.equipe, x.home_name, x.away_name, x.kickoff, x.club_side, x.rosters, x.compo_cachee
             from matches x
            where x.status = 'prevu' and not x.reporte and x.kickoff > now() and x.kickoff <= now() + interval '1 hour'
              and (x.compo_rappel_at is null or x.compo_rappel_at <= now() - interval '9 minutes') loop
    v_rosters := coalesce(case when m.compo_cachee then (select p.rosters from compos_privees p where p.match_id = m.id) end, m.rosters);
    if public.compo_complete(v_rosters, m.club_side, m.equipe) then continue; end if;   -- compo complète : pas de rappel
    v_roster := case when jsonb_typeof(v_rosters -> coalesce(m.club_side, 'H')) = 'array' then v_rosters -> coalesce(m.club_side, 'H') else '[]'::jsonb end;
    select count(*), count(*) filter (where coalesce(trim(j->>'n'), '') = ''),
           count(*) filter (where not coalesce((j->>'sub')::boolean, false) and coalesce(trim(j->>'n'), '') <> '')
      into v_total, v_sans, v_tit
      from jsonb_array_elements(v_roster) j where coalesce(trim(j->>'name'), '') <> '' or coalesce(trim(j->>'n'), '') <> '';
    v_besoin := coalesce((select joueurs from equipes where id = m.equipe), 11);
    update matches set compo_rappel_at = now() where id = m.id;
    v_titre := case when v_total = 0 then '📋 Compo pas encore saisie'
                    when v_sans > 0 then '🔢 Numéros manquants dans la compo'
                    else '📋 Compo incomplète' end
               || ' · ' || m.home_name || ' – ' || m.away_name;
    v_texte := 'Coup d''envoi à ' || to_char(m.kickoff at time zone 'Europe/Paris', 'HH24"h"MI') || ' : '
               || case when v_total = 0 then 'saisis la compo avec les numéros des joueurs.'
                       when v_sans > 0 then v_sans || ' joueur' || case when v_sans > 1 then 's' else '' end || ' sans numéro, ajoute-les avant le match.'
                       else v_tit || ' titulaire' || case when v_tit > 1 then 's' else '' end || ' sur ' || v_besoin || ', complète la compo.' end
               || ' Rappel toutes les 10 min jusqu''à ce qu''elle soit complète.';
    return query select distinct on (s.endpoint) s.endpoint, s.p256dh, s.auth, v_titre, v_texte, ('/#/gerer/' || m.id::text || '/compo')::text
      from push_subscriptions s join profiles p on p.id = coalesce(s.user_id, s.admin_id)
      where p.role in ('delegue', 'admin')
        and (m.equipe = any(p.equipes) or exists (select 1 from equipes e where e.id = m.equipe and e.categorie = any(p.categories)));
  end loop;
end $$;
revoke all on function public.compo_targets(text) from public;
grant execute on function public.compo_targets(text) to anon, authenticated;
select 'ok' as rappel_compo_10min;
