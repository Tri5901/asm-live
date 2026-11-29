-- Audit sécurité du 29/11 (vidéo « ce qu'un hacker teste ») : corrections côté base.
-- À lancer en une fois dans le SQL Editor.

-- 1. Responsable score : il saisit le match, mais ne peut plus en changer l'équipe, le côté, les liens FFF, le logo adverse,
--    la visibilité de la compo, la durée de mi-temps, le lieu ni les officiels (avant : un compte tout neuf devenu responsable
--    score pouvait passer un match de jeunes dans une équipe non anonyme et rendre la compo publique).
--    Il peut seulement se donner un match libre (demander_score) ou le rendre. Les valeurs interdites sont remises telles quelles.
create or replace function public.matches_garde_responsable()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- minuteurs et scripts (clé secrète, sans compte), admins et responsables de l'équipe : pas de limite
  if auth.uid() is null or public.is_team_manager(old.equipe) then return new; end if;
  new.equipe := old.equipe; new.club_side := old.club_side; new.half := old.half;
  new.fff_id := old.fff_id; new.fff_match := old.fff_match; new.opp_logo := old.opp_logo; new.opp_niveau := old.opp_niveau;
  new.compo_cachee := old.compo_cachee; new.created_by := old.created_by; new.adv_infos := old.adv_infos;
  new.lieu := old.lieu; new.adresse := old.adresse;
  -- désignation des officiels : faite par le staff de n'importe quelle équipe (officiels_set_designation)
  if not public.is_staff() then new.officiels := old.officiels; end if;
  if new.delegue_id is distinct from old.delegue_id
     and not ((old.delegue_id is null and new.delegue_id = auth.uid()) or (old.delegue_id = auth.uid() and new.delegue_id is null)) then
    new.delegue_id := old.delegue_id; new.delegue_nom := old.delegue_nom;
  end if;
  if new.delegue_nom is distinct from old.delegue_nom and new.delegue_id is distinct from auth.uid() then
    new.delegue_nom := old.delegue_nom;
  end if;
  return new;
end $$;
revoke all on function public.matches_garde_responsable() from public, anon, authenticated;
-- nom en « matches_a… » : passe avant matches_rosters_audit, matches_zz_compo_cachee et matches_zzz_terrain_auto
drop trigger if exists matches_a_garde_responsable on public.matches;
create trigger matches_a_garde_responsable before update on public.matches
  for each row execute function public.matches_garde_responsable();

-- 2. Matchs de jeunes (catégories anonymes) : un compte pas encore validé par un admin ne devient plus responsable score
--    tout seul à moins d'1 h du coup d'envoi ; sa demande attend l'accord d'un responsable (il verrait sinon la compo des mineurs).
create or replace function public.demander_score(p_match uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_nom text; v_id uuid; m matches; v_auto boolean;
begin
  select nom into v_nom from profiles where id = auth.uid() and role in ('joueur', 'supporter', 'dirigeant', 'delegue', 'admin');
  if not found then raise exception 'réservé aux membres du club'; end if;
  select * into m from matches where id = p_match and status <> 'termine' and delegue_id is null;
  if not found then raise exception 'ce match a déjà un responsable score'; end if;
  v_nom := coalesce(nullif(v_nom, ''), 'Sans nom');
  select id into v_id from demandes_score where match_id = p_match and user_id = auth.uid() and statut = 'attente';
  v_auto := not exists (select 1 from equipes e where e.id = m.equipe and e.anonyme)
            or exists (select 1 from profiles where id = auth.uid() and not a_confirmer);
  -- moins d'1 h avant le coup d'envoi, ou match commencé : responsable score tout de suite
  if v_auto and (m.status <> 'prevu' or now() >= m.kickoff - interval '1 hour') then
    update matches set delegue_id = auth.uid(), delegue_nom = v_nom where id = p_match and delegue_id is null and status <> 'termine';
    if not found then raise exception 'ce match a déjà un responsable score'; end if;
    if v_id is null then
      insert into demandes_score(match_id, user_id, nom, statut, auto, decide_at) values (p_match, auth.uid(), v_nom, 'acceptee', true, now()) returning id into v_id;
    else
      update demandes_score set statut = 'acceptee', auto = true, decide_at = now(), notifie_at = null where id = v_id;
    end if;
    update demandes_score set statut = 'refusee', decide_at = now() where match_id = p_match and statut = 'attente';
    return v_id;
  end if;
  if v_id is not null then return v_id; end if;
  insert into demandes_score(match_id, user_id, nom) values (p_match, auth.uid(), v_nom) returning id into v_id;
  return v_id;
end $$;
revoke all on function public.demander_score(uuid) from public, anon, authenticated;
grant execute on function public.demander_score(uuid) to authenticated;

-- 3. Réinitialisation du mot de passe par un admin : un mot de passe provisoire tiré au hasard (montré à l'admin),
--    au lieu de l'adresse e-mail (que n'importe qui connaissant l'adresse pouvait utiliser avant la personne).
drop function if exists public.admin_reset_mdp(uuid);
create function public.admin_reset_mdp(p_id uuid)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare a text := 'abcdefghjkmnpqrstuvwxyz23456789'; b bytea := extensions.gen_random_bytes(8); v text := ''; i int;
begin
  if not public.is_admin() then raise exception 'réservé aux admins'; end if;
  for i in 0..7 loop
    v := v || substr(a, 1 + get_byte(b, i) % length(a), 1);
    if i = 3 then v := v || '-'; end if;
  end loop;
  v := 'asm-' || v;
  update auth.users set encrypted_password = extensions.crypt(v, extensions.gen_salt('bf', 10)), updated_at = now()
   where id = p_id and coalesce(email, '') <> '';
  if not found then raise exception 'compte sans adresse e-mail'; end if;
  update profiles set mdp_a_changer = true where id = p_id;
  return v;
end $$;
revoke all on function public.admin_reset_mdp(uuid) from public, anon, authenticated;
grant execute on function public.admin_reset_mdp(uuid) to authenticated;

-- 4. Abonnements aux notifications des admins : plus personne d'autre que l'admin lui-même ne peut les supprimer
--    ni les remplacer en connaissant leur adresse (avant : un appel anonyme suffisait).
create or replace function public.push_subscribe(p_endpoint text, p_p256dh text, p_auth text, p_equipes integer[], p_admin boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare v_admin uuid := case when p_admin and public.is_admin() then auth.uid() else null end;
        v_proprio uuid;
begin
  if p_endpoint !~ '^https://' or length(p_endpoint) > 1000 or length(p_p256dh) > 200 or length(p_auth) > 100 then
    raise exception 'abonnement invalide';
  end if;
  select admin_id into v_proprio from push_subscriptions where endpoint = p_endpoint;
  if v_proprio is not null and v_proprio is distinct from auth.uid() and not public.is_admin() then return; end if;
  p_equipes := coalesce(p_equipes, '{}');
  if cardinality(p_equipes) = 0 and v_admin is null then
    delete from push_subscriptions where endpoint = p_endpoint; return;
  end if;
  if exists (select 1 from unnest(p_equipes) e where not exists (select 1 from equipes q where q.id = e)) then raise exception 'équipe invalide'; end if;
  insert into push_subscriptions(endpoint, p256dh, auth, equipes, admin_id, user_id) values (p_endpoint, p_p256dh, p_auth, p_equipes, v_admin, auth.uid())
  on conflict (endpoint) do update set p256dh = excluded.p256dh, auth = excluded.auth, equipes = excluded.equipes, admin_id = excluded.admin_id,
    user_id = excluded.user_id, updated_at = now();
end $$;
revoke all on function public.push_subscribe(text, text, text, integer[], boolean) from public;
grant execute on function public.push_subscribe(text, text, text, integer[], boolean) to anon, authenticated;

-- 5. Photos : seulement des images (jpeg, png, webp) de 5 Mo maximum, même envoyées en dehors de l'appli.
update storage.buckets set allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'], file_size_limit = 5242880
 where id = 'photos';

-- 6. Longueurs maximales (textes saisis qui s'affichent chez tout le monde) ; « not valid » : l'existant n'est pas recontrôlé.
alter table public.profiles drop constraint if exists profiles_nom_longueur;
alter table public.profiles add constraint profiles_nom_longueur check (char_length(nom) <= 80) not valid;
alter table public.events drop constraint if exists events_longueurs;
alter table public.events add constraint events_longueurs
  check (char_length(coalesce(n, '')) <= 12 and char_length(coalesce(out_n, '')) <= 12 and char_length(coalesce(in_n, '')) <= 12
         and char_length(coalesce(min, '')) <= 12) not valid;
alter table public.matches drop constraint if exists matches_longueurs;
alter table public.matches add constraint matches_longueurs
  check (char_length(home_name) <= 120 and char_length(away_name) <= 120 and char_length(competition) <= 160
         and char_length(coalesce(delegue_nom, '')) <= 80) not valid;

-- 7. Droits inutiles sur les tables (les règles RLS bloquaient déjà ; on retire aussi le droit de vider une table)
do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('revoke truncate, trigger, references on public.%I from anon, authenticated', t);
  end loop;
end $$;

select 'ok' as securite_2911;
