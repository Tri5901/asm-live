-- Rattrapage des notifications de but / carton chaque minute le week-end (29/11) :
-- le minuteur « debut-match » n'appelait plus l'API que pour un début de match ou une compo à annoncer ;
-- un but resté en attente (téléphone du responsable score verrouillé avant l'envoi) partait seulement au passage des 10 min.
-- On ajoute la condition « un but ou un carton attend depuis plus de 25 s » (mêmes règles que notif_retard).
select cron.alter_job(j.jobid, command := rtrim(rtrim(j.command), ';')
  || $w$ or exists (select 1 from public.events e join public.matches m on m.id = e.match_id
    where e.k in ('goal', 'yellow', 'white', 'red') and e.notified_at is null and m.status = 'direct'
      and e.created_at < now() - interval '25 seconds' and e.created_at > now() - interval '20 minutes')$w$)
  from cron.job j where j.jobname = 'debut-match' and strpos(j.command, 'where exists') > 0 and strpos(j.command, 'e.notified_at is null') = 0;

-- contrôle : horaire et conditions du minuteur (sans la clé)
select jobname, schedule, active, substr(command, strpos(command, 'where exists')) as conditions
  from cron.job where jobname = 'debut-match';
