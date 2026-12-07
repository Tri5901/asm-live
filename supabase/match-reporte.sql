-- Matchs reportés (07/12, D – LoireAuxence BCM du 06/12 « REPORTÉ » sur la FFF, sans nouvelle date) :
-- matches.reporte = vrai tant que la nouvelle date n'est pas connue. Le match quitte « À venir » dans l'appli
-- (rubrique « Reportés ») et ne déclenche plus aucune notification automatique (rappels de compo, compo publiée,
-- pas de responsable score, convocations, officiels). Il redevient normal dès que sa date change (trigger).
-- Posé par la vérification FFF (maj_matchs type « reporte ») ou à la main par un responsable (Gérer › Modifier les infos).
alter table public.matches add column if not exists reporte boolean not null default false;

-- nouvelle date (FFF ou saisie dans l'appli) : le match n'est plus « reporté », sauf si on le redemande dans la même modification
create or replace function public.matches_reporte_date()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.kickoff is distinct from old.kickoff and new.reporte is not distinct from old.reporte then new.reporte := false; end if;
  return new;
end $$;
revoke all on function public.matches_reporte_date() from public, anon, authenticated;
drop trigger if exists matches_b_reporte_date on public.matches;
create trigger matches_b_reporte_date before update of kickoff on public.matches
  for each row execute function public.matches_reporte_date();

-- remplacement dans le texte d'une fonction existante, avec le nombre d'occurrences attendu (sinon tout est annulé)
create function pg_temp.remplacer(p_fn regprocedure, p_avant text, p_apres text, p_nb int) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn); n int;
begin
  if position(p_apres in d) > 0 then return; end if;   -- déjà fait
  n := (length(d) - length(replace(d, p_avant, ''))) / length(p_avant);
  if n <> p_nb then raise exception '% : % occurrence(s) de « % » au lieu de %', p_fn, n, p_avant, p_nb; end if;
  execute replace(d, p_avant, p_apres);
end $$;

-- un responsable score ne change pas l'état « reporté » (réservé aux responsables de l'équipe, admins et scripts)
select pg_temp.remplacer('public.matches_garde_responsable()', 'new.lieu := old.lieu; new.adresse := old.adresse;',
  'new.lieu := old.lieu; new.adresse := old.adresse; new.reporte := old.reporte;', 1);

-- vérification FFF : type « reporte » ({ id, reporte: true|false }), seulement sur un match pas commencé
select pg_temp.remplacer('public.maj_matchs(text, jsonb)', $a$elsif x->>'type' = 'logo' then$a$,
  $b$elsif x->>'type' = 'reporte' then update matches set reporte = (x->>'reporte')::boolean where id = (x->>'id')::uuid and status = 'prevu' and x->>'reporte' in ('true', 'false') and reporte is distinct from (x->>'reporte')::boolean; get diagnostics k = row_count; elsif x->>'type' = 'logo' then$b$, 1);

-- plus de notifications automatiques pour un match reporté
select pg_temp.remplacer('public.compo_targets(text)', $a$where x.status = 'prevu' and x.kickoff > now()$a$,
  $b$where x.status = 'prevu' and not x.reporte and x.kickoff > now()$b$, 1);
select pg_temp.remplacer('public.compo_publique_targets(text)', $a$where x.status = 'prevu' and x.compo_notif_at is null$a$,
  $b$where x.status = 'prevu' and not x.reporte and x.compo_notif_at is null$b$, 1);
select pg_temp.remplacer('public.alerte_score_targets(text)', $a$where status = 'prevu' and delegue_id is null$a$,
  $b$where status = 'prevu' and not reporte and delegue_id is null$b$, 1);
select pg_temp.remplacer('public.convoc_targets(text, uuid[])', $a$x.convoc_notif_at is null and x.status = 'prevu'$a$,
  $b$x.convoc_notif_at is null and x.status = 'prevu' and not x.reporte$b$, 1);
-- officiels : ni relance « tes dispos du week-end » ni rappel de la veille, et le match sort de la page Officiels
select pg_temp.remplacer('public.officiels_auto_targets(text)', $a$m.status = 'prevu'$a$,
  $b$m.status = 'prevu' and not m.reporte$b$, 2);
select pg_temp.remplacer('public.officiels_semaine(date)', $a$m.status = 'prevu'$a$,
  $b$m.status = 'prevu' and not m.reporte$b$, 1);

-- D – LoireAuxence BCM (District 4 · J9) du 06/12 : reporté sur la FFF, nouvelle date pas encore fixée
update public.matches set reporte = true where id = 'c5bf7268-4736-48e3-9047-4884d6937b6e' and status = 'prevu';

-- contrôle
select (select count(*) from matches where reporte) as reportes,
       (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and prosrc like '%reporte%') as fonctions;
