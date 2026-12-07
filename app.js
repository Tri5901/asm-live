// AS Mésanger – Matchs en direct
// Vue publique (liste, direct, stats) + espace délégué (saisie du match, compositions, photo de la feuille).
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.117.2/+esm';
import { SUPABASE_URL, SUPABASE_KEY, VAPID_PUBLIC } from './config.js';

const CLUB = 'AS Mésanger';
// Équipes du club, rangées par catégorie (table « equipes » de la base ; liste de secours ci-dessous).
// Ajouter une catégorie = ajouter des lignes dans la base : tout le site s'adapte.
const EQUIPES_DEFAUT = ['A', 'B', 'C', 'D', 'E'].map((c, i) => ({ id: i + 1, categorie: 'Senior M', cat_ordre: 1, ordre: i + 1, nom: 'Senior ' + c, court: c, nom_club: CLUB + ' ' + c }));
let EQUIPES = [], TEAMS = [], CATS = [], EQUIPES_BRUT = null;
// catégories cachées (page Admin › Catégories) : cachées à tous, admins compris ; un admin peut les afficher avec la
// pastille « 👁 Masquées » (Tristan, 25/10), elles sont alors marquées « masquée ». Le compte est lu dans la copie locale
// (setEquipes sert avant le chargement du profil), puis la liste est refaite après la connexion
const adminLocal = () => { const p = lsGet('asm-profile', null); return !!p && (p.role === 'admin' || (Array.isArray(p.roles) && p.roles.includes('admin'))); };
const voirMasquees = () => adminLocal() && !!lsGet('asm-voir-masquees', false);
function setEquipes(list){
  EQUIPES_BRUT = list;
  const adm = voirMasquees();
  EQUIPES = (Array.isArray(list) && list.length ? list : EQUIPES_DEFAUT).filter(e => e.actif !== false || adm)
    .sort((a, b) => a.cat_ordre - b.cat_ordre || a.ordre - b.ordre);
  TEAMS = EQUIPES.map(e => e.id);
  CATS = [...new Set(EQUIPES.map(e => e.categorie))];
}
// équipe inconnue (catégorie cachée pour ce visiteur) : traitée comme anonyme
const teamOf = n => EQUIPES.find(e => e.id === (n || 1)) || { id: n, categorie: '?', nom: 'Équipe ' + n, court: String(n), nom_club: CLUB, anonyme: true };
const masquee = n => teamOf(n).actif === false;
const catMasquee = c => { const l = catTeams(c); return l.length > 0 && l.every(masquee); };
// catégorie anonymisée (jeunes) : aucun joueur n'est montré au public, seulement les résultats de l'équipe ;
// ceux qui gèrent le match (responsables, admins, responsable score) voient toujours les noms
const anonyme = n => !!teamOf(n).anonyme;
const anonPublic = m => anonyme(m.equipe) && !canManage(m);
const teamLetter = n => teamOf(n).court;
const teamLabel = n => teamOf(n).nom;
const clubTeamName = n => teamOf(n).nom_club;
const catOf = n => teamOf(n).categorie;
const catTeams = c => EQUIPES.filter(e => e.categorie === c).map(e => e.id);
// équipe ajoutée pour un match exceptionnel (equipes.exceptionnelle, ex. les U18 en Coupe Gambardella) : visible dans la liste
// des matchs, mais ni dans les stats, ni dans les classements, ni dans le choix des notifications (ses notifications vont à tous
// ceux qui suivent au moins une équipe : la base l'ajoute d'elle-même à leurs abonnements)
const exceptionnelle = n => !!teamOf(n).exceptionnelle;
// catégorie comptée dans « Tout le club » de la page Stats (interrupteur « Stats du club » de Admin › Catégories)
const dansStatsClub = n => teamOf(n).stats_club !== false;
const catTeamsN = c => catTeams(c).filter(n => !exceptionnelle(n));
const catsN = () => CATS.filter(c => catTeamsN(c).length);
// classements : les équipes suivies sur la FFF (pas les exceptionnelles) et les Loisirs (championnat relevé sur SportEasy)
const avecClassement = n => !exceptionnelle(n) && (teamOf(n).fff_classement !== null || teamOf(n).categorie === 'Loisirs');
const catTeamsC = c => catTeams(c).filter(avecClassement);
const catsC = () => CATS.filter(c => catTeamsC(c).length);
// nom court dans sa catégorie : « U18 A » → « A », « Seniors B » → « B », « Loisirs » → « Loisirs »
const shortIn = n => { const t = teamOf(n); return t.nom.startsWith(t.categorie + ' ') ? t.nom.slice(t.categorie.length + 1) : t.nom === t.categorie ? t.nom : t.court; };
// équipe féminine (catégorie « … F ») : « Femme du match », « Joueuse »
const estFem = n => / F$/.test(teamOf(n).categorie || '');
const hdmTitre = (eqs, pl) => (eqs.length && eqs.every(estFem) ? 'Femme' : 'Homme') + (pl ? 's' : '') + ' du match';
const teamRank = n => { const i = TEAMS.indexOf(n || 1); return i < 0 ? 999 : i; };
// « Seniors A, B, C · U18 » : liste d'équipes lisible, regroupée par catégorie
function teamsText(ids){
  return CATS.map(c => { const l = catTeams(c).filter(n => ids.includes(n)); if (!l.length) return '';
    return l.length === 1 ? teamLabel(l[0]) : c + ' ' + l.map(teamLetter).join(', '); }).filter(Boolean).join(' · ');
}
// Filtre catégorie + équipe (accueil, classements, stats) : f = { cat, team } ; all = propose « tout le club » / « toute la catégorie »
// normales = sans les équipes exceptionnelles (stats) ; 'classement' = seulement celles qui ont un classement
function teamFilterHTML(f, all = true, extra = () => '', normales = false){
  const CC = normales === 'classement' ? catsC() : normales ? catsN() : CATS, ct = normales === 'classement' ? catTeamsC : normales ? catTeamsN : catTeams;
  const cat = f.cat || (all ? '' : CC[0]);
  const cats = (all ? [['', 'Tout le club']] : []).concat(CC.map(c => [c, c]));
  const teams = cat ? ct(cat) : [];
  // admins : catégorie ou équipe cachée au public marquée « masquée » (quand la pastille « 👁 Masquées » est activée)
  const masq = '<small class="masq">masquée</small>';
  const vm = adminLocal() && (EQUIPES_BRUT || []).some(e => e.actif === false)
    ? `<button type="button" class="vmasq${voirMasquees() ? ' on' : ''}" data-voirmasq aria-pressed="${voirMasquees()}">👁 Masquées</button>` : '';
  return `<div class="tfilter">${cats.length > 1 || !all || vm ? `<div class="chipbar catbar" role="group" aria-label="Catégorie">${vm}${cats.map(([v, l]) => `<button type="button" data-fcat="${esc(v)}" class="${cat===v?'on':''}" aria-pressed="${cat===v}">${esc(l)}${v && catMasquee(v) ? masq : ''}</button>`).join('')}</div>` : ''}
    ${teams.length > 1 || (!all && teams.length) ? `<div class="chipbar teambar" role="group" aria-label="Équipe">${(all ? [0] : []).concat(teams).map(n => `<button type="button" data-fteam="${n}" class="${(f.team||0)===n?'on':''}" aria-pressed="${(f.team||0)===n}">${n ? esc(shortIn(n)) + extra(n) + (masquee(n) && !catMasquee(cat) ? masq : '') : 'Toutes'}</button>`).join('')}</div>` : ''}</div>`;
}
function bindTeamFilter(root, f, all, onChange, normales = false){
  root.querySelectorAll('[data-fcat]').forEach(b => b.onclick = () => { f.cat = b.dataset.fcat; f.team = all ? 0 : ((normales === 'classement' ? catTeamsC : normales ? catTeamsN : catTeams)(f.cat)[0] || 0); onChange(); });
  root.querySelectorAll('[data-fteam]').forEach(b => b.onclick = () => { f.team = +b.dataset.fteam; if (f.team) f.cat = catOf(f.team); onChange(); });
  // admins : afficher / cacher les catégories masquées (retenu sur ce téléphone), partout sur le site
  root.querySelectorAll('[data-voirmasq]').forEach(b => b.onclick = () => {
    lsSet('asm-voir-masquees', !voirMasquees()); setEquipes(EQUIPES_BRUT);
    if (f.cat && !CATS.includes(f.cat)){ f.cat = ''; f.team = 0; }
    if (f.team && !TEAMS.includes(f.team)) f.team = 0;
    toast(voirMasquees() ? 'Catégories masquées affichées (admins)' : 'Catégories masquées cachées');
    route();
  });
}
const inFilter = (f, eq) => f.team ? (eq || 1) === f.team : f.cat ? catOf(eq) === f.cat : true;
// Logo de chaque équipe : celui du club, ou celui de l'adversaire s'il est connu
const logoOf = (m, t) => t === (m.club_side || 'H') ? 'icons/notif-192.png' : (m.opp_logo || '');
const logoImg = (m, t, cls) => { const src = logoOf(m, t); return src ? `<img class="${cls}${t === (m.club_side || 'H') ? ' own' : ''}" src="${esc(src)}" alt="" loading="lazy" onerror="this.remove()">` : ''; };
// Réseau faible (stade mal couvert) : une requête peut rester bloquée sans jamais répondre. Au-delà du délai
// on abandonne avec une erreur « timeout » (vue comme une coupure réseau : les envois restent en file et repartent)
const DELAI_LECTURE = 25000, DELAI_ECRITURE = 20000;
function fetchAvecDelai(url, init = {}){
  const ctl = new AbortController(), ecriture = init.method && init.method !== 'GET' && init.method !== 'HEAD';
  // envoi de photos (photothèque) : plus long
  const d = String(url).includes('/storage/v1/') ? 120000 : ecriture ? DELAI_ECRITURE : DELAI_LECTURE;
  const t = setTimeout(() => ctl.abort(new DOMException('délai dépassé (timeout, réseau faible)', 'TimeoutError')), d);
  if (init.signal){ if (init.signal.aborted) ctl.abort(init.signal.reason); else init.signal.addEventListener('abort', () => ctl.abort(init.signal.reason), { once: true }); }
  return fetch(url, { ...init, signal: ctl.signal }).finally(() => clearTimeout(t));
}
const sb = SUPABASE_URL && SUPABASE_KEY ? createClient(SUPABASE_URL, SUPABASE_KEY, { global: { fetch: fetchAvecDelai } }) : null;

const $ = id => document.getElementById(id);
const view = $('view');
const LABEL = {goal:'But', sub:'Remplacement', yellow:'Carton jaune', white:'Carton blanc', red:'Carton rouge'};
const HALF = 45; // durée d'une mi-temps par défaut (equipes.mi_temps : 40 pour le foot à 8 des Senior F), non modifiable pendant un match

const VND = ['V', 'N', 'D'];
function esc(s){ return String(s ?? '').replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
const lsGet = (k, d) => { try{ const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; }catch(e){ return d; } };
setEquipes(lsGet('asm-equipes', null));
const lsSet = (k, v) => { try{ localStorage.setItem(k, JSON.stringify(v)); }catch(e){} };
// Le stockage du téléphone est limité (environ 5 Mo) et la file d'envoi des scores y est aussi : les caches par match sont plafonnés.
// liste : les clés les plus récentes ; garde(k) : à ne jamais effacer
function lsPlafond(liste, prefixe, cle, max, garde){
  try{
    const cles = [cle, ...lsGet(liste, []).filter(x => x !== cle)].slice(0, max);
    const tout = Object.keys(localStorage).filter(k => k.startsWith(prefixe));
    if (tout.length > max) tout.forEach(k => { if (!cles.includes(k) && !(garde && garde(k))) localStorage.removeItem(k); });
    lsSet(liste, cles);
  }catch(e){}
}
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() :
  'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random()*16|0; return (c==='x' ? r : (r&3|8)).toString(16); }));

let tt;
function toast(msg){ const el=$('toast'); el.textContent=msg; el.classList.add('show'); clearTimeout(tt); tt=setTimeout(()=>el.classList.remove('show'),1800); }

// ---------- Feuille (bottom sheet) ----------
// tall : feuille en plein écran calée sur la partie visible (au-dessus du clavier du téléphone)
const vvFit = () => { const v = window.visualViewport, r = document.documentElement.style; if (!v) return; r.setProperty('--vvh', v.height + 'px'); r.setProperty('--vvt', v.offsetTop + 'px'); };
if (window.visualViewport){ visualViewport.addEventListener('resize', vvFit); visualViewport.addEventListener('scroll', vvFit); }
function openSheet(html, mode){ $('shBody').innerHTML = html; document.body.classList.toggle('tall', mode === 'tall'); vvFit(); document.body.classList.add('open'); }
function closeSheet(){ document.body.classList.remove('open', 'tall'); }
$('scrim').onclick = closeSheet;
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeSheet(); });
// Mot de passe provisoire créé par un admin (audit du 29/11) : affiché une seule fois, à transmettre à la personne
function mdpProvisoire(qui, mdp){
  // ancienne version de la base (avant securite-2911.sql) : le mot de passe était l'adresse e-mail
  if (mdp === true){ toast('Mot de passe réinitialisé : c’est maintenant son adresse e-mail'); return; }
  if (!mdp || typeof mdp !== 'string'){ toast('Mot de passe réinitialisé'); return; }
  openSheet(`<h3 id="shTitle">Mot de passe provisoire</h3><p>Transmets-le à ${esc(qui)}. À sa prochaine connexion, l’appli lui demandera d’en choisir un nouveau.</p>
    <p style="font:700 1.4rem/1.3 ui-monospace,Consolas,monospace;letter-spacing:.04em;text-align:center;margin:14px 0;user-select:all">${esc(mdp)}</p>
    <div class="foot" style="margin-top:14px"><button class="fbtn primary" id="mpCopier">Copier</button><button class="fbtn" id="mpOk">OK</button></div>`);
  $('mpCopier').onclick = async () => { try{ await navigator.clipboard.writeText(mdp); toast('Mot de passe copié'); }catch(e){ toast('Sélectionne le mot de passe pour le copier'); } };
  $('mpOk').onclick = closeSheet;
}
function askConfirm(title, text, okLabel, cb){
  openSheet(`<h3 id="shTitle">${esc(title)}</h3><p>${esc(text)}</p>
    <div class="foot" style="margin-top:14px"><button class="fbtn primary" id="cfOk">${esc(okLabel)}</button><button class="fbtn" id="cfNo">Annuler</button></div>`);
  $('cfOk').onclick = () => { closeSheet(); cb(); };
  $('cfNo').onclick = closeSheet;
}

// ---------- Match : calculs communs ----------
const clubSide = m => m.club_side || 'H';
const teamName = (m, t) => (t==='H' ? (m.home_name||'Domicile') : (m.away_name||'Extérieur'));
const oppSide = m => clubSide(m)==='H' ? 'A' : 'H';
const goals = (evs, t) => evs.filter(e=>e.k==='goal' && e.t===t).length;
const rosterOf = (m, t) => ((m.rosters||{})[t]||[]);
const nameOf = (m, t, n) => { const p = rosterOf(m,t).find(p=>p.n===String(n)); return p ? p.name : ''; };
// catégorie anonymisée : ni nom ni numéro pour le public
// n = '?' : but dont on ne sait pas qui l'a marqué (choisi exprès, ≠ buteur pas encore saisi)
const who = (m, t, n, none) => n === 'CSC' ? 'Contre son camp (CSC)' : anonPublic(m) ? '' : n === '?' ? 'Buteur inconnu' : n ? `n°${n}${nameOf(m,t,n) ? ' ' + nameOf(m,t,n) : ''}` : none;
const rosterSorted = (m, t) => [...rosterOf(m,t)].sort((a,b)=>(+a.n || 999)-(+b.n || 999)); // sans numéro : à la fin
// plus de 11 titulaires (ex. compo importée de la convocation, tous titulaires) : les plus grands numéros passent remplaçants.
// Seulement si tous les titulaires ont un numéro, sinon on ne peut pas savoir qui est sur le banc.
function onzeTitulaires(list){
  const tit = (list || []).filter(p => !p.sub);
  if (tit.length <= 11 || tit.some(p => !+p.n)) return { list, moved: [] };
  const moved = [...tit].sort((a, b) => +a.n - +b.n).slice(11);
  const r = list.map(p => moved.includes(p) ? { ...p, sub: true } : p);
  return { list: [...r.filter(p => !p.sub), ...r.filter(p => p.sub)], moved: moved.map(p => p.n) };
}

function elapsedMs(m){ return (+m.acc||0) + (m.running ? Date.now() - (+m.started_at||0) : 0); }
// « en direct » plus de 4 h après le coup d'envoi : le match est sûrement fini (vieille copie gardée par un téléphone resté
// ouvert, ou chrono jamais arrêté) ; on n'affiche plus un chrono qui tourne sans fin (vu le 07/12 : « 2590:02 »)
const directPerime = m => m.status === 'direct' && !!m.kickoff && Date.now() - new Date(m.kickoff).getTime() > 4 * 3600e3;
function currentMinute(m){
  const mm = Math.floor(elapsedMs(m)/60000) + 1;
  const offset = m.period === 2 ? m.half : 0;
  if (m.period === 0) return {label:"0'", sort:0};
  // temps additionnel : 45+2' → 45.02 (comme sortFromLabel), pour rester avant la 46e de la 2e mi-temps
  if (mm > m.half) return {label:`${offset+m.half}+${mm-m.half}'`, sort:+(offset + m.half + (mm - m.half) / 100).toFixed(2)};
  return {label:`${offset+mm}'`, sort:offset+mm};
}
function clockText(m){
  if (directPerime(m)) return '--:--';
  const tot = Math.max(0, Math.floor(elapsedMs(m)/1000)) + (m.period===2 ? m.half*60 : 0);
  return `${String(Math.floor(tot/60)).padStart(2,'0')}:${String(tot%60).padStart(2,'0')}`;
}
// mi-temps : 2e période pas encore lancée (bouton « Mi-temps » : chrono arrêté, prêt à repartir de 45:00)
const isMiTemps = m => m.status==='direct' && m.period===2 && !m.running && !elapsedMs(m);
function periodText(m){
  if (m.status==='termine') return 'Match terminé';
  if (directPerime(m)) return 'Match sûrement terminé · mise à jour…';
  if (m.period===0) return 'Avant match';
  if (isMiTemps(m)) return 'Mi-temps';
  if (m.tab) return 'Tirs au but';
  return (m.period===1 ? '1re mi-temps' : '2e mi-temps') + (m.running ? '' : (m.period===1 && elapsedMs(m) >= m.half*60000 ? ' · mi-temps' : ' · en pause'));
}
// en direct : couleur et mot selon le score du moment (vert on mène, rouge menés, gris égalité)
const RES_DIRECT = { V: ['w', 'On mène'], D: ['l', 'Menés'], N: ['n', 'Égalité'] };
const liveTexte = (m, res) => (directPerime(m) ? 'Sûrement fini' : isMiTemps(m) ? 'Mi-temps' : m.tab ? 'Tirs au but' : m.period ? currentMinute(m).label : 'Direct') + (res ? ' · ' + res : '');
// après la 96e minute (2 × mi-temps + 6) de la 2e période, n'importe quel compte peut arrêter le chrono
const finPossible = m => m.status === 'direct' && m.period === 2 && !m.tab && elapsedMs(m) / 60000 + (m.half || 45) >= 2 * (m.half || 45) + 6;
// ---------- Tirs au but (matchs de coupe à égalité après le temps réglementaire) ----------
// matches.tab = { premier: 'H' | 'A', tirs: [{ t: 'H' | 'A', ok: bool, n: numéro du tireur }] }
const estCoupe = m => /coupe|challenge|troph/i.test(m.competition || '');
// 5 tirs chacun en alternance, fini dès qu'un écart ne peut plus être comblé, puis mort subite
function tabBilan(tab){
  const n = { H: 0, A: 0 }, b = { H: 0, A: 0 };
  const tirs = (tab && tab.tirs) || [], premier = (tab && tab.premier) || 'H', second = premier === 'H' ? 'A' : 'H';
  tirs.forEach(x => { n[x.t]++; if (x.ok) b[x.t]++; });
  let gagnant = null;
  if (n.H <= 5 && n.A <= 5){
    if (b.H > b.A + (5 - n.A)) gagnant = 'H'; else if (b.A > b.H + (5 - n.H)) gagnant = 'A';
  } else if (n.H === n.A && b.H !== b.A) gagnant = b.H > b.A ? 'H' : 'A';
  return { n, b, gagnant, prochain: gagnant ? null : (n[premier] === n[second] ? premier : second), mortSubite: n.H >= 5 && n.A >= 5 };
}
// joueurs d'une équipe encore sur le terrain à la fin du match (seuls autorisés à tirer)
function surTerrainFin(m, evs, t){
  const r = rosterOf(m, t).filter(p => p.n), on = new Set(r.filter(p => !p.sub).map(p => String(p.n)));
  [...evs].filter(e => e.t === t).sort((a, b) => (+a.sort || 0) - (+b.sort || 0)).forEach(e => {
    if (e.k === 'sub'){ if (e.out_n) on.delete(String(e.out_n)); if (e.in_n) on.add(String(e.in_n)); }
    if (e.k === 'red' && e.n) on.delete(String(e.n));
  });
  return r.filter(p => on.has(String(p.n))).sort((a, b) => (+a.n) - (+b.n));
}
function resultOf(m, evs){
  const c = goals(evs, clubSide(m)), o = goals(evs, oppSide(m));
  if (c === o && m.tab){ const g = tabBilan(m.tab).gagnant; if (g) return g === clubSide(m) ? 'V' : 'D'; }
  return c > o ? 'V' : c < o ? 'D' : 'N';
}
function fmtDate(iso, withTime=true){
  const d = new Date(iso);
  const s = d.toLocaleDateString('fr-FR', {weekday:'short', day:'numeric', month:'short'});
  return withTime ? `${s} · ${d.toLocaleTimeString('fr-FR', {hour:'2-digit', minute:'2-digit'})}` : s;
}
function seasonOf(iso){ const d = new Date(iso); const y = d.getFullYear(); return d.getMonth() >= 6 ? `${y}-${y+1}` : `${y-1}-${y}`; }
function sortFromLabel(label, fallback){
  const m = String(label).match(/^(\d+)(?:\+(\d+))?/);
  return m ? (+m[1]) + (m[2] ? (+m[2])/100 : 0) : fallback;
}
function absOf(label){ const m = String(label).match(/^(\d+)(?:\+(\d+))?/); return m ? (+m[1]) + (m[2]?+m[2]:0) : 0; }
function labelOf(m, abs, p){ const lim = p===2 ? 2*m.half : m.half; return abs > lim ? `${lim}+${abs-lim}'` : `${Math.max(abs,0)}'`; }

// Chronologie (lecture seule ou modifiable)
function timelineHTML(m, evs, editable){
  // résultat repris de la FFF : les buts sans minute (buteur non saisi sur la feuille) sont résumés en tête
  if (!editable){
    const nomin = evs.filter(e => e.k === 'goal' && !e.min);
    if (nomin.length){
      const rest = evs.filter(e => !(e.k === 'goal' && !e.min));
      const lines = ['H', 'A'].map(t => {
        const g = nomin.filter(e => e.t === t); if (!g.length) return '';
        if (anonPublic(m)) return `<div><b>${esc(teamName(m, t))}</b> : ${g.length} but${g.length > 1 ? 's' : ''}</div>`;
        const named = g.filter(e => e.n && e.n !== '?').map(e => who(m, t, e.n, '')), anon = g.length - named.length;
        return `<div><b>${esc(teamName(m, t))}</b> : ${esc([...named, ...(anon ? [anon > 1 ? anon + ' buteurs non renseignés' : '1 buteur non renseigné'] : [])].join(', '))}</div>`;
      }).join('');
      return `<div class="empty" style="text-align:left">Buts sans minute (feuille de match FFF incomplète)${lines}</div>` + (rest.length ? timelineHTML(m, rest, false) : '');
    }
  }
  // match arrêté par un compte après la 96e, ou clôturé automatiquement : affiché en tête de la chronologie
  let finLigne = m.status === 'termine' && (m.fin_par_nom || m.fin_auto) ? `<div class="ev ro fin"><div class="min">${esc(m.fin_min || '')}</div><span class="evi">🏁</span><div class="txt"><b>Fin du match</b><div>${m.fin_auto ? 'Clôture automatique (2 h 15 après le coup d’envoi)' : 'Chrono arrêté par ' + esc(m.fin_par_nom)}</div></div></div>` : '';
  // tirs au but : le vainqueur puis chaque tir (le plus récent en haut), avant les actions du match
  if (m.tab){
    const bl = tabBilan(m.tab), tirs = m.tab.tirs || [], rang = {};
    const lignes = tirs.map(x => { rang[x.t] = (rang[x.t] || 0) + 1;
      return `<div class="ev ro tabev${x.t===clubSide(m) ? ' club' : ''}"><div class="min">TAB ${rang[x.t]}</div><span class="evi">${x.ok ? '✅' : '❌'}</span><div class="txt"><b>${x.ok ? 'Tir au but réussi' : 'Tir au but manqué'}</b> <span class="evteam">${esc(teamName(m, x.t))}</span><div>${x.n ? esc(who(m, x.t, x.n, 'n°' + x.n)) : ''}</div></div></div>`; }).reverse().join('');
    const gagne = bl.gagnant ? `<div class="ev ro tabev"><div class="min">TAB</div><span class="evi">🏆</span><div class="txt"><b>${esc(teamName(m, bl.gagnant))}</b> gagne aux tirs au but (${bl.b[bl.gagnant]}-${bl.b[bl.gagnant === 'H' ? 'A' : 'H']})</div></div>` : '';
    finLigne += gagne + lignes + '<div class="period-mark">Tirs au but</div>';
  }
  if (!evs.length && finLigne) return finLigne;
  if (!evs.length) return `<div class="empty">${editable ? 'Lance le chrono puis touche une action : la minute est notée toute seule.' : 'Aucune action pour le moment.'}</div>`;
  const list = [...evs].sort((a,b)=> b.sort - a.sort || String(b.created_at||'').localeCompare(String(a.created_at||'')));
  const ICON = {goal:'<span class="evi goal">⚽</span>', yellow:'<span class="evi"><i class="kc y"></i></span>', white:'<span class="evi"><i class="kc w"></i></span>', red:'<span class="evi"><i class="kc r"></i></span>', sub:'<span class="evi sub">⇄</span>'};
  let lastP = null, html = finLigne;
  for (const e of list){
    if (lastP !== null && e.p !== lastP) html += '<div class="period-mark">Mi-temps</div>';
    lastP = e.p;
    let detail = '';
    if (e.k==='goal') detail = who(m,e.t,e.n,'Buteur non précisé');
    if (e.k==='sub') detail = anonPublic(m) ? '' : `Sort ${who(m,e.t,e.out_n,'?')} · Entre ${who(m,e.t,e.in_n,'?')}`;
    if (e.k==='yellow'||e.k==='white'||e.k==='red') detail = who(m,e.t,e.n,'Joueur non précisé');
    const by = isAdmin() && people ? `<div class="evby">Saisi par ${esc(personName(e.created_by))}${e.created_at ? ' à ' + hhmm(e.created_at) : ''}</div>` : '';
    const moi = estMoi(m, e);
    html += `<div class="ev ${editable ? 'edit' : 'ro'}${e.t===clubSide(m) ? ' club' : ''}${moi ? ' moi' : ''}" data-id="${esc(e.id)}"><div class="min">${esc(e.min)}</div>${ICON[e.k]}
      <div class="txt"><b>${LABEL[e.k]}</b> <span class="evteam">${esc(teamName(m,e.t))}</span>${moi ? '<span class="evmoi">⭐ C’est toi</span>' : ''}<div>${esc(detail)}</div>${by}</div>
      ${editable ? '<button class="del" aria-label="Supprimer">×</button>' : ''}</div>`;
  }
  return html;
}

// ---------- Joueur lié au compte ----------
// Le compte connecté peut être lié à un joueur des compos (« C'est moi ») : « Mes stats », ses actions mises en avant.
function monJoueur(){ return profile && profile.joueur ? playerKey(profile.joueur) : null; }
function estMoi(m, e){
  const k = monJoueur(); if (!k || e.t !== clubSide(m)) return false;
  return [e.n, e.in_n, e.out_n].some(n => n && n !== 'CSC' && nameOf(m, e.t, n) && playerKey(nameOf(m, e.t, n)) === k);
}
// matchs joués et actions (même copie que la page Stats)
// La base rend au plus 1000 lignes par requête (1 074 actions le 08/11 : les derniers matchs passaient à 0-0 dans les stats) :
// lecture page par page, dans un ordre fixe
async function toutLire(requete){
  const tout = [];
  for (let de = 0; ; de += 1000){
    const { data, error } = await requete().order('id').range(de, de + 999);
    if (error) return { data: null, error };
    tout.push(...data);
    if (data.length < 1000) return { data: tout, error: null };
  }
}
async function chargerStats(){
  const [{ data: ms, error }, { data: evs, error: e2 }] = await Promise.all([
    toutLire(() => sb.from('matches').select('id,kickoff,equipe,club_side,rosters,status,competition,home_name,away_name,opp_logo,tab').neq('status','prevu')),
    toutLire(() => sb.from('events').select('match_id,t,k,n,in_n,out_n,min,sort'))
  ]);
  if (error || e2) throw (error || e2);
  // matchs des équipes exceptionnelles (U18 en Gambardella…) : hors stats ; catégories cachées : admins seulement ;
  // catégories anonymisées : résultats de l'équipe seulement (aucune compo gardée, même sur ce téléphone)
  const garde = (ms || []).filter(m => !exceptionnelle(m.equipe) && (!EQUIPES_BRUT || EQUIPES.some(e => e.id === m.equipe)))
    .map(m => anonyme(m.equipe) ? { ...m, rosters: { H: [], A: [] } } : m), ids = new Set(garde.map(m => m.id));
  const r = { ms: garde, evs: (evs || []).filter(e => ids.has(e.match_id)) }; lsSet('asm-stats', r); return r;
}
// joueurs du club (noms écrits dans nos compos) avec leur nombre de matchs
function joueursClub(ms){
  const m = new Map();
  (ms || []).forEach(x => (((x.rosters || {})[x.club_side]) || []).forEach(p => {
    if (!p.name || !p.name.trim()) return;
    const k = playerKey(p.name), e = m.get(k) || { k, name: p.name, nb: 0 }; e.nb++; m.set(k, e);
  }));
  return [...m.values()].sort((a, b) => a.name.localeCompare(b.name, 'fr'));
}
// bilan d'un joueur sur la saison en cours : matchs joués, buts, cartons
function bilanJoueur(ms, evs, key){
  const saison = seasonOf(new Date().toISOString());
  let mj = 0, buts = 0, jaunes = 0, blancs = 0, rouges = 0; const eqs = {};
  (ms || []).filter(m => seasonOf(m.kickoff) === saison).forEach(m => {
    const c = m.club_side, p = (((m.rosters || {})[c]) || []).find(x => x.name && playerKey(x.name) === key);
    if (!p) return;
    const me = (evs || []).filter(e => e.match_id === m.id && e.t === c);
    if (!p.sub || me.some(e => e.k === 'sub' && e.in_n === p.n)){ mj++; eqs[m.equipe || 1] = (eqs[m.equipe || 1] || 0) + 1; }
    buts += me.filter(e => e.k === 'goal' && e.n === p.n).length;
    jaunes += me.filter(e => e.k === 'yellow' && e.n === p.n).length;
    blancs += me.filter(e => e.k === 'white' && e.n === p.n).length;
    rouges += me.filter(e => e.k === 'red' && e.n === p.n).length;
  });
  const eq = Object.entries(eqs).sort((a, b) => b[1] - a[1] || teamRank(+a[0]) - teamRank(+b[0]))[0];
  return { saison, mj, buts, jaunes, blancs, rouges, eq: eq ? +eq[0] : null, eqs };
}

// ---------- Session / profil ----------
let session = null;
let profile = lsGet('asm-profile', null);
const isStaff = () => !!profile && (profile.role==='delegue' || profile.role==='admin');
// Joueur : aucun droit, sauf sur les matchs où il est désigné délégué
const isMember = () => !!profile && ['joueur', 'supporter', 'dirigeant', 'delegue', 'admin'].includes(profile.role);
const isAdmin = () => !!profile && profile.role==='admin';
const myId = () => session && session.user ? session.user.id : null;
// Un match avec un délégué désigné ne peut être saisi que par lui (ou un admin)
// Responsable d'équipe : compte "delegue" avec les équipes cochées par un admin (profiles.equipes)
// et les équipes de ses catégories entières (profiles.categories, ex. tous les Seniors)
const myTeams = () => {
  if (!profile) return [];
  const cats = Array.isArray(profile.categories) ? profile.categories : [];
  return [...new Set([...(Array.isArray(profile.equipes) ? profile.equipes : []), ...EQUIPES.filter(e => cats.includes(e.categorie)).map(e => e.id)])];
};
// Rôles cumulables (profiles.roles, ex. responsable + joueur, admin + responsable U18 B) ; « role » reste le rôle
// principal, tenu à jour par la base (admin > responsable > dirigeant > joueur > supporter)
const ROLES_LISTE = [['admin', 'Admin'], ['responsable', 'Responsable'], ['dirigeant', 'Dirigeant'], ['joueur', 'Joueur'], ['supporter', 'Supporter']];
const VERS_LISTE = { admin: 'admin', delegue: 'responsable', dirigeant: 'dirigeant', joueur: 'joueur', supporter: 'supporter' };
const rolesDe = p => p && Array.isArray(p.roles) && p.roles.length ? p.roles : (p && VERS_LISTE[p.role] ? [VERS_LISTE[p.role]] : []);
const isTeamManager = eq => isAdmin() || (isStaff() && myTeams().includes(eq || 1));
const canCreate = () => isAdmin() || (isStaff() && myTeams().length > 0);
// Peut saisir un match : admin, responsable de l'équipe, ou délégué désigné sur ce match
const canManage = m => isTeamManager(m.equipe) || (isMember() && !!m.delegue_id && m.delegue_id === myId());
let delegues = null;
async function loadDelegues(){ if (!delegues){ const { data } = await sb.rpc('list_delegues'); delegues = data || []; } return delegues; }
// Choix du délégué : bouton qui ouvre une liste avec recherche (le club compte beaucoup de personnes)
const ROLE_TAG = { joueur: 'Joueur', dirigeant: 'Dirigeant', delegue: 'Responsable', admin: 'Admin' };
function delegueList(cur, curNom){
  const opts = [];
  if (canCreate()) (delegues||[]).forEach(d => opts.push({ id: d.id, nom: d.nom, tag: ROLE_TAG[d.role] || '' }));
  else if (myId()) opts.push({ id: myId(), nom: 'Moi', tag: '' });
  if (cur && !opts.some(o => o.id === cur)) opts.push({ id: cur, nom: curNom || 'Autre responsable score', tag: '' });
  return opts;
}
function delegPickHTML(id, cur, curNom, disabled){
  const o = delegueList(cur, curNom).find(x => x.id === cur);
  return `<button type="button" class="dpick" id="${id}" data-value="${esc(cur || '')}"${disabled ? ' disabled' : ''}><span>${esc(o ? o.nom : 'Non défini (par défaut : responsable d’équipe)')}</span>${disabled ? '' : '<i aria-hidden="true">🔍</i>'}</button>`;
}
const sansAccent = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
// distance entre deux mots (lettres \u00e0 changer / ajouter / retirer) : sert \u00e0 reconna\u00eetre un nom mal lu sur une photo
function levenshtein(a, b){
  const d = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++){
    let prev = d[0]; d[0] = i;
    for (let j = 1; j <= b.length; j++){ const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = t; }
  }
  return d[b.length];
}
function bindDelegPick(btn, curNom, onPick){
  if (!btn || btn.disabled) return;
  btn.onclick = () => {
    const cur = btn.dataset.value || '';
    const all = [{ id: '', nom: 'Non défini (par défaut : responsable d’équipe)', tag: '' }, ...delegueList(cur, curNom).sort((a, b) => a.nom.localeCompare(b.nom, 'fr'))];
    openSheet(`<div class="dphead"><h3 id="shTitle">Responsable score du match</h3><button type="button" class="dpclose" id="dpNo">Annuler</button></div>
      <input id="dpQ" class="dpq" type="search" placeholder="Rechercher un nom…" autocomplete="off" enterkeyhint="search">
      <div class="alist dplist" id="dpList"></div>`, 'tall');
    const list = $('dpList'), q = $('dpQ');
    const draw = () => {
      const words = sansAccent(q.value).split(/\s+/).filter(Boolean);
      const f = all.filter(o => (!o.id && !words.length) || (o.id && words.every(w => sansAccent(o.nom + ' ' + o.tag).includes(w))));
      list.innerHTML = f.map(o => `<button type="button" class="arow dprow${o.id === cur ? ' on' : ''}" data-id="${esc(o.id)}"><div class="who"><b>${esc(o.nom)}</b>${o.tag ? `<small>${esc(o.tag)}</small>` : ''}</div>${o.id === cur ? '<span class="dpok">✓</span>' : ''}</button>`).join('')
        + (!f.length && words.length ? '<div class="empty">Personne ne correspond à cette recherche.</div>' : '');
      list.querySelectorAll('[data-id]').forEach(b => b.onclick = () => {
        const o = all.find(x => x.id === b.dataset.id);
        closeSheet();
        if (o.id === cur) return;
        btn.dataset.value = o.id; btn.querySelector('span').textContent = o.nom;
        onPick && onPick(o.id || null);
      });
    };
    q.oninput = draw; draw();
    $('dpNo').onclick = closeSheet;
    if (all.length <= 5) q.hidden = true;
  };
}
let people = null;
let accQ = '';   // recherche de la page Accès (gardée quand la page se redessine)
let accF = { statut: '', role: '', cat: '' };   // filtres de la page Accès (statut : '' | on | notif | confirm)
let accAppliquer = null;   // refait les filtres de la page Accès (présence, notifs, équipes arrivent après coup)
async function loadPeople(){
  if (!isAdmin()) return {};
  if (!people){ const { data } = await toutLire(() => sb.from('profiles').select('id,nom,email,role')); people = {}; (data||[]).forEach(p => { people[p.id] = (p.nom || p.email || 'Sans nom') + (p.role === 'supprime' ? ' (compte supprimé)' : ''); }); }
  return people;
}
const personName = id => id ? ((people||{})[id] || 'compte supprimé') : 'import du calendrier';
const hhmm = iso => iso ? new Date(iso).toLocaleTimeString('fr-FR', {hour:'2-digit', minute:'2-digit'}) : '';
const delegueNom = id => !id ? null : id === myId() ? (profile && profile.nom) || 'Moi' : ((delegues||[]).find(d => d.id === id) || {}).nom || null;

// « jean-pierre LE GOFF » → « Jean-Pierre Le Goff » (même règle que la base)
const fmtNom = t => String(t || '').trim().replace(/\s+/g, ' ').toLowerCase().replace(/(^|[^\p{L}])(\p{L})/gu, (x, a, b) => a + b.toUpperCase());
const nomOk = n => fmtNom(n).split(' ').filter(w => w.length >= 2).length >= 2;
const splitNom = n => { const w = fmtNom(n).split(' ').filter(Boolean); return [w[0] || '', w.slice(1).join(' ')]; };
// nom de famille réduit à une ou deux lettres (« Josselin Br »), terminé par un point ou absent : sûrement abrégé à l'inscription
const nomAbrege = n => { const w = fmtNom(n).split(' ').filter(Boolean); return w.length < 2 || String(n || '').trim().endsWith('.') || w.slice(1).join('').replace(/[^\p{L}]/gu, '').length <= 2; };
async function loadProfile(){
  if (!sb) return;
  const { data } = await sb.auth.getSession();
  session = data.session;
  if (!session){ profile = null; lsSet('asm-profile', null); setEquipes(EQUIPES_BRUT); renderAcct(); return; }
  const { data: p, error } = await sb.from('profiles').select('*').eq('id', session.user.id).maybeSingle();
  if (!error){ profile = p; lsSet('asm-profile', p); }
  setEquipes(EQUIPES_BRUT);   // admin : les catégories cachées réapparaissent (et disparaissent pour les autres)
  renderAcct();
  setTimeout(cguPrevenir, 1500);
}
function renderAcct(){
  presTrack();
  renderOnline();
  const a = $('acct');
  if (session){
    const nom = (profile && profile.nom || '').trim();
    a.innerHTML = `<span class="avatar">${esc((nom || '?').charAt(0).toUpperCase())}</span>`;
    a.setAttribute('aria-label', 'Mon compte' + (nom ? ' (' + nom + ')' : ''));
    a.href = '#/compte'; a.classList.add('in');
    if ($('tabAdmin')) $('tabAdmin').hidden = !isAdmin();
  } else {
    a.textContent = 'Connexion'; a.removeAttribute('aria-label'); a.href = '#/connexion'; a.classList.remove('in');
    if ($('tabAdmin')) $('tabAdmin').hidden = true;
  }
}

// ---------- File d'envoi (hors ligne) ----------
// Toutes les écritures du délégué passent par cette file : si le réseau coupe, elles partent au retour.
let outbox = lsGet('asm-outbox', []);
let flushing = false, enVol = null, syncListeners = new Set();
const saveOutbox = () => { lsSet('asm-outbox', outbox); syncListeners.forEach(f=>f()); };
const pendingFor = id => outbox.some(o => o.match === id);
function queue(op){
  const last = outbox[outbox.length-1];
  // on regroupe les modifications d'un match… sauf dans un envoi déjà parti (sinon la dernière serait perdue :
  // ex. +1 puis +1 sur le chrono, le 2e n'arrivait jamais à la base et le chrono reculait à la synchro)
  if (op.kind==='match' && last && last !== enVol && last.kind==='match' && last.match===op.match){ Object.assign(last.fields, op.fields); }
  else outbox.push(op);
  saveOutbox(); flush();
}
const isNetErr = err => !navigator.onLine || /fetch|network|load failed|timeout|abort/i.test(String(err && (err.message||err)));
// heure de la dernière modification d'un match envoyée (ou en attente) : une relecture du serveur lancée avant
// cette heure peut renvoyer l'ancien état, elle ne doit pas écraser ce qui vient d'être saisi
const matchEcritAt = {};
async function flush(){
  if (flushing || !sb || !outbox.length) return;
  flushing = true;
  try{
    while (outbox.length){
      const op = outbox[0];
      enVol = op;
      let res;
      if (op.kind==='match') res = await sb.from('matches').update({...op.fields, updated_at:new Date().toISOString()}).eq('id', op.match).select('id');
      else if (op.kind==='ev') res = await sb.from('events').upsert(op.row);
      else if (op.kind==='evdel') res = await sb.from('events').delete().eq('id', op.id);
      else if (op.kind==='notify'){
        const { data } = await sb.auth.getSession();
        if (data.session){
          try{
            // avec délai : un appel bloqué (réseau faible) ne doit pas retenir les envois suivants
            await fetchAvecDelai('api/notify', {method:'POST', headers:{'Content-Type':'application/json', Authorization:'Bearer ' + data.session.access_token}, body: JSON.stringify({event_id: op.id})});
          }catch(e){ break; } // réseau : on réessaiera (la base ignore un but déjà notifié)
        }
      }
      if (res && res.error){
        // réseau coupé ou trop lent, serveur momentanément indisponible : l'envoi reste en file et repart plus tard
        // (une erreur serveur qui dure est abandonnée au bout de 8 essais, pour ne pas bloquer la suite)
        if (isNetErr(res.error) || !res.status || res.status === 408 || res.status === 429) break;
        if (res.status >= 500 && (op.essais = (op.essais || 0) + 1) < 8){ saveOutbox(); break; }
        // connexion expirée (jeton pas renouvelé faute de réseau) : on la renouvelle et on réessaie, sans rien perdre
        if (res.status === 401 || /jwt expired|PGRST30[13]/i.test(res.error.message + ' ' + res.error.code)){ await sb.auth.refreshSession().catch(() => {}); break; }
        toast(/row-level security|42501/i.test(res.error.message + res.error.code) ? 'Refusé : seuls le responsable score, les responsables d’équipe et les admins peuvent modifier ce match' : 'Envoi refusé : ' + (res.error.message || 'erreur'));
      } else if (op.kind==='match' && res && Array.isArray(res.data) && !res.data.length){
        // la base a ignoré la modification : pas les droits sur ce match (ou match supprimé)
        toast('Refusé : seuls le responsable score, les responsables d’équipe et les admins peuvent modifier ce match');
      }
      // le serveur a changé : une relecture lancée avant ce moment peut renvoyer l'ancien état (but qui disparaît)
      matchEcritAt[op.match] = Date.now();
      outbox.shift(); saveOutbox(); enVol = null;
    }
  }catch(e){ /* réseau : on réessaie plus tard */ }
  enVol = null; flushing = false;
  // envoi resté en file (réseau faible) : nouvel essai dans 5 s, sans attendre la relance toutes les 15 s
  if (outbox.length){ clearTimeout(flush.relance); flush.relance = setTimeout(flush, 5000); }
  syncListeners.forEach(f=>f());
}
window.addEventListener('online', flush);
setInterval(flush, 15000);

// ---------- Routeur ----------
let cleanup = null;
// tant que le compte n'est pas chargé au démarrage, on n'affiche rien d'autre : sinon une page réservée
// (admin…) ouverte depuis une notification pouvait renvoyer ailleurs, faute de savoir qu'on est admin
let routePret = false;
async function route(){
  if (!routePret) return;
  route.cur = (route.cur || 0) + 1;
  const tok = route.cur;
  if (cleanup){ try{ cleanup(); }catch(e){} cleanup = null; }
  closeSheet();
  const parts = (location.hash.replace(/^#\/?/, '') || '').split('/');
  const [page, arg] = parts;
  document.querySelectorAll('#tabs a').forEach(a => a.classList.toggle('on',
    a.dataset.tab === (page === '' || page === 'match' ? 'matchs' : page === 'officiels' && isAdmin() ? 'admin' : page)));
  $('tabAdmin').hidden = !isAdmin();
  $('tabs').hidden = page==='gerer' || page==='match';
  $('fab').hidden = !(canCreate() && page==='');
  presTrack();
  noterVisite(page);
  window.scrollTo(0,0);
  if (!sb){ view.innerHTML = `<div class="card"><h1>Configuration à terminer</h1><p class="sub">Le site n'est pas encore relié à sa base de données (fichier config.js).</p></div>`; return; }
  try{
    if (session && profile && profile.role !== 'supprime' && !nomOk(profile.nom) && page !== 'connexion') return nameView(true);
    if (session && profile && profile.mdp_a_changer && page !== 'connexion') return mdpView();
    if (page==='' ) return await homeView();
    if (page==='match') return await matchView(arg);
    if (page==='gerer') return await consoleView(arg, parts[2]==='compo');
    if (page==='nouveau') return await newMatchView();
    if (page==='stats') return await statsView(parts[1]==='joueur' ? decodeURIComponent(parts[2]||'') : null);
    if (page==='classements') return await classementsView();
    if (page==='connexion') return loginView();
    if (page==='compte') return accountView();
    if (page==='cgu') return cguView();
    if (page==='admin' && arg==='categories') return await categoriesView();
    if (page==='admin') return await (arg === 'stats' ? siteStatsView() : arg === 'publications' ? publicationsView() : arg === 'personne' ? personneView(parts[2]) : adminView());
    if (page==='officiels') return await officielsView();
    location.hash = '#/';
  }catch(e){
    console.error(e);
    if (route.cur !== tok) return;   // page quittée entre-temps (réseau lent) : on n'affiche pas son erreur sur la nouvelle
    view.innerHTML = `<div class="empty">Impossible de charger la page${navigator.onLine ? '' : ' (pas de réseau)'}.<br><button class="link" onclick="location.reload()">Réessayer</button></div>`;
  }
}
window.addEventListener('hashchange', route);

// Canal temps réel. off.ok() indique s'il est vraiment connecté : sinon (plus de place sur l'offre
// gratuite, réseau coupé…) la page se rafraîchit d'elle-même à intervalle court.
function liveChannel(name, onChange, filters){
  const ch = sb.channel(name + '-' + Math.random().toString(36).slice(2));
  let ok = false;
  filters.forEach(f => ch.on('postgres_changes', {schema:'public', ...f}, onChange));
  ch.subscribe(st => { ok = st === 'SUBSCRIBED'; });
  const off = () => sb.removeChannel(ch);
  off.ok = () => ok && !rtAsleep;
  return off;
}
// Relève : toutes les 10 s si le temps réel n'est pas connecté, et une fois par minute dans tous les cas
function fallbackPoll(off, reload){
  let n = 0;
  return setInterval(() => { n++; if (document.visibilityState !== 'visible') return; if (!off.ok() || n % 6 === 0) reload(); }, 10000);
}
// Mise en veille : l'appli en arrière-plan depuis 30 s libère sa connexion temps réel (limite de 200 places)
let rtAsleep = false, rtSleepTimer = null;
document.addEventListener('visibilitychange', () => {
  if (!sb) return;
  if (document.visibilityState === 'hidden'){
    clearTimeout(rtSleepTimer);
    rtSleepTimer = setTimeout(() => { rtAsleep = true; sb.removeAllChannels(); presCh = null; presReady = false; presState = {}; }, 30000);
  } else {
    clearTimeout(rtSleepTimer);
    if (rtAsleep){
      rtAsleep = false;
      startPresence();
      if (!location.hash.startsWith('#/gerer')) route(); // la console se resynchronise seule (relève + retour au premier plan)
    }
  }
});
function debounce(fn, ms){ let t; return () => { clearTimeout(t); t = setTimeout(fn, ms); }; }

// Octobre rose : bandeau rose « Octobre rose » en haut de la carte des matchs de ces jours-là (choix de Tristan, 24/10)
const OCTOBRE_ROSE_JOURS = ['2026-10-24'];
const jourRose = m => OCTOBRE_ROSE_JOURS.includes(new Date(m.kickoff).toLocaleDateString('en-CA', { timeZone: 'Europe/Paris' }));
// les autres matchs d'octobre : petit rond blanc au ruban rose
const matchOctobre = m => new Date(m.kickoff).toLocaleDateString('en-CA', { timeZone: 'Europe/Paris' }).slice(5, 7) === '10';
const SVG_RUBAN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2a4 4 0 0 0-4 4c0 1.6.9 3.3 2.1 5.1L5 20.2l3 1.3 4-7 4 7 3-1.3-5.1-9.1C15.1 9.3 16 7.6 16 6a4 4 0 0 0-4-4Zm0 2a2 2 0 0 1 2 2c0 1-.6 2.4-2 4.4C10.6 8.4 10 7 10 6a2 2 0 0 1 2-2Z"/></svg>';
const PIN_ROSE = '<span class="mpin" role="img" aria-label="Octobre rose" title="Octobre rose : mois de sensibilisation au dépistage du cancer du sein">' + SVG_RUBAN + '</span>';
const RUBAN_ROSE = '<span class="mrose" role="img" aria-label="Octobre rose" title="Octobre rose : mois de sensibilisation au dépistage du cancer du sein"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2a4 4 0 0 0-4 4c0 1.6.9 3.3 2.1 5.1L5 20.2l3 1.3 4-7 4 7 3-1.3-5.1-9.1C15.1 9.3 16 7.6 16 6a4 4 0 0 0-4-4Zm0 2a2 2 0 0 1 2 2c0 1-.6 2.4-2 4.4C10.6 8.4 10 7 10 6a2 2 0 0 1 2-2Z"/></svg>Octobre rose</span>';
// ---------- Accueil : liste des matchs ----------
async function homeView(){
  // réseau lent : si on a ouvert une autre page pendant le chargement, la liste ne doit pas revenir l'écraser
  // (ni laisser tourner ses relectures, qui la redessinaient ensuite toutes les 10 s à 1 min)
  const tok = route.cur, ici = () => route.cur === tok;
  const cache = lsGet('asm-home', null);
  if (cache) drawHome(cache.matches, cache.goals); else view.innerHTML = '<div class="loading">Chargement…</div>';
  const load = async () => {
    const [{ data: matches, error }, { data: g }] = await Promise.all([
      sb.from('matches').select('id,kickoff,competition,equipe,opp_logo,delegue_id,delegue_nom,club_side,home_name,away_name,half,period,running,started_at,acc,status,reporte,tab,live_par,live_at').order('kickoff', {ascending:false}).limit(1000),
      toutLire(() => sb.from('events').select('match_id,t').eq('k','goal'))
    ]);
    if (error) { if (!cache && ici()) throw error; return; }
    lsSet('asm-home', {matches, goals:g||[]});
    // responsables et admins : demandes « responsable score » à valider (la base ne montre que celles de leurs équipes)
    if (isStaff()){
      const { data: d } = await sb.from('demandes_score').select('id,match_id,nom').eq('statut', 'attente').neq('user_id', myId()).order('created_at');
      demAtt = d || [];
    } else demAtt = [];
    if (ici()) drawHome(matches, g||[]);
  };
  await load();
  if (!ici()) return;
  prefetch();
  const reload = debounce(load, 400);
  const off = liveChannel('home', reload, [{event:'*', table:'matches'}, {event:'*', table:'events'}]);
  const tick = setInterval(() => document.querySelectorAll('[data-live]').forEach(el => {
    const m = JSON.parse(el.dataset.live); el.textContent = liveTexte(m, el.dataset.res);
  }), 5000);
  const vis = () => { if (document.visibilityState==='visible') reload(); };
  document.addEventListener('visibilitychange', vis);
  const poll = fallbackPoll(off, reload);
  cleanup = () => { off(); clearInterval(tick); clearInterval(poll); document.removeEventListener('visibilitychange', vis); };
}
// filtre de l'accueil (catégorie + équipe), mémorisé sur le téléphone
const homeF = lsGet('asm-filtre', null) || { cat: '', team: lsGet('asm-team', 0) || 0 };
if (homeF.team && !homeF.cat) homeF.cat = catOf(homeF.team);
let showAllNext = false, demAtt = [];
// ---------- Partenaires du club (logos et liste de la page Partenaires du site asmfootball.fr) ----------
const PARTENAIRES = [
  ['2B Peinture', '2b-peinture'], ['À la bon’heur', 'a-la-bonne-heure'], ['Abalone', 'abalone'], ['Agri Ouest', 'agri-ouest'],
  ['Apro Steel', 'apro-steel'], ['Atoubois', 'atoubois'], ['Attila', 'attila'], ['Blanchisserie Val Ancenis', 'blanchisserie-val-d-ancenis'],
  ['Blin Patrice Peinture', 'blin-patrice'], ['Blot Menuiseries', 'blot-menuiserie'], ['Boulangerie Ange', 'boulangerie-ange'],
  ['Boulangerie Lebrun', 'boulangerie-lebrun'], ['Chope’n Co', 'chope-n-co'], ['Concept Propreté', 'concept-proprete'], ['Cotes et Murs', 'cotes-et-murs'],
  ['Créa’Cime', 'crea-cim'], ['Crédit Agricole', 'credit-agricole'], ['CT Ancenis', 'ct-ancenis'], ['Decathlon', 'decathlon'], ['EIRL Robin'],
  ['Florian Grasland Agencement', 'florian-grasland-amenagement'], ['GC Élec Info · GC Son & Lumière', 'gc-elec-son-et-lumiere'], ['Groupama', 'groupama'],
  ['Groupe Landais', 'groupe-landais'], ['Imprimerie Planchenault', 'imprimerie-planchenault'], ['Intersport', 'intersport'],
  ['Jalaber Diffusion', 'jalaber-distribution'], ['L’Ange Vin', 'l-angevin'], ['Laurent Mercier Traiteur'], ['Le 7 de Table', 'le-7-de-table'],
  ['Loire Carrelage', 'loire-carrelage'], ['Loire TP', 'loire-tp'], ['LRPC', 'lrpc'], ['Mésang’Optic', 'mesang-optic'], ['Noovimo', 'noovimo'],
  ['ODC Plomberie', 'odc-plomberie'], ['Ouest Énergies Concept', 'ouest-energies-concept'], ['Permis d’Apprendre', 'permis-d-apprendre'],
  ['Rabouin Traiteur', 'rabouin'], ['SARL Barbet Pascal', 'pascal-barbet'], ['SAS Renaud', 'sarl-renaud'], ['Scael', 'scael'], ['Singer', 'singer'],
  ['SL Environnement', 'sl-environnement'], ['Sodem Manutention', 'sodem'], ['Tendance & Reflets', 'tendance-et-reflets'],
  ['U Express Mésanger', 'u-express'], ['VM Matériaux', 'vm-materiaux']
];
const SITE_PARTENAIRES = 'https://asmfootball.fr/partenaires';
// emplacement discret en bas de page : 4 partenaires à la fois, qui changent toutes les 4 s (Tristan, 24/10).
// Ordre mélangé chaque jour, même ordre toute la journée ; les partenaires affichés suivent l'horloge,
// la page peut se redessiner (direct) sans repartir des premiers.
const PART_TOUR = 4000, PART_NB = 4;
const partOrdre = (() => { let cle = '', l = [];
  return () => {
    const j = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' });
    if (j !== cle){ let g = +j.replace(/-/g, ''); const alea = () => (g = (g * 1103515245 + 12345) % 2147483648) / 2147483648;
      l = PARTENAIRES.map(p => [alea(), p]).sort((a, b) => a[0] - b[0]).map(x => x[1]); cle = j; }
    return l;
  }; })();
const partsDuMoment = (decal = 0) => { const l = partOrdre(), t = Math.floor(Date.now() / PART_TOUR) + decal;
  return Array.from({ length: PART_NB }, (_, k) => l[(t * PART_NB + k) % l.length]); };
const partTuile = p => p[1] ? `<img src="partenaires/${p[1]}.webp" alt="${esc(p[0])}" decoding="async">` : `<span class="ptxt">${esc(p[0])}</span>`;
function partPiedHTML(){
  return `<a class="pfoot" href="${SITE_PARTENAIRES}" target="_blank" rel="noopener" aria-label="Nos partenaires (site du club)"><small>Avec le soutien de</small>
    <span class="pftuiles">${partsDuMoment().map(p => `<span class="pftuile" data-p="${esc(p[0])}">${partTuile(p)}</span>`).join('')}</span></a>`;
}
// relais : toutes les 4 s, fondu en cascade vers les 4 suivants (leurs logos sont chargés à l'avance)
setInterval(() => {
  const blocs = document.querySelectorAll('.pfoot .pftuiles');
  if (!blocs.length || document.hidden) return;
  const ps = partsDuMoment();
  partsDuMoment(1).forEach(p => { if (p[1]) new Image().src = 'partenaires/' + p[1] + '.webp'; });
  blocs.forEach(b => b.querySelectorAll('.pftuile').forEach((el, k) => {
    const p = ps[k];
    if (!p || el.dataset.p === p[0]) return;
    el.dataset.p = p[0];
    setTimeout(() => { el.classList.add('fondu'); setTimeout(() => { el.innerHTML = partTuile(p); el.classList.remove('fondu'); }, 300); }, k * 150);
  }));
}, 1000);

function drawHome(matches, goalRows){
  // matchs d'une équipe cachée : cachés à tous (un admin les affiche avec la pastille « 👁 Masquées »)
  matches = matches.filter(m => EQUIPES.some(e => e.id === m.equipe));
  const byMatch = {};
  goalRows.forEach(g => { (byMatch[g.match_id] ||= []).push({k:'goal', t:g.t}); });
  const isMine = m => !!myId() && m.delegue_id === myId() && m.status !== 'termine';
  const card = m => {
    const evs = byMatch[m.id] || [];
    const me = isMine(m);
    const c = clubSide(m);
    let badge = '', mid;
    if (m.status==='prevu') mid = m.reporte ? '<span class="mrep">Reporté</span>' : `<span class="mtime">${esc(hhmm(m.kickoff))}</span>`;
    else mid = `<span class="msc">${goals(evs,'H')}<i>–</i>${goals(evs,'A')}</span>${m.tab ? (b => `<small class="mtab">tab ${b.b.H}-${b.b.A}</small>`)(tabBilan(m.tab)) : ''}${liveActif(m) ? '<small class="mlive">🎥 vidéo en direct</small>' : ''}`;
    const rd = m.status === 'direct' ? RES_DIRECT[resultOf(m, evs)] : null;
    if (m.status==='direct') badge = `<span class="badge live ${rd[0]}" data-res="${rd[1]}" data-live='${esc(JSON.stringify({status:m.status,kickoff:m.kickoff,period:m.period,half:m.half,running:m.running,started_at:m.started_at,acc:m.acc}))}'>${liveTexte(m, rd[1])}</span>`;
    else if (m.status==='termine'){ const r = resultOf(m, evs); badge = `<span class="badge ${r==='V'?'w':r==='D'?'l':''}">${r==='V'?'Victoire':r==='D'?'Défaite':'Nul'}</span>`; }
    const side = t => `<div class="mside${c===t?' club':''}">${logoOf(m,t) ? logoImg(m,t,'mlg') : '<span class="mlg ph"></span>'}<span>${esc(teamName(m,t))}</span></div>`;
    const rf = m.status === 'termine' ? ' f' + ({ V: 'w', D: 'l', N: 'n' })[resultOf(m, evs)] : '';
    return `<a class="mcard${m.status==='direct' ? ' live ' + rd[0] : ''}${rf}${me ? ' mine' : ''}${jourRose(m) ? ' orose' : ''}" href="#/match/${esc(m.id)}">
      <div class="mtop"><span class="tchip" title="${esc(teamLabel(m.equipe))}">${teamLetter(m.equipe)}</span><span class="mcomp">${CATS.length > 1 ? esc(catOf(m.equipe)) + (m.competition ? " · " : "") : ""}${esc(m.competition || (CATS.length > 1 ? "" : teamLabel(m.equipe)))}</span>${jourRose(m) ? RUBAN_ROSE : matchOctobre(m) ? PIN_ROSE : ''}${canManage(m) && !me ? `<span class="gerer" role="link" tabindex="0" data-href="#/gerer/${esc(m.id)}" aria-label="Gérer ce match">✎ Gérer</span>` : ''}${badge}</div>
      <div class="mrow">${side('H')}<div class="mmid">${mid}</div>${side('A')}</div>
      ${m.status === 'termine' || m.reporte ? '' /* match fini : plus de responsable score sur l'accueil (il reste sur la page du match) */
        : me ? `<div class="mdeleg" role="link" tabindex="0" data-href="#/gerer/${esc(m.id)}"><span><b>Tu es responsable score de ce match</b><small>C’est toi qui saisis le score et les remplacements.</small></span><span class="mdgo">Gérer ›</span></div>`
        : m.delegue_nom ? `<div class="mdel">Responsable score : ${esc(m.delegue_nom)}</div>`
        : demAtt.some(d => d.match_id === m.id) ? `<div class="mdem">🙋 Demande de ${esc(demAtt.filter(d => d.match_id === m.id).map(d => d.nom).join(', '))} à valider</div>` : ''}</a>`;
  };
  const byDay = list => { let h = '', last = ''; list.forEach(m => { const d = new Date(m.kickoff).toLocaleDateString('fr-FR', {weekday:'long', day:'numeric', month:'long'}); if (d !== last){ h += `<div class="day">${esc(d)}</div>`; last = d; } h += card(m); }); return h; };
  const all = matches;
  // les matchs dont on est le délégué restent affichés, quel que soit le filtre d'équipe
  matches = matches.filter(m => inFilter(homeF, m.equipe) || isMine(m));
  // même heure : les dernières équipes d'abord, la A en dernier
  const byTeam = (a,b) => teamRank(b.equipe) - teamRank(a.equipe);
  const asc = (a,b) => a.kickoff.localeCompare(b.kickoff) || byTeam(a,b), desc = (a,b) => b.kickoff.localeCompare(a.kickoff) || byTeam(a,b);
  const live = matches.filter(m=>m.status==='direct').sort(asc);
  const next = matches.filter(m=>m.status==='prevu' && !m.reporte).sort(asc);
  // reportés par le district, nouvelle date pas encore connue : à part, sous « À venir » (avec la date prévue au départ)
  const reportes = matches.filter(m=>m.status==='prevu' && m.reporte).sort(asc);
  // derniers matchs terminés : restent en haut (sous le direct). Ceux du week-end (vendredi → lundi) jusqu'au mardi 6 h,
  // les autres jusqu'au lendemain 6 h.
  const resteEnHaut = m => {
    const d = new Date(m.kickoff), dow = d.getDay(), fin = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 6);
    fin.setDate(fin.getDate() + ([5, 6, 0, 1].includes(dow) ? ((2 - dow + 7) % 7 || 7) : 1));
    return Date.now() < fin.getTime();
  };
  const doneAll = matches.filter(m=>m.status==='termine');
  // derniers résultats : le jour le plus récent d'abord, puis la A en haut et les autres équipes en dessous
  const jourDe = m => new Date(m.kickoff).toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' });
  const doneToday = doneAll.filter(resteEnHaut).sort((a, b) => jourDe(b).localeCompare(jourDe(a)) || teamRank(a.equipe) - teamRank(b.equipe) || a.kickoff.localeCompare(b.kickoff));
  const done = doneAll.filter(m => !resteEnHaut(m)).sort(desc);
  // demandes à valider : une ligne par match (équipe, adversaire, date, qui demande)
  const demParMatch = {};
  demAtt.forEach(d => { (demParMatch[d.match_id] ||= []).push(d.nom); });
  const demHtml = Object.entries(demParMatch).map(([mid, noms]) => {
    const m = all.find(x => x.id === mid);
    const quoi = m ? `${esc(teamLetter(m.equipe))} · ${esc(teamName(m, oppSide(m)))} · ${esc(fmtDate(m.kickoff))}` : "Match";
    return `<a class="demitem" href="#/match/${esc(mid)}"><span><b>${quoi}</b><small>${esc(noms.join(', '))}</small></span><i>Voir ›</i></a>`;
  }).join('');
  let html = (demHtml ? `<div class="dembar"><div class="demtitle">🙋 Demande${demAtt.length > 1 ? 's' : ''} pour être responsable score à valider</div>${demHtml}</div>` : '')
    + teamFilterHTML(homeF, true);
  if (live.length) html += `<div class="sec">En direct</div>` + live.map(card).join('');
  if (doneToday.length) html += `<div class="sec">Derniers résultats</div>` + doneToday.map(card).join('');
  const NEXT_MAX = 6;
  if (next.length) html += `<div class="sec">À venir</div>` + byDay(showAllNext ? next : next.filter((m, i) => i < NEXT_MAX || isMine(m)))
    + (next.length > NEXT_MAX && !showAllNext ? `<button class="fbtn" id="moreNext" style="width:100%">Voir les ${next.length} matchs à venir</button>` : '');
  if (reportes.length) html += `<div class="sec">Reportés · nouvelle date à venir</div>` + reportes.map(m => `<div class="day">Prévu le ${esc(new Date(m.kickoff).toLocaleDateString('fr-FR', {weekday:'long', day:'numeric', month:'long'}))}</div>` + card(m)).join('');
  if (done.length) html += `<div class="sec">Résultats</div>` + byDay(done);
  if (!matches.length) html += `<div class="empty" style="margin-top:12px">Aucun match ${homeF.team ? 'des ' + esc(teamLabel(homeF.team)) + ' ' : homeF.cat ? 'en ' + esc(homeF.cat) + ' ' : ''}pour l'instant.${isStaff() ? '' : ' Reviens le jour du match pour le suivre en direct.'}</div>`;
  html += partPiedHTML();
  view.innerHTML = html;
  bindTeamFilter(view, homeF, true, () => { lsSet('asm-filtre', homeF); showAllNext = false; drawHome(all, goalRows); });
  view.querySelectorAll('.gerer, .mdeleg').forEach(g => {
    const go = e => { e.preventDefault(); e.stopPropagation(); location.hash = g.dataset.href; };
    g.onclick = go; g.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') go(e); };
  });
  const more = $('moreNext'); if (more) more.onclick = () => { showAllNext = true; drawHome(all, goalRows); };
}

// ---------- Match : vue publique en direct ----------
async function fetchMatch(id){
  const [{ data: m, error }, { data: evs, error: e2 }] = await Promise.all([
    sb.from('matches').select('*').eq('id', id).maybeSingle(),
    sb.from('events').select('*').eq('match_id', id)
  ]);
  if (error || e2) throw (error || e2);
  if (m && m.compo_cachee && session){
    // compo cachée : la vue terrain (place de départ, changements de poste) est rangée avec elle
    const { data: p } = await sb.from('compos_privees').select('rosters,terrain').eq('match_id', id).maybeSingle();
    if (p){ m.rosters = p.rosters; if (p.terrain) m.terrain = { ...p.terrain, on: terrainActif(m) }; }
  }
  return { m, evs: evs || [] };
}
// Matchs de coupe : niveau des deux équipes (le nôtre = championnat de l'équipe, celui de l'adversaire est relevé sur la FFF)
const NIV_ORDRE = t => { const m = String(t || '').match(/(National|Régional|District)\s*(\d+)/i); if (!m) return null; return ({ national: 0, 'régional': 3, district: 6 })[m[1].toLowerCase()] + (+m[2]); };
// { H: 'District 2', A: 'District 3', d } (d > 0 : adversaire au-dessus) ou null hors coupe / niveau inconnu
function niveaux(m){
  if (!m.opp_niveau || !/coupe|challenge|troph/i.test(m.competition || '')) return null;
  const home = lsGet('asm-home', null);
  const champ = ((home && home.matches || []).find(x => x.equipe === m.equipe && / · J\d+$/.test(x.competition)) || {}).competition;
  // sans match de championnat dans l'appli (équipe exceptionnelle, ex. U18 en Gambardella) : niveau indiqué sur l'équipe
  const notre = champ ? champ.replace(/ · J\d+$/, '').replace(/ · .*$/, '') : (teamOf(m.equipe).niveau || '');
  const a = NIV_ORDRE(notre), b = NIV_ORDRE(m.opp_niveau);
  return { [clubSide(m)]: notre, [oppSide(m)]: m.opp_niveau, d: a != null && b != null ? a - b : null };
}
// sous le tableau d'affichage : l'écart de divisions (les niveaux sont sous le nom de chaque équipe)
function niveauHTML(m){
  const n = niveaux(m);
  if (!n || n.d == null) return '';
  const ecart = n.d === 0 ? 'Même niveau' : `Adversaire ${Math.abs(n.d)} division${Math.abs(n.d) > 1 ? 's' : ''} ${n.d > 0 ? 'au-dessus' : 'en dessous'}`;
  return `<div class="nivline"><span class="${n.d > 0 ? 'up' : n.d < 0 ? 'down' : ''}">${esc(ecart)}</span></div>`;
}
// matchs à l'extérieur : lieu discret, qui ouvre l'adresse puis Waze ou Google Maps (à domicile : le type de terrain seul)
function lieuHTML(m){
  if (clubSide(m) !== 'A') return surfaceHTML(m);
  // match terminé (ou lieu inconnu) : plus d'itinéraire, mais le type de terrain reste affiché
  if (!m.adresse || m.status === 'termine') return surfaceHTML(m);
  const ville = m.adresse.split(', ').pop().replace(/^\d{5}\s*/, '');
  return `<button class="lieu" id="btnLieu">📍 ${esc(m.lieu || 'Lieu du match')}${ville ? ' · ' + esc(ville) : ''}</button>${surfaceHTML(m)}`;
}
// Arbitrage du match, visible de tous :
// - officiels désignés par la FFF (noms relevés par la tâche des horaires, comme sur le site de la FFF) ;
// - convocation du club (vendredi soir, matches.arbitrage) : « officiel », « adversaire » ou nom d'un bénévole ;
// - bénévoles du club qui ont accepté un poste dans l'onglet Arbitres (accepte = résultat de arbitres_club).
const POSTE_ARB = { central: 'Arbitre central', touche: 'Arbitre de touche', delegue: 'Délégué' };
function arbitresHTML(m, accepte){
  const a = m.arbitres || {}, c = m.arbitrage || {}, ass = [a.a1, a.a2].filter(Boolean), out = [];
  if (a.centre || ass.length) out.push(`<div class="arbitres"><b>🧑‍⚖️ Arbitres officiels (FFF)</b>Centre : ${esc(a.centre || '?')}${ass.length ? ` · Assistant${ass.length > 1 ? 's' : ''} : ${ass.map(esc).join(', ')}` : ''}</div>`);
  else if (c.arbitre === 'officiel') out.push('<div class="arbitres"><b>🧑‍⚖️ Arbitre officiel (FFF)</b>Désigné par la FFF, nom pas encore publié</div>');
  if (c.arbitre === 'adversaire') out.push('<div class="arbitres"><b>🧑‍⚖️ Arbitre</b>Fourni par l’adversaire</div>');
  const L = [], nom = v => v && !/^(officiel|adversaire)$/.test(v) ? v : null;
  const ajoute = (p, n) => { if (n && !L.some(x => x.poste === p && x.nom === n)) L.push({ poste: p, nom: n }); };
  ajoute('central', nom(c.arbitre)); ajoute('touche', nom(c.touche)); ajoute('delegue', nom(c.police));
  (accepte || []).forEach(x => ajoute(x.poste, x.nom));
  if (L.length) out.push(`<div class="arbitres club"><b>🙋 Arbitres bénévoles du club</b>${L.map(x => `${POSTE_ARB[x.poste] || esc(x.poste)} : ${esc(x.nom)}`).join(' · ')}</div>`);
  return out.join('');
}
async function arbitresClub(m){
  const { data, error } = await sb.rpc('arbitres_club', { p_match: m.id });
  return error || !Array.isArray(data) ? [] : data;
}
// type de terrain relevé sur la FFF (domicile et extérieur)
function surfaceHTML(m){
  if (!m.surface) return '';
  const s = m.surface, ic = /synth/i.test(s) ? '🟩' : /stabil|sable|terre/i.test(s) ? '🟫' : '🌱';
  return `<div class="surface">${ic} ${esc(s)}</div>`;
}
// ---------- Météo du match (Open-Meteo, gratuit, sans compte) ----------
// Avant le match : prévision à l'heure du coup d'envoi (jusqu'à 16 jours avant) ; pendant : la météo du moment.
// Lieu : l'adresse du stade à l'extérieur (base d'adresses nationale), Mésanger à domicile.
const METEO = { 0: ['☀️', 'Ensoleillé'], 1: ['🌤️', 'Plutôt ensoleillé'], 2: ['⛅', 'Éclaircies'], 3: ['☁️', 'Couvert'], 45: ['🌫️', 'Brouillard'], 48: ['🌫️', 'Brouillard givrant'],
  51: ['🌦️', 'Bruine'], 53: ['🌦️', 'Bruine'], 55: ['🌧️', 'Forte bruine'], 56: ['🌧️', 'Bruine verglaçante'], 57: ['🌧️', 'Bruine verglaçante'],
  61: ['🌦️', 'Pluie faible'], 63: ['🌧️', 'Pluie'], 65: ['🌧️', 'Forte pluie'], 66: ['🌧️', 'Pluie verglaçante'], 67: ['🌧️', 'Pluie verglaçante'],
  71: ['🌨️', 'Neige faible'], 73: ['🌨️', 'Neige'], 75: ['🌨️', 'Forte neige'], 77: ['🌨️', 'Grains de neige'],
  80: ['🌦️', 'Averses'], 81: ['🌧️', 'Averses'], 82: ['⛈️', 'Fortes averses'], 85: ['🌨️', 'Averses de neige'], 86: ['🌨️', 'Averses de neige'],
  95: ['⛈️', 'Orage'], 96: ['⛈️', 'Orage et grêle'], 99: ['⛈️', 'Orage et grêle'] };
// nombre de jours (calendrier, heure de Paris) entre aujourd'hui et le jour du match
const joursAvant = m => { const j = d => new Date(new Date(d).toLocaleDateString('en-CA', { timeZone: 'Europe/Paris' })).getTime(); return Math.round((j(m.kickoff) - j(Date.now())) / 864e5); };
// prévision affichée à partir de 7 jours avant (le dimanche pour le dimanche suivant), puis pendant le match
// match reporté par le district (matches.reporte, vérif FFF ou Gérer › Modifier les infos) : bandeau en haut de la page du match
const reporteHTML = m => m.status === 'prevu' && m.reporte ? '<div class="reportbar"><b>⏸️ Match reporté</b><small>Nouvelle date pas encore fixée : il reviendra dans « À venir » dès qu’elle sera connue.</small></div>' : '';
const meteoUtile = m => !m._partiel && (m.status === 'direct' || (m.status === 'prevu' && !m.reporte && joursAvant(m) >= 0 && joursAvant(m) <= 7));
async function meteoPosition(m){
  const ext = clubSide(m) === 'A' && m.adresse;
  const q = ext ? m.adresse : 'Mésanger 44522';
  const cache = lsGet('asm-geo', {});
  if (cache[q] && cache[q].ville) return cache[q];
  const r = await fetch('https://api-adresse.data.gouv.fr/search/?limit=1&q=' + encodeURIComponent(q));
  const f = ((await r.json()).features || [])[0];
  if (!f) throw new Error('adresse');
  // nom de la commune bien orthographié (« Ligné », et non « LIGNE » comme sur la FFF)
  const ville = ext ? (f.properties.city || m.adresse.split(', ').pop().replace(/^\d{5}\s*/, '')) : 'Mésanger';
  const pos = { lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0], ville };
  cache[q] = pos; lsSet('asm-geo', cache);
  return pos;
}
async function meteoRemplir(m, box){
  if (!box) return '';
  const cle = 'asm-meteo-' + m.id + '-' + m.status, c = lsGet(cle, null);
  // mise à jour toutes les 30 min le jour du match, une fois par jour avant
  const jourJ = m.status === 'direct' || joursAvant(m) <= 0;
  const frais = c && (jourJ ? Date.now() - c.t < 30 * 60000
    : new Date(c.t).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' }) === new Date().toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' }));
  let d = frais ? c.d : null;
  const pos = await meteoPosition(m);
  if (!d){
    const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${pos.lat}&longitude=${pos.lon}&timezone=Europe%2FParis&forecast_days=16`
      + '&current=temperature_2m,weather_code,wind_speed_10m&hourly=temperature_2m,weather_code,precipitation_probability,wind_speed_10m');
    const j = await r.json(); if (!j || !j.hourly) throw new Error('météo');
    d = { current: j.current, hourly: j.hourly };
    lsSet(cle, { t: Date.now(), d });
    lsPlafond('asm-cles-meteo', 'asm-meteo-', cle, 10);
  }
  let html = '';
  if (m.status === 'direct' && d.current){
    const [ic, lib] = METEO[d.current.weather_code] || ['🌡️', ''];
    html = `<div class="meteo"><span class="meteoic">${ic}</span><div><b>En ce moment à ${esc(pos.ville)} : ${Math.round(d.current.temperature_2m)}°</b><small>${esc(lib)} · vent ${Math.round(d.current.wind_speed_10m)} km/h</small></div></div>`;
  } else {
    // heure du coup d'envoi à Paris, arrondie à l'heure la plus proche, au format d'Open-Meteo (2026-10-18T15:00)
    const k = new Date(new Date(m.kickoff).getTime() + 30 * 60000);
    const p = Object.fromEntries(new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(k).map(x => [x.type, x.value]));
    const i = d.hourly.time.indexOf(`${p.year}-${p.month}-${p.day}T${p.hour}:00`);
    if (i < 0) return '';
    const [ic, lib] = METEO[d.hourly.weather_code[i]] || ['🌡️', ''];
    const pluie = d.hourly.precipitation_probability[i];
    html = `<div class="meteo"><span class="meteoic">${ic}</span><div><b>Météo prévue au coup d’envoi : ${Math.round(d.hourly.temperature_2m[i])}°</b><small>${esc(lib)}${pluie != null && pluie >= 10 ? ' · pluie ' + pluie + ' %' : ''} · vent ${Math.round(d.hourly.wind_speed_10m[i])} km/h · ${esc(pos.ville)}</small></div></div>`;
  }
  if (box.isConnected) box.innerHTML = html;
  return html;
}
function openLieu(m){
  const a = encodeURIComponent(m.adresse);
  const waze = 'https://waze.com/ul?q=' + a + '&navigate=yes';
  const gmaps = 'https://www.google.com/maps/dir/?api=1&destination=' + a;
  openSheet(`<h3 id="shTitle">Lieu du match</h3><p><b>${esc(m.lieu || '')}</b><br>${esc(m.adresse)}</p>
    <div class="foot lieufoot" style="margin-top:14px"><a class="fbtn primary" data-go href="${esc(waze)}" target="_blank" rel="noopener">Waze</a><a class="fbtn primary" data-go href="${esc(gmaps)}" target="_blank" rel="noopener">Google Maps</a><button class="fbtn" id="lieuCopy">Copier</button></div>`);
  document.querySelectorAll('#shBody [data-go]').forEach(b => b.onclick = () => closeSheet());
  // pour fermer : toucher en dehors de la fenêtre
  $('lieuCopy').onclick = async () => {
    try{ await navigator.clipboard.writeText(m.adresse); toast('Adresse copiée'); closeSheet(); }catch(e){ prompt('Adresse du match', m.adresse); }
  };
}
function boardHTML(m, evs, staff){
  const c = clubSide(m), niv = niveaux(m);
  const tniv = t => niv && niv[t] ? `<span class="tniv">${esc(niv[t])}</span>` : '';
  return `<section class="board" aria-label="Tableau d'affichage">
    <div class="bmeta"><span>${esc(teamLabel(m.equipe))} · ${esc(fmtDate(m.kickoff))}${m.competition ? ' · ' + esc(m.competition) : ''}</span>${m.status==='direct' ? (rd => `<span class="badge live ${rd[0]}">${directPerime(m) ? 'Sûrement fini' : 'Direct'} · ${rd[1]}</span>`)(RES_DIRECT[resultOf(m, evs)]) : ''}</div>
    <div class="teams">
      <div class="team">${logoImg(m,'H','blg')}<span class="tname${c==='H'?' club':''}">${esc(teamName(m,'H'))}</span>${tniv('H')}</div>
      <div class="score" aria-live="polite"><span id="scH">${goals(evs,'H')}</span><span class="sep">–</span><span id="scA">${goals(evs,'A')}</span></div>
      <div class="team">${logoImg(m,'A','blg')}<span class="tname${c==='A'?' club':''}">${esc(teamName(m,'A'))}</span>${tniv('A')}</div>
    </div>
    ${m.tab ? (b => `<div class="btab">Tirs au but : ${b.b.H} – ${b.b.A}</div>`)(tabBilan(m.tab)) : ''}
    <div class="clockrow">
      <div>${staff ? `<button class="clock" id="clock" aria-label="Régler le chrono">${clockText(m)}</button>` : `<div class="clock" id="clock">${m.status==='prevu' ? '--:--' : clockText(m)}</div>`}<div class="period" id="period">${esc(periodText(m))}</div></div>
      ${staff ? `<div class="clockbtns"><button class="cbtn ghost" id="btnPeriod"></button><button class="cbtn" id="btnClock"></button></div>` : ''}
    </div>
  </section>`;
}
// heure de rendez-vous au stade (feuille des convocations) : pour les personnes connectées, jusqu'au coup d'envoi
function rdvHTML(m){
  if (!myId() || !m.rdv || m.status !== 'prevu' || m.reporte || Date.now() >= new Date(m.kickoff).getTime()) return '';
  const h = new Date(m.rdv).toLocaleTimeString('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' }).replace(':', 'h');
  return `<div class="rdv" id="rdvBox">🕐 RDV au stade à <b>${esc(h)}</b></div>`;
}
function lineupsHTML(m, evs = []){
  const k = monJoueur();
  // à côté de chaque joueur : ses buts, cartons, entrée et sortie (d'après la chronologie)
  const actions = (t, n) => {
    if (!n) return '';
    const e = evs.filter(e => e.t === t).sort((a, b) => (+a.sort || 0) - (+b.sort || 0));
    const C = { yellow: 'y', white: 'w', red: 'r' };
    // dans l'ordre du match
    const h = e.map(x => x.k === 'goal' && x.n === n ? `<span class="la" title="But ${esc(x.min)}">⚽<small>${esc(x.min)}</small></span>`
      : C[x.k] && x.n === n ? `<span class="la" title="${esc(LABEL[x.k])} ${esc(x.min)}"><i class="kc ${C[x.k]}"></i><small>${esc(x.min)}</small></span>`
      : x.k === 'sub' && x.in_n === n ? `<span class="la in" title="Entré à la ${esc(x.min)}">↑<small>${esc(x.min)}</small></span>`
      : x.k === 'sub' && x.out_n === n ? `<span class="la out" title="Sorti à la ${esc(x.min)}">↓<small>${esc(x.min)}</small></span>` : '').filter(Boolean);
    return h.length ? `<span class="lacts">${h.join('')}</span>` : '';
  };
  const side = t => {
    const li = p => `<li${k && p.name && t === clubSide(m) && playerKey(p.name) === k ? ' class="moi"' : ''}><b>${esc(p.n || "–")}</b><span>${esc(p.name)}</span>${actions(t, p.n)}</li>`;
    const list = rosterSorted(m,t);
    if (!list.length) return `<div><h3>${esc(teamName(m,t))}</h3><p class="nolu">Pas encore saisie</p></div>`;
    if (!list.some(p => p.name)) return `<div><h3>${esc(teamName(m,t))}</h3><p class="nolu">Numéros seulement, sans noms</p></div>`;
    const tit = list.filter(p=>!p.sub), rem = list.filter(p=>p.sub);
    return `<div><h3>${esc(teamName(m,t))}</h3>`
      + (tit.length ? `<div class="lusub">Titulaires</div><ol>${tit.map(li).join('')}</ol>` : '')
      + (rem.length ? `<div class="lusub">Remplaçants</div><ol class="bench">${rem.map(li).join('')}</ol>` : '')
      + '</div>';
  };
  const has = rosterOf(m,'H').length || rosterOf(m,'A').length;
  // catégorie anonymisée : aucune compo pour le public (la base la garde privée en permanence)
  if (anonPublic(m)) return '';
  // compo cachée : le public sait seulement si elle a été saisie
  if (m.compo_cachee && !canManage(m)) return m.compo_cachee_saisie
    ? '<section class="log"><div class="loghead"><h2>Compositions</h2></div><div class="empty">🔒 Compo saisie, non accessible au public.</div></section>' : '';
  if (!has && !canManage(m)) return '';
  const vis = anonyme(m.equipe) ? '<span class="vistog off static"><i></i>Cachée au public</span>'
    : isTeamManager(m.equipe)
    ? `<button type="button" class="vistog${m.compo_cachee ? ' off' : ''}" id="compoVis" aria-pressed="${!m.compo_cachee}"><i></i>${m.compo_cachee ? 'Cachée au public' : 'Visible par tous'}</button>`
    : m.compo_cachee ? '<span class="vistog off static"><i></i>Cachée au public</span>' : '';
  return `<section class="log"><div class="loghead"><h2>Compositions</h2>${canManage(m) ? `<a class="link" href="#/gerer/${esc(m.id)}/compo">${has ? 'Modifier' : '📋 Saisir la compo'}</a>` : ''}</div>`
    + (vis ? `<div class="visrow">${vis}<small>${anonyme(m.equipe) ? 'Catégorie anonymisée : la compo n’est jamais visible du public, seuls ceux qui gèrent le match la voient.' : m.compo_cachee ? 'Seuls les responsables d’équipe, les admins et le responsable score du match la voient.' + (m.status === 'prevu' ? ' Elle sera visible par tous 15 min avant le coup d’envoi.' : '') : 'Tout le monde peut la voir sur la page du match.'}</small></div>` : '')
    + (has && m.status !== 'prevu' && evs.some(e => e.k === 'sub') ? `<button type="button" class="link rempbtn" id="rempBtn">${lsGet('asm-voir-remp', false) ? 'Masquer les remplacements' : 'Afficher les remplacements'}</button>` : '')
    + (has ? `<div class="lineups${lsGet('asm-voir-remp', false) ? ' remp' : ''}">${side('H')}${side('A')}</div>` : '<div class="empty">Compo pas encore saisie.</div>')
    + '</section>';
}
// ---------- Vue terrain (option activée par le responsable score) ----------
// Nos joueurs sur le terrain et sur le banc, minute par minute. Un remplaçant prend d'office la place du joueur qu'il
// remplace ; quand les joueurs se décalent, on touche deux joueurs pour noter le changement de poste.
// matches.terrain = { on, f: dispositif, d: [11 numéros : place de départ], p: [{ s: minute, a, b }] }
const TERRAIN_DISPOS = {
  '4-4-2': [[50,91,'Gardien',1],[14,72,'Arrière gauche',3],[38,75,'Défenseur central',4],[62,75,'Défenseur central',5],[86,72,'Arrière droit',2],[14,47,'Milieu gauche',11],[38,51,'Milieu central',6],[62,51,'Milieu central',8],[86,47,'Milieu droit',7],[36,22,'Attaquant',10],[64,22,'Attaquant',9]],
  '4-3-3': [[50,91,'Gardien',1],[14,72,'Arrière gauche',3],[38,75,'Défenseur central',4],[62,75,'Défenseur central',5],[86,72,'Arrière droit',2],[28,50,'Milieu',8],[50,56,'Milieu défensif',6],[72,50,'Milieu',10],[16,24,'Ailier gauche',11],[50,18,'Avant-centre',9],[84,24,'Ailier droit',7]],
  '4-2-3-1': [[50,91,'Gardien',1],[14,72,'Arrière gauche',3],[38,75,'Défenseur central',4],[62,75,'Défenseur central',5],[86,72,'Arrière droit',2],[36,57,'Milieu défensif',6],[64,57,'Milieu défensif',8],[16,36,'Ailier gauche',11],[50,38,'Meneur',10],[84,36,'Ailier droit',7],[50,16,'Avant-centre',9]],
  '3-5-2': [[50,91,'Gardien',1],[26,74,'Défenseur central',4],[50,76,'Défenseur central',5],[74,74,'Défenseur central',6],[10,48,'Piston gauche',3],[32,54,'Milieu',8],[50,44,'Meneur',10],[68,54,'Milieu',7],[90,48,'Piston droit',2],[36,20,'Attaquant',9],[64,20,'Attaquant',11]],
  // foot à 8 (Senior F)
  '3-3-1': [[50,91,'Gardien',1],[20,72,'Défenseur gauche',3],[50,75,'Défenseur central',4],[80,72,'Défenseur droit',2],[20,46,'Milieu gauche',7],[50,50,'Milieu central',6],[80,46,'Milieu droit',8],[50,20,'Attaquant',9]],
  '2-3-2': [[50,91,'Gardien',1],[32,74,'Défenseur',2],[68,74,'Défenseur',3],[16,48,'Milieu gauche',7],[50,52,'Milieu central',6],[84,48,'Milieu droit',8],[34,21,'Attaquant',9],[66,21,'Attaquant',10]],
  '3-2-2': [[50,91,'Gardien',1],[20,73,'Défenseur gauche',3],[50,76,'Défenseur central',4],[80,73,'Défenseur droit',2],[34,50,'Milieu',6],[66,50,'Milieu',8],[34,21,'Attaquant',9],[66,21,'Attaquant',10]],
  '2-4-1': [[50,91,'Gardien',1],[32,74,'Défenseur',2],[68,74,'Défenseur',3],[12,48,'Milieu gauche',7],[38,53,'Milieu',6],[62,53,'Milieu',8],[88,48,'Milieu droit',10],[50,20,'Attaquant',9]]
};
// nombre de joueurs sur le terrain de l'équipe (11, ou 8 pour le foot à 8) et dispositifs correspondants
const nbTerrain = m => teamOf(m.equipe).joueurs || 11;
const disposDe = m => Object.keys(TERRAIN_DISPOS).filter(f => TERRAIN_DISPOS[f].length === nbTerrain(m));
const terrainActif = m => !!(m.terrain && m.terrain.on);
// bouton « Vue terrain » : elle ne peut pas être activée tant que la compo est cachée au public ; déjà activée,
// elle reste cachée avec la compo et s'affiche pour tous au coup d'envoi, en même temps qu'elle (Tristan, 24/10)
function terrainTogHTML(m, id, txtOn){
  const on = terrainActif(m), bloque = !!m.compo_cachee && !on;
  const txt = bloque ? 'Compo cachée au public : la vue terrain ne peut pas être activée tant qu’elle est cachée.'
    : on && m.compo_cachee ? `Cachée au public avec la compo${m.status === 'prevu' ? ', affichée pour tous 15 min avant le coup d’envoi' : ''}. Touche deux joueurs pour noter un changement de poste.`
    : on ? txtOn : 'Affiche nos joueurs sur le terrain et sur le banc, minute par minute.';
  return `<button type="button" class="vistog${on ? '' : ' off'}" id="${id}" aria-pressed="${on}"${bloque ? ' disabled' : ''}><i></i>Vue terrain</button><small>${txt}</small>`;
}
const terrainVue = new Map();   // par match : { T (null = dernière minute connue), sel }
// place de départ : chaque poste reçoit le titulaire qui porte son numéro « habituel » (le numéro du jour dit où il joue :
// 92 % des départs sur la même ligne, même quand le numéro change) ; un titulaire dont le numéro n'a pas de poste
// (12 et plus…) va à la place libre la plus proche de son poste connu (conn : numéro → [x, y], les cages seulement pour un gardien), les autres complètent
function terrainDepart(f, tit, conn){
  const slots = TERRAIN_DISPOS[f], res = Array(slots.length).fill(null);
  slots.forEach((s, i) => { const n = String(s[3]); if (tit.includes(n) && !res.includes(n)) res[i] = n; });
  if (conn && conn.size){
    const paires = [];
    tit.filter(n => !res.includes(n)).forEach(n => { const c = conn.get(n); if (c) slots.forEach((s, i) => { if (res[i] == null && (i === 0) === (c[1] > 85)) paires.push([Math.hypot(s[0] - c[0], s[1] - c[1]), n, i]); }); });
    paires.sort((a, b) => a[0] - b[0]).forEach(([, n, i]) => { if (res[i] == null && !res.includes(n)) res[i] = n; });
  }
  const reste = tit.filter(n => !res.includes(n)); res.forEach((v, i) => { if (v == null) res[i] = reste.shift() || null; });
  return res;
}
// Postes connus de chaque joueur, d'après ses places de départ en 4-3-3 (justes ; doute sur le 3-5-2 : Tristan, 08/11) et les corrections à la main ;
// l'équipe garde aussi son dernier dispositif. Une place attribuée faute de poste pour son numéro ne compte pas,
// sauf si quelqu'un l'a réglée (terrain.m = numéros placés à la main au coup d'envoi).
// postesEquipe : équipe → { pos: Map(clé du joueur → [x, y]), f }
const postesEquipe = new Map(), postesCharge = new Map();
function chargerPostes(eq){
  if (postesCharge.has(eq)) return postesCharge.get(eq);
  const pr = (async () => {
    const { data: ms, error } = await sb.from('matches').select('id,club_side,rosters,terrain').eq('equipe', eq)
      .not('terrain', 'is', null).neq('status', 'prevu').order('kickoff', { ascending: false }).limit(15);
    if (error) throw error;
    const liste = (ms || []).filter(m => m.terrain && TERRAIN_DISPOS[m.terrain.f] && Array.isArray(m.terrain.d) && m.terrain.d.length === TERRAIN_DISPOS[m.terrain.f].length);
    const ids = liste.filter(m => (m.terrain.p || []).length).map(m => m.id);   // les remplacements ne servent qu'à rejouer les échanges
    const { data: evs } = ids.length ? await sb.from('events').select('match_id,t,k,n,in_n,out_n,min,sort').in('match_id', ids).in('k', ['sub', 'red']) : { data: [] };
    const vus = new Map();   // clé du joueur → places réglées à la main, de la plus récente à la plus ancienne
    for (const m of liste){
      const t = m.terrain, slots = TERRAIN_DISPOS[t.f], roster = ((m.rosters || {})[clubSide(m)]) || [];
      const tit = roster.filter(p => !p.sub && p.n).map(p => String(p.n)), devine = terrainDepart(t.f, tit), vu = new Map();
      // place de départ incomplète ou faite avec d'autres numéros (numéros ajoutés après coup) : rien à en tirer
      if (!t.d.every(n => tit.includes(String(n))) || new Set(t.d).size !== t.d.length) continue;
      t.d.forEach((n, i) => { if ((t.f === '4-3-3' && String(slots[i][3]) === String(n)) || (t.m || []).includes(n) || devine[i] !== n) vu.set(String(n), slots[i]); });
      // échanges notés en 1re mi-temps = corrections du placement (après, c'est tactique) ; les cages seulement dans les 5 premières minutes
      const ech = new Map(), evM = (evs || []).filter(e => e.match_id === m.id);
      (t.p || []).filter(x => x.s < 46).forEach(x => {
        const { pl } = terrainEtat(m, evM, { f: t.f, d: t.d.slice(), p: t.p }, x.s), ia = pl.indexOf(String(x.a)), ib = pl.indexOf(String(x.b));
        if (ia < 0 || ib < 0 || ((ia === 0 || ib === 0) && x.s > 5)) return;
        ech.set(String(x.a), slots[ia]); ech.set(String(x.b), slots[ib]);
      });
      // échange annulé ensuite (revenu à sa place de départ) : pas une correction
      ech.forEach((s, n) => { const i = t.d.indexOf(n); if (i < 0 || slots[i] !== s) vu.set(n, s); });
      vu.forEach((s, n) => { const p = roster.find(x => String(x.n) === n); const k = p && p.name ? playerKey(p.name) : null; if (k) vus.set(k, [...(vus.get(k) || []), [s[0], s[1]]]); });
    }
    // poste habituel = celui tenu le plus souvent sur ses 5 derniers matchs (à 15 près), le plus récent en cas d'égalité :
    // un dépannage ailleurs un dimanche ne le déplace pas la semaine suivante (Tristan, 08/11)
    const pos = new Map();
    vus.forEach((l, k) => {
      l = l.slice(0, 5);
      const nb = c => l.filter(x => Math.hypot(x[0] - c[0], x[1] - c[1]) <= 15).length;
      pos.set(k, l.reduce((best, c) => nb(c) > nb(best) ? c : best, l[0]));
    });
    const res = { pos, f: liste.length ? liste[0].terrain.f : null };
    postesEquipe.set(eq, res);
    return res;
  })().catch(() => { postesCharge.delete(eq); return null; });
  postesCharge.set(eq, pr);
  return pr;
}
function terrainCfg(m){
  const cs = clubSide(m), roster = rosterOf(m, cs), tit = roster.filter(p => !p.sub && p.n).map(p => String(p.n));
  const t = m.terrain || {}, ds = disposDe(m), nb = nbTerrain(m), K = postesEquipe.get(m.equipe || 1);
  const conn = new Map();
  if (K) roster.forEach(p => { const c = p.n && p.name && K.pos.get(playerKey(p.name)); if (c) conn.set(String(p.n), c); });
  // personne n'y a encore touché (ni place de départ, ni échange, ni dispositif choisi) et match pas fini : on suit les postes connus
  const libre = m.status !== 'termine' && !(t.m || []).length && !(t.p || []).length && !t.fm;
  const fK = K && ds.includes(K.f) ? K.f : null;
  const f = (libre && fK) || (ds.includes(t.f) ? t.f : fK || (ds.includes('4-3-3') ? '4-3-3' : ds[0]));
  // place de départ enregistrée, si elle a été faite pour ce dispositif (df) et correspond toujours aux titulaires
  // (sauf, tant que personne n'y a touché, si ce n'est que celle devinée par les numéros)
  const valide = t.df === f && Array.isArray(t.d) && t.d.length === nb && t.d.every(n => tit.includes(n)) && new Set(t.d).size === nb;
  const devinee = valide && libre && conn.size && t.d.join() === terrainDepart(f, tit).join();
  const d = valide && !devinee ? t.d.slice() : terrainDepart(f, tit, conn);
  return { f, d, p: Array.isArray(t.p) ? t.p : [], tit, conn, m: Array.isArray(t.m) ? t.m : [], v: !Array.isArray(t.d) || t.v >= 3 || m.status !== 'termine' ? 3 : (t.v || 1) };
}
// remplaçant : il prend la place du sortant, sauf (matchs v3) s'il joue d'habitude sur une autre ligne : il va alors à la place
// la plus proche de son poste habituel et celui qui l'occupait prend la place libérée (Tristan, 08/11 ; jamais pour les cages)
const ligneTerrain = y => y > 85 ? 0 : y >= 62 ? 1 : y >= 33 ? 2 : 3;
function terrainEtat(m, evs, cfg, T){
  const cs = clubSide(m), pl = cfg.d.slice(), sortis = {}, rouges = {}, slots = TERRAIN_DISPOS[cfg.f];
  const acts = [...evs.filter(e => e.t === cs && (e.k === 'sub' || e.k === 'red')).map(e => ({ ...e, s: +e.sort || 0 })),
    ...cfg.p.map(x => ({ ...x, k: 'poste' }))].sort((a, b) => a.s - b.s);
  let der = null;
  for (const a of acts){
    if (a.s > T) break;
    if (a.k === 'sub'){ const i = pl.indexOf(String(a.out_n)); if (i < 0) continue;
      let place = i, decale = null;
      const c = cfg.v >= 3 && cfg.conn && cfg.conn.get(String(a.in_n));
      if (c && i > 0 && c[1] <= 85 && ligneTerrain(c[1]) !== ligneTerrain(slots[i][1])){
        let best = -1, dist = Infinity;
        slots.forEach((s, k) => { const h = Math.hypot(s[0] - c[0], s[1] - c[1]); if (k > 0 && pl[k] && ligneTerrain(s[1]) === ligneTerrain(c[1]) && h < dist){ best = k; dist = h; } });
        if (best > 0){ place = best; decale = pl[best]; pl[i] = decale; }
      }
      pl[place] = String(a.in_n); sortis[a.out_n] = a.min; delete sortis[a.in_n]; der = { ...a, i: place, decale, di: i }; }
    else if (a.k === 'red'){ const i = pl.indexOf(String(a.n)); if (i < 0) continue; pl[i] = null; rouges[a.n] = a.min; der = a; }
    else { const i = pl.indexOf(a.a), j = pl.indexOf(a.b); if (i < 0 || j < 0) continue; [pl[i], pl[j]] = [pl[j], pl[i]]; der = { ...a, i, j }; }
  }
  return { pl, sortis, rouges, der, moments: [...new Set([0, ...acts.map(a => a.s)])].sort((a, b) => a - b) };
}
function terrainMonter(m, evs, box, save){
  // postes connus de l'équipe : chargés une fois, puis la vue est redessinée avec
  if (!postesEquipe.has(m.equipe || 1)) chargerPostes(m.equipe || 1).then(r => { if (r && box && box.isConnected && terrainActif(m)) terrainMonter(m, evs, box, save); });
  if (!box || !terrainActif(m)) return;
  const cs = clubSide(m), gere = canManage(m), roster = rosterOf(m, cs);
  let cfg = terrainCfg(m);
  if (cfg.tit.length < nbTerrain(m)){ box.innerHTML = gere ? '<p class="note">Il faut ' + nbTerrain(m) + ' titulaires avec leur numéro dans la compo pour la vue terrain.</p>' : ''; return; }
  const v = terrainVue.get(m.id) || { T: null, sel: null }; terrainVue.set(m.id, v);
  const nomDe = n => (roster.find(p => String(p.n) === String(n)) || {}).name || 'n°' + n;
  const court = n => { const s = nomDe(n).split(' '); return s.length > 1 ? s[0][0] + '. ' + s.slice(1).join(' ') : s[0]; };
  const fin = m.status === 'termine', direct = m.status === 'direct';
  const fmt = s => s === 0 ? "0'" : (evs.find(e => Math.abs((+e.sort || 0) - s) < 0.01) || {}).min || (Math.floor(s) + "'");
  const enreg = async t => {
    t = { ...t, df: t.f };
    // console « Gérer » : file d'envoi (marche aussi sans réseau)
    if (save){ save(t); return dessine(); }
    const avant = m.terrain;
    m.terrain = t;
    const { data: upd, error } = await sb.from('matches').update({ terrain: t }).eq('id', m.id).select('id');
    if (error || !upd || !upd.length){ m.terrain = avant; toast(isNetErr(error) ? 'Pas de réseau' : 'Modification refusée'); }
    dessine();
  };
  const dessine = () => {
    cfg = terrainCfg(m);   // toujours d'après ce qui est enregistré (dispositif, place de départ, changements)
    const tous = terrainEtat(m, evs, cfg, Infinity), maxi = tous.moments[tous.moments.length - 1] || 0;
    const T = v.T == null ? (m.status === 'prevu' ? 0 : Infinity) : v.T;
    const { pl, sortis, rouges, der } = terrainEtat(m, evs, cfg, T), slots = TERRAIN_DISPOS[cfg.f];
    const evAvant = evs.filter(e => e.t === cs && (+e.sort || 0) <= T);
    const titre = T === Infinity ? (fin ? 'Fin du match' : direct ? 'En ce moment' : 'Coup d’envoi') : T === 0 ? 'Coup d’envoi' : fmt(T);
    let cap = '';
    if (der && (T === Infinity ? der.s === maxi : der.s === T)){
      cap = der.k === 'sub' ? (der.decale ? `<b>${esc(der.min)} 🔁 ${esc(nomDe(der.in_n))}</b> remplace ${esc(nomDe(der.out_n))}. Poste : ${esc(slots[der.i][2].toLowerCase())} ; ${esc(nomDe(der.decale))} passe ${esc(slots[der.di][2].toLowerCase())}.` : `<b>${esc(der.min)} 🔁 ${esc(nomDe(der.in_n))}</b> remplace ${esc(nomDe(der.out_n))} et prend son poste : ${esc(slots[der.i][2].toLowerCase())}.`)
        : der.k === 'red' ? `<b>${esc(der.min)} 🟥 ${esc(nomDe(der.n))}</b> est exclu.`
        : `<b>${esc(fmt(der.s))} ↔</b> ${esc(nomDe(der.a))} et ${esc(nomDe(der.b))} échangent leurs postes.`;
    }
    if (gere) cap += `<small>${v.sel ? esc(nomDe(v.sel)) + ' sélectionné : touche le joueur avec qui il échange.' : T === 0 ? 'Touche deux joueurs pour régler la place de départ.' : 'Pas le bon poste ? Touche deux joueurs pour les échanger à cette minute.'}</small>`;
    const banc = roster.filter(p => p.n && !pl.includes(String(p.n)));
    box.innerHTML = `<div class="ter">
      <div class="tertl"><button type="button" data-tm="-1" aria-label="Moment précédent">◀</button><b>${esc(titre)}</b><button type="button" data-tm="1" aria-label="Moment suivant">▶</button>
        ${gere ? `<select id="terF" aria-label="Dispositif">${disposDe(m).map(f => `<option${f === cfg.f ? ' selected' : ''}>${f}</option>`).join('')}</select>` : `<span class="terf">${esc(cfg.f)}</span>`}</div>
      ${cap ? `<div class="tercap">${cap}</div>` : ''}
      <div class="terpitch"><i class="tl1"></i><i class="tl2"></i><i class="tl3"></i><i class="tl4"></i>
        ${pl.map((n, i) => { const [x, y, role] = slots[i];
          if (!n) return `<div class="tp vide" style="--x:${x};--y:${y}"><div class="tr">–</div><div class="tn">${esc(role)}</div></div>`;
          const b = evAvant.filter(e => e.k === 'goal' && String(e.n) === n).length, j = evAvant.filter(e => e.k === 'yellow' && String(e.n) === n).length;
          return `<div class="tp${i === 0 ? ' gk' : ''}${v.sel === n ? ' sel' : ''}${gere ? ' clic' : ''}" data-n="${esc(n)}" style="--x:${x};--y:${y}"><div class="tr">${esc(n)}<span class="tb">${b ? '⚽' + (b > 1 ? b : '') : ''}${'<i class="kc y"></i>'.repeat(j)}</span></div><div class="tn">${esc(court(n))}</div><div class="tro">${esc(role)}</div></div>`; }).join('')}
      </div>
      ${banc.length ? `<div class="terbanc">${banc.map(p => { const b = evAvant.filter(e => e.k === 'goal' && String(e.n) === String(p.n)).length;
        return `<span><b>${esc(p.n)}</b> ${esc(court(p.n))}${b ? `<i class="tbb">⚽${b > 1 ? b : ''}</i>` : ''}<small>${rouges[p.n] ? 'exclu ' + esc(rouges[p.n]) : sortis[p.n] ? 'sorti ' + esc(sortis[p.n]) : p.sub ? 'banc' : ''}</small></span>`; }).join('')}</div>` : ''}
      ${gere && cfg.p.length ? `<details class="terlog"><summary>${cfg.p.length} changement${cfg.p.length > 1 ? 's' : ''} de poste</summary>${cfg.p.slice().sort((a, b) => a.s - b.s).map((x, k) => `<div><span>${esc(fmt(x.s))} · ${esc(court(x.a))} ↔ ${esc(court(x.b))}</span><button type="button" class="link" data-terdel="${esc(x.s)}">Retirer</button></div>`).join('')}</details>` : ''}
    </div>`;
    box.querySelectorAll('[data-tm]').forEach(b => b.onclick = () => {
      const ms = tous.moments, cur = T === Infinity ? maxi + 1 : T;
      const nx = +b.dataset.tm > 0 ? ms.find(x => x > cur + 1e-9) : ms.filter(x => x < cur - 1e-9).pop();
      v.T = nx == null ? (+b.dataset.tm > 0 ? null : 0) : nx; v.sel = null; dessine();
    });
    // autre dispositif : chacun reprend la case de son numéro habituel
    if ($('terF')) $('terF').onchange = e => enreg({ ...(m.terrain || {}), on: true, f: e.target.value, fm: true, d: terrainDepart(e.target.value, cfg.tit, cfg.conn), p: cfg.p, m: [], v: cfg.v });
    box.querySelectorAll('[data-terdel]').forEach(b => b.onclick = () => { cfg.p = cfg.p.filter(x => x.s !== +b.dataset.terdel); enreg({ ...(m.terrain || {}), on: true, f: cfg.f, d: cfg.d, p: cfg.p, m: cfg.m, v: cfg.v }); });
    if (gere) box.querySelectorAll('.tp[data-n]').forEach(el => el.onclick = () => {
      const n = el.dataset.n;
      if (!v.sel || v.sel === n){ v.sel = v.sel === n ? null : n; return dessine(); }
      const a = v.sel; v.sel = null;
      if (T === 0){
        const i = cfg.d.indexOf(a), j = cfg.d.indexOf(n); if (i < 0 || j < 0) return dessine();
        [cfg.d[i], cfg.d[j]] = [cfg.d[j], cfg.d[i]];
        cfg.m = [...new Set([...cfg.m, a, n])];
        toast('Place de départ modifiée');
      } else {
        // à la minute affichée (en direct : la minute en cours), juste après ce qui s'y est passé
        const base = T === Infinity ? (direct ? Math.max(currentMinute(m).sort, maxi) : maxi) : T;
        const s = +(base + 0.001 * (1 + cfg.p.filter(x => Math.abs(x.s - base) < 0.5).length)).toFixed(3);
        cfg.p = [...cfg.p, { s, a, b: n }];
        if (T !== Infinity) v.T = s;
        toast(court(a) + ' ↔ ' + court(n));
      }
      enreg({ ...(m.terrain || {}), on: true, f: cfg.f, d: cfg.d, p: cfg.p, m: cfg.m, v: cfg.v });
    });
  };
  dessine();
}
// ---------- Live vidéo des tirs au but (LiveKit) ----------
// Pendant la séance, n'importe quel compte peut filmer (une seule personne à la fois) ; tout le monde peut regarder,
// même sans compte, avec par-dessus le score et les tirs (tirés de la saisie du responsable score).
// Le lecteur est au-dessus de la page (#liveHost) : il ne bouge pas quand la page du match se redessine.
const LK_SRC = 'https://cdn.jsdelivr.net/npm/livekit-client@2.22.4/dist/livekit-client.umd.js';
let lkCharge = null, LIVE = null;   // LIVE = { id, role: 'filmer' | 'regarder', room, tracks, battement, wake }
const chargerLK = () => lkCharge || (lkCharge = new Promise((ok, ko) => {
  const s = document.createElement('script'); s.src = LK_SRC; s.onload = () => ok(window.LivekitClient); s.onerror = () => { lkCharge = null; ko(new Error('chargement')); }; document.head.appendChild(s);
}));
const liveActif = m => !!(m.live_par && m.live_at && Date.now() - new Date(m.live_at).getTime() < 60000);
const liveLien = id => location.origin + location.pathname + '#/match/' + id + '/live';
function liveHost(){
  let h = $('liveHost');
  if (!h){ h = document.createElement('div'); h.id = 'liveHost'; view.parentNode.insertBefore(h, view); }
  return h;
}
async function liveApi(m, action){
  const headers = { 'Content-Type': 'application/json' };
  if (session) headers.Authorization = 'Bearer ' + session.access_token;
  const r = await fetch('api/live', { method: 'POST', headers, body: JSON.stringify({ match: m.id, action }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'refusé');
  return j;
}
function livePartager(m){
  const titre = `🎥 En direct : tirs au but ${teamName(m, 'H')} – ${teamName(m, 'A')}`;
  const url = liveLien(m.id);
  if (navigator.share) navigator.share({ title: titre, text: titre, url }).catch(() => {});
  else navigator.clipboard.writeText(titre + '\n' + url).then(() => toast('Lien du live copié'), () => toast(url));
}
// incrustation : score, tirs au but (ronds avec le numéro du tireur), dernier tir
function liveIncrustation(m, evs){
  const o = $('liveOver'); if (!o || !m) return;
  const bl = m.tab ? tabBilan(m.tab) : null, tirs = (m.tab && m.tab.tirs) || [];
  const ronds = t => { const ks = tirs.filter(x => x.t === t); return Array.from({ length: Math.max(5, ks.length) }, (_, i) => { const x = ks[i];
    return `<i class="${x ? (x.ok ? 'ok' : 'ko') : ''}">${x && x.n ? esc(x.n) : ''}</i>`; }).join(''); };
  const der = tirs[tirs.length - 1];
  o.innerHTML = `<div class="lvtop"><span class="lvdot">LIVE</span><b>${esc(teamName(m, 'H'))} ${goals(evs, 'H')}–${goals(evs, 'A')} ${esc(teamName(m, 'A'))}</b></div>`
    + (bl ? `<div class="lvtab"><div class="lvl"><span>${esc(teamName(m, 'H'))}</span><span class="lvr">${ronds('H')}</span><b>${bl.b.H}</b></div><div class="lvl"><span>${esc(teamName(m, 'A'))}</span><span class="lvr">${ronds('A')}</span><b>${bl.b.A}</b></div>`
      + (bl.gagnant ? `<div class="lvwin">🏆 ${esc(teamName(m, bl.gagnant))} gagne ${bl.b[bl.gagnant]}-${bl.b[bl.gagnant === 'H' ? 'A' : 'H']}</div>`
        : der ? `<div class="lvder">Dernier tir : ${esc(teamName(m, der.t))}${der.n ? ' · ' + esc(who(m, der.t, der.n, 'n°' + der.n)) : ''} ${der.ok ? '✅' : '❌'}</div>` : '') + '</div>' : '');
}
function liveCadre(m, filmeur){
  const h = liveHost();
  h.innerHTML = `<div class="lv"><video id="liveVid" playsinline autoplay muted></video><div id="liveOver" class="lvover"></div>
    <div class="lvbar">${filmeur ? '<button type="button" id="lvCam">🔄 Caméra</button><button type="button" id="lvStop" class="stop">⏹ Arrêter le live</button>'
      : '<button type="button" id="lvSon" hidden>🔊 Activer le son</button><button type="button" id="lvQuit">✕ Fermer</button>'}<button type="button" id="lvShare" class="share">↗ Partager le live</button></div></div>`;
  $('lvShare').onclick = () => livePartager(m);
  return $('liveVid');
}
async function liveStop(couper){
  const L = LIVE; LIVE = null;
  if (!L) return;
  clearInterval(L.battement);
  try{ L.wake && L.wake.release(); }catch(e){}
  try{ (L.tracks || []).forEach(t => t.stop()); }catch(e){}
  try{ await L.room.disconnect(); }catch(e){}
  if (couper && L.m) liveApi(L.m, 'couper').catch(() => {});
  const h = $('liveHost'); if (h) h.innerHTML = '';
}
async function liveFilmer(m, evs, redessiner){
  try{
    const LK = await chargerLK();
    const { url, token } = await liveApi(m, 'filmer');
    const tracks = await LK.createLocalTracks({ audio: true, video: { facingMode: 'environment', resolution: LK.VideoPresets.h720.resolution } });
    const room = new LK.Room({ adaptiveStream: false, dynacast: true });
    await room.connect(url, token);
    for (const t of tracks) await room.localParticipant.publishTrack(t);
    const vid = liveCadre(m, true);
    tracks.find(t => t.kind === 'video')?.attach(vid);
    LIVE = { id: m.id, m, role: 'filmer', room, tracks, facing: 'environment' };
    try{ LIVE.wake = await navigator.wakeLock.request('screen'); }catch(e){}
    // battement : si quelqu'un a coupé le live, on s'arrête
    LIVE.battement = setInterval(async () => { const { data } = await sb.rpc('live_battement', { p_match: m.id }); if (data === false){ toast('Le live a été coupé'); liveStop(false); redessiner(); } }, 20000);
    $('lvStop').onclick = () => askConfirm('Arrêter le live ?', 'Les spectateurs ne verront plus la vidéo.', 'Arrêter', () => { liveStop(true); redessiner(); });
    $('lvCam').onclick = async () => { const v = tracks.find(t => t.kind === 'video'); LIVE.facing = LIVE.facing === 'environment' ? 'user' : 'environment'; try{ await v.restartTrack({ facingMode: LIVE.facing }); }catch(e){ toast('Impossible de changer de caméra'); } };
    room.on(LK.RoomEvent.Disconnected, () => { if (LIVE && LIVE.room === room){ liveStop(false); toast('Live terminé'); redessiner(); } });
    liveIncrustation(m, evs);
    toast('Tu es en live ! Partage le lien 👇');
    redessiner();
  }catch(e){
    toast(/NotAllowed|Permission/i.test(e.name + e.message) ? 'Autorise la caméra et le micro pour filmer' : e.message || 'Live impossible');
    liveStop(false);
  }
}
async function liveRegarder(m, evs, redessiner){
  // le lecteur est créé tout de suite, dans le geste « Regarder » : le navigateur autorise alors le son d'emblée
  const vid = liveCadre(m, false), aud = document.createElement('audio');
  aud.autoplay = true; aud.id = 'liveAudio'; liveHost().appendChild(aud);
  // l'image reste sans son (elle démarre toujours) ; le son passe par l'élément audio, débloqué par le geste
  aud.play().catch(() => {});
  try{
    const LK = await chargerLK();
    const { url, token } = await liveApi(m, 'regarder');
    const room = new LK.Room({ adaptiveStream: true });
    LIVE = { id: m.id, m, role: 'regarder', room };
    // son bloqué par le navigateur (lien ouvert sans toucher l'écran) : bouton pour l'activer
    const son = () => { const b = $('lvSon'); if (b) b.hidden = room.canPlaybackAudio; };
    room.on(LK.RoomEvent.TrackSubscribed, track => { if (track.kind === 'video') track.attach(vid); else { track.attach(aud); son(); } });
    room.on(LK.RoomEvent.AudioPlaybackStatusChanged, son);
    room.on(LK.RoomEvent.Disconnected, () => { if (LIVE && LIVE.room === room){ liveStop(false); toast('Live terminé'); redessiner(); } });
    await room.connect(url, token);
    try{ await room.startAudio(); }catch(e){}
    son();
    $('lvSon').onclick = async () => { try{ await room.startAudio(); aud.play().catch(() => {}); }catch(e){} son(); };
    $('lvQuit').onclick = () => { liveStop(false); redessiner(); };
    liveIncrustation(m, evs);
    redessiner();
  }catch(e){ toast(/pas de live/.test(e.message) ? 'Le live est terminé' : 'Impossible de lancer la vidéo'); liveStop(false); }
}
// en quittant la page du match (ou sa page « Gérer »), on quitte le live
window.addEventListener('hashchange', () => { if (LIVE && !location.hash.includes(LIVE.id)) liveStop(LIVE.role === 'filmer'); });
// encart sur la page du match (le lecteur, lui, est au-dessus)
function liveCarteHTML(m){
  if (m._partiel) return '';
  const actif = liveActif(m), moi = LIVE && LIVE.id === m.id;
  if (moi) return `<div class="demcard livecard"><b>${LIVE.role === 'filmer' ? '🔴 Tu es en live' : '🔴 Live des tirs au but'}</b><small>${LIVE.role === 'filmer' ? 'Garde l’appli ouverte et l’écran allumé.' : 'Filmé par ' + esc(m.live_nom || 'un supporter') + '.'}</small>
    <button type="button" class="fbtn primary" id="liveShare2" style="width:100%;margin-top:8px">↗ Partager le live</button>${LIVE.role !== 'filmer' && canManage(m) && actif ? '<button type="button" class="link" id="liveCut">Couper le live</button>' : ''}</div>`;
  if (actif) return `<div class="demcard livecard"><b>🔴 Live des tirs au but</b><small>Filmé par ${esc(m.live_nom || 'un supporter')}.</small>
    <div class="foot" style="margin-top:8px"><button type="button" class="fbtn primary" id="liveWatch">▶ Regarder</button><button type="button" class="fbtn" id="liveShare2">↗ Partager</button></div>${canManage(m) ? '<button type="button" class="link" id="liveCut">Couper le live</button>' : ''}</div>`;
  if (m.status === 'direct' && m.tab) return `<div class="demcard livecard"><b>🎥 Tirs au but en cours</b><small>Tu es au stade ? Filme la séance en direct pour ceux qui ne sont pas là (image et son).</small>
    <button type="button" class="fbtn primary" id="${session ? 'liveGo' : 'liveLogin'}" style="width:100%;margin-top:8px">${session ? '🎥 Filmer en direct' : '🎥 Se connecter pour filmer'}</button></div>`;
  return '';
}
function liveCarteBind(m, evs, redessiner, auto){
  if ($('liveGo')) $('liveGo').onclick = () => askConfirm('Filmer en direct ?', 'Tout le monde pourra voir l’image et entendre le son de ton téléphone. Pense à demander l’accord des personnes que tu filmes de près.', 'Lancer le live', () => liveFilmer(m, evs, redessiner));
  if ($('liveLogin')) $('liveLogin').onclick = () => { location.hash = '#/connexion'; };
  if ($('liveWatch')) $('liveWatch').onclick = () => liveRegarder(m, evs, redessiner);
  if ($('liveShare2')) $('liveShare2').onclick = () => livePartager(m);
  if ($('liveCut')) $('liveCut').onclick = () => askConfirm('Couper le live ?', 'La vidéo s’arrête pour tout le monde.', 'Couper', async () => { try{ await liveApi(m, 'couper'); toast('Live coupé'); }catch(e){ toast('Refusé'); } if (LIVE && LIVE.id === m.id) liveStop(false); redessiner(); });
  // lien partagé (#/match/<id>/live) : la vidéo démarre toute seule (sans le son, que le navigateur bloque)
  if (auto && liveActif(m) && !LIVE) liveRegarder(m, evs, redessiner);
  if (LIVE && LIVE.id === m.id){ LIVE.m = m; liveIncrustation(m, evs); }
}
// ---------- Match à venir : l'adversaire (classement, forme, match aller) ----------
const numEquipe = s => (String(s || '').trim().match(/\s(\d+)$/) || [])[1] || null;
// Match de coupe : l'adversaire vient souvent d'une autre poule (ou d'un autre niveau), on n'a donc pas son classement chez nous.
// La tâche des horaires le relève sur la FFF (page « Saison » et classement de son équipe) dans matches.adv_infos :
// { maj: 'AAAA-MM-JJ', champ: 'Régional 1', cls: [rang, pts, joués, V, N, D, bp, bc, nb équipes],
//   matchs: [[date ISO, compétition, 1 si à domicile, adversaire, n° de club FFF, buts pour, buts contre], …] (du plus récent),
//   prochain: [date ISO, compétition, 1 si à domicile, adversaire, n° de club FFF, rang de cet adversaire] | null }
const advLogo = id => id ? (location.hostname === 'localhost' ? 'https://asm-live.vercel.app' : '') + '/api/logo?id=' + id : '';
const advRes = (p, c) => p > c ? 'V' : p < c ? 'D' : 'N';
function coupeAdvHTML(m){
  const a = m.adv_infos, advNom = teamName(m, oppSide(m)), rg = n => esc(n) + (+n === 1 ? 'er' : 'e');
  const jour = d => new Date(d).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Europe/Paris' });
  const heure = d => new Date(d).toLocaleTimeString('fr-FR', { hour: 'numeric', minute: '2-digit', timeZone: 'Europe/Paris' }).replace(':00', ' h').replace(':', ' h ');
  const coupe = c => /coupe|challenge|troph/i.test(c);
  const court = c => String(c).replace(/Coupe des Pays de la Loire/i, 'Coupe PdL');
  // niveau d'une équipe jouée en coupe : « Régional 3 » → « R3 »
  const nivCourt = n => { const k = String(n).match(/^(Régional|District|National)\s*(\d+)$/i); return k ? k[1][0].toUpperCase() + k[2] : n; };
  const L = (a.matchs || []).filter(x => x[5] != null && x[6] != null);
  const forme = L.slice(0, 5).map(x => advRes(+x[5], +x[6]));
  const tot = L.reduce((t, x) => { t[advRes(+x[5], +x[6])]++; t.bp += +x[5]; t.bc += +x[6]; return t; }, { V: 0, N: 0, D: 0, bp: 0, bc: 0 });
  // notre forme (matchs officiels de l'équipe, coupe comprise) pour comparer
  const home = lsGet('asm-home', null) || {}, buts = home.goals || [];
  const nos = (home.matches || []).filter(x => x.equipe === m.equipe && x.status === 'termine' && !/amica/i.test(x.competition || '') && seasonOf(x.kickoff) === seasonOf(m.kickoff))
    .sort((x, y) => String(y.kickoff).localeCompare(String(x.kickoff))).slice(0, 5)
    .map(x => { const g = buts.filter(b => b.match_id === x.id), cs = clubSide(x); return advRes(g.filter(b => b.t === cs).length, g.filter(b => b.t !== cs).length); });
  const pastilles = f => `<b class="formeb">${f.map(v => VND.includes(v) ? `<i class="hres ${v}">${v}</i>` : '').join('')}</b>`;
  const c = a.cls;
  // score vu de l'adversaire (ses buts d'abord), comme sa pastille V / N / D
  const ligne = x => { const v = advRes(+x[5], +x[6]);
    return `<li><img src="${esc(advLogo(x[4]))}" alt="" loading="lazy" onerror="this.style.visibility='hidden'"><div><b><span>${x[2] ? '🏠 contre' : '🚌 à'} ${esc(x[3])}</span>${x[7] ? `<em class="cniv" title="${esc(x[7])}">${esc(nivCourt(x[7]))}</em>` : ''}</b>
      <small>${esc(jour(x[0]))} · ${coupe(x[1]) ? '🏆 ' : ''}${esc(court(x[1]))}</small></div><span class="cscore">${esc(x[5])}–${esc(x[6])}</span><i class="hres ${v}">${v}</i></li>`; };
  const p = a.prochain && new Date(a.prochain[0]) > Date.now() && new Date(a.prochain[0]) < new Date(m.kickoff) ? a.prochain : null;
  return `<section class="advcard"><h3>L’adversaire · ${esc(advNom)}</h3><div class="pfacts">
    ${c ? `<div><span>${esc(a.champ)}</span><b>${rg(c[0])}${c[8] ? ' sur ' + esc(c[8]) : ''} · ${esc(c[1])} pt${c[1] > 1 ? 's' : ''} en ${esc(c[2])} match${c[2] > 1 ? 's' : ''}</b></div>` : ''}
    ${L.length ? `<div><span>Bilan officiel</span><b>${tot.V} V · ${tot.N} N · ${tot.D} D · ${tot.bp} buts pour, ${tot.bc} contre</b></div>` : ''}
    ${forme.length ? `<div><span>Leur forme</span>${pastilles(forme)}</div>` : ''}
    ${nos.length || (a.forme_nous || []).length ? `<div><span>Forme ${esc(teamLabel(m.equipe))}</span>${pastilles(nos.length ? nos : a.forme_nous)}</div>` : ''}</div>
    ${L.length ? `<div class="sec">Leurs derniers matchs</div><ul class="cderniers">${L.slice(0, 5).map(ligne).join('')}</ul>` : ''}
    ${p ? `<div class="cprochain">⏭️ Avant de nous jouer : <b>${esc(jour(p[0]))} ${esc(heure(p[0]))}</b>, ${p[2] ? 'contre' : 'à'} ${esc(p[3])}${p[5] ? ' (' + rg(p[5]) + ')' : ''} · ${esc(p[1])}</div>` : ''}
    <p class="note csrc">Relevé sur le site de la FFF le ${esc(new Date(a.maj + 'T12:00:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' }))}. Forme : le match le plus récent à gauche.</p></section>`;
}
async function adversaireRemplir(m, box){
  if (!box) return;
  if (m.adv_infos && /coupe|challenge|troph/i.test(m.competition || '')){ box.innerHTML = coupeAdvHTML(m); return; }
  if (!/ · J\d+$/.test(m.competition || '')) return;   // championnat seulement
  let rows = lsGet('asm-cls', null);
  if (!rows){ try{ const { data } = await sb.from('classements').select('*'); rows = data || []; lsSet('asm-cls', rows); }catch(e){ return; } }
  const r = (rows || []).find(x => x.equipe === m.equipe); if (!r || !box.isConnected) return;
  const code = ((m.opp_logo || '').match(/BC(\d+)\./) || [])[1];
  const advNom = teamName(m, oppSide(m));
  const memes = r.lignes.filter(l => l[10] === code);
  const l = memes.find(x => numEquipe(x[1]) === numEquipe(advNom)) || (memes.length === 1 ? memes[0] : null);
  if (!l) return;
  const nous = r.lignes.find(x => estNous(x[10]));
  // forme : ses 5 derniers résultats dans la poule
  const forme = (r.resultats || []).filter(x => (x[2] === code && x[3] === l[1]) || (x[6] === code && x[7] === l[1]))
    .sort((a, b) => String(b[1]).localeCompare(String(a[1]))).slice(0, 5)
    .map(x => { const dom = x[2] === code && x[3] === l[1]; const p = +(dom ? x[4] : x[5]), c = +(dom ? x[5] : x[4]); return p > c ? 'V' : p < c ? 'D' : 'N'; });
  // match aller : notre match déjà joué contre la même équipe cette saison
  const home = lsGet('asm-home', null) || {};
  const aller = (home.matches || []).find(x => x.id !== m.id && x.equipe === m.equipe && x.status === 'termine'
    && seasonOf(x.kickoff) === seasonOf(m.kickoff) && teamName(x, oppSide(x)) === advNom && / · J\d+$/.test(x.competition || ''));
  let allerTxt = '';
  if (aller){
    const g = (home.goals || []).filter(x => x.match_id === aller.id), cs = clubSide(aller);
    const nb = g.filter(x => x.t === cs).length, ab = g.filter(x => x.t !== cs).length;
    allerTxt = `<div><span>Match aller</span><b>${nb > ab ? 'Victoire' : nb < ab ? 'Défaite' : 'Nul'} ${nb}–${ab}</b></div>`;
  }
  const rg = n => esc(n) + (+n === 1 ? 'er' : 'e');
  box.innerHTML = `<section class="advcard"><h3>L’adversaire · ${esc(advNom)}</h3><div class="pfacts">
    <div><span>Classement</span><b>${rg(l[0])} · ${esc(l[2])} pt${l[2] > 1 ? 's' : ''} · ${esc(l[3])} match${l[3] > 1 ? 's' : ''}</b></div>
    <div><span>Bilan</span><b>${esc(l[4])} V · ${esc(l[5])} N · ${esc(l[6])} D · ${l[9] > 0 ? '+' : ''}${esc(l[9])}</b></div>
    ${forme.length ? `<div><span>Forme</span><b class="formeb">${forme.map(x => VND.includes(x) ? `<i class="hres ${x}">${x}</i>` : '').join('')}</b></div>` : ''}
    ${nous ? `<div><span>${esc(teamLabel(m.equipe))}</span><b>${rg(nous[0])} · ${esc(nous[2])} pt${nous[2] > 1 ? 's' : ''}</b></div>` : ''}
    ${allerTxt}</div></section>`;
}

// ---------- Homme du match (vote des comptes, jusqu'à 30 h après le coup d'envoi) ----------
const hdmFin = m => { const d = new Date(new Date(m.kickoff).getTime() + 24 * 3600e3); return d.toLocaleDateString('fr-FR', { weekday: 'long', timeZone: 'Europe/Paris' }) + ' ' + d.toLocaleTimeString('fr-FR', { hour: 'numeric', timeZone: 'Europe/Paris' }).replace(/\s*h.*$/, '') + ' h'; };
const hdmOuvert = m => m.status === 'termine' && Date.now() < new Date(m.kickoff).getTime() + 24 * 3600e3;
async function hdmRemplir(m, evs, box, changer = false){
  if (!box) return;
  const c = clubSide(m), roster = rosterOf(m, c).filter(p => p.name);
  const entres = new Set(evs.filter(e => e.t === c && e.k === 'sub' && e.in_n).map(e => e.in_n));
  const joueurs = roster.filter(p => !p.sub || entres.has(p.n))
    .sort((a, b) => (parseInt(a.n, 10) || 999) - (parseInt(b.n, 10) || 999) || a.name.localeCompare(b.name, 'fr'));
  if (!joueurs.length) return;
  const { data: res } = await sb.rpc('hdm_resultats', { p_match: m.id });
  let mien = null;
  if (myId()){ const { data } = await sb.from('votes_hdm').select('joueur').eq('match_id', m.id).maybeSingle(); mien = data && data.joueur; }
  if (!box.isConnected) return;
  // la base ne renvoie les voix qu'aux admins (pendant et après le vote). Une fois le vote terminé : l'élu (elu) pour tous,
  // les autres joueurs qui ont eu des voix pour les responsables (sans le nombre), et toutes les voix pour les admins
  const R = res || [], avecVoix = R.some(x => x.voix != null), total = R.reduce((a, x) => a + (x.voix || 0), 0);
  // numéro porté pendant ce match (si la compo l'a)
  const numDe = nom => { const p = roster.find(x => x.name === nom); return p && p.n ? `<b class="hdmn">${esc(p.n)}</b>` : ''; };
  const detail = () => `<div class="hdmlist">${R.map(x => { const pc = total ? Math.round(100 * x.voix / total) : 0;
      return `<div class="hdmrow"><span class="hdmbar" style="width:${pc}%"></span><span class="hdmnom">${numDe(x.joueur)}${esc(x.joueur)}${x.elu ? ' 🏆' : ''}</span><b>${x.voix} voix</b></div>`; }).join('')}</div>`;
  if (!hdmOuvert(m)){
    const elus = R.filter(x => x.elu !== false), autres = R.filter(x => x.elu === false);
    if (!elus.length){ box.innerHTML = ''; return; }
    box.innerHTML = `<section class="hdm"><h3>🏆 ${elus.length > 1 ? hdmTitre([m.equipe], 1) + ' (ex aequo)' : hdmTitre([m.equipe])}</h3><p class="hdmwin">${elus.map(x => numDe(x.joueur) + esc(x.joueur)).join(' et ')}</p>
      ${avecVoix ? `<p class="note" style="margin:10px 0 6px">Voix de chaque joueur (${total} vote${total > 1 ? 's' : ''}, visible seulement par les admins) :</p>${detail()}` : autres.length ? `<p class="note" style="margin:10px 0 6px">Ont aussi reçu des voix, du plus au moins voté (visible par les admins et les responsables) :</p>
        <div class="hdmautres">${autres.map(x => `<span>${numDe(x.joueur)}${esc(x.joueur)}</span>`).join('')}</div>` : ''}</section>`;
    return;
  }
  const peut = !!(myId() && profile && !['pending', 'supprime'].includes(profile.role));
  const replie = peut && mien && !changer;   // déjà voté : on replie sur son choix
  const fin = esc(hdmFin(m));
  box.innerHTML = `<section class="hdm"><h3>🏆 ${hdmTitre([m.equipe])}</h3>
    ${replie ? `<div class="hdmmien"><span>Ton vote : ${numDe(mien)}<b>${esc(mien)}</b></span><button type="button" class="amod" id="hdmChanger">Changer</button></div>
      <p class="note" style="margin:8px 0 0">Tu peux le changer jusqu’à ${fin}. Les votes restent secrets : le résultat sera affiché ${fin}.</p>`
    : peut ? `<p class="note">Touche le meilleur joueur du match. Vote ouvert jusqu’à ${fin}, résultat affiché à ce moment-là.</p>
      <div class="hdmgrid">${joueurs.map(p => `<button type="button" class="hdmrow${mien === p.name ? ' on' : ''}" data-hdm="${esc(p.name)}"><span class="hdmnom">${numDe(p.name)}${esc(p.name)}</span>${mien === p.name ? '<b>✓</b>' : ''}</button>`).join('')}</div>`
    : `<p class="note">Vote en cours jusqu’à ${fin}, résultat affiché à ce moment-là. ${myId() ? 'Ton compte doit d’abord être validé pour voter.' : 'Il faut un compte pour voter.'}</p>
      ${!myId() ? '<a class="fbtn" href="#/connexion" style="width:100%;margin-top:8px">Se connecter pour voter</a>' : ''}`}
    ${avecVoix ? `<details class="hdmadm"><summary>Votes en cours (${total}), visible seulement par les admins</summary>${detail()}</details>` : ''}</section>`;
  if ($('hdmChanger')) $('hdmChanger').onclick = () => hdmRemplir(m, evs, box, true);
  box.querySelectorAll('[data-hdm]').forEach(b => b.onclick = async () => {
    box.querySelectorAll('[data-hdm]').forEach(x => x.disabled = true);
    const { error } = await sb.rpc('voter_hdm', { p_match: m.id, p_joueur: b.dataset.hdm });
    if (error){ box.querySelectorAll('[data-hdm]').forEach(x => x.disabled = false); toast(/fermé/.test(error.message) ? 'Le vote est fermé' : /compte/.test(error.message) ? 'Ton compte doit être validé pour voter' : isNetErr(error) ? 'Pas de réseau' : 'Vote refusé'); return; }
    toast('Vote enregistré : ' + b.dataset.hdm); hdmRemplir(m, evs, box);
  });
}

// ---------- Résumé du match en image (à partager) ----------
async function partagerResume(m, evs){
  // format des publications Instagram du club : titres blancs condensés, sous-titres jaunes, logos dans des ronds
  const W = 1080, H = 1350, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d'), JAUNE = '#F7E01A'; g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  try{ await Promise.all([document.fonts.load('italic 800 80px "Barlow Condensed"'), document.fonts.load('800 80px "Barlow Condensed"'), document.fonts.load('700 40px "Barlow Condensed"'), document.fonts.load('220px Belleza')]); }catch(e){}
  const charger = (src, cors) => new Promise(r => { if (!src) return r(null); const i = new Image(); if (cors) i.crossOrigin = 'anonymous'; i.onload = () => r(i); i.onerror = () => r(null); i.src = src; });
  const cs = clubSide(m), idLogo = ((m.opp_logo || '').match(/^https:\/\/cdn-transverse\.azureedge\.net\/phlogos\/BC(\d+)\.jpg$/) || [])[1];
  const [logo, logoRond, logoAdv] = await Promise.all([charger('icons/icon-512.png'), charger('icons/notif-192.png'), charger(pubLogoAdv(m) || m.opp_logo, true)]);
  // fond : noir, halo jaune en bas, bandes diagonales discrètes
  g.fillStyle = '#0b0b0a'; g.fillRect(0, 0, W, H);
  const halo = g.createRadialGradient(W / 2, H + 100, 50, W / 2, H + 100, 1100); halo.addColorStop(0, 'rgba(247,224,26,.38)'); halo.addColorStop(1, 'rgba(247,224,26,0)');
  g.fillStyle = halo; g.fillRect(0, 0, W, H);
  g.save(); g.globalAlpha = .05; g.fillStyle = JAUNE; for (let x = -H; x < W; x += 90){ g.beginPath(); g.moveTo(x, H); g.lineTo(x + 40, H); g.lineTo(x + 40 + H, 0); g.lineTo(x + H, 0); g.fill(); } g.restore();
  const T = (txt, x, y, taille, coul, { poids = 800, italique = false, align = 'center', max = W - 120 } = {}) => {
    let t = String(txt), z = taille;
    const f = () => { g.font = `${italique ? 'italic ' : ''}${poids} ${z}px "Barlow Condensed", sans-serif`; };
    f(); while (g.measureText(t).width > max && z > 18){ z -= 2; f(); }
    g.fillStyle = coul; g.textAlign = align; g.textBaseline = 'alphabetic'; g.fillText(t, x, y); return z;
  };
  if (logo){ g.save(); g.globalCompositeOperation = 'lighten'; g.drawImage(logo, W / 2 - 120, 20, 240, 240); g.restore(); }
  const res = resultOf(m, evs);
  T(res === 'V' ? 'VICTOIRE' : res === 'D' ? 'DÉFAITE' : 'MATCH NUL', W / 2, 330, 130, '#ffffff');
  T(`${teamLabel(m.equipe)}${m.competition ? ' · ' + m.competition : ''}`.toUpperCase(), W / 2, 395, 46, JAUNE, { poids: 700 });
  T(new Date(m.kickoff).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/Paris' }).toUpperCase(), W / 2, 448, 38, '#ffffff', { poids: 700 });
  // écussons + score
  // comme les publications du club : notre logo rond, le logo adverse détouré (sans fond blanc) ; sans logo, ses initiales dans un rond
  const rond = (img, x, y, r, initiales, nous) => {
    if (img){ const l = nous ? img : pubDetourer(img), k = nous ? (r * 2) / Math.max(l.width, l.height) : Math.min((r * 2.4) / l.width, (r * 2) / l.height);
      g.save(); if (!nous){ g.shadowColor = 'rgba(0,0,0,.45)'; g.shadowBlur = 18; } g.drawImage(l, x - l.width * k / 2, y - l.height * k / 2, l.width * k, l.height * k); g.restore(); return; }
    g.save(); g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fillStyle = nous ? '#000' : '#fff'; g.fill(); g.lineWidth = 6; g.strokeStyle = JAUNE; g.stroke(); g.clip();
    if (img){ const k = Math.min((r * (nous ? 2.05 : 1.2)) / img.width, (r * (nous ? 2.05 : 1.2)) / img.height); g.drawImage(img, x - img.width * k / 2, y - img.height * k / 2, img.width * k, img.height * k); }
    else { g.fillStyle = '#1a1a17'; g.font = `800 ${r * .8}px "Barlow Condensed", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(initiales, x, y + 4); }
    g.restore();
  };
  const ini = s => String(s).replace(/^(FC|AS|US|ES|AC|SC|JS|GJ|CS|ASC)\s+/i, '').split(/[\s-]+/).filter(w => /\p{L}/u.test(w)).slice(0, 2).map(w => w[0].toUpperCase()).join('');
  const yL = 610, xH = 190, xA = W - 190;
  [['H', xH], ['A', xA]].forEach(([t, x]) => rond(t === cs ? (logoRond || logo) : logoAdv, x, yL, 105, ini(teamName(m, t)), t === cs));
  const sh = goals(evs, 'H'), sa = goals(evs, 'A');
  // score en Belleza, la police des scores du club
  g.save(); g.font = '400 210px Belleza, "Barlow Condensed", sans-serif'; g.fillStyle = JAUNE; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  { const t = `${sh} - ${sa}`, w = g.measureText(t).width, k = Math.min(1, 420 / w); g.translate(W / 2, yL + 75); g.scale(k, 1); g.fillText(t, 0, 0); } g.restore();
  [['H', xH], ['A', xA]].forEach(([t, x]) => T(teamName(m, t).toUpperCase(), x, yL + 160, 40, t === cs ? JAUNE : '#ffffff', { poids: 700, max: 330 }));
  const ballon = (cx, cy, r) => {
    const P = (d, a) => [cx + r * d * Math.cos(a), cy + r * d * Math.sin(a)];
    const penta = (d, ang, pr, rot) => { const [px, py] = P(d, ang); g.beginPath(); for (let k = 0; k < 5; k++){ const a = rot + k * 2 * Math.PI / 5; g[k ? 'lineTo' : 'moveTo'](px + r * pr * Math.cos(a), py + r * pr * Math.sin(a)); } g.closePath(); g.fill(); };
    g.save(); g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fillStyle = JAUNE; g.fill(); g.clip();
    g.fillStyle = '#000'; g.strokeStyle = '#000'; g.lineWidth = r * .07; g.lineJoin = 'round';
    penta(0, 0, .3, -Math.PI / 2);
    for (let k = 0; k < 5; k++){
      const a = -Math.PI / 2 + k * 2 * Math.PI / 5, b = a + Math.PI / 5;
      g.beginPath(); g.moveTo(...P(.3, a)); g.lineTo(...P(.6, a)); g.lineTo(...P(.92, b)); g.moveTo(...P(.6, a)); g.lineTo(...P(.92, a - Math.PI / 5)); g.stroke();
      penta(.92, b, .27, b);
    }
    g.restore();
    g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.lineWidth = r * .09; g.strokeStyle = '#000'; g.stroke();
  };
  // nos buteurs seulement, en grand avec le ballon
  const parJ = new Map();
  evs.filter(e => e.k === 'goal' && e.t === cs).sort((a, b) => (+a.sort || 0) - (+b.sort || 0)).forEach(e => {
    const n = e.n === 'CSC' ? 'CSC' : e.n && e.n !== '?' ? (nameOf(m, cs, e.n) || 'n°' + e.n) : 'Buteur inconnu';
    parJ.set(n, [...(parJ.get(n) || []), String(e.min || '').replace(/'$/, '') + '’']); });
  // catégorie anonymisée : l'image se partage, donc jamais de buteurs, même pour un responsable
  const lignes = anonyme(m.equipe) ? [] : [...parJ], nb = Math.min(lignes.length, 6);
  if (nb){
    const pas = nb > 4 ? 56 : nb > 3 ? 62 : 68, taille = nb > 4 ? 40 : nb > 3 ? 46 : 52, y0 = 930;
    T('NOS BUTEURS', W / 2, y0 - 50, 40, JAUNE, { poids: 700 });
    lignes.slice(0, nb).forEach(([nom, mins], i) => {
      const y = y0 + 30 + i * pas;
      g.font = `800 ${taille}px "Barlow Condensed", sans-serif`;
      const tNom = nom.toUpperCase(), tMin = '  ' + mins.join(' ');
      g.font = `800 ${taille}px "Barlow Condensed", sans-serif`; const wN = g.measureText(tNom).width;
      g.font = `600 ${taille * .7}px "Barlow Condensed", sans-serif`; const wM = g.measureText(tMin).width;
      const bal = taille * .95, total = bal + 22 + wN + wM, x0 = Math.max(60, (W - total) / 2);
      ballon(x0 + bal / 2, y - taille * .34, bal / 2); g.textAlign = 'left'; g.textBaseline = 'alphabetic';
      g.fillStyle = '#ffffff'; g.font = `800 ${taille}px "Barlow Condensed", sans-serif`; g.fillText(tNom, x0 + bal + 22, y);
      g.fillStyle = JAUNE; g.font = `600 ${taille * .7}px "Barlow Condensed", sans-serif`; g.fillText(tMin, x0 + bal + 22 + wN, y);
    });
  }
  T('asm-live.vercel.app', W - 36, H - 30, 28, 'rgba(255,255,255,.7)', { poids: 600, align: 'right' });
  // l'écusson adverse vient d'un autre site : s'il bloque l'export, on refait l'image sans lui
  let blob = null;
  try{ blob = await new Promise(r => cv.toBlob(r, 'image/png')); }catch(e){}
  if (!blob && logoAdv){ m = { ...m, opp_logo: '' }; return partagerResume(m, evs); }
  if (!blob){ toast('Image impossible à créer'); return; }
  const nom = `resume-${teamLetter(m.equipe)}-${new Date(m.kickoff).toISOString().slice(0, 10)}.png`;
  const file = new File([blob], nom, { type: 'image/png' });
  // aperçu d'abord : le partage part ensuite de l'appui sur « Partager » (le téléphone l'exige)
  let peutPartager = false; try{ peutPartager = !!(navigator.share && navigator.canShare && navigator.canShare({ files: [file] })); }catch(e){}
  // aperçu en image intégrée (data:) : l'appui long « Enregistrer dans Photos » marche partout, même dans l'appli installée sur iPhone
  const url = URL.createObjectURL(blob); let apercu = url; try{ apercu = cv.toDataURL('image/png'); }catch(e){}
  // iPhone : un téléchargement finit dans Fichiers (ou rien dans l'appli installée) → seulement « Partager », qui propose « Enregistrer l'image » (Photos)
  const iphone = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  // « Copier » met une vraie image dans le presse-papiers (à coller dans WhatsApp, Instagram…) ; le « Copier » du menu de partage de l'iPhone copie un fichier
  const peutCopier = !!(navigator.clipboard && navigator.clipboard.write && window.ClipboardItem);
  openSheet(`<h3 id="shTitle">Résumé du match</h3><img src="${apercu}" alt="Résumé du match" class="resumeimg" style="display:block;width:100%;max-width:360px;height:auto;margin:0 auto;border-radius:10px;-webkit-touch-callout:default;-webkit-user-select:auto;user-select:auto">
    <p class="note" style="margin:8px 0 0;text-align:center">${iphone && peutPartager ? 'Pour la garder dans tes photos : « Partager » puis « Enregistrer l’image », ou appui long sur l’image.' : 'Tu peux aussi faire un appui long sur l’image pour l’enregistrer.'}</p>
    <div class="foot" style="margin-top:12px">${peutPartager ? '<button class="fbtn primary" id="resPartager">Partager</button>' : ''}${peutCopier ? '<button class="fbtn" id="resCopier">Copier</button>' : ''}${iphone && peutPartager ? '' : `<button class="fbtn${peutPartager ? '' : ' primary'}" id="resEnreg">Enregistrer</button>`}</div>`);
  if ($('resPartager')) $('resPartager').onclick = async () => {
    // l'image seule (sans titre ni texte) : sur iPhone, avec un texte, certaines applis ne reçoivent que le texte
    try{ await navigator.share({ files: [file] }); closeSheet(); }
    catch(e){ if (!e || e.name !== 'AbortError') toast(iphone ? 'Partage impossible : fais un appui long sur l’image pour l’enregistrer' : 'Partage impossible, utilise « Enregistrer »'); }
  };
  if ($('resCopier')) $('resCopier').onclick = async () => {
    try{ await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]); toast('Image copiée : tu peux la coller dans un message'); }
    catch(e){ toast(iphone ? 'Copie impossible : fais un appui long sur l’image puis « Copier »' : 'Copie impossible, utilise « Enregistrer »'); }
  };
  if ($('resEnreg')) $('resEnreg').onclick = () => { const a = document.createElement('a'); a.href = url; a.download = nom; document.body.appendChild(a); a.click(); a.remove(); toast('Image enregistrée'); };
}

// ---------- « Mon compte » : prochains matchs où je suis dans la compo ----------
async function convocRemplir(k, box){
  if (!box) return;
  const fin = new Date(Date.now() + 8 * 864e5).toISOString();
  const { data } = await sb.from('matches').select('id,kickoff,equipe,club_side,home_name,away_name,rosters,rdv,status').eq('status', 'prevu').eq('reporte', false).lte('kickoff', fin).order('kickoff');
  const mes = (data || []).filter(m => rosterOf(m, clubSide(m)).some(p => p.name && playerKey(p.name) === k));
  if (!box.isConnected) return;
  box.innerHTML = mes.map(m => {
    const p = rosterOf(m, clubSide(m)).find(x => x.name && playerKey(x.name) === k);
    return `<a class="convoc" href="#/match/${esc(m.id)}"><b>📋 Dans la compo · ${esc(teamLabel(m.equipe))}${p && p.n ? ' · n°' + esc(p.n) : ''}</b>
      <span>${esc(fmtDate(m.kickoff))} · ${clubSide(m) === 'H' ? 'contre' : 'à'} ${esc(teamName(m, oppSide(m)))}${m.rdv ? ' · RDV ' + esc(hhmm(m.rdv)) : ''}</span></a>`;
  }).join('');
}

// ---------- Classements : la saison de notre équipe (évolution, série, buteurs) ----------
function saisonHTML(r){
  const nous = r.lignes.find(l => estNous(l[10]));
  if (!nous || !Array.isArray(r.resultats) || !r.resultats.length) return '';
  const cle = (c, n) => c + '|' + n, equipes = new Set(r.lignes.map(l => cle(l[10], l[1]))), moi = cle(nous[10], nous[1]);
  const res = r.resultats.filter(x => x[4] != null && x[5] != null && equipes.has(cle(x[2], x[3])) && equipes.has(cle(x[6], x[7])))
    .sort((a, b) => String(a[1]).localeCompare(String(b[1])));
  // une étape par semaine (week-end de championnat)
  const semaine = d => { const t = new Date(String(d).slice(0, 10) + 'T12:00:00'); t.setDate(t.getDate() - (t.getDay() + 6) % 7); return t.toISOString().slice(0, 10); };
  const etapes = [...new Set(res.map(x => semaine(x[1])))];
  const T = {}; r.lignes.forEach(l => { T[cle(l[10], l[1])] = { pts: 0, diff: 0, bp: 0 }; });
  const rangs = [];
  etapes.forEach(s => {
    res.filter(x => semaine(x[1]) === s).forEach(x => {
      const a = T[cle(x[2], x[3])], b = T[cle(x[6], x[7])], ba = +x[4], bb = +x[5];
      a.bp += ba; b.bp += bb; a.diff += ba - bb; b.diff += bb - ba;
      if (ba > bb) a.pts += 3; else if (ba < bb) b.pts += 3; else { a.pts++; b.pts++; }
    });
    const tri = Object.entries(T).sort((p, q) => q[1].pts - p[1].pts || q[1].diff - p[1].diff || q[1].bp - p[1].bp);
    rangs.push(tri.findIndex(e => e[0] === moi) + 1);
  });
  if (rangs.length) rangs[rangs.length - 1] = nous[0];   // dernier point : le classement officiel
  // nos résultats, du plus récent au plus ancien → série en cours
  const nosRes = res.filter(x => cle(x[2], x[3]) === moi || cle(x[6], x[7]) === moi).reverse()
    .map(x => { const dom = cle(x[2], x[3]) === moi, p = +(dom ? x[4] : x[5]), c = +(dom ? x[5] : x[4]); return p > c ? 'V' : p < c ? 'D' : 'N'; });
  let serie = 0; while (serie < nosRes.length && nosRes[serie] === nosRes[0]) serie++;
  const MOT = { V: ['victoire', 'victoires'], N: ['nul', 'nuls'], D: ['défaite', 'défaites'] };
  const serieTxt = nosRes.length ? `${serie} ${MOT[nosRes[0]][serie > 1 ? 1 : 0]}${serie > 1 ? ' de suite' : ''}` : '';
  // courbe du classement (1er en haut)
  const n = r.lignes.length, Wd = 300, Ht = 90, pad = 14;
  const x = i => rangs.length < 2 ? Wd / 2 : pad + i * (Wd - 2 * pad) / (rangs.length - 1);
  const y = v => pad + (v - 1) * (Ht - 2 * pad) / Math.max(1, n - 1);
  const pts = rangs.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const svg = rangs.length ? `<svg class="courbe" viewBox="0 0 ${Wd} ${Ht}" aria-label="Évolution au classement">
      <line x1="0" y1="${y(1)}" x2="${Wd}" y2="${y(1)}" class="c1"/><line x1="0" y1="${y(n)}" x2="${Wd}" y2="${y(n)}" class="c1"/>
      ${rangs.length > 1 ? `<polyline points="${pts}" class="cl"/>` : ''}${rangs.map((v, i) => `<circle cx="${x(i)}" cy="${y(v)}" r="4"/><text x="${x(i)}" y="${y(v) - 8}">${v}</text>`).join('')}</svg>` : '';
  // meilleurs buteurs de l'équipe (copie des stats)
  const st = lsGet('asm-stats', null); let but = '';
  if (st){
    const B = {};
    st.ms.filter(m => m.equipe === r.equipe && seasonOf(m.kickoff) === seasonOf(new Date().toISOString())).forEach(m => {
      st.evs.filter(e => e.match_id === m.id && e.k === 'goal' && e.t === m.club_side && e.n && e.n !== 'CSC').forEach(e => {
        const nm = nameOf(m, m.club_side, e.n); if (nm) B[nm] = (B[nm] || 0) + 1; }); });
    const top = Object.entries(B).sort((a, b) => b[1] - a[1]).slice(0, 3);
    if (top.length) but = `<div><span>Buteurs</span><b>${top.map(([nm, k]) => esc(nm) + ' ' + k).join(' · ')}</b></div>`;
  }
  return `<section class="saison"><h3>La saison</h3>${svg ? `<div class="courbewrap">${svg}<small>Évolution au classement, semaine après semaine</small></div>` : ''}
    <div class="pfacts">${serieTxt ? `<div><span>Série en cours</span><b>${serieTxt}</b></div>` : ''}
    ${nosRes.length ? `<div><span>Forme</span><b class="formeb">${nosRes.slice(0, 5).map(v => `<i class="hres ${v}">${v}</i>`).join('')}</b></div>` : ''}${but}</div></section>`;
}

// ---------- Stats : ce qu'il reste à compléter (responsables) ----------
function aCompleterHTML(list, byMatch){
  const sansButeur = [], sansCompo = [];
  list.forEach(m => {
    const c = m.club_side, me = byMatch[m.id] || [];
    const n = me.filter(e => e.k === 'goal' && e.t === c && !e.n).length;
    if (n) sansButeur.push([m, n]);
    if (!(((m.rosters || {})[c]) || []).some(p => p.name)) sansCompo.push(m);
  });
  if (!sansButeur.length && !sansCompo.length) return '';
  const lien = (m, txt) => `<a href="#/match/${esc(m.id)}">${esc(teamLetter(m.equipe))} · ${esc(teamName(m, m.club_side === 'H' ? 'A' : 'H'))} (${esc(fmtDate(m.kickoff, false))})${txt}</a>`;
  return `<details class="acompleter"><summary>🧩 À compléter : ${[sansButeur.length ? `${sansButeur.reduce((a, x) => a + x[1], 0)} but${sansButeur.reduce((a, x) => a + x[1], 0) > 1 ? 's' : ''} sans buteur` : '', sansCompo.length ? `${sansCompo.length} match${sansCompo.length > 1 ? 's' : ''} sans compo` : ''].filter(Boolean).join(' · ')}</summary>
    ${sansButeur.length ? '<p><b>Buts sans buteur</b></p>' + sansButeur.map(([m, n]) => lien(m, ` · ${n} but${n > 1 ? 's' : ''}`)).join('') : ''}
    ${sansCompo.length ? '<p><b>Matchs sans compo</b></p>' + sansCompo.map(m => lien(m, '')).join('') : ''}</details>`;
}
// élus des votes terminés : relus toutes les 5 minutes au plus (un vote se termine le lendemain du match,
// l'appli restée ouverte doit voir les nouveaux élus)
let hdmSaisonCache = null, hdmSaisonAt = 0;
async function hdmSaisonRemplir(box, filtre){
  if (!box) return;
  if (!hdmSaisonCache || Date.now() - hdmSaisonAt > 5 * 60000){ const { data, error } = await sb.rpc('hdm_gagnants'); if (!error){ hdmSaisonCache = data || []; hdmSaisonAt = Date.now(); } }
  if (!box.isConnected || !hdmSaisonCache) return;
  // ex aequo : 1 titre pour chacun, en signalant ceux obtenus à égalité
  const L = hdmSaisonCache.filter(x => !exceptionnelle(x.equipe) && !anonyme(x.equipe) && filtre(x)), parMatch = {};
  L.forEach(x => { parMatch[x.match_id] = (parMatch[x.match_id] || 0) + 1; });
  const C = {}, E = {}, D = {}, Q = {};   // Q : équipes pour lesquelles le joueur a été élu (nombre de titres par équipe)
  L.forEach(x => { C[x.joueur] = (C[x.joueur] || 0) + 1; if (parMatch[x.match_id] > 1) E[x.joueur] = (E[x.joueur] || 0) + 1;
    const q = Q[x.joueur] = Q[x.joueur] || {}; q[x.equipe] = (q[x.equipe] || 0) + 1;
    if (!D[x.joueur] || x.kickoff > D[x.joueur]) D[x.joueur] = x.kickoff; });
  // à nombre de titres égal, le titre le plus récent d'abord (les élus du week-end restent visibles)
  const tous = Object.entries(C).sort((a, b) => b[1] - a[1] || String(D[b[0]]).localeCompare(String(D[a[0]])) || a[0].localeCompare(b[0], 'fr'));
  // « Senior D » pour une seule équipe, « Senior A ×2 · Senior B » sinon
  const equipesDe = nm => { const q = Object.entries(Q[nm] || {}).sort((a, b) => teamRank(+a[0]) - teamRank(+b[0]));
    return q.map(([e, n]) => teamLabel(+e) + (q.length > 1 && n > 1 ? ' ×' + n : '')).join(' · '); };
  const ligne = ([nm, k]) => `<li><span>${esc(nm)}<small class="hdmeq">${esc(equipesDe(nm))}</small>${E[nm] ? `<small class="hdmeg">dont ${E[nm]} à égalité</small>` : ''}</span><b>${k}</b></li>`;
  // derniers élus (dernier week-end de matchs), une ligne par équipe : dans le classement de la saison, l'élu d'une équipe
  // pouvait se retrouver caché dans « Voir les autres » (ex. la C du 18/10, 6e derrière les élus des matchs plus tardifs)
  const dern = L.reduce((m, x) => String(x.kickoff) > m ? String(x.kickoff) : m, '');
  const parEq = {};
  L.filter(x => new Date(dern) - new Date(x.kickoff) < 3 * 864e5).forEach(x => { (parEq[x.equipe] = parEq[x.equipe] || []).push(x.joueur); });
  const weHTML = dern ? `<div class="sec">Derniers élus · ${esc(new Date(dern).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', timeZone: 'Europe/Paris' }))}</div>
    <ul class="hdmtop hdmwe">${Object.entries(parEq).sort((a, b) => teamRank(+a[0]) - teamRank(+b[0]))
      .map(([e, js]) => `<li><span>${esc(teamLabel(+e))}</span><b>${js.map(esc).join(' · ')}</b></li>`).join('')}</ul><div class="sec">Sur la saison</div>` : '';
  box.innerHTML = tous.length ? `<section class="hdm"><h3>🏆 ${hdmTitre([...new Set(L.map(x => x.equipe))], 1)}</h3>${weHTML}<ol class="hdmtop">${tous.slice(0, 5).map(ligne).join('')}</ol>
    ${tous.length > 5 ? `<details class="hdmplus"><summary>Voir les ${tous.length - 5} autres</summary><ol class="hdmtop" start="6">${tous.slice(5).map(ligne).join('')}</ol></details>` : ''}</section>` : '';
}

// Historique des modifications d'un match (écrit par la base à chaque changement)
function histoTexte(h, m){
  const qui = (t, n) => n ? (n === 'CSC' ? 'CSC' : n === '?' ? 'buteur inconnu' : 'n°' + n + (nameOf(m, t, n) ? ' ' + nameOf(m, t, n) : '')) : '';
  const act = e => e ? `${LABEL[e.k] || e.k} ${teamName(m, e.t)} ${e.min || ''}${e.k === 'sub' ? ` (sort ${qui(e.t, e.out_n) || '?'}, entre ${qui(e.t, e.in_n) || '?'})` : e.n ? ' · ' + qui(e.t, e.n) : ''}` : '';
  if (h.quoi === 'action_ajout') return 'Ajout : ' + act(h.apres);
  if (h.quoi === 'action_suppression') return 'Suppression : ' + act(h.avant);
  if (h.quoi === 'action_modif'){
    // seulement la minute changée : « But A n°11 X : 45' → 45+1' » ; sinon avant → après
    const a = h.avant || {}, b = h.apres || {};
    if (a.min !== b.min && ['k', 't', 'n', 'in_n', 'out_n'].every(c => (a[c] || null) === (b[c] || null)))
      return 'Correction : ' + act({ ...b, min: '' }).replace(/\s+·/, ' ·').trim() + ' : ' + a.min + ' → ' + b.min;
    return 'Correction : ' + act(a) + ' → ' + act(b);
  }
  if (h.quoi === 'statut') return ({ 'prevu>direct': 'Coup d’envoi', 'direct>termine': 'Fin du match', 'termine>direct': 'Match rouvert', 'direct>prevu': 'Coup d’envoi annulé' })[h.avant + '>' + h.apres] || ('Statut : ' + h.avant + ' → ' + h.apres);
  if (h.quoi === 'periode') return h.apres === 2 ? 'Mi-temps / 2e mi-temps' : h.apres === 1 ? 'Début du match' : 'Période : ' + h.avant + ' → ' + h.apres;
  if (h.quoi === 'responsable') return 'Responsable score : ' + (h.avant || 'personne') + ' → ' + (h.apres || 'personne');
  if (h.quoi === 'horaire') return 'Horaire : ' + fmtDate(h.avant) + ' → ' + fmtDate(h.apres);
  if (h.quoi === 'compo'){
    const parts = [];
    ['H', 'A'].forEach(t => {
      const a = ((h.avant || {})[t]) || [], b = ((h.apres || {})[t]) || [];
      if (JSON.stringify(a) === JSON.stringify(b)) return;
      const k = p => p.name ? playerKey(p.name) : 'n' + p.n;
      const A = new Map(a.map(p => [k(p), p])), B = new Map(b.map(p => [k(p), p]));
      const d = [];
      if (!a.length) d.push(b.length + ' joueurs saisis');
      else {
        b.filter(p => !A.has(k(p))).forEach(p => d.push('+ ' + (p.name || 'n°' + p.n)));
        a.filter(p => !B.has(k(p))).forEach(p => d.push('− ' + (p.name || 'n°' + p.n)));
        b.filter(p => A.has(k(p))).forEach(p => { const o = A.get(k(p));
          if ((o.n || '') !== (p.n || '')) d.push((p.name || '?') + ' : n°' + (o.n || '–') + ' → n°' + (p.n || '–'));
          if (!!o.sub !== !!p.sub) d.push((p.name || 'n°' + p.n) + (p.sub ? ' → remplaçant' : ' → titulaire')); });
      }
      if (d.length) parts.push(teamName(m, t) + ' : ' + d.join(', '));
    });
    return 'Compo ' + (parts.join(' · ') || 'modifiée') + (h.source ? ' — via ' + h.source : '');
  }
  return h.quoi;
}
async function histoCharger(m, box){
  box.innerHTML = '<div class="loading">Chargement…</div>';
  const { data, error } = await sb.from('historique').select('at,par_nom,quoi,avant,apres,source').eq('match_id', m.id).order('at', { ascending: false }).limit(300);
  if (error){ box.innerHTML = '<div class="empty">Pas de réseau pour l’instant.</div>'; return; }
  box.innerHTML = (data || []).length ? '<ul class="histo">' + data.map(h => `<li><span class="hat">${esc(new Date(h.at).toLocaleString('fr-FR', { timeZone: 'Europe/Paris', weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }))}</span><b>${esc(h.par_nom || 'Import automatique')}</b><span>${esc(histoTexte(h, m))}</span></li>`).join('') + '</ul>'
    : '<div class="empty">Aucune modification enregistrée (l’historique a démarré le 4 octobre au soir).</div>';
}
// Préchargement discret (une fois par ouverture de l'appli) : Classements et Stats s'affichent ensuite tout de suite
let prefetched = false;
function prefetch(){
  if (prefetched) return; prefetched = true;
  setTimeout(async () => {
    try{ const { data } = await sb.from('classements').select('*').order('equipe'); if (data) lsSet('asm-cls', data); }catch(e){}
    try{
      const [{ data: ms }, { data: evs }] = await Promise.all([
        toutLire(() => sb.from('matches').select('id,kickoff,equipe,club_side,rosters,status,competition,home_name,away_name,opp_logo,tab').neq('status','prevu')),
        toutLire(() => sb.from('events').select('match_id,t,k,n,in_n,out_n,min,sort'))
      ]);
      if (ms && evs) lsSet('asm-stats', { ms, evs });
    }catch(e){}
  }, 2500);
}
// dernière version vue de chaque match, gardée sur le téléphone (affichage immédiat si le réseau est lent)
const matchCache = {
  get: id => lsGet('asm-m-' + id, null),
  set: (id, r) => {
    lsSet('asm-m-' + id, { ...r, _at: Date.now() });   // _at : heure de la lecture (la console n'en reprend qu'une récente)
    const ids = lsGet('asm-m-ids', []).filter(x => x !== id); ids.unshift(id);
    ids.slice(30).forEach(x => { try{ localStorage.removeItem('asm-m-' + x); }catch(e){} });
    lsSet('asm-m-ids', ids.slice(0, 30));
  }
};
async function matchView(id){
  // toujours sur cette page ? (#/gerer/<id> contient aussi l'id : sans ce contrôle, la vue spectateur
  // qui finit de charger écrasait la page « Gérer » et son bouton Lancer)
  const tok = route.cur;
  const here = () => route.cur === tok && location.hash.replace(/^#\/?/, '').split('/')[1] === id && /^#\/?match\//.test(location.hash);
  const fresh = (async () => {
    if (isStaff()) await loadDelegues().catch(()=>{});
    if (isAdmin()) await loadPeople().catch(()=>{});
    const r = await fetchMatch(id);
    if (r.m) matchCache.set(id, r);
    return r;
  })();
  // pas encore ouvert sur ce téléphone : tableau d'affichage tout de suite avec les infos de l'accueil
  const fromHome = () => { const c = lsGet('asm-home', null), hm = c && (c.matches || []).find(x => x.id === id); return hm ? { m: { ...hm, _partiel: true }, evs: (c.goals || []).filter(g => g.match_id === id).map(g => ({ k: 'goal', t: g.t })) } : null; };
  const cached = matchCache.get(id) || fromHome();
  if (!cached) view.innerHTML = '<div class="loading">Chargement…</div>';
  let { m, evs } = cached || await fresh;
  if (!here()) return;
  if (!m){ view.innerHTML = '<div class="empty">Ce match n\'existe plus.</div>'; return; }
  // catégorie cachée (page Admin › Catégories) : pas de page publique, même avec le lien
  if (!isAdmin() && EQUIPES_BRUT && !EQUIPES.some(e => e.id === m.equipe)){ view.innerHTML = '<div class="empty">Ce match n’est pas public.</div>'; return; }
  // Demandes pour être responsable score (match sans responsable) : visibles par le demandeur et par les responsables de l'équipe
  let dem = [];
  const loadDem = async () => {
    if (!session || !isMember()) return;
    // demande faite avant de se connecter / créer son compte : on l'envoie maintenant
    const apres = lsGet('asm-apres-connexion', null);
    if (apres && apres.demande === id){
      lsSet('asm-apres-connexion', null);
      if (!m.delegue_id && m.status !== 'termine' && !isTeamManager(m.equipe)){
        const { data, error } = await sb.rpc('demander_score', { p_match: m.id });
        if (!error){ notifDem(data); await apresDemande(); return; }
      }
    }
    const { data } = await sb.from('demandes_score').select('*').eq('match_id', id).order('created_at');
    dem = data || []; if (here()) draw();
  };
  const demHTML = () => {
    if (m.delegue_id || m.status === 'termine' || m._partiel) return '';
    // pas connecté : le bouton est là aussi, il mène à la création de compte (ou à la connexion)
    if (!session) return `<div class="demcard"><b>Pas encore de responsable score pour ce match</b><small>Tu es au match ? Propose de saisir le score : il faut juste un compte (10 secondes).</small>
      <button type="button" class="fbtn primary" id="demLogin" style="width:100%;margin-top:8px">🙋 Je veux être responsable score</button></div>`;
    if (!isMember()) return '';
    const att = dem.filter(d => d.statut === 'attente');
    if (isTeamManager(m.equipe)){
      if (!att.length) return '';
      return `<div class="demcard"><b>🙋 ${att.length > 1 ? att.length + ' demandes' : 'Demande'} pour être responsable score</b>${att.map(d => `<div class="demrow"><span>${esc(d.nom)}</span>
        <button type="button" class="pill ok" data-dok="${esc(d.id)}">Accepter</button><button type="button" class="pill" data-dno="${esc(d.id)}">Refuser</button></div>`).join('')}</div>`;
    }
    const mine = dem.filter(d => d.user_id === myId()).pop();
    // moins d'1 h avant le coup d'envoi (ou match commencé) : le premier qui le demande devient responsable score tout de suite
    const direct = m.status !== 'prevu' || Date.now() >= new Date(m.kickoff).getTime() - 3600e3;
    if (mine && mine.statut === 'attente')
      return direct ? `<div class="demcard"><b>⏳ Ta demande est toujours en attente</b><small>Le match approche et personne n’a été choisi : tu peux prendre le score tout de suite.</small>
        <button type="button" class="fbtn primary" id="demAsk" style="width:100%;margin-top:8px">🙋 Je prends le score</button></div>`
        : `<div class="demcard"><b>⏳ Ta demande pour être responsable score est en attente</b><small>Un responsable de l’équipe ou un admin va l’accepter ou la refuser. À 1 h du match, si personne n’a été choisi, tu pourras prendre le score directement.</small>
        <button type="button" class="link" data-dann="${esc(mine.id)}">Retirer ma demande</button></div>`;
    return `<div class="demcard"><b>Pas encore de responsable score pour ce match</b>${direct ? '<small>Le match approche : en appuyant, tu deviens responsable score tout de suite.</small>' : mine && mine.statut === 'refusee' ? '<small>Ta précédente demande a été refusée.</small>' : '<small>Tu peux proposer de saisir le score et les remplacements.</small>'}
      <button type="button" class="fbtn primary" id="demAsk" style="width:100%;margin-top:8px">🙋 Je veux être responsable score</button></div>`;
  };
  // à moins d'1 h du match, la base nomme directement le demandeur : on recharge le match pour le savoir
  const apresDemande = async () => {
    try{ const r = await fetchMatch(m.id); if (r.m){ m = r.m; evs = r.evs; matchCache.set(id, r); } }catch(e){}
    if (m.delegue_id && m.delegue_id === myId()){ delegues = null; toast('C’est toi le responsable score !'); if (here()) draw(); return; }
    toast('Demande envoyée aux responsables de l’équipe'); loadDem();
  };
  const notifDem = id2 => { if (session) fetch('api/notify-demande', { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.access_token }, body: JSON.stringify({ id: id2 }) }).catch(() => {}); };
  const bindDem = () => {
    if ($('demLogin')) $('demLogin').onclick = () => {
      lsSet('asm-apres-connexion', { demande: m.id, titre: teamName(m, 'H') + ' – ' + teamName(m, 'A') });
      lsSet('asm-login-mode', 'up');
      location.hash = '#/connexion';
    };
    if ($('demAsk')) $('demAsk').onclick = async () => {
      $('demAsk').disabled = true;
      const { data, error } = await sb.rpc('demander_score', { p_match: m.id });
      if (error){ toast(isNetErr(error) ? 'Pas de réseau' : /déjà un responsable/.test(error.message) ? 'Ce match a déjà un responsable score' : 'Demande refusée'); loadDem(); return; }
      notifDem(data); await apresDemande();
    };
    view.querySelectorAll('[data-dann]').forEach(b => b.onclick = async () => {
      await sb.rpc('annuler_demande_score', { p_id: b.dataset.dann }); toast('Demande retirée'); loadDem();
    });
    view.querySelectorAll('[data-dok], [data-dno]').forEach(b => b.onclick = async () => {
      const ok = !!b.dataset.dok, did = b.dataset.dok || b.dataset.dno, d = dem.find(x => x.id === did);
      b.disabled = true;
      const { error } = await sb.rpc('decider_score', { p_id: did, p_ok: ok });
      if (error){ toast(isNetErr(error) ? 'Pas de réseau' : /déjà un responsable/.test(error.message) ? 'Ce match a déjà un responsable score' : 'Action refusée'); loadDem(); return; }
      notifDem(did);
      toast(ok ? `${d ? d.nom : 'Le demandeur'} est responsable score` : 'Demande refusée');
      if (ok){ delegues = null; try{ const r = await fetchMatch(m.id); if (r.m){ m = r.m; evs = r.evs; matchCache.set(id, r); } }catch(e){} }
      loadDem();
    });
  };
  let advCache = '', hdmCache = '', meteoCache = '', arbAcc = [], arbLu = false, finTimer = null, liveAuto = /\/live$/.test(location.hash);
  const draw = () => {
    // match terminé : l'homme du match prend la place du responsable score, qui passe tout en bas
    const fini = m.status === 'termine';
    const delegHTML = isStaff() || m.delegue_nom ? `<div class="field deleg"><span>Responsable score</span>${delegPickHTML('delSel', m.delegue_id, m.delegue_nom, !isTeamManager(m.equipe))}${canManage(m) && !isTeamManager(m.equipe) ? '<small>Seul le responsable de l’équipe (ou un admin) peut changer le responsable score.</small>' : isStaff() && !canManage(m) ? '<small>Seuls le responsable de l’équipe, le responsable score ou un admin peuvent modifier ce match.</small>' : ''}</div>` : '';
    view.innerHTML = `<a class="back" href="#/">← Tous les matchs</a>` + boardHTML(m, evs, false) + reporteHTML(m) + niveauHTML(m) + lieuHTML(m)
      + `<div id="arbBox">${arbitresHTML(m, arbAcc)}</div>`
      + (meteoUtile(m) ? `<div id="meteoBox">${meteoCache}</div>` : '')
      + `<div class="mactions"><button class="pill" id="btnBell">🔔 ${exceptionnelle(m.equipe) ? 'Notifications des buts' : 'Buts des ' + esc(teamLabel(m.equipe))}</button><button class="pill" id="btnShareLive">↗ Partager</button>${m.status==='termine' && !m._partiel ? '<button class="pill" id="btnResume">📸 Résumé</button>' : ''}</div>`
      + liveCarteHTML(m)
      + (finPossible(m) && session ? '<div class="demcard fincard"><b>⏱️ Le chrono dépasse la ' + (2 * (m.half || 45) + 6) + 'e minute</b><small>Le match est sûrement fini. Tu peux arrêter le chrono : ton nom sera noté dans la chronologie.</small><button type="button" class="fbtn primary" id="finStop" style="width:100%;margin-top:8px">🏁 Arrêter le chrono</button></div>' : '')
      + (!m._partiel && canManage(m) && disposDe(m).length && (rosterOf(m, clubSide(m)).length || terrainActif(m)) ? `<div class="visrow terrow">${terrainTogHTML(m, 'terrainTog', 'Visible par tous. Touche deux joueurs pour noter un changement de poste.')}</div>` : '')
      + (terrainActif(m) && !m._partiel ? '<div id="terrainBox"></div>' : '')
      + demHTML()
      + (canManage(m) ? `<a class="fbtn primary big" href="#/gerer/${esc(m.id)}">Gérer ce match</a>` : '')
      + (fini ? (anonyme(m.equipe) ? '' : `<div id="hdmBox">${hdmCache}</div>`) : delegHTML)
      + (isAdmin() && people ? `<div class="audit">Match créé par ${esc(personName(m.created_by))}${m.rosters_at ? ` · Compo saisie par ${esc(personName(m.rosters_by))} le ${esc(fmtDate(m.rosters_at))}` : ''}</div>` : '')
      + (m._partiel ? '<div class="loading">Chargement des détails…</div>' : (m.status==='prevu' ? rdvHTML(m) + `<div id="advBox">${advCache}</div>` + lineupsHTML(m, evs) : '')
      + `<section class="log"><div class="loghead"><h2>Chronologie</h2></div><div id="events">${timelineHTML(m, evs, false)}</div></section>`
      + (m.status!=='prevu' ? lineupsHTML(m, evs) : '')
      + (fini ? delegHTML : '')
      + (isStaff() || canManage(m) ? '<details class="histobox" id="histoBox"><summary>🕓 Historique des modifications</summary><div id="histoList"></div></details>' : '')
      + partPiedHTML());
    $('btnShareLive').onclick = () => shareLink(m);
    if ($('btnResume')) $('btnResume').onclick = () => partagerResume(m, evs).catch(() => toast('Image impossible à créer'));
    if (!arbLu){ arbLu = true; arbitresClub(m).then(d => { arbAcc = d; if (d.length && $('arbBox')) $('arbBox').innerHTML = arbitresHTML(m, arbAcc); }).catch(() => {}); }
    if ($('advBox')) adversaireRemplir(m, $('advBox')).then(() => { if ($('advBox')) advCache = $('advBox').innerHTML; }).catch(() => {});
    if ($('hdmBox') && !m._partiel) hdmRemplir(m, evs, $('hdmBox')).then(() => { if ($('hdmBox')) hdmCache = $('hdmBox').innerHTML; }).catch(() => {});
    if ($('rempBtn')) $('rempBtn').onclick = () => { const v = !lsGet('asm-voir-remp', false); lsSet('asm-voir-remp', v); view.querySelector('.lineups')?.classList.toggle('remp', v); $('rempBtn').textContent = v ? 'Masquer les remplacements' : 'Afficher les remplacements'; };
    if ($('histoBox')) $('histoBox').ontoggle = () => { if ($('histoBox').open) histoCharger(m, $('histoList')); };
    if ($('btnLieu')) $('btnLieu').onclick = () => openLieu(m);
    if ($('meteoBox')) meteoRemplir(m, $('meteoBox')).then(h => { if (h) meteoCache = h; }).catch(e => console.warn('météo indisponible', e));
    if ($('rdvBox')) { const ms = new Date(m.kickoff).getTime() - Date.now(); if (ms < 864e5) setTimeout(() => $('rdvBox')?.remove(), ms); }
    $('btnBell').onclick = () => openBell(m.equipe || 1);
    if ($('finStop')) $('finStop').onclick = () => askConfirm('Arrêter le chrono ?', 'Le match passe en « Terminé ». Ton nom sera affiché dans la chronologie.', 'Arrêter le chrono', async () => {
      const { error } = await sb.rpc('arreter_chrono', { p_match: m.id });
      if (error){ toast(isNetErr(error) ? 'Pas de réseau' : /trop tôt/.test(error.message) ? 'Pas encore : attends la ' + (2 * (m.half || 45) + 6) + 'e minute' : 'Impossible d’arrêter le chrono'); return; }
      toast('Chrono arrêté, merci !');
      try{ const r = await fetchMatch(m.id); if (r.m){ m = r.m; evs = r.evs; matchCache.set(id, r); } }catch(e){}
      if (here()) draw();
    });
    // le bouton « Arrêter le chrono » apparaît tout seul quand le chrono passe la 96e
    clearTimeout(finTimer);
    if (m.status === 'direct' && m.period === 2 && m.running && !finPossible(m)){
      const reste = (2 * (m.half || 45) + 6 - (m.half || 45)) * 60000 - elapsedMs(m);
      if (reste > 0 && reste < 3 * 3600e3) finTimer = setTimeout(() => { if (here()) draw(); }, reste + 1000);
    }
    if ($('terrainTog')) $('terrainTog').onclick = async () => {
      const on = !terrainActif(m), cfg = terrainCfg(m);
      if (on && m.compo_cachee) return;   // compo cachée au public : pas d'activation
      $('terrainTog').disabled = true;
      const t = { ...(m.terrain || {}), on, f: cfg.f, df: cfg.f, d: cfg.d, p: cfg.p, m: cfg.m, v: cfg.v };
      const { data: upd, error } = await sb.from('matches').update({ terrain: t }).eq('id', m.id).select('id');
      if (error || !upd || !upd.length){ toast(isNetErr(error) ? 'Pas de réseau' : 'Modification refusée'); draw(); return; }
      m.terrain = t; toast(on ? 'Vue terrain activée' : 'Vue terrain désactivée'); draw();
    };
    terrainMonter(m, evs, $('terrainBox'));
    liveCarteBind(m, evs, () => { if (here()) draw(); }, liveAuto); liveAuto = false;
    if ($('compoVis')) $('compoVis').onclick = async () => {
      const hide = !m.compo_cachee;
      $('compoVis').disabled = true;
      const { data: upd, error } = await sb.from('matches').update({ compo_cachee: hide }).eq('id', m.id).select('id');
      if (error || !upd || !upd.length){ toast(isNetErr(error) ? 'Pas de réseau' : 'Modification refusée'); draw(); return; }
      toast(hide ? 'Compo cachée au public' : 'Compo visible par tous');
      try{ const r = await fetchMatch(m.id); if (r.m){ m = r.m; evs = r.evs; } }catch(e){ m.compo_cachee = hide; }
      draw();
    };
    bindDelegPick($('delSel'), m.delegue_nom, async id => {
      const { data: upd, error } = await sb.from('matches').update({delegue_id: id, delegue_nom: delegueNom(id)}).eq('id', m.id).select('id');
      if (error || !upd || !upd.length){ toast(isNetErr(error) ? 'Pas de réseau' : 'Modification refusée'); draw(); return; }
      m.delegue_id = id; m.delegue_nom = delegueNom(id); toast(id ? 'Responsable score : ' + m.delegue_nom : 'Responsable score non défini : le responsable d’équipe gère le match'); draw();
    });
    bindDem();
    document.title = `${teamName(m,'H')} ${goals(evs,'H')}–${goals(evs,'A')} ${teamName(m,'A')} · AS Mésanger`;
  };
  draw();
  loadDem();
  // réseau lent : plusieurs relectures peuvent se croiser ; une réponse plus ancienne que celle déjà affichée
  // est ignorée (sinon le score reculait un instant). La première lecture (fresh) porte le numéro 0.
  let lu = 0, luAffiche = 0;
  if (cached) fresh.then(r => {
    if (!here() || luAffiche) return;
    if (!r.m){ view.innerHTML = '<div class="empty">Ce match n\'existe plus.</div>'; return; }
    m = r.m; evs = r.evs; draw();
  }).catch(() => { const l = m._partiel && here() && view.querySelector('.loading'); if (l) l.textContent = 'Pas de réseau pour l’instant : les détails s’afficheront dès qu’il revient.'; if (here()) setTimeout(() => reload(), 8000); });
  const reload = debounce(async () => { const n = ++lu; try{ const r = await fetchMatch(id); if (r.m && n > luAffiche){ luAffiche = n; matchCache.set(id, r); if (!here()) return; m = r.m; evs = r.evs; draw(); loadDem(); } }catch(e){ if (here() && document.visibilityState === 'visible') setTimeout(reload, 8000); } }, 300);
  const off = liveChannel('match', reload, [
    {event:'*', table:'matches', filter:`id=eq.${id}`},
    {event:'*', table:'events', filter:`match_id=eq.${id}`},
    {event:'DELETE', table:'events'}
  ]);
  const tick = setInterval(() => {
    if (m.status==='prevu') return;
    const c = $('clock'), p = $('period');
    if (c) c.textContent = clockText(m); if (p) p.textContent = periodText(m);
  }, 1000);
  const poll = fallbackPoll(off, reload); // filet de sécurité si le temps réel décroche ou est complet
  const vis = () => { if (document.visibilityState==='visible') reload(); };
  document.addEventListener('visibilitychange', vis);
  cleanup = () => { off(); clearInterval(tick); clearInterval(poll); document.removeEventListener('visibilitychange', vis); document.title = 'AS Mésanger Live – matchs en direct, résultats et classements'; };
}
async function shareLink(m){
  const url = location.origin + location.pathname + '#/match/' + m.id;
  const title = `${teamName(m,'H')} – ${teamName(m,'A')} en direct`;
  if (navigator.share){ try{ await navigator.share({title, url}); return; }catch(e){ if (e && e.name==='AbortError') return; } }
  try{ await navigator.clipboard.writeText(url); toast('Lien copié'); }catch(e){ prompt('Lien du direct', url); }
}

// ---------- Nouveau match ----------
async function newMatchView(){
  if (!canCreate()){ location.hash = session ? '#/compte' : '#/connexion'; return; }
  const tok = route.cur;
  await loadDelegues().catch(()=>{});
  if (route.cur !== tok) return;
  const TEAMS_OK = TEAMS.filter(n => isTeamManager(n));
  const d = new Date(); d.setMinutes(Math.ceil(d.getMinutes()/15)*15, 0, 0);
  const local = new Date(d.getTime() - d.getTimezoneOffset()*60000).toISOString().slice(0,16);
  let side = 'H', equipe = TEAMS_OK.includes(homeF.team) ? homeF.team : (TEAMS_OK.find(n => catOf(n) === homeF.cat) || TEAMS_OK[0]);
  view.innerHTML = `<form class="card" id="nf">
    <h1>Nouveau match</h1><p class="sub">Deux mi-temps de 45 min.</p>
    <label class="field"><span>Adversaire</span><input id="nfOpp" required autocomplete="off" placeholder="Nom de l'équipe adverse"></label>
    <div class="field"><span>Équipe</span><div id="nfTeam">${CATS.map(c => { const l = catTeams(c).filter(n => TEAMS_OK.includes(n)); return l.length ? `<div class="segcat"><small>${esc(c)}</small><div class="seg">${l.map(n=>`<button type="button" data-e="${n}" class="${n===equipe?'on':''}" title="${esc(teamLabel(n))}">${esc(shortIn(n))}</button>`).join('')}</div></div>` : ''; }).join('')}</div></div>
    <div class="field"><span>Lieu</span><div class="seg" id="nfSide"><button type="button" data-s="H" class="on">Domicile</button><button type="button" data-s="A">Extérieur</button></div></div>
    <label class="field"><span>Date et heure du coup d'envoi</span><input id="nfDate" type="datetime-local" value="${local}" required></label>
    <label class="field"><span>Compétition</span><input id="nfComp" autocomplete="off" placeholder="Championnat, Coupe…" list="compList"><datalist id="compList"></datalist></label>
    <div class="field"><span>Responsable score</span>${delegPickHTML('nfDel', isAdmin() ? '' : myId())}<small>Si un responsable score est choisi, lui seul (avec les responsables d’équipe et les admins) pourra saisir le match.</small></div>
    <div id="nfMsg"></div>
    <div class="foot" style="margin-top:4px"><button class="fbtn primary" id="nfGo">Créer le match</button><a class="fbtn" href="#/">Annuler</a></div>
  </form>`;
  sb.from('matches').select('competition').neq('competition','').limit(200).then(({data}) => {
    const set = [...new Set((data||[]).map(r=>r.competition))];
    $('compList') && ($('compList').innerHTML = set.map(c=>`<option value="${esc(c)}">`).join(''));
  });
  $('nfTeam').querySelectorAll('button').forEach(b => b.onclick = () => {
    equipe = +b.dataset.e; $('nfTeam').querySelectorAll('button').forEach(x=>x.classList.toggle('on', x===b));
  });
  $('nfSide').querySelectorAll('button').forEach(b => b.onclick = () => {
    side = b.dataset.s; $('nfSide').querySelectorAll('button').forEach(x=>x.classList.toggle('on', x===b));
  });
  bindDelegPick($('nfDel'));
  $('nf').onsubmit = async ev => {
    ev.preventDefault();
    const opp = $('nfOpp').value.trim(); if (!opp) return;
    $('nfGo').disabled = true;
    const row = {
      id: uuid(), kickoff: new Date($('nfDate').value).toISOString(), competition: $('nfComp').value.trim(),
      equipe, delegue_id: $('nfDel').dataset.value || null, delegue_nom: delegueNom($('nfDel').dataset.value || null), club_side: side, home_name: side==='H' ? clubTeamName(equipe) : opp, away_name: side==='H' ? opp : clubTeamName(equipe), half: teamOf(equipe).mi_temps || HALF
    };
    const { error } = await sb.from('matches').insert(row);
    if (error){ $('nfGo').disabled = false; $('nfMsg').innerHTML = `<div class="msg err">${esc(isNetErr(error) ? 'Pas de réseau : il faut être connecté pour créer le match.' : error.message)}</div>`; return; }
    location.hash = '#/gerer/' + row.id;
  };
}

// ---------- Console du délégué ----------
async function consoleView(id, openCompo){
  const tok = route.cur;
  if (isAdmin()) await loadPeople().catch(()=>{});
  if (route.cur !== tok) return;
  if (!isMember()){ location.hash = session ? '#/compte' : '#/connexion'; return; }
  view.innerHTML = '<div class="loading">Chargement…</div>';
  const CK = 'asm-console-' + id;
  lsPlafond('asm-cles-console', 'asm-console-', CK, 30, k => outbox.some(o => 'asm-console-' + o.match === k));
  let S = null;
  const cached = lsGet(CK, null);
  // réseau faible au stade : si on a déjà le match (console ouverte avant, ou page du direct qu'on vient de voir),
  // on n'attend pas plus de 6 s la base : la console s'ouvre avec cette copie puis se resynchronise seule
  const vu = matchCache.get(id);
  const secours = cached || (vu && vu.m && !vu.m._partiel && Date.now() - (vu._at || 0) < 120000 ? { ...vu.m, events: vu.evs } : null);
  let depuisCopie = false;
  if (cached && pendingFor(id)) S = cached;
  else {
    try{
      const r = await (secours ? Promise.race([fetchMatch(id), new Promise((_, non) => setTimeout(() => non(new Error('timeout')), 6000))]) : fetchMatch(id));
      if (r.m) S = {...r.m, events: r.evs};
    }catch(e){ if (secours){ S = secours; depuisCopie = true; } else throw e; }
  }
  if (route.cur !== tok) return;   // page quittée pendant le chargement
  if (!S){ view.innerHTML = '<div class="empty">Ce match n\'existe plus.</div>'; return; }
  if (!canManage(S)){
    view.innerHTML = `<div class="card"><h1>Tu ne gères pas ce match</h1><p class="sub">Ce match des ${esc(teamLabel(S.equipe))} peut être saisi par le responsable de l’équipe${S.delegue_nom ? `, par ${esc(S.delegue_nom)} (responsable score)` : ''} ou par un admin.</p><a class="fbtn" href="#/match/${esc(id)}" style="width:100%">Voir le direct</a></div>`;
    return;
  }
  S.rosters = S.rosters || {H:[],A:[]};
  const saveLocal = () => lsSet(CK, S);
  const patch = fields => { Object.assign(S, fields); matchEcritAt[id] = Date.now(); saveLocal(); queue({kind:'match', match:id, fields}); };
  const evRow = e => ({id:e.id, match_id:id, t:e.t, k:e.k, n:e.n||null, out_n:e.out_n||null, in_n:e.in_n||null, min:e.min, sort:e.sort, p:e.p});
  const pushEv = e => { saveLocal(); queue({kind:'ev', match:id, row:evRow(e)}); };
  saveLocal();

  view.innerHTML = `
    <div id="boardBox"></div>
    <div class="cobar" id="coBar" hidden></div>
    <div class="syncrow"><span class="sync" id="sync">Envoyé</span><button class="link" id="btnShareLive" style="padding:0">Partager le direct</button></div>
    <div id="tabCo"></div>
    <section class="actions">
      ${['H','A'].map(t => `<div class="col ${t===clubSide(S)?'home':'away'}">
        <h2>${esc(teamName(S,t))}</h2>
        <button class="act goal" data-t="${t}" data-k="goal">But</button>
        <button class="act" data-t="${t}" data-k="sub"><span class="ic sub">⇄</span>Remplacement</button>
        <button class="act" data-t="${t}" data-k="yellow"><span class="ic y"></span>Carton jaune</button>
        <button class="act" data-t="${t}" data-k="white"><span class="ic w"></span>Carton blanc</button>
        <button class="act" data-t="${t}" data-k="red"><span class="ic r"></span>Carton rouge</button>
      </div>`).join('')}
    </section>
    <div id="terrainCo"></div>
    <button class="fbtn" id="btnLineup" style="width:100%;margin-top:12px">Compositions des équipes</button>
    <section class="log">
      <div class="loghead"><h2>Chronologie</h2><button id="btnShift" style="color:var(--muted);font-size:14px;text-decoration:underline;padding:6px 0">Décaler les minutes</button></div>
      <p style="margin:0 0 6px;color:var(--muted);font-size:13px">Touche une action pour corriger sa minute. <span id="count"></span></p>
      <div id="events"></div>
    </section>
    <div class="foot">
      <button class="fbtn primary" id="btnRecap">Récapitulatif</button>
      <a class="fbtn" href="#/match/${esc(id)}">Vue spectateur</a>
    </div>
    <div class="foot" style="margin-top:10px">
      <button class="fbtn" id="btnInfo">Modifier les infos</button>
      ${isTeamManager(S.equipe) ? '<button class="fbtn danger" id="btnDelete">Supprimer le match</button>' : ''}
    </div>`;

  function renderClock(){
    const c = $('clock'); if (!c) return;
    c.textContent = clockText(S);
    $('period').textContent = periodText(S) + (S.status==='termine' ? '' : ' · toucher le chrono pour régler');
    const bc = $('btnClock'), bp = $('btnPeriod');
    bc.hidden = S.status==='termine';
    const mt = isMiTemps(S);
    bc.textContent = S.running ? 'Pause' : S.period===0 ? 'Lancer' : mt ? 'Lancer la 2e' : 'Reprendre';
    bp.hidden = S.period===0 || mt;
    bp.textContent = S.status==='termine' ? 'Rouvrir' : S.period===1 ? 'Mi-temps' : 'Fin du match';
    // « Pause » en petit, à côté du bouton principal « Mi-temps » / « Fin du match »
    bc.classList.toggle('ghost', !!S.running); bc.classList.toggle('small', !!S.running);
    bp.classList.toggle('ghost', !S.running && S.status!=='termine');
  }
  function render(){
    $('boardBox').innerHTML = boardHTML(S, S.events, true);
    $('count').textContent = S.events.length ? `${S.events.length} action${S.events.length>1?'s':''}` : '';
    const box = $('events');
    box.innerHTML = timelineHTML(S, S.events, true);
    // seulement les vraies actions (pas les lignes « fin du match » ou « tir au but », non modifiables ici)
    box.querySelectorAll('.ev[data-id]').forEach(row => {
      const e = S.events.find(x => x.id === row.dataset.id);
      if (!e || !row.querySelector('.del')) return;
      row.onclick = ev => { if (!ev.target.closest('.del')) editEvent(e); };
      row.querySelector('.del').onclick = () => askConfirm('Supprimer cette action ?', `${LABEL[e.k]} · ${teamName(S,e.t)} · ${e.min}`, 'Supprimer', () => {
        S.events = S.events.filter(x=>x.id!==e.id); saveLocal(); queue({kind:'evdel', match:id, id:e.id}); render();
      });
    });
    bindClock(); renderClock();
    terrainCo();
    tabCo();
  }
  // notification des tirs au but (début, puis vainqueur) : une seule de chaque, contrôlé par la base
  function notifTab(type){
    if (session) fetch('api/notify-tab', { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.access_token }, body: JSON.stringify({ match: id, type }) }).catch(() => {});
  }
  // séance de tirs au but : le tireur se choisit au moment où il s'avance (obligatoire pour les deux équipes)
  let tabSel = null, tabAutres = false;
  function tabCo(){
    const box = $('tabCo'); if (!box) return;
    if (!S.tab){ box.innerHTML = ''; return; }
    const tab = S.tab, bl = tabBilan(tab), t1 = tab.premier, t2 = t1 === 'H' ? 'A' : 'H';
    const ligne = t => { const ks = tab.tirs.filter(x => x.t === t), tot = Math.max(5, ks.length + (bl.prochain === t ? 1 : 0));
      return `<div class="tabl"><div class="tabnm${t === clubSide(S) ? ' club' : ''}">${esc(teamName(S, t))}</div><div class="tabdots">${Array.from({length: tot}, (_, i) => { const x = ks[i];
        return `<span class="tabdot ${x ? (x.ok ? 'ok' : 'ko') : (bl.prochain === t && i === ks.length ? 'next' : '')}" title="${x && x.n ? 'n°' + esc(x.n) : ''}">${x ? (x.n ? esc(x.n) : (x.ok ? '✓' : '✕')) : ''}</span>`; }).join('')}</div><div class="tabtot">${bl.b[t]}</div></div>`; };
    let h = `<section class="tabbox"><div class="tabtitre">🎯 Tirs au but${bl.mortSubite && !bl.gagnant ? ' · mort subite' : ''}</div>${ligne(t1)}${ligne(t2)}`;
    if (bl.gagnant){
      h += `<div class="tabfin${bl.gagnant === clubSide(S) ? '' : ' perdu'}">${bl.gagnant === clubSide(S) ? '🏆 ' : ''}${esc(teamName(S, bl.gagnant))} gagne aux tirs au but (${bl.b[bl.gagnant]}-${bl.b[bl.gagnant === 'H' ? 'A' : 'H']})</div>`
        + (S.status !== 'termine' ? '<button class="fbtn primary" id="tabFin" style="width:100%;margin-top:8px">Terminer le match</button>' : '');
    } else {
      const t = bl.prochain, joueurs = surTerrainFin(S, S.events, t), deja = new Set(tab.tirs.filter(x => x.t === t && x.n).map(x => String(x.n)));
      // pas de compo (souvent l'adversaire) : numéros 1 à 16 à toucher ; « autres » : remplaçants ou autre numéro
      const surTerrain = new Set(joueurs.map(p => String(p.n)));
      const autres = rosterOf(S, t).filter(p => p.n && !surTerrain.has(String(p.n))).sort((a, b) => (+a.n) - (+b.n));
      const chip = (n, label, cls = '') => `<button type="button" class="tabchip${cls}${tabSel === String(n) ? ' on' : ''}${deja.has(String(n)) && tabSel !== String(n) ? ' deja' : ''}" data-tabn="${esc(n)}">${esc(label)}</button>`;
      const principaux = joueurs.length ? joueurs.map(p => chip(p.n, p.n + ' ' + (p.name || '').split(' ').slice(-1)[0]))
        : Array.from({ length: 16 }, (_, i) => chip(i + 1, 'n°' + (i + 1)));
      const horsListe = tabSel && !joueurs.some(p => String(p.n) === tabSel) && !(!joueurs.length && +tabSel >= 1 && +tabSel <= 16);
      h += `<div class="tabqui">Tir n°${bl.n[t] + 1} · <b>${esc(teamName(S, t))}</b> · qui tire ?</div>`
        + `<div class="tabchips">${principaux.join('')}</div>`
        + `<details class="tabautres"${tabAutres || horsListe ? ' open' : ''}><summary>${joueurs.length ? 'Un remplaçant ou un autre joueur' : 'Un autre numéro'}</summary>
            ${autres.length ? `<div class="tabchips">${autres.map(p => chip(p.n, p.n + ' ' + (p.name || '').split(' ').slice(-1)[0], ' remp')).join('')}</div>` : ''}
            <label class="field" style="margin:6px 0 0"><span>Numéro</span><input id="tabNum" inputmode="numeric" pattern="[0-9]*" maxlength="3" value="${horsListe ? esc(tabSel) : ''}" placeholder="n°"></label></details>`
        + `<div class="foot" style="margin-top:8px"><button type="button" class="fbtn tabok" id="tabOk"${tabSel ? '' : ' disabled'}>⚽ Marqué</button><button type="button" class="fbtn tabko" id="tabKo"${tabSel ? '' : ' disabled'}>✕ Raté</button></div>`
        + (tabSel ? '' : '<p class="note" style="margin:4px 0 0">Choisis d’abord le tireur.</p>');
    }
    h += `<div class="tablinks">${tab.tirs.length && S.status !== 'termine' ? '<button type="button" class="link" id="tabUndo">Annuler le dernier tir</button>' : ''}${!tab.tirs.length && S.status !== 'termine' ? '<button type="button" class="link" id="tabAnnule">Pas de tirs au but finalement</button>' : ''}</div></section>`;
    box.innerHTML = h;
    const maj = tirs => { patch({ tab: { ...S.tab, tirs } }); tabSel = null; tabAutres = false; render(); };
    const det = box.querySelector('.tabautres'); if (det) det.ontoggle = () => { tabAutres = det.open; };
    box.querySelectorAll('[data-tabn]').forEach(b => b.onclick = () => { tabSel = tabSel === b.dataset.tabn ? null : b.dataset.tabn; tabCo(); });
    if ($('tabNum')) $('tabNum').oninput = e => { const v = e.target.value.replace(/\D/g, ''); const avant = !!tabSel; tabSel = v || null; if (avant !== !!tabSel){ tabCo(); const i = $('tabNum'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); } };
    const tir = ok => { if (!tabSel) return toast('Choisis d’abord le tireur'); const b2 = tabBilan(S.tab); if (!b2.prochain) return; maj([...S.tab.tirs, { t: b2.prochain, ok, n: tabSel }]); if (tabBilan(S.tab).gagnant) toast('Séance terminée : touche « Terminer le match »'); };
    if ($('tabOk')) $('tabOk').onclick = () => tir(true);
    if ($('tabKo')) $('tabKo').onclick = () => tir(false);
    if ($('tabUndo')) $('tabUndo').onclick = () => maj(S.tab.tirs.slice(0, -1));
    if ($('tabAnnule')) $('tabAnnule').onclick = () => { patch({ tab: null }); tabSel = null; render(); };
    if ($('tabFin')) $('tabFin').onclick = () => terminerTab();
  }
  function terminerTab(){
    patch({ status: 'termine', running: false }); render(); toast('Match terminé');
    notifTab('fin');
  }
  // vue terrain dans la console : bouton pour l'activer, puis le terrain (changements de poste par la file d'envoi)
  function terrainCo(){
    const box = $('terrainCo'); if (!box) return;
    chargerPostes(S.equipe || 1);
    const save = t => { S.terrain = t; matchEcritAt[id] = Date.now(); saveLocal(); queue({kind:'match', match:id, fields:{terrain:t}}); };
    const has = rosterOf(S, clubSide(S)).length;
    if (!has || !disposDe(S).length){ box.innerHTML = ''; return; }   // pas de dispositif pour le foot à 4 ou à 5 (U7, U9)
    box.innerHTML = `<div class="visrow" style="margin-top:12px">${terrainTogHTML(S, 'terrainTogCo', 'Visible sur la page du match. Touche deux joueurs pour noter un changement de poste.')}</div><div id="terrainBoxCo"></div>`;
    $('terrainTogCo').onclick = () => { if (!terrainActif(S) && S.compo_cachee) return; const cfg = terrainCfg(S); save({ ...(S.terrain || {}), on: !terrainActif(S), f: cfg.f, df: cfg.f, d: cfg.d, p: cfg.p, m: cfg.m, v: cfg.v }); toast(terrainActif(S) ? 'Vue terrain activée' : 'Vue terrain désactivée'); terrainCo(); };
    if (terrainActif(S)) terrainMonter(S, S.events, $('terrainBoxCo'), save);
  }
  function renderSync(){
    const el = $('sync'); if (!el) return;
    const n = outbox.filter(o=>o.match===id).length;
    el.className = 'sync' + (n ? (navigator.onLine ? ' wait' : ' off') : '');
    el.textContent = n ? `${n} envoi${n>1?'s':''} en attente${navigator.onLine ? '…' : ' (hors ligne)'}` : 'Envoyé · les spectateurs suivent en direct';
  }
  // 30 s pour annuler un coup d'envoi lancé par erreur : la notification « C'est parti » n'est envoyée qu'après
  let undoTimer = null;
  function annulerCoupEnvoi(){
    const fin = Date.now() + 30000;
    document.querySelector('.undobar')?.remove();
    const bar = document.createElement('div');
    bar.className = 'undobar';
    bar.innerHTML = '<span>Coup d’envoi lancé · notification dans <b id="undoN">30</b> s</span><button type="button" id="undoGo">Annuler</button>';
    document.body.appendChild(bar);
    const stop = () => { clearInterval(undoTimer); undoTimer = null; bar.remove(); };
    clearInterval(undoTimer);
    undoTimer = setInterval(() => { const s = Math.ceil((fin - Date.now()) / 1000); if (s <= 0 || !document.body.contains(bar)) return stop(); $('undoN').textContent = s; }, 250);
    $('undoGo').onclick = () => {
      stop();
      if (S.events.length) return toast('Des actions sont déjà notées : supprime-les d’abord');
      const adv = oppSide(S), r = rosterOf(S, adv);
      const auto = r.length === 14 && r.every((p, k) => p.n === String(k + 1) && !p.name);   // numéros mis au coup d'envoi
      patch({ status: 'prevu', period: 0, running: false, acc: 0, started_at: 0, ...(auto ? { rosters: { ...S.rosters, [adv]: [] }, compo_source: 'coup d’envoi annulé : numéros automatiques retirés' } : {}) }); render();
      toast('Coup d’envoi annulé · aucune notification envoyée');
    };
    const prev = cleanup;
    cleanup = () => { stop(); if (prev) prev(); };
  }
  function bindClock(){
    $('btnClock').onclick = () => {
      const f = {}, coupEnvoi = S.period===0 && S.status==='prevu';
      if (S.period===0){ f.period = 1; f.status = 'direct'; }
      // adversaire sans compo : numéros 1 à 14 (12 à 14 remplaçants) pour aider à la saisie
      const adv = oppSide(S);
      if (coupEnvoi && !rosterOf(S, adv).length){
        f.rosters = { ...(S.rosters || {}), [adv]: Array.from({length: 14}, (_, k) => ({ n: String(k + 1), name: '', sub: k >= 11 })) };
        f.compo_source = 'numéros automatiques au coup d’envoi';
      }
      // plus de 11 titulaires au coup d'envoi : les plus grands numéros passent remplaçants
      if (coupEnvoi){
        const ro = { ...(f.rosters || S.rosters || {}) }, bancs = [];
        ['H', 'A'].forEach(t => { const r = onzeTitulaires(ro[t]); if (r.moved.length){ ro[t] = r.list; bancs.push(...r.moved.map(n => 'n°' + n)); } });
        if (bancs.length){ f.rosters = ro; f.compo_source = (f.compo_source ? f.compo_source + ' + ' : '') + 'plus de 11 titulaires corrigés au coup d’envoi'; setTimeout(() => toast(`Plus de 11 titulaires : ${bancs.join(', ')} mis remplaçant${bancs.length > 1 ? 's' : ''}`), 1500); }
      }
      if (S.running){ f.acc = (+S.acc) + Date.now() - (+S.started_at); f.running = false; }
      else { f.started_at = Date.now(); f.running = true; }
      patch(f); renderClock();
      // la base rend publique la compo cachée au coup d'envoi (et la vue terrain avec) : idem ici, sans l'envoyer
      if (coupEnvoi && S.compo_cachee){ S.compo_cachee = false; saveLocal(); terrainCo(); }
      if (coupEnvoi) annulerCoupEnvoi();
    };
    $('btnPeriod').onclick = () => {
      if (S.status==='termine') return askConfirm('Rouvrir le match', 'Le match repasse en direct pour corriger ou reprendre.', 'Rouvrir', () => { patch({status:'direct'}); render(); });
      if (S.period===1) return askConfirm('Mi-temps', 'Le chrono s\'arrête. À la reprise, touche « Lancer la 2e » : il repartira de ' + S.half + ':00.', 'C\'est la mi-temps', () => {
        patch({period:2, acc:0, running:false}); render();
      });
      // coupe à égalité après le temps réglementaire : on propose les tirs au but
      if (estCoupe(S) && !S.tab && goals(S.events, 'H') === goals(S.events, 'A')){
        openSheet(`<h3 id="shTitle">Égalité en coupe</h3><p>${goals(S.events, 'H')}-${goals(S.events, 'A')} à la fin du temps réglementaire. On passe aux tirs au but ?</p>
          <p style="margin:12px 0 6px"><b>Qui tire en premier ?</b></p>
          <div class="foot"><button class="fbtn primary" data-tabp="H">${esc(teamName(S,'H'))}</button><button class="fbtn primary" data-tabp="A">${esc(teamName(S,'A'))}</button></div>
          <button class="cancel" id="tabNon">Non, le match est terminé</button>`);
        $('shBody').querySelectorAll('[data-tabp]').forEach(b => b.onclick = () => {
          const f = {tab: {premier: b.dataset.tabp, tirs: []}, running:false};
          if (S.running) f.acc = (+S.acc) + Date.now() - (+S.started_at);
          patch(f); closeSheet(); render(); notifTab('debut'); toast('Tirs au but : note chaque tir');
        });
        $('tabNon').onclick = () => { closeSheet(); terminer(); };
        return;
      }
      if (S.tab && !tabBilan(S.tab).gagnant) return askConfirm('Tirs au but pas finis', 'Aucune équipe n’a encore gagné la séance. Terminer quand même le match ?', 'Terminer le match', terminer);
      askConfirm('Fin du match', 'Le chrono s\'arrête et le match passe dans les résultats. Tu pourras encore corriger les actions.', 'Terminer le match', terminer);
    };
    function terminer(){
      const f = {status:'termine', running:false};
      if (S.running) f.acc = (+S.acc) + Date.now() - (+S.started_at);
      patch(f); render(); toast('Match terminé');
      if (S.tab && tabBilan(S.tab).gagnant) notifTab('fin');
    }
    $('clock').onclick = () => {
      if (S.status==='termine') return;
      openSheet(`<h3 id="shTitle">Régler le chrono</h3><p>Pour rattraper un oubli ou un décalage. Le chrono continue de tourner.</p>
        <div class="display" id="adjDisp"></div>
        <div class="pad">
          <button class="key" data-m="-5">−5</button><button class="key" data-m="-1">−1</button><button class="key" data-m="1">+1</button>
          <button class="key" data-m="5">+5</button><button class="key" data-m="8">+8</button><button class="key" data-m="10">+10</button>
        </div>
        <button class="fbtn primary" id="adjOk" style="width:100%;margin-top:12px">Terminé</button>`);
      const upd = () => { $('adjDisp').textContent = clockText(S); };
      upd();
      $('shBody').querySelectorAll('[data-m]').forEach(b => b.onclick = () => {
        const f = {};
        if (S.period===0){ f.period = 1; f.status = 'direct'; }
        let acc = (+S.acc) + (+b.dataset.m)*60000;
        if (S.running && acc + Date.now() - (+S.started_at) < 0) acc = -(Date.now() - (+S.started_at));
        if (!S.running) acc = Math.max(0, acc);
        f.acc = acc; patch(f); upd(); renderClock();
      });
      $('adjOk').onclick = closeSheet;
    };
  }
  const tick = setInterval(renderClock, 500);
  syncListeners.add(renderSync);
  window.addEventListener('online', renderSync); window.addEventListener('offline', renderSync);
  cleanup = () => { clearInterval(tick); syncListeners.delete(renderSync); window.removeEventListener('online', renderSync); window.removeEventListener('offline', renderSync); };

  // Saisie d'un numéro de joueur
  // verif(n) → { bloque: 'message' } (refusé) ou { avertir: 'message' } (accepté seulement si on valide une 2e fois le même numéro)
  function askNumber(title, sub, minLabel, cb, t, choices, csc, verif){
    let val = '', pending = null, averti = null; // pending : joueur de la compo sans numéro, dont on tape le numéro
    const chips = (choices||[]).map(p=>`<button class="chip${p.bench?' bench':''}${p.n ? '' : ' nonum'}" data-c="${esc(p.n)}" data-nm="${esc(p.name)}"><b>${esc(p.n || '?')}</b><span>${esc(p.name)}</span></button>`).join('');
    openSheet(`
      <h3 id="shTitle">${esc(title)}</h3><p>${esc(sub)}${chips ? ' · touche un joueur ou tape son numéro' : ''}</p>
      ${chips ? `<div class="chips">${chips}</div>` : ''}
      <div class="display empty-n" id="disp">Numéro du joueur</div>
      <div class="pname" id="pname"></div>
      <div class="pad">
        ${[1,2,3,4,5,6,7,8,9].map(n=>`<button class="key" data-n="${n}">${n}</button>`).join('')}
        <button class="key" data-n="back" aria-label="Effacer">⌫</button>
        <button class="key" data-n="0">0</button>
        <button class="key ok" data-n="ok">Valider</button>
      </div>
      ${csc ? '<div class="foot" style="margin-top:8px"><button class="fbtn" id="incBtn">Buteur inconnu</button><button class="fbtn" id="cscBtn">Contre son camp (CSC)</button></div>' : ''}
      <div class="minrow"><label for="minEdit">Minute</label><input id="minEdit" value="${esc(minLabel)}"></div>
      <button class="cancel" id="cancel">Annuler</button>`);
    const disp = $('disp');
    const done = v => {
      const pb = verif && v ? verif(String(v)) : null;
      if (pb && pb.bloque){ toast(pb.bloque); return; }
      if (pb && pb.avertir && averti !== String(v)){ averti = String(v); toast(pb.avertir); return; }
      const m = $('minEdit').value.trim() || minLabel; closeSheet(); cb(v, m);
    };
    const upd = () => {
      disp.textContent = val || (pending ? 'Numéro de ' + pending : 'Numéro du joueur'); disp.classList.toggle('empty-n', !val);
      $('pname').textContent = pending ? pending : val ? nameOf(S,t,val) : '';
    };
    // joueur sans numéro : on tape son numéro, il est enregistré dans la compo puis l'action est notée
    const assign = () => {
      const n = String(+val);
      const r = rosterOf(S,t);
      if (r.some(p => p.n === n)){ toast(`Le n°${n} est déjà pris par ${nameOf(S,t,n)}`); return; }
      const i = r.findIndex(p => !p.n && p.name === pending);
      if (i < 0){ done(n); return; }
      const rosters = { ...(S.rosters || {}) }; rosters[t] = r.map((p, k) => k === i ? { ...p, n } : p);
      patch({ rosters, compo_source: 'numéro ajouté pendant le match' });
      done(n);
    };
    $('shBody').querySelectorAll('.chip').forEach(c => c.onclick = () => {
      if (c.dataset.c) return done(c.dataset.c);
      pending = c.dataset.nm; val = ''; upd(); toast('Tape le numéro de ' + pending + ' puis Valider');
    });
    $('shBody').querySelectorAll('.key').forEach(k => k.onclick = () => {
      const n = k.dataset.n;
      if (n==='back') val = val.slice(0,-1);
      else if (n==='ok') { if (pending && val) return assign(); done(val ? String(+val) : ''); return; }
      else if (val.length < 3) val += n;
      upd();
    });
    $('cancel').onclick = closeSheet;
    if ($('cscBtn')) $('cscBtn').onclick = () => done('CSC');
    if ($('incBtn')) $('incBtn').onclick = () => done('?');
  }
  function onPitch(t){
    const set = new Set(rosterOf(S,t).filter(p=>!p.sub).map(p=>p.n));
    [...S.events].filter(e=>e.t===t).sort((a,b)=>a.sort-b.sort).forEach(e=>{
      if (e.k==='sub'){ if(e.out_n) set.delete(String(e.out_n)); if(e.in_n) set.add(String(e.in_n)); }
      if (e.k==='red' && e.n) set.delete(String(e.n));
    });
    return set;
  }
  const sentOff = t => new Set(S.events.filter(e=>e.t===t&&e.k==='red'&&e.n).map(e=>String(e.n)));
  // 10 s pour annuler une action notée par erreur ; la notification (buts, cartons) ne part qu'après
  const notifsEnAttente = new Map();
  const envoyerNotif = eid => {
    const t = notifsEnAttente.get(eid); if (t === undefined) return;
    clearTimeout(t); notifsEnAttente.delete(eid);
    if (S.events.some(x => x.id === eid)) queue({kind:'notify', match:id, id:eid});
  };
  let fermerAnnulation = null;
  function proposerAnnulation(e){
    if (fermerAnnulation) fermerAnnulation();
    document.querySelector('.undobar')?.remove();
    const fin = Date.now() + 10000;
    const bar = document.createElement('div');
    bar.className = 'undobar';
    bar.innerHTML = `<span>${esc(LABEL[e.k])} noté · ${esc(e.min)} — <b id="undoActN">10</b> s pour annuler</span><button type="button" id="undoActGo">Annuler</button>`;
    document.body.appendChild(bar);
    const tick = setInterval(() => { const r = Math.ceil((fin - Date.now()) / 1000); if (r <= 0 || !document.body.contains(bar)) return fermer(); const n = document.getElementById('undoActN'); if (n) n.textContent = r; }, 250);
    const fermer = () => { clearInterval(tick); bar.remove(); if (fermerAnnulation === fermer) fermerAnnulation = null; };
    fermerAnnulation = fermer;
    document.getElementById('undoActGo').onclick = () => {
      fermer();
      const t = notifsEnAttente.get(e.id); if (t !== undefined){ clearTimeout(t); notifsEnAttente.delete(e.id); }
      if (!S.events.some(x => x.id === e.id)) return;
      S.events = S.events.filter(x => x.id !== e.id); saveLocal(); queue({kind:'evdel', match:id, id:e.id}); render();
      toast(`${LABEL[e.k]} annulé${t !== undefined ? ' · aucune notification envoyée' : ''}`);
    };
  }
  // Garde-fou (Tristan, 29/11) : deux personnes notent le même but (même joueur, même mi-temps, à une minute près).
  // Le 2e doit confirmer, en voyant qui l’a déjà noté. On regarde la copie du téléphone et, si le réseau répond
  // en moins de 1,5 s, la base (un but envoyé par un autre téléphone que la synchro n’a pas encore amené).
  async function butDejaNote(e){
    const base = Math.floor(sortFromLabel(e.min, e.sort)), p = S.period || 1, nn = String(e.n || '');
    const proche = x => x.k === 'goal' && x.t === e.t && String(x.n || '') === nn && (+x.p || 1) === p
      && Math.abs(Math.floor(+x.sort || sortFromLabel(x.min, 0)) - base) <= 1;
    const supprimes = new Set(outbox.filter(o => o.match === id && o.kind === 'evdel').map(o => o.id));
    const liste = S.events.filter(proche);
    const vite = q => Promise.race([q, new Promise(ok => setTimeout(() => ok({ data: null }), 1500))]);
    try{
      const { data } = await vite(sb.from('events').select('id,t,k,n,min,sort,p,created_by,created_at').eq('match_id', id).eq('k', 'goal').eq('t', e.t));
      (data || []).filter(proche).forEach(x => { if (!liste.some(y => y.id === x.id)) liste.push(x); });
    }catch(err){}
    const x = liste.find(y => !supprimes.has(y.id));
    if (!x) return null;
    let par = x.created_by && x.created_by === myId() ? 'toi' : '';
    if (!par && people && x.created_by && people[x.created_by]) par = people[x.created_by];
    if (!par){ try{ const { data } = await vite(sb.from('historique').select('par_nom').eq('match_id', id).eq('quoi', 'action_ajout').eq('apres->>id', x.id).limit(1));
      par = data && data[0] && data[0].par_nom || ''; }catch(err){} }
    return { ...x, par: par || 'une autre personne' };
  }
  function addBut(e){
    butDejaNote(e).then(x => {
      if (!x) return add(e);
      const qui = e.n === 'CSC' ? 'contre son camp' : e.n === '?' ? 'sans buteur connu' : e.n ? 'de ' + (who(S, e.t, e.n, '') || 'n°' + e.n) : 'sans buteur noté';
      askConfirm('But déjà noté ?', `Un but ${qui} (${teamName(S, e.t)}) à la ${x.min} a déjà été noté par ${x.par}${x.created_at ? ' à ' + hhmm(x.created_at) : ''}. C’est un 2e but ?`,
        'Oui, ajouter un 2e but', () => add(e));
    });
  }
  function add(e){
    e.id = uuid(); e.p = S.period || 1; e.created_at = new Date().toISOString(); e.created_by = myId();
    e.sort = sortFromLabel(e.min, e.sort);
    if (S.status==='prevu') patch({status:'direct', period: S.period || 1});
    S.events.push(e); pushEv(e);
    if (['goal','yellow','white','red'].includes(e.k)) notifsEnAttente.set(e.id, setTimeout(() => envoyerNotif(e.id), 10000));   // buts et cartons
    render();
    proposerAnnulation(e);
  }
  view.querySelectorAll('.act').forEach(b => b.onclick = () => {
    const t = b.dataset.t, k = b.dataset.k, cm = currentMinute(S), tn = teamName(S,t);
    if (k === 'sub'){
      const pitch = onPitch(t), off = sentOff(t);
      const onField = rosterSorted(S,t).filter(p=>pitch.has(p.n));
      const bench = rosterSorted(S,t).filter(p=>!pitch.has(p.n) && !off.has(p.n)).map(p=>({...p, bench:true}));
      // C du 01/11 et du 08/11 : « sort 11 entre 11 », « sort 14 entre 14 » → le même joueur ne peut plus sortir et entrer,
      // et un numéro tapé qui n'est pas du bon côté (remplaçant qui « sort », titulaire qui « entre ») demande une 2e validation
      const pasLa = (v, quoi) => { const nm = nameOf(S,t,v); return nm ? { avertir: `${nm} (n°${v}) ${quoi} · Valider encore pour confirmer` } : null; };
      askNumber('Joueur qui sort', tn, cm.label, (out, min) => {
        // plus de 11 sur le terrain (compo mal réglée) : on propose aussi les autres joueurs, pour ne pas bloquer
        const entrants = (pitch.size > 11 ? [...bench, ...onField.map(p => ({...p, bench:true}))] : bench).filter(p => p.n !== String(out));
        askNumber('Joueur qui entre', `${tn} · remplace ${who(S,t,out,'?')}`, min, (inn, min2) => {
          add({t, k, out_n:out, in_n:inn, min:min2, sort:cm.sort});
        }, t, entrants, false, v => v === String(out) ? { bloque: 'Le joueur qui entre ne peut pas être celui qui sort' }
          : pitch.has(v) && pitch.size <= 11 ? pasLa(v, 'est déjà sur le terrain') : null);
      }, t, onField, false, v => !pitch.has(v) && pitch.size <= 11 ? pasLa(v, 'n’est pas sur le terrain : touche le joueur qui SORT') : null);
    } else {
      const pitch = onPitch(t);
      const list = rosterSorted(S,t).map(p => pitch.has(p.n) ? p : {...p, bench:true});
      askNumber(LABEL[k], tn, cm.label, (n, min) => (k === 'goal' ? addBut : add)({t, k, n, min, sort:cm.sort}), t, k==='goal' ? list.filter(p=>!p.bench) : list, k==='goal');
    }
  });
  function stepper(title, text, initial, fmt, okLabel, onOk){
    let v = initial;
    openSheet(`<h3 id="shTitle">${esc(title)}</h3><p>${esc(text)}</p>
      <div class="display" id="stDisp"></div>
      <div class="pad">
        <button class="key" data-d="-5">−5</button><button class="key" data-d="-1">−1</button><button class="key" data-d="1">+1</button>
        <button class="key" data-d="5">+5</button><button class="key" data-d="8">+8</button><button class="key" data-d="10">+10</button>
      </div>
      <div class="foot" style="margin-top:10px"><button class="fbtn primary" id="stOk">${esc(okLabel)}</button><button class="fbtn" id="stNo">Annuler</button></div>`);
    const upd = () => { $('stDisp').textContent = fmt(v); };
    upd();
    $('shBody').querySelectorAll('[data-d]').forEach(b => b.onclick = () => { v += +b.dataset.d; if (initial > 0) v = Math.max(1, v); upd(); });
    $('stOk').onclick = () => { closeSheet(); onOk(v); };
    $('stNo').onclick = closeSheet;
  }
  function editEvent(e){
    // but : on peut aussi changer le buteur (ou dire qu'on ne sait pas qui a marqué) ; Valider sans numéro garde le buteur
    if (e.k === 'goal'){
      const pitch = onPitch(e.t), list = rosterSorted(S, e.t).map(p => pitch.has(p.n) ? p : {...p, bench:true});
      return askNumber('Modifier le but', `${teamName(S, e.t)} · ${who(S, e.t, e.n, 'buteur non précisé')}`, e.min, (n, min) => {
        if (n) e.n = n;
        e.min = min; e.sort = sortFromLabel(e.min, e.sort); pushEv(e); render(); toast('But modifié');
      }, e.t, list, true);
    }
    // remplacement : on peut changer le joueur qui sort et celui qui entre ; Valider sans numéro garde le joueur noté
    if (e.k === 'sub'){
      const tn = teamName(S, e.t), list = rosterSorted(S, e.t);
      return askNumber('Modifier le remplacement · qui sort', `${tn} · noté : ${who(S, e.t, e.out_n, '?')}`, e.min, (out, min) => {
        const o = out || e.out_n;
        askNumber('Modifier le remplacement · qui entre', `${tn} · remplace ${who(S, e.t, o, '?')} · noté : ${who(S, e.t, e.in_n, '?')}`, min, (inn, min2) => {
          const i = inn || e.in_n;
          if (o && i && String(o) === String(i)){ toast('Le joueur qui entre ne peut pas être celui qui sort'); return; }
          e.out_n = o; e.in_n = i; e.min = min2; e.sort = sortFromLabel(e.min, e.sort); pushEv(e); render(); toast('Remplacement modifié');
        }, e.t, list.filter(p => p.n !== String(o)).map(p => ({...p, bench:true})), false, v => o && v === String(o) ? { bloque: 'Le joueur qui entre ne peut pas être celui qui sort' } : null);
      }, e.t, list);
    }
    stepper(`${LABEL[e.k]} · ${teamName(S,e.t)}`, 'Corrige la minute de cette action.', Math.max(1, absOf(e.min)), v => labelOf(S, v, e.p), 'Enregistrer', v => {
      e.min = labelOf(S, v, e.p); e.sort = sortFromLabel(e.min, e.sort); pushEv(e); render(); toast('Minute corrigée');
    });
  }
  $('btnShift').onclick = () => stepper('Décaler toutes les actions', 'Ajoute ou retire des minutes à toutes les actions déjà notées.', 0, d => (d>0?'+':'') + d + ' min', 'Appliquer', d => {
    if (!d) return;
    S.events.forEach(e => { e.min = labelOf(S, Math.max(1, absOf(e.min)+d), e.p); e.sort = sortFromLabel(e.min, e.sort); pushEv(e); });
    render(); toast('Minutes décalées');
  });

  // Compositions : éditeur ligne par ligne (+ photo de la feuille, + liste collée)
  function parse(txt){
    return txt.split('\n').map(l=>l.trim()).filter(Boolean).map(l=>{
      const m = l.match(/^(\d{1,3})[\s.\-)]+(.*?)(\s+R)?$/i); if(!m) return null;
      return {n:String(+m[1]), name:m[2].trim(), sub:!!m[3]};
    }).filter(Boolean);
  }
  // Joueurs des compos précédentes de cette équipe : ajout en un toucher + saisie semi-automatique
  let pastPlayers = null;
  async function loadPastPlayers(){
    if (pastPlayers) return pastPlayers;
    pastPlayers = [];
    try{
      const { data } = await sb.from('matches').select('id,rosters,club_side,kickoff').eq('equipe', S.equipe || 1).neq('id', id).order('kickoff', {ascending:false}).limit(40);
      // compos cachées ou catégorie anonymisée : les noms sont dans les compos privées (lisibles par ceux qui gèrent le match)
      const vides = (data || []).filter(r => !(((r.rosters || {})[r.club_side]) || []).length).map(r => r.id);
      if (vides.length){
        const { data: pv } = await sb.from('compos_privees').select('match_id,rosters').in('match_id', vides);
        (pv || []).forEach(x => { const r = data.find(y => y.id === x.match_id); if (r) r.rosters = x.rosters; });
      }
      const map = new Map();
      (data||[]).forEach(r => (((r.rosters||{})[r.club_side])||[]).forEach(p => {
        const k = playerKey(p.name || ''); if (!k) return;
        const e = map.get(k) || {name:p.name, n:p.n, count:0, nums:{}}; e.count++; if (p.n) e.nums[p.n] = (e.nums[p.n] || 0) + 1; map.set(k, e);
      }));
      // numéro habituel = le plus porté (les plus récents d'abord en cas d'égalité)
      map.forEach(e => { const best = Object.entries(e.nums).sort((a, b) => b[1] - a[1])[0]; e.n = best ? best[0] : (e.n || ''); });
      pastPlayers = [...map.values()].sort((a,b) => b.count - a.count || a.name.localeCompare(b.name, 'fr'));
    }catch(e){ /* hors ligne : pas de suggestions */ }
    return pastPlayers;
  }
  function openLineupEditor(){
    const order = [clubSide(S), oppSide(S)];
    let viaPhoto = false, viaColle = false;   // comment la compo a été entrée (historique)
    const grouped = t => { const l = rosterSorted(S,t).map(p=>({...p})); return [...l.filter(p=>!p.sub), ...l.filter(p=>p.sub)]; };
    const ed = {H: grouped('H'), A: grouped('A')};
    let cur = order[0], paste = false, errs = new Set(), msg = '';
    const counts = t => { const tit = ed[t].filter(p=>!p.sub).length; return {tit, rem: ed[t].length - tit}; };
    const nextNum = t => { const used = new Set(ed[t].map(p=>+p.n).filter(Boolean)); let n = 1; while (used.has(n)) n++; return String(n); };
    // n° 12 à 14 : remplaçant d'office (Tristan, 24/10) ; corrigé vers un autre numéro, il redevient titulaire,
    // sauf s'il avait été mis remplaçant à la main
    const autoRemp = p => {
      if (['12', '13', '14'].includes(String(p.n))){ if (!p.sub){ p.sub = true; p.subAuto = true; } }
      else if (p.subAuto){ p.sub = false; p.subAuto = false; }
    };
    // sans numéro connu, la case reste vide (« n° à venir ») : la photo de la feuille la complétera
    const addPlayer = (t, p) => {
      const q = {
        n: !p.n ? '' : !ed[t].some(x => x.n === String(p.n)) ? String(p.n) : nextNum(t),
        name: p.name || '',
        sub: p.sub !== undefined ? p.sub : counts(t).tit >= 11
      };
      autoRemp(q); ed[t].push(q);
    };
    // Photo sur une compo déjà préparée : on reconnaît chaque joueur par son nom (même mal lu, ou « NOM Prénom »),
    // on complète son numéro et titulaire / remplaçant en gardant l'orthographe saisie ; les inconnus sont ajoutés
    const memeJoueur = (a, b) => {
      const mots = s => sansAccent(s).replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(Boolean);
      const A = mots(a), B = mots(b);
      if (!A.length || !B.length) return false;
      const proche = (x, y) => x === y || (x.length >= 4 && y.length >= 4 && levenshtein(x, y) <= (Math.min(x.length, y.length) >= 7 ? 2 : 1));
      // chaque mot du nom le plus court doit correspondre à un mot de l'autre : mot proche (faute de lecture ou de frappe)
      // ou initiale (« Lucas G. », « LESEIGNEUR A. ») ; au moins un mot complet en commun.
      // « Thomas Besson » ≠ « Thomas Blandin » : Besson et Blandin ne sont ni proches ni des initiales.
      const [C, L] = A.length <= B.length ? [A, B] : [B, A];
      const pris = new Set();
      let complet = false;
      for (const x of C){
        let j = L.findIndex((y, k) => !pris.has(k) && x.length >= 2 && y.length >= 2 && proche(x, y));
        if (j >= 0) complet = true;
        else j = L.findIndex((y, k) => !pris.has(k) && (x.length === 1 || y.length === 1) && x[0] === y[0]);
        if (j < 0) return false;
        pris.add(j);
      }
      return complet;
    };
    // joueur déjà venu dont le nom ressemble (faute de frappe, « NOM Prénom », « Lucas G. »…) ; un seul candidat, sinon rien
    const connu = name => {
      if (!name || !pastPlayers) return null;
      const c = pastPlayers.filter(k => memeJoueur(k.name, name));
      return c.length === 1 ? c[0] : (c.find(k => playerKey(k.name) === playerKey(name)) || null);
    };
    // pour « Voulais-tu dire… ? » : seulement si le nom n'est pas déjà exactement celui d'un joueur connu
    const sosie = (name, i) => {
      if (!name || !pastPlayers || pastPlayers.some(k => playerKey(k.name) === playerKey(name))) return null;
      const k = connu(name);
      return k && !ed[cur].some((x, j) => j !== i && playerKey(x.name) === playerKey(k.name)) ? k : null;
    };
    function mergePhoto(t, lus){
      const deja = ed[t], vus = new Set();
      let num = 0, ajout = 0;
      const lien = lus.map(p => { const i = deja.findIndex((q, k) => !vus.has(k) && memeJoueur(q.name, p.name)); if (i >= 0) vus.add(i); return i; });
      // les numéros de la photo font foi : on libère ceux déjà pris par un autre joueur
      const pris = new Set(lus.map(p => String(p.n)));
      deja.forEach((q, k) => { if (!vus.has(k) && pris.has(String(q.n))) q.n = ''; });
      lus.forEach((p, j) => {
        const i = lien[j];
        if (i >= 0){ const q = deja[i]; if (q.n !== String(p.n)) num++; q.n = String(p.n); if (p.sub !== undefined) q.sub = p.sub; autoRemp(q); }
        else { addPlayer(t, p); ajout++; }
      });
      const absents = deja.filter((q, k) => k < deja.length - ajout && !vus.has(k)).map(q => q.name);
      deja.forEach(q => { q.absent = absents.includes(q.name); });
      return { num, ajout, absents };
    }
    const plural = (n, w) => `${n} ${w}${n > 1 ? 's' : ''}`;

    // numéros proposés (sans les appliquer) pour nos joueurs sans numéro : leur numéro habituel, s'il est libre
    const numerosProposes = () => {
      const res = {};
      if (cur !== clubSide(S) || !pastPlayers) return res;
      const pris = new Set(ed[cur].map(p => String(p.n || '')).filter(Boolean));
      ed[cur].forEach((p, i) => {
        if (p.n || !p.name) return;
        const k = pastPlayers.find(x => playerKey(x.name) === playerKey(p.name));
        if (k && k.n && !pris.has(String(k.n))){ res[i] = String(k.n); pris.add(String(k.n)); }
      });
      return res;
    };
    function draw(focusLast){
      const c = counts(cur);
      const inList = new Set(ed[cur].map(p => playerKey(p.name)));
      const sugg = cur === clubSide(S) ? (pastPlayers || []).filter(p => !inList.has(playerKey(p.name))) : [];
      const props = numerosProposes();
      const nbProp = Object.keys(props).length;
      openSheet(`<h3 id="shTitle">Compositions</h3>
        <div class="seg luteams">${order.map(t => `<button type="button" data-t="${t}" class="${t===cur?'on':''}">${esc(teamName(S,t))} · ${ed[t].length}</button>`).join('')}</div>
        <div class="lubar"><span><b>${plural(c.tit, 'titulaire')}</b> · ${plural(c.rem, 'remplaçant')}</span>
          <span class="lutools"><button type="button" class="photo" id="luPhoto">📷 Photo</button><button type="button" class="photo" id="luPaste">${paste ? 'Fermer' : 'Coller'}</button></span></div>
        <input type="file" accept="image/*" id="luFile" hidden>
        <div class="ocrstat" id="luStat"></div>
        ${cur !== clubSide(S) ? '<p class="note" style="margin:0 0 8px">Noms facultatifs pour l’adversaire : les numéros suffisent.</p>' : ''}
        ${nbProp ? `<div class="luprop"><span>💡 ${nbProp} numéro${nbProp > 1 ? 's' : ''} proposé${nbProp > 1 ? 's' : ''} d’après les matchs précédents (en gris).</span><button type="button" class="photo" id="luProp">Utiliser</button></div>` : ''}
        ${paste ? `<textarea id="luText" placeholder="10 DUPONT Lucas&#10;7 MARTIN Hugo&#10;14 BERNARD Léo R"></textarea>
          <button type="button" class="fbtn" id="luParse" style="width:100%;margin:6px 0 10px">Ajouter ces joueurs</button>` : ''}
        <div class="lurows">${ed[cur].map((p, i) => `<div class="lrow${p.sub ? ' sub' : ''}${errs.has(cur + i) ? ' err' : ''}${p.absent ? ' absent' : ''}" data-i="${i}"${p.absent ? ' title="Pas trouvé sur la photo"' : ''}>
            <input class="ln" inputmode="numeric" pattern="[0-9]*" maxlength="3" value="${esc(p.n)}" placeholder="${props[i] ? esc(props[i]) : 'n°'}" aria-label="Numéro">
            <input class="lname" value="${esc(p.name)}" placeholder="Nom Prénom" autocomplete="off" enterkeyhint="next" list="luNames" aria-label="Nom du joueur">
            <button type="button" class="ltog" aria-label="Titulaire ou remplaçant">${p.sub ? 'Remp.' : 'Titul.'}</button>
            <button type="button" class="ldel" aria-label="Retirer ce joueur">×</button></div>${(() => {
              const k = cur === clubSide(S) && sosie(p.name, i);
              return k ? `<button type="button" class="lsosie" data-i="${i}">Voulais-tu dire <b>${esc(k.name)}</b>${k.n ? ` (n°${esc(k.n)})` : ''} ?</button>` : '';
            })()}`).join('')
          || '<div class="empty">Aucun joueur. Ajoute-les un par un, ou utilise la photo de la feuille.</div>'}</div>
        <button type="button" class="fbtn" id="luAdd" style="width:100%">+ Ajouter un joueur</button>
        ${sugg.length ? `<div class="lusug-t">Joueurs déjà venus · touche pour ajouter</div>
          <div class="lusug">${sugg.slice(0, 30).map((p, j) => `<button type="button" data-j="${j}"><b>${esc(p.n)}</b> ${esc(p.name)}</button>`).join('')}</div>` : ''}
        <datalist id="luNames">${(cur === clubSide(S) ? pastPlayers || [] : []).map(p => `<option value="${esc(p.name)}">`).join('')}</datalist>
        ${msg ? `<div class="msg err" style="margin-top:10px">${esc(msg)}</div>` : ''}
        <div class="foot" style="margin-top:12px"><button class="fbtn primary" id="luSave">Enregistrer</button><button class="fbtn" id="luCancel">Annuler</button></div>`);
      const body = $('shBody');
      if ($('luProp')) $('luProp').onclick = () => { Object.entries(props).forEach(([i, n]) => { if (!ed[cur][i].n){ ed[cur][i].n = n; autoRemp(ed[cur][i]); } }); draw(); toast('Numéros ajoutés : vérifie-les avant d’enregistrer'); };
      body.querySelectorAll('.luteams button').forEach(b => b.onclick = () => { cur = b.dataset.t; paste = false; draw(); });
      body.querySelectorAll('.lrow').forEach(row => {
        const i = +row.dataset.i, p = ed[cur][i];
        const num = row.querySelector('.ln'), nm = row.querySelector('.lname');
        // titulaire / remplaçant mis à jour sur place, sans tout redessiner (la saisie garde le curseur)
        const majLigne = () => {
          autoRemp(p);
          row.classList.toggle('sub', !!p.sub);
          row.querySelector('.ltog').textContent = p.sub ? 'Remp.' : 'Titul.';
          const c = counts(cur);
          body.querySelector('.lubar > span').innerHTML = `<b>${plural(c.tit, 'titulaire')}</b> · ${plural(c.rem, 'remplaçant')}`;
        };
        num.oninput = () => { num.value = num.value.replace(/\D/g, ''); p.n = num.value ? String(+num.value) : ''; majLigne(); };
        nm.oninput = () => {
          p.name = nm.value;
          // nom choisi dans la liste : reprend son numéro habituel si la case est vide ou libre
          const known = (pastPlayers || []).find(x => x.name === nm.value);
          if (known && !ed[cur].some((x, k) => k !== i && x.n === known.n)) { p.n = known.n; num.value = known.n; majLigne(); }
        };
        nm.onchange = () => { if (cur === clubSide(S) && sosie(p.name, i)) draw(); }; // nom proche d'un joueur connu : propose-le
        nm.onkeydown = e => { if (e.key === 'Enter'){ e.preventDefault(); addPlayer(cur, {}); draw(true); } };
        row.querySelector('.ltog').onclick = () => { p.sub = !p.sub; p.subAuto = false; draw(); };
        row.querySelector('.ldel').onclick = () => { ed[cur].splice(i, 1); errs.clear(); draw(); };
      });
      body.querySelectorAll('.lsosie').forEach(b => b.onclick = () => {
        const i = +b.dataset.i, p = ed[cur][i], k = sosie(p.name, i);
        if (!k) return;
        p.name = k.name;
        if (k.n && !ed[cur].some((x, j) => j !== i && x.n === String(k.n))) p.n = String(k.n);
        draw();
      });
      $('luAdd').onclick = () => { addPlayer(cur, {}); draw(true); };
      body.querySelectorAll('.lusug button').forEach(b => b.onclick = () => { addPlayer(cur, sugg[+b.dataset.j]); draw(); });
      $('luPaste').onclick = () => { paste = !paste; draw(); if (paste) $('luText').focus(); };
      if (paste) $('luParse').onclick = () => { viaColle = true; parse($('luText').value).forEach(p => addPlayer(cur, p)); paste = false; draw(); };
      $('luPhoto').onclick = () => $('luFile').click();
      $('luFile').onchange = async ev => {
        const file = ev.target.files[0]; ev.target.value = '';
        if (file) viaPhoto = true;
        if (file) await readSheetPhoto(file, $('luStat'), teams => {
          // compo déjà préparée : fusion (numéros complétés) ; sinon on remplit avec ce qui est lu
          const remplir = (t, lus) => {
            // notre équipe : un nom lu qui ressemble à un joueur déjà venu prend son orthographe habituelle
            let rec = 0;
            if (t === clubSide(S)) lus = lus.map(p => { const k = connu(p.name); if (k && k.name !== p.name){ rec++; return { ...p, name: k.name }; } return p; });
            const recTxt = rec ? ` (${plural(rec, 'nom')} rattaché${rec > 1 ? 's' : ''} aux joueurs déjà venus)` : '';
            if (!ed[t].length){ lus.forEach(p => addPlayer(t, p)); return `${plural(lus.length, 'joueur')} lu${lus.length > 1 ? 's' : ''} pour ${teamName(S,t)}${recTxt}`; }
            const r = mergePhoto(t, lus);
            return `${teamName(S,t)} : ${plural(r.num, 'numéro')} complété${r.num > 1 ? 's' : ''}${recTxt}`
              + (r.ajout ? `, ${plural(r.ajout, 'joueur')} ajouté${r.ajout > 1 ? 's' : ''}` : '')
              + (r.absents.length ? `, ${plural(r.absents.length, 'joueur')} pas trouvé${r.absents.length > 1 ? 's' : ''} sur la photo (${r.absents.join(', ')})` : '');
          };
          // tablette FFF : équipe recevante à gauche, visiteuse à droite
          const txt = teams.length === 2 ? remplir('H', teams[0]) + ' · ' + remplir('A', teams[1]) : remplir(cur, teams[0]);
          draw(); $('luStat').textContent = txt + '. Vérifie les noms et les remplaçants.';
        });
      };
      $('luSave').onclick = save;
      $('luCancel').onclick = closeSheet;
      if (focusLast){ const l = body.querySelectorAll('.lname'); if (l.length) l[l.length - 1].focus(); }
    }

    function save(){
      errs = new Set(); msg = '';
      const out = {};
      for (const t of order){
        ed[t] = ed[t].filter(p => (p.name || '').trim() || p.n);
        const seen = {};
        ed[t].forEach((p, i) => {
          p.name = (p.name || '').trim();
          // le numéro peut rester vide (compo préparée avant le match), pas le nom ; chez l'adversaire le numéro seul suffit
          // (numéros 1 à 14 mis au coup d'envoi : on peut corriger notre compo pendant le match sans remplir la sienne)
          if (!p.name && (t === clubSide(S) || !p.n)){ errs.add(t + i); msg = msg || `${teamName(S,t)} : il manque un nom.`; }
          else if (!p.n) return;
          else if (seen[p.n] !== undefined){ errs.add(t + i); errs.add(t + seen[p.n]); msg = msg || `${teamName(S,t)} : le n°${p.n} est utilisé deux fois.`; }
          else seen[p.n] = i;
        });
        out[t] = [...ed[t].filter(p=>!p.sub), ...ed[t].filter(p=>p.sub)].map(p => ({n:p.n, name:p.name, sub:!!p.sub}));
      }
      if (errs.size){ cur = [...errs][0][0]; draw(); return; }
      const sansNum = order.reduce((s, t) => s + out[t].filter(p => !p.n).length, 0);
      const bancs = [];
      for (const t of order){ const r = onzeTitulaires(out[t]); out[t] = r.list; if (r.moved.length) bancs.push(...r.moved.map(n => 'n°' + n)); }
      patch({rosters: out, compo_source: [viaPhoto && 'photo de la feuille', viaColle && 'liste collée', 'saisie à la main'].filter(Boolean).join(' + ')}); closeSheet(); render();
      toast(bancs.length ? `Plus de 11 titulaires : ${bancs.join(', ')} mis remplaçant${bancs.length > 1 ? 's' : ''}`
        : sansNum ? `Compositions enregistrées · ${plural(sansNum, 'joueur')} sans numéro` : 'Compositions enregistrées');
    }

    draw();
    if (!pastPlayers) loadPastPlayers().then(() => { if (document.body.classList.contains('open') && $('luAdd')) draw(); });
  }
  $('btnLineup').onclick = openLineupEditor;

  // Récapitulatif (WhatsApp, feuille officielle)
  function recapText(){
    const ev = [...S.events].sort((a,b)=>a.sort-b.sort);
    const ICON = {goal:'⚽', sub:'🔄', yellow:'🟨', white:'⬜', red:'🟥'};
    const TITLE = {goal:'Buts', sub:'Remplacements', yellow:'Cartons jaunes', white:'Cartons blancs', red:'Cartons rouges'};
    const num = e => who(S, e.t, e.n, 'joueur non précisé');
    const sec = (k, fmt) => {
      const l = ev.filter(e=>e.k===k); if(!l.length) return '';
      return `\n*${ICON[k]} ${TITLE[k]}*\n` + l.map(e=>`${e.min} ${teamName(S,e.t)} – ${fmt(e)}`).join('\n') + '\n';
    };
    const d = new Date(S.kickoff).toLocaleDateString('fr-FR', {weekday:'long', day:'numeric', month:'long'});
    return `🐦 *AS Mésanger – Feuille de match*\n${d}${S.competition ? ' · ' + S.competition : ''}\n\n*${teamName(S,'H')} ${goals(S.events,'H')} – ${goals(S.events,'A')} ${teamName(S,'A')}*\n`
      + sec('goal', num)
      + sec('sub', e=>`sort ${who(S,e.t,e.out_n,'?')}, entre ${who(S,e.t,e.in_n,'?')}`)
      + sec('yellow', num)
      + sec('white', num)
      + sec('red', num)
      + `\nEn direct : ${location.origin + location.pathname}#/match/${id}`;
  }
  $('btnRecap').onclick = () => {
    openSheet(`<h3 id="shTitle">Récapitulatif</h3><p>Envoie-le dans le groupe WhatsApp du club, ou copie-le pour la feuille officielle.</p>
      <textarea id="recap" readonly>${esc(recapText())}</textarea>
      <div class="foot" style="margin-top:10px"><button class="fbtn primary" id="share">Envoyer</button><button class="fbtn" id="copy">Copier</button><button class="fbtn" id="close">Fermer</button></div>`);
    $('share').onclick = async () => {
      const text = $('recap').value;
      if (navigator.share) { try { await navigator.share({text}); return; } catch(e){ if (e && e.name==='AbortError') return; } }
      $('copy').click();
    };
    $('close').onclick = closeSheet;
    $('copy').onclick = async () => {
      const ta = $('recap');
      try { await navigator.clipboard.writeText(ta.value); toast('Copié'); }
      catch(e){ ta.focus(); ta.select(); try{ document.execCommand('copy'); toast('Copié'); }catch(_){ toast('Sélectionne le texte pour le copier'); } }
    };
  };
  $('btnShareLive').onclick = () => shareLink(S);

  // Infos du match (la durée de mi-temps n'est volontairement pas modifiable)
  $('btnInfo').onclick = () => {
    const c = clubSide(S), opp = teamName(S, oppSide(S));
    const k = new Date(S.kickoff); const local = new Date(k.getTime() - k.getTimezoneOffset()*60000).toISOString().slice(0,16);
    openSheet(`<h3 id="shTitle">Infos du match</h3><p>Adversaire, date et compétition.</p>
      <label class="field"><span>Adversaire</span><input id="inOpp" value="${esc(opp)}"></label>
      <label class="field"><span>Date et heure</span><input id="inDate" type="datetime-local" value="${local}"></label>
      ${S.status === 'prevu' ? `<label class="cgucase"><input type="checkbox" id="inRep"${S.reporte ? ' checked' : ''}><span>Match reporté : nouvelle date pas encore connue</span></label>` : ''}
      <label class="field"><span>Compétition</span><input id="inComp" value="${esc(S.competition||'')}"></label>
      <div class="foot" style="margin-top:4px"><button class="fbtn primary" id="inOk">Enregistrer</button><button class="fbtn" id="inNo">Annuler</button></div>`);
    // nouvelle date saisie : le match n'est plus reporté (la base fait pareil)
    if ($('inRep')) $('inDate').oninput = () => { $('inRep').checked = false; };
    $('inOk').onclick = () => {
      const o = $('inOpp').value.trim() || opp;
      const f = {competition: $('inComp').value.trim()};
      if ($('inDate').value) f.kickoff = new Date($('inDate').value).toISOString();
      const rep = !!($('inRep') && $('inRep').checked); if (rep !== !!S.reporte) f.reporte = rep;
      if (c==='H') f.away_name = o; else f.home_name = o;
      patch(f); closeSheet(); route(); toast(f.reporte === true ? 'Match noté reporté' : f.reporte === false ? 'Match remis dans « À venir »' : 'Infos enregistrées');
    };
    $('inNo').onclick = closeSheet;
  };
  if ($('btnDelete')) $('btnDelete').onclick = () => askConfirm('Supprimer ce match ?', 'Le match, sa chronologie et ses compositions seront effacés pour tout le monde, et retirés des stats.', 'Supprimer définitivement', async () => {
    const { error } = await sb.from('matches').delete().eq('id', id);
    if (error){ toast(isNetErr(error) ? 'Pas de réseau : réessaie plus tard' : error.message); return; }
    outbox = outbox.filter(o => o.match !== id); saveOutbox();
    try{ localStorage.removeItem(CK); }catch(e){}
    toast('Match supprimé'); location.hash = '#/';
  });

  render(); renderSync();
  if (openCompo) $('btnLineup').click();

  // Synchro en direct : on voit ce que les autres saisissent sur ce match (autre téléphone, responsable d'équipe…).
  // Ce qui est encore dans la file d'envoi de ce téléphone garde la main jusqu'à son envoi.
  const etat = () => JSON.stringify([S.events.map(e => [e.id, e.min, e.n, e.out_n, e.in_n, e.p, e.t, e.k]).sort(), S.status, S.period, S.running, S.acc, S.started_at, S.rosters, S.delegue_id]);
  const syncRemote = debounce(async () => {
    if (!location.hash.startsWith('#/gerer/' + id)) return;
    const t0 = Date.now();
    let r; try{ r = await fetchMatch(id); }catch(e){ return; }
    if (!r.m || !location.hash.startsWith('#/gerer/' + id)) return;
    // réponse partie avant notre dernier envoi (réseau lent) : elle ne connaît pas encore le but qu'on vient
    // d'envoyer, et l'afficher le ferait disparaître un instant. On relit plutôt tout de suite.
    if (t0 <= (matchEcritAt[id] || 0)){ syncRemote(); return; }
    const ops = outbox.filter(o => o.match === id);
    const enAttente = new Set(ops.filter(o => o.kind === 'ev').map(o => o.row.id));
    const supprimes = new Set(ops.filter(o => o.kind === 'evdel').map(o => o.id));
    const serveur = new Set(r.evs.map(e => e.id));
    const avant = etat();
    if (!ops.some(o => o.kind === 'match') && t0 > (matchEcritAt[id] || 0)) Object.assign(S, r.m);
    S.events = [...r.evs.filter(e => !supprimes.has(e.id)), ...S.events.filter(e => enAttente.has(e.id) && !serveur.has(e.id))];
    S.rosters = S.rosters || {H:[],A:[]};
    if (etat() !== avant){ saveLocal(); render(); }
  }, 400);
  const offRt = liveChannel('gerer', syncRemote, [
    {event:'*', table:'matches', filter:`id=eq.${id}`},
    {event:'*', table:'events', filter:`match_id=eq.${id}`},
    {event:'DELETE', table:'events'}
  ]);
  const pollRt = fallbackPoll(offRt, syncRemote);
  // ouverte avec la copie du téléphone : on relit la base dès que possible
  if (depuisCopie){ syncRemote(); toast('Réseau lent : dernière copie affichée, mise à jour dès que possible'); }
  const visRt = () => { if (document.visibilityState === 'visible') syncRemote(); };
  document.addEventListener('visibilitychange', visRt);
  // bandeau : quelqu'un d'autre a aussi la page « Gérer » de ce match ouverte
  const renderCo = () => {
    const bar = $('coBar'); if (!bar) return;
    const autres = Object.entries(presState).filter(([k]) => k !== presKey).map(([, a]) => a && a[0]).filter(p => p && p.gerer === id);
    const moi = autres.some(p => p.uid && p.uid === myId());
    const noms = [...new Set(autres.filter(p => !(p.uid && p.uid === myId())).map(p => p.nom || 'Quelqu’un'))];
    bar.hidden = !noms.length && !moi;
    const titre = noms.length ? `${noms.join(', ')} saisi${noms.length > 1 ? 'ssent' : 't'} aussi ce match` : 'Ce match est aussi ouvert sur ton autre appareil';
    if (!bar.hidden) bar.innerHTML = `<b>⚠️ ${esc(titre)}</b><small>Tout s’affiche ici en direct. Une seule personne doit noter les actions, sinon elles seront en double.</small>`;
  };
  presHooks.add(renderCo); renderCo();
  const prevCleanup = cleanup;
  cleanup = () => { [...notifsEnAttente.keys()].forEach(envoyerNotif); if (fermerAnnulation) fermerAnnulation(); offRt(); clearInterval(pollRt); document.removeEventListener('visibilitychange', visRt); presHooks.delete(renderCo); if (prevCleanup) prevCleanup(); };
}

// ---------- Lecture de la photo de la feuille de match (dans le téléphone, gratuit) ----------
function loadScript(src){
  return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('script')); document.head.appendChild(s); });
}
// Photo → image noir et blanc prête pour la lecture : tournée de rot degrés, mise à ~3000 px,
// seuil local (reflets, écran gris) puis effacement des traits du tableau qui gênent la lecture.
function prepImage(bmp, rot, size = 2400){
  const turn = rot === 90 || rot === 270;
  const scale = Math.min(2.5, size / Math.max(bmp.width, bmp.height));
  const w0 = Math.round(bmp.width * scale), h0 = Math.round(bmp.height * scale);
  const w = turn ? h0 : w0, h = turn ? w0 : h0;
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high'; ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
  ctx.translate(w / 2, h / 2); ctx.rotate(rot * Math.PI / 180); ctx.drawImage(bmp, -w0 / 2, -h0 / 2, w0, h0);
  const img = ctx.getImageData(0, 0, w, h), d = img.data, g = new Uint8Array(w * h);
  for (let k = 0, p = 0; k < g.length; k++, p += 4) g[k] = d[p] * .299 + d[p + 1] * .587 + d[p + 2] * .114;
  let lo = 255, hi = 0; for (let k = 0; k < g.length; k++){ if (g[k] < lo) lo = g[k]; if (g[k] > hi) hi = g[k]; }
  const sp = Math.max(1, hi - lo); for (let k = 0; k < g.length; k++) g[k] = (g[k] - lo) * 255 / sp;
  const out = cleanGrid(g, w, h);
  for (let k = 0, p = 0; k < out.length; k++, p += 4){ d[p] = d[p + 1] = d[p + 2] = out[k]; d[p + 3] = 255; }
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.putImageData(img, 0, 0);
  return cv;
}
function cleanGrid(d, w, h){
  const W = w + 1, I = new Float64Array(W * (h + 1));
  for (let y = 0; y < h; y++){ let s = 0; for (let x = 0; x < w; x++){ s += d[y * w + x]; I[(y + 1) * W + x + 1] = I[y * W + x + 1] + s; } }
  const r = Math.max(8, Math.round(Math.min(w, h) / 40)), out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++){
    const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++){
      const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
      const m = (I[y1 * W + x1] - I[y0 * W + x1] - I[y1 * W + x0] + I[y0 * W + x0]) / ((x1 - x0) * (y1 - y0));
      out[y * w + x] = d[y * w + x] < m * .85 ? 0 : 255;
    }
  }
  const L = Math.round(Math.max(w, h) * .06), kill = new Uint8Array(w * h);
  for (let y = 0; y < h; y++){ let a = -1; for (let x = 0; x <= w; x++){ const k = x < w && out[y * w + x] === 0; if (k && a < 0) a = x; if (!k && a >= 0){ if (x - a >= L) for (let q = a; q < x; q++) kill[y * w + q] = 1; a = -1; } } }
  for (let x = 0; x < w; x++){ let a = -1; for (let y = 0; y <= h; y++){ const k = y < h && out[y * w + x] === 0; if (k && a < 0) a = y; if (!k && a >= 0){ if (y - a >= L * .6) for (let q = a; q < y; q++) kill[q * w + x] = 1; a = -1; } } }
  for (let k = 0; k < w * h; k++) if (kill[k]){ out[k] = 255; if (k % w) out[k - 1] = 255; if ((k + 1) % w) out[k + 1] = 255; if (k >= w) out[k - w] = 255; if (k + w < w * h) out[k + w] = 255; }
  return out;
}
function parseSheet(text){
  const out = [], seen = new Set();
  const re = /(?:^|[\s|[(])(\d{1,2})(?!\d)[\s.)\-–:|]+([A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ'’\- ]{1,40}[A-Za-zÀ-ÖØ-öø-ÿ])/g;
  for (const line of text.split('\n')){
    re.lastIndex = 0; let m;
    while ((m = re.exec(line))){
      const n = String(+m[1]);
      const name = m[2].replace(/\b(licen[cs]e|n°|date|capitaine|cap)\b.*$/i, '').replace(/\s+/g, ' ').trim();
      if (n==='0' || name.length < 3 || seen.has(n)) continue;
      seen.add(n); out.push({n, name});
    }
  }
  return out;
}
// Mots lus (avec leur position) → joueurs. Reconnaît la tablette FFF « Compositions » :
// équipe recevante à gauche, visiteuse à droite, « R » = remplaçant, « C » = capitaine.
function parseWords(words, width){
  words = (words || []).map(w => ({ t: w.text.trim(), x: w.bbox.x0, x1: w.bbox.x1, y: (w.bbox.y0 + w.bbox.y1) / 2, h: w.bbox.y1 - w.bbox.y0 })).filter(w => w.t);
  if (!words.length) return [];
  const hMed = words.map(w => w.h).sort((a, b) => a - b)[words.length >> 1] || 10;
  words.sort((a, b) => a.y - b.y);
  const rows = [];
  for (const w of words){
    const r = rows.find(r => Math.abs(r.y - w.y) < hMed * .6);
    if (r){ r.w.push(w); r.y = (r.y * (r.w.length - 1) + w.y) / r.w.length; } else rows.push({ y: w.y, w: [w] });
  }
  const isNum = t => /^\d{1,2}$/.test(t.replace(/[.)\]|:]/g, ''));
  const isName = t => /^[A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ'’\-]+$/.test(t);
  const HEAD = /^(maillot|nom|prénom|prenom|nom\/prénom|equipe|équipe|recevante|visiteuse|arbitre|central|compositions?|feuille|presse|licence|n°)$/i;
  const players = [];
  for (const r of rows.sort((a, b) => a.y - b.y)){
    r.w.sort((a, b) => a.x - b.x);
    let p = null, lastX = 0;
    for (const w of r.w){
      if (isNum(w.t)){ if (p) players.push(p); p = { n: String(+w.t.replace(/\D/g, '')), x: w.x, y: r.y, name: [], flags: '' }; lastX = w.x1; continue; }
      if (!p) continue;
      if (w.x - lastX > hMed * 6 && p.name.length) p.done = true; // grand blanc : fin du nom (le R / C peut suivre)
      lastX = w.x1;
      if (/^(R|C|CR|RC|E\/?DR|M)$/.test(w.t)){ p.flags += w.t; continue; }
      if (isName(w.t) && !HEAD.test(w.t) && !p.done) p.name.push(w.t);
    }
    if (p) players.push(p);
  }
  const ok = players.filter(p => p.n !== '0' && p.name.join(' ').length >= 3 && p.name.length <= 5);
  if (!ok.length) return [];
  // deux équipes côte à côte : deux groupes de numéros nettement séparés (gauche = recevante)
  const xs = ok.map(p => p.x).sort((a, b) => a - b);
  let best = null;
  for (let k = 3; k <= xs.length - 3; k++){
    const L = xs.slice(0, k), R = xs.slice(k), mL = L.reduce((a, b) => a + b) / L.length, mR = R.reduce((a, b) => a + b) / R.length;
    const v = L.reduce((a, x) => a + (x - mL) ** 2, 0) + R.reduce((a, x) => a + (x - mR) ** 2, 0);
    if (!best || v < best.v) best = { v, cut: (xs[k - 1] + xs[k]) / 2, d: mR - mL };
  }
  const two = best && best.d > width * .25;
  const teams = two ? [ok.filter(p => p.x < best.cut), ok.filter(p => p.x > best.cut)] : [ok];
  return teams.map(list => {
    const seen = new Set(), out = [];
    list.sort((a, b) => a.y - b.y).forEach(p => { if (!seen.has(p.n)){ seen.add(p.n); out.push(p); } });
    return out.map(p => ({ n: p.n, name: fmtNom(p.name.join(' ')), r: /R/.test(p.flags.replace(/DR/g, '')) }));
  });
}
// Fusionne plusieurs lectures de la même photo : pour chaque numéro, le nom lu le plus souvent / le plus propre
function mergeReads(reads){
  const nT = Math.max(...reads.map(r => r.length));
  reads = reads.filter(r => r.length === nT);
  return Array.from({ length: nT }, (_, t) => {
    const by = new Map();
    reads.forEach(r => r[t].forEach(p => { if (!by.has(p.n)) by.set(p.n, []); by.get(p.n).push(p); }));
    const out = [...by.entries()].sort((a, b) => +a[0] - +b[0]).map(([n, c]) => {
      const score = name => c.filter(p => p.name === name).length * 2 + (name.split(' ').length >= 2 ? 3 : 0) - (name.split(' ').some(w => w.length > 12) ? 2 : 0);
      const name = c.map(p => p.name).sort((a, b) => score(b) - score(a))[0];
      return { n, name, r: c.some(p => p.r), seen: c.length };
    }).filter(p => p.seen > 1 || reads.length === 1 || p.name.split(' ').length >= 2);
    const hasR = out.some(p => p.r);
    return out.map((p, k) => ({ n: p.n, name: p.name, sub: hasR ? p.r : k >= 11 }));
  });
}
let ocrWorker = null;
// Lit la photo ; onFound reçoit une liste par équipe : [recevante, visiteuse] ou [une seule équipe]
async function readSheetPhoto(file, stat, onFound){
  if (!navigator.onLine && !window.Tesseract){ stat.textContent = 'La lecture de photo a besoin du réseau la première fois.'; return; }
  try{
    stat.textContent = 'Préparation de la photo…';
    const [bmp] = await Promise.all([createImageBitmap(file), window.Tesseract ? null : loadScript('https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js')]);
    if (!ocrWorker) ocrWorker = await window.Tesseract.createWorker('fra', 1, {
      logger: m => { if (m.status === 'recognizing text' && ocrWorker && ocrWorker.stat) ocrWorker.stat(m.progress); }
    });
    // photo prise de travers (tablette en paysage, téléphone en portrait) : on essaie les autres sens
    const read = async (rot, size, psm, label) => {
      ocrWorker.stat = p => { stat.textContent = label + Math.round(p * 100) + ' %'; };
      stat.textContent = label;
      await ocrWorker.setParameters({ tessedit_pageseg_mode: psm });
      const cv = prepImage(bmp, rot, size);
      const { data } = await ocrWorker.recognize(cv);
      let teams = parseWords(data.words, cv.width);
      const flat = parseSheet(data.text || '');
      if (flat.length > teams.reduce((x, t) => x + t.length, 0)) teams = [flat.map(p => ({ n: p.n, name: fmtNom(p.name), r: false }))];
      return teams;
    };
    const count = t => t.reduce((x, l) => x + l.length, 0);
    const good = t => t.flat().filter(p => p.name.split(' ').length >= 2).length; // noms en 2 mots = lecture dans le bon sens
    let rot = null, first = [];
    for (const r of [0, 90, 270]){
      const t = await read(r, 2400, '6', r ? 'Photo de travers, nouvel essai… ' : 'Lecture en cours… ');
      if (good(t) > good(first)){ first = t; rot = r; }
      if (good(first) >= 6) break;
    }
    let best = first.length ? mergeReads([first]) : [];
    if (good(first) >= 6){
      const second = await read(rot, 2400, '3', 'Vérification… ');
      best = mergeReads([first, second]);
    }
    const bestN = count(best);
    ocrWorker.stat = null;
    if (!bestN){ stat.textContent = 'Aucun joueur reconnu. Reprends la photo bien en face, en cadrant le tableau des compositions.'; return; }
    onFound(best);
  }catch(e){
    console.error(e);
    stat.textContent = 'La lecture a échoué. Tu peux taper les joueurs à la main.';
  }
}

// ---------- Classements (recopiés depuis la FFF) ----------
// Ligne : [rang, équipe, pts, joués, gagnés, nuls, perdus, buts pour, buts contre, diff, code club FFF]
// codes club FFF : le club (seniors, féminines) et le groupement jeunes GJ Mésanger St Géréon
const CLUBS_FFF = ['516995', '560414'];
const estNous = c => CLUBS_FFF.includes(c);
const clsF = { cat: '', team: 0 };
async function classementsView(){
  let rows = lsGet('asm-cls', null), maj = null, nous = lsGet('asm-cls-nous', []);
  const tok = route.cur, cachedFirst = !!rows;
  const fetchCls = async () => {
    const { data, error } = await sb.from('classements').select('*').order('equipe');
    if (error) throw error;
    rows = data; lsSet('asm-cls', data);
    // nos matchs de championnat terminés dans l'appli (15 derniers jours), pour les compter avant la FFF
    try{
      const depuis = new Date(Date.now() - 15 * 864e5).toISOString();
      const { data: ms } = await sb.from('matches').select('id,kickoff,competition,equipe,club_side,home_name,away_name,opp_logo')
        .eq('status', 'termine').gte('kickoff', depuis).like('competition', '% · J%');
      const ids = (ms || []).map(m => m.id);
      const { data: g } = ids.length ? await sb.from('events').select('match_id,t').eq('k', 'goal').in('match_id', ids) : { data: [] };
      nous = (ms || []).map(m => ({ ...m, bH: (g || []).filter(x => x.match_id === m.id && x.t === 'H').length, bA: (g || []).filter(x => x.match_id === m.id && x.t === 'A').length }));
      lsSet('asm-cls-nous', nous);
    }catch(e){}
    if (isAdmin()){ const r2 = await sb.from('classements_maj').select('*').maybeSingle(); maj = r2.data; }
  };
  // Classement provisoire : nos matchs terminés dans l'appli mais pas encore saisis sur la FFF sont ajoutés
  // (pour nous et pour l'adversaire), puis le classement est retrié.
  const jourISO = d => new Date(d).toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' });
  const numEq = s => (String(s || '').trim().match(/\s(\d+)$/) || [])[1] || null;
  const provisoire = r => {
    const ajouts = [];
    const lignes = r.lignes.map(l => [...l]);
    const resultats = Array.isArray(r.resultats) ? [...r.resultats] : [];
    nous.filter(m => m.equipe === r.equipe).forEach(m => {
      const j = jourISO(m.kickoff);
      if (resultats.some(x => (estNous(x[2]) || estNous(x[6])) && String(x[1]).slice(0, 10) === j)) return;   // déjà sur la FFF
      const code = ((m.opp_logo || '').match(/BC(\d+)\./) || [])[1];
      const advNom = m.club_side === 'H' ? m.away_name : m.home_name;
      const memeClub = lignes.filter(l => l[10] === code);
      const adv = memeClub.find(l => numEq(l[1]) === numEq(advNom)) || (memeClub.length === 1 ? memeClub[0] : null);
      const moi = lignes.find(l => estNous(l[10]));
      if (!adv || !moi) return;
      const pour = m.club_side === 'H' ? m.bH : m.bA, contre = m.club_side === 'H' ? m.bA : m.bH;
      [[moi, pour, contre], [adv, contre, pour]].forEach(([l, p, c]) => {
        l[3]++; l[7] += p; l[8] += c; l[9] = l[7] - l[8];
        if (p > c){ l[2] += 3; l[4]++; } else if (p === c){ l[2] += 1; l[5]++; } else l[6]++;
      });
      const domMoi = m.club_side === 'H';
      const heure = new Date(m.kickoff).toLocaleTimeString('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' });
      resultats.push(['app-' + m.id, j + 'T' + heure, domMoi ? moi[10] : adv[10], domMoi ? moi[1] : adv[1], m.bH, m.bA, domMoi ? adv[10] : moi[10], domMoi ? adv[1] : moi[1]]);
      ajouts.push(m);
    });
    if (!ajouts.length) return r;
    lignes.sort((a, b) => b[2] - a[2] || b[9] - a[9] || b[7] - a[7] || String(a[1]).localeCompare(String(b[1])));
    lignes.forEach((l, i) => { l[0] = i + 1; });
    return { ...r, lignes, resultats, provisoire: ajouts };
  };
  // avec une copie sur le téléphone : affichage immédiat, mise à jour quand le réseau répond
  if (!rows){ view.innerHTML = '<div class="loading">Chargement…</div>'; await fetchCls(); }
  const byTeam = {};
  const index = () => { Object.keys(byTeam).forEach(k => delete byTeam[k]); (rows || []).forEach(r => { byTeam[r.equipe] = provisoire(r); }); };
  index();
  let openClub = null;
  // une ligne = code club + nom (Loisirs : deux équipes du même club, une sans code)
  const cleL = l => l[10] + '|' + l[1];
  const rankOf = n => { const r = byTeam[n]; const l = r && r.lignes.find(x => estNous(x[10])); return l ? l[0] : null; };
  const draw = () => {
    if (!clsF.team || !avecClassement(clsF.team)){ clsF.team = (homeF.team && avecClassement(homeF.team) ? homeF.team : 0) || catTeamsC(homeF.cat && catsC().includes(homeF.cat) ? homeF.cat : catsC()[0])[0] || TEAMS[0]; clsF.cat = catOf(clsF.team); }
    const cur = clsF.team, r = byTeam[cur];
    const chips = teamFilterHTML(clsF, false, n => { const k = rankOf(n); return k ? ` · ${k}${k===1?'er':'e'}` : ''; }, 'classement');
    if (!r){ view.innerHTML = chips + `<div class="empty">${teamOf(cur).fff_classement === null ? 'Pas de championnat suivi pour les ' + esc(teamLabel(cur)) + '.' : 'Classement pas encore disponible pour les ' + esc(teamLabel(cur)) + '.'}</div>` + majHTML(); bind(); return; }
    const d = new Date(r.updated_at).toLocaleDateString('fr-FR', {weekday:'long', day:'numeric', month:'long'});
    const hasRes = Array.isArray(r.resultats) && r.resultats.length > 0;
    view.innerHTML = chips + `
      <div class="clshead"><h2>${esc(teamLabel(cur))}</h2><span>${esc(r.competition)}</span></div>
      <div class="tblwrap"><table class="cls">
        <thead><tr><th>#</th><th>Équipe</th><th>Pts</th><th>J</th><th>G</th><th>N</th><th>P</th><th>Diff</th></tr></thead>
        <tbody>${r.lignes.map(l => `<tr class="${estNous(l[10]) ? 'me' : ''}${hasRes ? ' tap' : ''}${hasRes && cleL(l)===openClub ? ' open' : ''}"${hasRes ? ` data-club="${esc(cleL(l))}" tabindex="0" aria-expanded="${cleL(l)===openClub}"` : ''}>
          <td class="rk">${l[0]}</td>
          <td class="tm"><div class="tmi">${l[10] ? `<img src="https://cdn-transverse.azureedge.net/phlogos/BC${esc(l[10])}.jpg" alt="" loading="lazy" onerror="this.remove()">` : ''}<span>${esc(l[1])}</span></div></td>
          <td class="pts">${l[2]}</td><td>${l[3]}</td><td>${l[4]}</td><td>${l[5]}</td><td>${l[6]}</td><td>${l[9] > 0 ? '+' + l[9] : l[9]}</td></tr>${hasRes && cleL(l)===openClub ? `<tr class="clsdet"><td colspan="8">${histHTML(r, l)}</td></tr>` : ''}`).join('')}</tbody>
      </table></div>
      ${hasRes ? '<p class="note">Touche une équipe pour voir ses résultats.</p>' : ''}
      ${r.provisoire ? `<p class="note provis">Provisoire : comprend ${r.provisoire.length > 1 ? 'nos matchs' : 'notre match'} du ${esc(r.provisoire.map(m => new Date(m.kickoff).toLocaleDateString('fr-FR', {weekday:'short', day:'numeric', month:'short'}) + ' (' + m.bH + '–' + m.bA + ')').join(', '))}, pas encore saisi${r.provisoire.length > 1 ? 's' : ''} sur le site de la FFF.</p>` : ''}
      ${saisonHTML(r)}
      ${r.source === 'SportEasy' ? `<p class="note">Mis à jour le ${esc(d)}, d’après SportEasy (championnat loisirs).</p>` : `<p class="note">Mis à jour le ${esc(d)}, d’après le site de la FFF (classement sous réserve de procédures en cours). ${r.source ? `<a href="${esc(String(r.source).startsWith('https://') ? r.source : '#')}" target="_blank" rel="noopener">Voir le classement officiel ↗</a>` : ''}</p>` + majHTML()}`;
    bind();
  };
  // Résultats d'une équipe de la poule : r.resultats = [[idFFF, 'AAAA-MM-JJTHH:MM', codeDom, nomDom, butsDom, butsExt, codeExt, nomExt], ...]
  const histHTML = (r, l) => {
    const club = l[10];
    // plusieurs équipes du même club dans la poule (ou sans code) : on regarde aussi le nom
    const nom = r.lignes.filter(y => y[10] === club).length > 1 || !club;
    const list = r.resultats.filter(x => (nom ? (x[2] === club && x[3] === l[1]) || (x[6] === club && x[7] === l[1]) : x[2] === club || x[6] === club) && x[4] != null && x[5] != null)
      .sort((a, b) => b[1].localeCompare(a[1]));
    if (!list.length) return '<div class="hist"><p class="hnone">Pas encore de résultat enregistré.</p></div>';
    const rows = list.map(x => {
      const dom = x[2] === club && (!nom || x[3] === l[1]), pour = dom ? x[4] : x[5], contre = dom ? x[5] : x[4];
      const res = pour > contre ? 'V' : pour < contre ? 'D' : 'N';
      const adv = dom ? x[7] : x[3], advCode = dom ? x[6] : x[2];
      const dt = new Date(x[1]).toLocaleDateString('fr-FR', {day:'numeric', month:'short'});
      // domicile / extérieur : pastille DOM ou EXT (Tristan, 02/11 : « contre » / « à » ne se voyait pas)
      return { res, html: `<li><span class="hres ${res}">${res}</span><span class="hdt">${esc(dt)}</span>
        <span class="hlieu ${dom ? 'dom' : 'ext'}" title="${dom ? 'À domicile' : 'À l’extérieur'}">${dom ? 'DOM' : 'EXT'}</span>
        <span class="hadv">${advCode ? `<img src="https://cdn-transverse.azureedge.net/phlogos/BC${esc(advCode)}.jpg" alt="" loading="lazy" onerror="this.remove()">` : ''}<span>${estNous(advCode) ? `<b>${esc(adv)}</b>` : esc(adv)}</span></span>
        <b class="hsc">${pour}–${contre}</b></li>` };
    });
    const n = k => rows.filter(x => x.res === k).length;
    return `<div class="hist"><div class="hsum"><span>Forme</span>${rows.slice(0, 5).map(x => `<i class="hres ${x.res}">${x.res}</i>`).join('')}
      <small>${n('V')} V · ${n('N')} N · ${n('D')} D</small></div><ul>${rows.map(x => x.html).join('')}</ul></div>`;
  };
  // Bouton admin : la mise à jour est faite par la tâche programmée du PC du club (la FFF bloque les accès automatiques)
  const majHTML = () => {
    if (!isAdmin()) return '';
    const enAttente = maj && maj.demande_at && (!maj.fait_at || new Date(maj.demande_at) > new Date(maj.fait_at));
    return `<div class="majbox">${enAttente
      ? `<b>Mise à jour demandée</b> par ${esc(maj.demande_par || '?')} à ${esc(hhmm(maj.demande_at))}. Elle sera faite dès que le propriétaire du site acceptera la demande.`
      : 'Les classements se mettent à jour automatiquement le dimanche, toutes les heures de 17 h à 22 h.'}
      <button class="fbtn" id="majBtn" style="width:100%;margin-top:10px"${enAttente ? ' disabled' : ''}>${enAttente ? 'Mise à jour en attente…' : '↻ Mettre à jour les classements'}</button></div>`;
  };
  const bind = () => {
    bindTeamFilter(view, clsF, false, draw, 'classement');
    view.querySelectorAll('tr.tap').forEach(tr => {
      const go = () => { openClub = openClub === tr.dataset.club ? null : tr.dataset.club; draw(); };
      tr.onclick = go;
      tr.onkeydown = e => { if (e.key === 'Enter' || e.key === ' '){ e.preventDefault(); go(); } };
    });
    const mb = $('majBtn');
    if (mb) mb.onclick = async () => {
      mb.disabled = true;
      const { error } = await sb.rpc('demander_maj_classements');
      if (error){ mb.disabled = false; toast(isNetErr(error) ? 'Pas de réseau' : 'Demande refusée'); return; }
      // prévient le propriétaire du site par notification
      fetch('api/notify-maj', { method: 'POST', keepalive: true, headers: { Authorization: 'Bearer ' + session.access_token } }).catch(() => {});
      const r2 = await sb.from('classements_maj').select('*').maybeSingle(); maj = r2.data;
      toast('Demande envoyée'); draw();
    };
  };
  draw();
  if (cachedFirst) fetchCls().then(() => { if (route.cur === tok && location.hash.startsWith('#/classements')){ index(); draw(); } }).catch(() => {});
}

// ---------- Stats joueurs ----------
let statSort = {key:'goals', dir:-1}, statSeason = null, statComp = '', statMode = 'joueurs', statQ = '';
const statOuverts = new Set(); // buteurs par équipe : équipes dépliées (« Voir plus »)
const statF = { cat: '', team: 0 };
const isCup = m => /coupe|challenge|troph/i.test(m.competition || '');
function playerKey(name){
  return name.normalize('NFD').replace(/[̀-ͯ]/g,'').toUpperCase().replace(/[^A-Z ]/g,' ').split(/\s+/).filter(Boolean).sort().join(' ');
}
async function statsView(playerArg){
  const load = chargerStats;
  // affichage immédiat avec la dernière copie, puis mise à jour quand le réseau répond
  const cached = lsGet('asm-stats', null);
  if (!cached) view.innerHTML = '<div class="loading">Chargement…</div>';
  const fresh = load();
  // (pas pendant une recherche, pour ne pas fermer le clavier)
  if (cached) fresh.then(() => { if (location.hash.startsWith('#/stats') && route.cur === statsView.tok && document.activeElement?.id !== 'statQ') statsView.redo(); }).catch(() => {});
  const { ms, evs } = cached || await fresh;
  if (!location.hash.startsWith('#/stats')) return;
  statsView.tok = route.cur;
  statsView.redo = () => { statsViewFrom(playerArg, lsGet('asm-stats', null)); };
  return statsViewFrom(playerArg, { ms, evs });
}
async function statsViewFrom(playerArg, { ms, evs }){
  const seasons = [...new Set(ms.map(m=>seasonOf(m.kickoff)))].sort().reverse();
  if (!statSeason || !seasons.includes(statSeason)) statSeason = seasons[0] || null;
  const draw = () => {
    // « Tout le club » : sans les catégories coupées de « Stats du club » (elles restent en choisissant la catégorie)
    const toutClub = !statF.cat && !statF.team;
    const list = ms.filter(m => seasonOf(m.kickoff)===statSeason && inFilter(statF, m.equipe) && (!toutClub || dansStatsClub(m.equipe))
      && (!statComp || (statComp === 'coupe') === isCup(m)));
    const horsClub = toutClub ? catsN().filter(c => catTeamsN(c).every(n => !dansStatsClub(n))) : [];
    const ids = new Set(list.map(m=>m.id));
    // filtre sur une équipe ou une catégorie anonymisée : seulement les chiffres de l'équipe
    const anonSel = statF.team ? anonyme(statF.team) : statF.cat ? catTeams(statF.cat).every(anonyme) : false;
    const byMatch = {}; evs.forEach(e => { if (ids.has(e.match_id)) (byMatch[e.match_id] ||= []).push(e); });
    const P = {}; let unknownGoals = 0, cscGoals = 0;
    const get = name => { const k = playerKey(name); return P[k] ||= {k, name, mj:0, tit:0, goals:0, y:0, w:0, r:0, eqs:{}}; };
    let W=0, D=0, L=0, gf=0, ga=0;
    for (const m of list){
      const c = m.club_side, me = byMatch[m.id] || [];
      const g1 = me.filter(e=>e.k==='goal'&&e.t===c).length, g2 = me.filter(e=>e.k==='goal'&&e.t!==c).length;
      gf += g1; ga += g2; if (g1>g2) W++; else if (g1<g2) L++; else D++;
      const roster = ((m.rosters||{})[c]) || [];
      const nm = n => { const p = roster.find(p=>p.n===String(n)); return p ? p.name : null; };
      const played = new Set();
      roster.filter(p=>!p.sub).forEach(p => { const s = get(p.name); s.tit++; played.add(playerKey(p.name)); });
      me.filter(e=>e.t===c && e.k==='sub' && e.in_n).forEach(e => { const x = nm(e.in_n); if (x){ get(x); played.add(playerKey(x)); } });
      played.forEach(k => { if (P[k]){ P[k].mj++; P[k].eqs[m.equipe || 1] = (P[k].eqs[m.equipe || 1] || 0) + 1; } });
      me.filter(e=>e.t===c && e.k!=='sub').forEach(e => {
        if (e.k==='goal' && e.n==='CSC'){ cscGoals++; return; }
        const x = e.n ? nm(e.n) : null;
        if (!x){ if (e.k==='goal') unknownGoals++; return; }
        const s = get(x); if (e.k==='goal') s.goals++; if (e.k==='yellow') s.y++; if (e.k==='white') s.w++; if (e.k==='red') s.r++;
      });
    }
    // classement (Tristan, 25/10) : buts, puis buts par match, puis matchs, puis titularisations
    Object.values(P).forEach(p => { p.gpm = p.mj ? p.goals / p.mj : 0; });
    const rows = Object.values(P).sort((a,b) => {
      const k = statSort.key;
      if (k==='name') return statSort.dir * a.name.localeCompare(b.name, 'fr');
      return statSort.dir * (a[k]-b[k]) || b.goals-a.goals || b.gpm-a.gpm || b.mj-a.mj || b.tit-a.tit || a.name.localeCompare(b.name,'fr');
    });
    const COLS = [['name', statF.team && estFem(statF.team) || statF.cat && / F$/.test(statF.cat) ? 'Joueuse' : 'Joueur'],['goals','Buts'],['gpm','B/M'],['mj','Matchs'],['tit','Titul.'],['y','🟨'],['w','⬜'],['r','🟥']];
    const cell = (v) => `<td class="${v?'':'zero'}">${v}</td>`;
    const moy = v => `<td class="${v ? '' : 'zero'}">${v ? v.toFixed(2).replace('.', ',') : 0}</td>`;   // buts par match : « 0,86 »
    // classement des buteurs, équipe par équipe (un joueur compte pour chaque équipe où il a marqué)
    const boards = {};
    for (const m of list){
      const c = m.club_side, eq = m.equipe || 1, roster = ((m.rosters||{})[c]) || [], me = byMatch[m.id] || [];
      const B = boards[eq] ||= { players: {}, csc: 0, n: 0 }; B.n++;
      const played = new Set(roster.filter(p => !p.sub).map(p => p.n));
      me.forEach(e => { if (e.t===c && e.k==='sub' && e.in_n) played.add(e.in_n); });
      roster.forEach(p => { if (!played.has(p.n)) return; const k = playerKey(p.name); (B.players[k] ||= { k, name: p.name, goals: 0, mj: 0 }).mj++; });
      me.forEach(e => {
        if (e.t!==c || e.k!=='goal') return;
        if (e.n==='CSC'){ B.csc++; return; }
        const p = roster.find(x => x.n===String(e.n)); if (!p) return;
        const k = playerKey(p.name); (B.players[k] ||= { k, name: p.name, goals: 0, mj: 0 }).goals++;
      });
    }
    const boardHTML = eq => {
      const B = boards[eq]; if (!B || anonyme(eq)) return '';
      const sc = Object.values(B.players).filter(p => p.goals).sort((a, b) => b.goals - a.goals || a.mj - b.mj || a.name.localeCompare(b.name, 'fr'));
      let rank = 0, prev = null;
      // les 3 premiers, le reste derrière « Voir plus »
      return `<section class="sboard${statOuverts.has(eq) ? ' open' : ''}" data-eq="${eq}"><div class="bhead"><span class="tchip">${teamLetter(eq)}</span><b>${esc(teamLabel(eq))}</b><span>${B.n} match${B.n>1?'s':''}</span></div>
        ${sc.length ? `<ol class="blist">${sc.map((p, i) => { if (p.goals !== prev){ rank = i + 1; prev = p.goals; }
          return `<li class="prow${i >= 3 ? ' bmore' : ''}" data-pk="${esc(p.k)}" data-nm="${esc(p.name)}" tabindex="0"><span class="brk${rank<=3?' top'+rank:''}">${rank}</span><span class="bname">${esc(p.name)}<small>${p.mj} match${p.mj>1?'s':''} · ${(p.goals/Math.max(1,p.mj)).toLocaleString('fr-FR',{maximumFractionDigits:2})} / match</small></span><b>${p.goals}</b></li>`; }).join('')}</ol>${sc.length > 3 ? `<button type="button" class="bvoir" data-voir="${eq}">${statOuverts.has(eq) ? 'Voir moins' : `Voir plus (${sc.length - 3})`}</button>` : ''}` : '<div class="empty">Aucun buteur.</div>'}
        ${B.csc ? `<p class="bcsc">+ ${B.csc} but${B.csc>1?'s':''} contre son camp adverse</p>` : ''}</section>`;
    };
    const modeBar = `<div class="seg statmode" role="group" aria-label="Affichage">${[['joueurs', 'Tous les joueurs'], ['buteurs', 'Buteurs par équipe']].map(([v, l]) => `<button type="button" data-mode="${v}" class="${statMode===v?'on':''}" aria-pressed="${statMode===v}">${l}</button>`).join('')}</div>`;
    view.innerHTML = modeBar + `
      <div class="seasons">${seasons.length > 1 ? `<label>Saison <select id="season">${seasons.map(s=>`<option${s===statSeason?' selected':''}>${s}</option>`).join('')}</select></label> ` : (statSeason ? `<b>Saison ${statSeason}</b> ` : '')}</div>
      ${teamFilterHTML(statF, true, undefined, true)}
      <div class="chipbar compbar" role="group" aria-label="Compétition">${[['', 'Tout'], ['championnat', 'Championnat'], ['coupe', 'Coupes']].map(([v, l]) => `<button data-comp="${v}" class="${statComp===v?'on':''}" aria-pressed="${statComp===v}">${l}</button>`).join('')}</div>
      <div class="kpis">
        <div class="kpi"><b>${list.length}</b><span>Matchs</span></div>
        <div class="kpi"><b class="kvnd">${W}-${D}-${L}</b><span>V-N-D</span></div>
        <div class="kpi"><b>${gf}</b><span>Buts marqués</span></div>
        <div class="kpi"><b>${ga}</b><span>Encaissés</span></div>
      </div>
      ${isStaff() ? aCompleterHTML(list.filter(m => m.status === 'termine'), byMatch) : ''}
      ${statMode === 'joueurs' && (statF.cat || statF.team) && !anonSel ? '<div id="hdmSaison"></div>' : ''}
      ${anonSel ? '<div class="empty">🔒 Catégorie anonymisée : les joueurs ne sont pas affichés, seulement les résultats de l’équipe.</div>' : ''}
      <input id="statQ" class="dpq statq" type="search" placeholder="🔍 Rechercher un joueur…" autocomplete="off" enterkeyhint="search" value="${esc(statQ)}" aria-label="Rechercher un joueur"${anonSel ? ' hidden' : ''}>
      <div class="empty" id="statNone" hidden>Aucun joueur ne correspond à cette recherche.</div>
      ${anonSel ? '' : statMode === 'buteurs' ? (CATS.map(c => { const h = catTeams(c).map(boardHTML).join(''); return h ? `<div class="sec">${esc(c)}</div>` + h : ''; }).join('') || '<div class="empty">Aucun match avec ce filtre.</div>') : rows.length ? `<div class="tblwrap"><table class="stats"><thead><tr>${COLS.map(([k,l])=>`<th class="${statSort.key===k?'on':''}" aria-sort="${statSort.key===k?(statSort.dir<0?'descending':'ascending'):'none'}"><button data-k="${k}">${l}${statSort.key===k?(statSort.dir<0?' ▾':' ▴'):''}</button></th>`).join('')}</tr></thead>
        <tbody>${rows.map(p=>`<tr class="prow${p.k === monJoueur() ? ' moi' : ''}" data-pk="${esc(p.k)}" data-nm="${esc(p.name)}" tabindex="0"><td>${esc(p.name)}</td>${cell(p.goals)}${moy(p.gpm)}${cell(p.mj)}${cell(p.tit)}${cell(p.y)}${cell(p.w)}${cell(p.r)}</tr>`).join('')}${cscGoals ? `<tr class="csc"><td>CSC <small>(contre son camp adverse)</small></td>${cell(cscGoals)}<td></td><td></td><td></td><td></td><td></td><td></td></tr>` : ''}</tbody></table></div>`
        : `<div class="empty">Les stats apparaîtront après le premier match dont la composition de l'${CLUB} a été saisie.</div>`}
      <p class="note">${statComp === 'coupe' ? 'Matchs de coupe uniquement. ' : statComp ? 'Matchs de championnat uniquement. ' : ''}Stats des joueurs de l'${CLUB}, calculées à partir des compositions et de la chronologie de chaque match.${unknownGoals ? ` ${unknownGoals} but${unknownGoals>1?'s':''} sans buteur identifié.` : ''}${horsClub.length ? ` Hors des stats du club : ${esc(horsClub.join(', '))} (choisis la catégorie pour voir ses stats).` : ''}</p>`;
    view.querySelectorAll('th button').forEach(b => b.onclick = () => {
      const k = b.dataset.k; statSort = statSort.key===k ? {key:k, dir:-statSort.dir} : {key:k, dir: k==='name' ? 1 : -1}; draw();
    });
    hdmSaisonRemplir($('hdmSaison'), x => seasonOf(x.kickoff) === statSeason && inFilter(statF, x.equipe)).catch(() => {});
    const s = $('season'); if (s) s.onchange = () => { statSeason = s.value; draw(); };
    bindTeamFilter(view, statF, true, draw, true);
    view.querySelectorAll('[data-comp]').forEach(b => b.onclick = () => { statComp = b.dataset.comp; draw(); });
    view.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => { statMode = b.dataset.mode; draw(); });
    view.querySelectorAll('[data-voir]').forEach(b => b.onclick = () => {
      const eq = +b.dataset.voir, sec = b.closest('.sboard'), n = sec.querySelectorAll('.bmore').length;
      statOuverts.has(eq) ? statOuverts.delete(eq) : statOuverts.add(eq);
      sec.classList.toggle('open', statOuverts.has(eq)); b.textContent = statOuverts.has(eq) ? 'Voir moins' : `Voir plus (${n})`;
    });
    // recherche : on masque les lignes sans redessiner (le clavier reste ouvert)
    const sq = $('statQ');
    const filtre = () => {
      statQ = sq.value;
      const words = sansAccent(statQ).split(/\s+/).filter(Boolean);
      let vus = 0;
      view.querySelectorAll('.prow').forEach(r => { const ok = words.every(w => sansAccent(r.dataset.nm).includes(w)); r.hidden = !ok; if (ok) vus++; });
      view.querySelectorAll('tr.csc').forEach(r => r.hidden = words.length > 0);
      view.querySelectorAll('.sboard').forEach(b => b.hidden = words.length > 0 && !b.querySelector('.prow:not([hidden])'));
      view.classList.toggle('scherche', words.length > 0); // pendant une recherche, tous les joueurs trouvés sont visibles
      $('statNone').hidden = !(words.length && !vus);
    };
    if (sq){ sq.oninput = filtre; if (statQ) filtre(); }
    view.querySelectorAll('.prow').forEach(r => { const go = () => { location.hash = '#/stats/joueur/' + encodeURIComponent(r.dataset.pk); }; r.onclick = go; r.onkeydown = e => { if (e.key === 'Enter') go(); }; });
  };
  const byMatchAll = {}; evs.forEach(e => { (byMatchAll[e.match_id] ||= []).push(e); });
  if (playerArg) drawPlayer(playerArg); else draw();

  // ---------- Fiche d'un joueur ----------
  function drawPlayer(key){
    const minOf = e => Math.max(0, Math.floor(+e.sort || 0));
    const hist = [];
    for (const m of ms.filter(m => seasonOf(m.kickoff)===statSeason && (!statComp || (statComp === 'coupe') === isCup(m)))){
      const c = m.club_side, p = ((m.rosters||{})[c] || []).find(x => playerKey(x.name) === key);
      if (!p) continue;
      const all = byMatchAll[m.id] || [], me = all.filter(e => e.t === c);
      const red = me.find(e => e.k==='red' && e.n===p.n);
      // temps de jeu : toutes les entrées et sorties, dans l'ordre (un joueur peut sortir puis revenir) ; rouge = sortie définitive
      const mouv = me.filter(e => (e.k==='sub' && (e.in_n===p.n || e.out_n===p.n)) || e === red).sort((a, b) => (+a.sort || 0) - (+b.sort || 0));
      let on = !p.sub, depuis = 0, mins = 0, start = p.sub ? 90 : 0, entre = false;
      const parcours = [];
      mouv.forEach(e => {
        const t = Math.min(90, minOf(e));
        if (e.k==='sub' && e.in_n===p.n && !on){
          on = true; depuis = t;
          if (p.sub && !entre) start = t; else parcours.push(`revenu à la ${esc(e.min)}`);
          entre = true;
        } else if (on && (e === red || e.out_n===p.n)){
          on = false; mins += Math.max(0, t - depuis);
          if (e !== red) parcours.push(`sorti à la ${esc(e.min)}`);
        }
      });
      if (on) mins += Math.max(0, 90 - depuis);
      const played = !p.sub || entre;
      const gl = me.filter(e => e.k==='goal' && e.n===p.n);
      hist.push({ m, p, played, start, mins: played ? Math.max(1, mins) : 0, goals: gl, y: me.filter(e => e.k==='yellow' && e.n===p.n).length, w: me.filter(e => e.k==='white' && e.n===p.n).length, r: red ? 1 : 0,
        res: resultOf(m, all), gf: goals(all, c), ga: goals(all, c==='H'?'A':'H'), parcours });
    }
    hist.sort((a, b) => b.m.kickoff.localeCompare(a.m.kickoff));
    const name = (hist[0] && hist[0].p.name) || 'Joueur';
    const pl = hist.filter(h => h.played);
    const nb = pl.length, g = pl.reduce((a, h) => a + h.goals.length, 0), mins = pl.reduce((a, h) => a + h.mins, 0);
    const tit = pl.filter(h => !h.p.sub).length, ent = nb - tit;
    const y = pl.reduce((a, h) => a + h.y, 0), w = pl.reduce((a, h) => a + h.w, 0), r = pl.reduce((a, h) => a + h.r, 0);
    const W = pl.filter(h => h.res==='V').length, N = pl.filter(h => h.res==='N').length, L = pl.filter(h => h.res==='D').length;
    const multi = pl.filter(h => h.goals.length >= 2).length, scoring = pl.filter(h => h.goals.length).length;
    const best = pl.reduce((b, h) => !b || h.goals.length > b.goals.length ? h : b, null);
    const teams = teamsText([...new Set(pl.map(h => h.m.equipe || 1))]);
    const parEq = {}; pl.forEach(h => { const e = h.m.equipe || 1; parEq[e] = (parEq[e] || 0) + 1; });
    const eqTri = Object.entries(parEq).sort((a, b) => b[1] - a[1] || teamRank(+a[0]) - teamRank(+b[0]));
    const parNum = {}; pl.forEach(h => { if (h.p.n) parNum[h.p.n] = (parNum[h.p.n] || 0) + 1; });
    const numFav = Object.entries(parNum).sort((a, b) => b[1] - a[1] || +a[0] - +b[0])[0];
    const numFavOk = numFav && !['12', '13', '14'].includes(numFav[0]);
    const fr = (v, d=1) => v.toLocaleString('fr-FR', {maximumFractionDigits: d});
    const kpi = (v, l) => `<div class="kpi"><b>${v}</b><span>${l}</span></div>`;
    const opp = m => teamName(m, m.club_side==='H' ? 'A' : 'H');
    view.innerHTML = `<a class="back" href="#/stats">← Stats joueurs</a>
      <div class="phero"><span class="pav big">${esc(name.trim().charAt(0).toUpperCase())}</span><div><h1>${esc(name)}</h1>
        <p class="sub">${nb ? `${nb} match${nb>1?'s':''} joué${nb>1?'s':''}${teams ? ' · ' + esc(teams) : ''}` : 'Aucun match joué'} · saison ${esc(statSeason||'')}</p></div></div>
      <div class="chipbar compbar" role="group" aria-label="Compétition">${[['', 'Tout'], ['championnat', 'Championnat'], ['coupe', 'Coupes']].map(([v, l]) => `<button data-comp="${v}" class="${statComp===v?'on':''}" aria-pressed="${statComp===v}">${l}</button>`).join('')}</div>
      <div class="kpis">${kpi(g, 'Buts')}${kpi(nb, 'Matchs joués')}${kpi(nb ? fr(g/nb, 2) : '–', 'Buts / match')}${kpi(g ? fr(mins/g, 0) + '′' : '–', '1 but toutes les')}</div>
      <div class="kpis">${kpi(fr(mins, 0) + '′', 'Temps de jeu')}${kpi(tit, 'Titulaire')}${kpi(ent, 'Entrées')}${kpi(`<span class="kcartes">${y}<i class="kc y"></i>${w}<i class="kc w"></i>${r}<i class="kc r"></i></span>`, 'Cartons')}</div>
      <div class="pfacts">
        ${numFavOk ? `<div><span>Numéro favori</span><b>n°${esc(numFav[0])} (${numFav[1]} match${numFav[1]>1?'s':''})</b></div>` : ''}
        ${eqTri.length ? `<div><span>Équipe principale</span><b>${esc(teamLabel(+eqTri[0][0]))} (${eqTri[0][1]} match${eqTri[0][1]>1?'s':''})</b></div>` : ''}
        ${eqTri.length > 1 ? `<div><span>Équipes jouées cette saison</span><b>${esc(eqTri.map(([e, n]) => teamLetter(+e) + ' : ' + n).join(' · '))}</b></div>` : ''}
        ${nb ? `<div><span>Bilan quand il joue</span><b>${W} V · ${N} N · ${L} D</b></div>` : ''}
        ${nb ? `<div><span>Temps de jeu moyen</span><b>${fr(mins/nb, 0)} min par match</b></div>` : ''}
        ${g ? `<div><span>Matchs avec au moins un but</span><b>${scoring} sur ${nb} (${fr(100*scoring/nb, 0)} %)</b></div>` : ''}
        ${multi ? `<div><span>Doublés ou mieux</span><b>${multi}</b></div>` : ''}
        ${best && best.goals.length ? `<div><span>Meilleur match</span><b>${best.goals.length} but${best.goals.length>1?'s':''} contre ${esc(opp(best.m))}</b></div>` : ''}
      </div>
      ${isStaff() ? `<button type="button" class="fbtn" id="pMerge" style="width:100%;margin-top:12px">Fusionner avec un autre joueur (doublon)…</button>` : ''}
      <div class="sec">Historique des matchs</div>${hist.length > nb ? `<p class="note" style="margin:0 0 6px">${hist.length} matchs sur la feuille, dont ${hist.length - nb} sur le banc sans entrer en jeu (pas comptés dans les matchs joués).</p>` : ""}
      ${hist.map(h => {
        const m = h.m, role = !h.played ? 'Sur le banc, pas entré' : h.p.sub ? `Entré à la ${h.start}e` : 'Titulaire';
        const detail = [role, h.played ? `${h.mins} min` : '', ...h.parcours].filter(Boolean).join(' · ');
        const but = h.goals.length ? `<span class="pgoals">${h.goals.map(e => '⚽' + (e.min ? ' ' + esc(e.min) : '')).join(' ')}</span>` : '';
        const cards = (h.y ? '<i class="kc y"></i>'.repeat(h.y) : '') + (h.w ? '<i class="kc w"></i>'.repeat(h.w) : '') + (h.r ? '<i class="kc r"></i>' : '');
        return `<a class="phist" href="#/match/${esc(m.id)}">
          <div class="phtop"><span class="tchip">${teamLetter(m.equipe)}</span><span class="mcomp">${esc(fmtDate(m.kickoff, false))} · ${esc(m.competition || '')}</span><span class="badge ${h.res==='V'?'w':h.res==='D'?'l':''}">${h.res==='V'?'V':h.res==='D'?'D':'N'} ${h.gf}–${h.ga}</span></div>
          <div class="phmid"><b>${m.club_side==='H' ? 'vs' : 'à'} ${esc(opp(m))}</b>${but}${cards}</div>
          <div class="phsub">n°${esc(h.p.n)} · ${detail}</div></a>`;
      }).join('') || '<div class="empty">Aucun match avec ce filtre.</div>'}
      <p class="note">Temps de jeu calculé sur 90 minutes à partir des remplacements et cartons rouges saisis (temps additionnel non compté).</p>`;
    view.querySelectorAll('[data-comp]').forEach(b => b.onclick = () => { statComp = b.dataset.comp; drawPlayer(key); });
    if ($('pMerge')) $('pMerge').onclick = () => fusionJoueur(key, name);
    document.title = name + ' · Stats · AS Mésanger';
  }
  // Doublon (faute de frappe, nom abrégé…) : tous les matchs de ce joueur passent sous le nom choisi
  function fusionJoueur(key, name){
    const noms = new Map(), variantes = new Set();
    ms.forEach(m => ['H', 'A'].forEach(s => (((m.rosters || {})[s]) || []).forEach(p => {
      if (!p.name || s !== m.club_side) return;
      const k = playerKey(p.name);
      if (k === key){ variantes.add(p.name); return; }
      const e = noms.get(k) || { k, name: p.name, nb: 0 }; e.nb++; noms.set(k, e);
    })));
    const all = [...noms.values()].sort((a, b) => a.name.localeCompare(b.name, 'fr'));
    openSheet(`<div class="dphead"><h3 id="shTitle">Fusionner « ${esc(name)} »</h3><button type="button" class="dpclose" id="fjNo">Annuler</button></div>
      <p>Choisis le bon joueur : tous les matchs de « ${esc(name)} » passeront sous son nom.</p>
      <input id="fjQ" class="dpq" type="search" placeholder="Rechercher un nom…" autocomplete="off" enterkeyhint="search">
      <div class="alist dplist" id="fjList"></div>`, 'tall');
    const list = $('fjList'), q = $('fjQ');
    const drawList = () => {
      const words = sansAccent(q.value).split(/\s+/).filter(Boolean);
      const f = all.filter(o => words.every(w => sansAccent(o.name).includes(w)));
      list.innerHTML = f.map(o => `<button type="button" class="arow dprow" data-k="${esc(o.k)}"><div class="who"><b>${esc(o.name)}</b><small>${o.nb} match${o.nb > 1 ? 's' : ''}</small></div></button>`).join('')
        || '<div class="empty">Personne ne correspond à cette recherche.</div>';
      list.querySelectorAll('[data-k]').forEach(b => b.onclick = () => {
        const cible = noms.get(b.dataset.k);
        askConfirm(`Fusionner « ${name} » avec « ${cible.name} » ?`,
          `Dans toutes les compos, « ${[...variantes].join(' », « ')} » sera remplacé par « ${cible.name} ». Les stats des deux seront regroupées.`,
          'Fusionner', async () => {
            const { data, error } = await sb.rpc('fusionner_joueur', { p_anciens: [...variantes], p_nouveau: cible.name });
            if (error){ toast(isNetErr(error) ? 'Pas de réseau' : 'Fusion refusée'); return; }
            lsSet('asm-stats', null);
            toast(`Fusion faite (${data} match${data > 1 ? 's' : ''})`);
            location.hash = '#/stats/joueur/' + encodeURIComponent(cible.k);
          });
      });
    };
    q.oninput = drawList; drawList();
    $('fjNo').onclick = closeSheet;
  }
}

// ---------- Conditions générales d'utilisation ----------
const CGU_VERSION = '2026-10-24';
// ce qui a changé depuis la version précédente (affiché une fois aux comptes existants)
const CGU_CHANGEMENTS = [
  'Les partenaires du club apparaissent en bas des pages (« Avec le soutien de »).',
  'Les arbitres du match (officiels FFF et bénévoles du club) sont affichés sur la page du match.',
  'Un nouveau compte reconnu dans les compositions devient « joueur » tout seul.',
  'Nouvelles notifications : annonces d’un match (ex. « match dans 2 h ») et alertes.',
  'Visuels de résultats préparés avec des photos de matchs du club.',
  'Liste des services extérieurs contactés (météo, adresses, logos).'
];
function cguHTML(){
  return `<h2>Conditions générales d’utilisation</h2>
  <p class="note">Version du 24 octobre 2026</p>
  <h3>1. L’appli</h3>
  <p>« AS Mésanger Live » (asm-live.vercel.app) est une appli indépendante pour suivre en direct les matchs des équipes de l’AS Mésanger : scores, buteurs, cartons, remplacements, compositions, classements et statistiques des joueurs. <b>Ce n’est pas l’appli officielle de l’AS Mésanger</b> : elle est réalisée et gérée bénévolement par des personnes proches du club, et elle n’engage pas le club. Elle est gratuite, sans garantie de disponibilité ni d’exactitude : les informations officielles restent celles de la FFF et du club.</p>
  <p><b>Partenaires :</b> en bas de l’accueil et des pages de match, le bandeau « Avec le soutien de » présente les partenaires de l’AS Mésanger, repris de la page Partenaires du site du club. Ce sont les partenaires du club, pas de l’appli : ils n’ont accès à aucune donnée. Les logos sont hébergés avec l’appli, sans traceur ni publicité ciblée ; un appui ouvre la page Partenaires du site du club. Les logos restent la propriété de leurs entreprises.</p>
  <h3>2. Utilisation sans compte</h3>
  <p>Tout le monde peut suivre les matchs, les classements et les stats sans compte. Les notifications (buts, cartons, début de match, annonces ponctuelles d’un match comme « match dans 2 h », alertes) sont facultatives : tu les actives et les désactives toi-même depuis la cloche 🔔. L’image « résumé du match » à partager est fabriquée sur ton téléphone.</p>
  <h3>3. Compte</h3>
  <p>Un compte sert à participer : saisir le score d’un match (responsable score), gérer les matchs d’une équipe, voter pour l’homme ou la femme du match, voir ses propres stats, et pour les bénévoles du groupe arbitres, donner ses disponibilités. Tu crées ton compte avec ton prénom, ton nom et ton email, et tu choisis un mot de passe que tu gardes secret. Un nouveau compte est « supporter », ou directement « joueur » s’il correspond à un joueur des compositions (même prénom et nom, ou lien « C’est moi »). Un administrateur de l’appli confirme ensuite chaque nouveau compte et peut changer son rôle (supporter, joueur, dirigeant, responsable d’équipe, admin). Les administrateurs de l’appli peuvent à tout moment modifier le rôle d’un compte ou le supprimer (par exemple en cas d’usage abusif, de compte en double ou inutilisé).</p>
  <p><b>Responsable score :</b> tu peux demander à saisir un match ; un responsable de l’équipe ou un administrateur accepte ou refuse. À moins d’1 h du coup d’envoi (ou une fois le match commencé), s’il n’y a toujours personne, le premier qui le demande devient responsable score tout de suite, et les responsables et administrateurs en sont prévenus.</p>
  <h3>4. Homme ou femme du match</h3>
  <p>Après un match, chaque compte peut voter une fois pour l’homme ou la femme du match, pendant 24 h, et peut changer son vote pendant ce temps. Le vote est secret : personne ne voit pour qui tu as voté. Seuls les administrateurs voient le nombre de voix, pendant et après le vote. Une fois le vote clos, tout le monde voit le ou les élus (ex aequo possibles), sans le nombre de voix, dans la page du match et dans les stats (derniers élus du week-end, classement de la saison) ; les responsables et administrateurs voient aussi les autres joueurs qui ont reçu des voix. Le joueur élu peut être prévenu par une notification.</p>
  <h3>5. Délégués et arbitres</h3>
  <p>Les responsables et les administrateurs ajoutent au « groupe arbitres » les bénévoles qui font délégué ou arbitre pour les matchs seniors, avec les postes qu’ils peuvent tenir et, si besoin, leur numéro de licence. Les membres du groupe indiquent leurs disponibilités et leurs préférences chaque semaine ; les responsables et administrateurs les voient pour organiser les désignations. Les membres reçoivent des notifications (désignation, relance pour les dispos, rappel la veille du match, poste devenu inutile). Les disponibilités et les préférences ne sont visibles que des responsables et des administrateurs.</p>
  <p><b>Sur la page publique du match</b>, tout le monde voit l’arbitrage : les arbitres officiels désignés par la FFF (noms relevés sur les pages publiques de la FFF), l’arbitrage prévu par la convocation du club (arbitre officiel, fourni par l’adversaire ou nom du bénévole, arbitre de touche, police de terrain) et les bénévoles du club qui ont accepté un poste.</p>
  <h3>6. Vidéo en direct des tirs au but</h3>
  <p>Pendant une séance de tirs au but, un compte peut filmer en direct (image et son) depuis son téléphone ; tout le monde peut regarder, même sans compte. La vidéo n’est pas enregistrée : elle passe par le service LiveKit (serveurs en Europe) et disparaît à la fin du live. Celui qui filme s’engage à respecter les personnes filmées (demander leur accord pour les plans rapprochés, ne pas filmer de mineurs sans l’accord de leurs parents). Le responsable score, les responsables d’équipe et les administrateurs peuvent couper un live à tout moment.</p>
  <h3>7. Bon usage</h3>
  <p>Tu t’engages à saisir des informations exactes (scores, buteurs, cartons, compositions), à ne pas noter d’actions en double avec une autre personne, et à respecter les joueurs, les adversaires et les arbitres. Chaque modification d’un match est enregistrée avec son auteur et son heure (historique visible par les responsables et les administrateurs de l’appli).</p>
  <h3>8. Publications et photos</h3>
  <p>Les administrateurs peuvent préparer dans l’appli les visuels de résultats publiés sur les réseaux du club, à partir des scores, des buteurs et de photos de matchs déjà publiées par le club (Facebook, site). Si tu ne veux pas apparaître sur une photo, demande son retrait à un administrateur : elle ne sera plus utilisée.</p>
  <h3>9. Données personnelles</h3>
  <p><b>Ce qui est enregistré :</b> pour un compte, ton prénom, ton nom, ton email, ton rôle, les équipes que tu gères, le joueur auquel tu as lié ton compte, la date d’acceptation de ces conditions, les saisies que tu fais sur les matchs, tes demandes pour être responsable score et tes votes pour l’homme du match ; pour les membres du groupe arbitres, leurs postes, leur numéro de licence s’il est indiqué, leurs disponibilités et leurs désignations. Pour tous les visiteurs : l’abonnement aux notifications si tu l’actives (les administrateurs voient quels comptes les ont activées, sur combien d’appareils et pour quelles équipes), et, pendant que l’appli est ouverte, la page consultée et le fait d’être connecté ou non (pour compter les personnes en ligne).</p>
  <p><b>Mesure d’audience :</b> pour compter les visites, ton téléphone garde un identifiant tiré au hasard ; l’appli note, par jour, le nombre d’ouvertures et le type de pages consultées (accueil, match, classements…), et le compte s’il est connecté. Ni adresse IP, ni localisation, ni outil de publicité ou de suivi extérieur. Seuls les administrateurs voient ces statistiques.</p>
  <p><b>Compositions et matchs :</b> les noms des joueurs apparaissent dans les compositions, la chronologie et les stats des matchs. Les compos de l’AS Mésanger peuvent être reprises automatiquement des convocations publiées par le club (avec l’heure de rendez-vous au stade) ; les compos et résultats des adversaires, les horaires, les classements et les noms des arbitres officiels viennent des pages publiques de la FFF.</p>
  <p><b>Photos de feuille de match :</b> la lecture d’une photo de compo se fait sur ton téléphone ; la photo n’est pas envoyée ni conservée.</p>
  <p><b>À quoi elles servent :</b> uniquement au fonctionnement de l’appli (suivi des matchs, stats, notifications, organisation des délégués et arbitres). Elles ne sont ni vendues, ni utilisées pour de la publicité.</p>
  <p><b>Où elles sont :</b> chez les hébergeurs de l’appli (Supabase pour la base de données, Vercel pour le site et l’envoi des notifications, LiveKit pendant une vidéo en direct).</p>
  <p><b>Services extérieurs :</b> pour afficher certaines informations, ton téléphone contacte directement Open-Meteo (météo du match), la Base adresse nationale (api-adresse.data.gouv.fr, position du stade pour la météo), jsDelivr (bibliothèques techniques de l’appli) et le serveur de logos de la FFF (logos des clubs). Comme pour tout site, ces services reçoivent l’adresse IP de ton appareil ; aucune donnée de ton compte ne leur est transmise.</p>
  <p><b>Combien de temps :</b> tant que ton compte existe. Si ton compte est supprimé (par toi ou par un administrateur), ton accès et ton email sont effacés et tu ne peux plus te connecter ; ton prénom et ton nom restent dans l’historique des matchs et actions que tu as saisis (et dans les compos où tu as joué).</p>
  <p><b>Tes droits :</b> tu peux consulter, corriger ton nom (« Mon compte »), supprimer ton compte (« Mon compte » → « Supprimer mon compte »), demander à un responsable de te retirer du groupe arbitres, ou à un administrateur de l’appli de corriger ou retirer ton nom d’une composition ou de l’historique, ou de ne plus utiliser une photo où tu apparais. Tu peux aussi saisir la CNIL (cnil.fr).</p>
  <h3>10. Évolutions</h3>
  <p>Ces conditions peuvent évoluer ; la date de version ci-dessus change alors, et un message prévient les comptes à leur prochaine ouverture de l’appli.</p>`;
}
// Compte créé avec une version plus ancienne des conditions : on prévient une fois (« J’ai compris »),
// et on le note dans le compte (métadonnées) pour ne plus le montrer, sur aucun appareil.
// Jamais pendant la saisie d’un match (#/gerer) ni par-dessus une fenêtre déjà ouverte.
let cguMontre = false;
function cguPrevenir(){
  if (cguMontre || !session || !profile) return;
  const vu = session.user && session.user.user_metadata && session.user.user_metadata.cgu_vu;
  if (profile.cgu_version === CGU_VERSION || vu === CGU_VERSION || lsGet('asm-cgu-vu', '') === CGU_VERSION) return;
  if (/^#\/(gerer|connexion|cgu)/.test(location.hash) || document.body.classList.contains('open')) return;
  cguMontre = true;
  openSheet(`<div class="cgu"><h2>Les conditions d’utilisation ont changé</h2>
    <p>Voici ce qui est nouveau depuis ta dernière visite :</p>
    <ul style="margin:0 0 10px;padding-left:20px;font-size:14px;line-height:1.45">${CGU_CHANGEMENTS.map(t => `<li>${esc(t)}</li>`).join('')}</ul>
    <p><button type="button" class="link" id="cguLire" style="padding:0">Lire les conditions complètes</button></p></div>
    <button class="fbtn primary" id="cguVu" style="width:100%;margin-top:12px">J’ai compris</button>`, 'tall');
  $('cguLire').onclick = () => { closeSheet(); location.hash = '#/cgu'; };
  $('cguVu').onclick = async () => {
    lsSet('asm-cgu-vu', CGU_VERSION); closeSheet();
    try { await sb.auth.updateUser({ data: { cgu_vu: CGU_VERSION, cgu_vu_at: new Date().toISOString() } }); } catch (e) {}
  };
}
function cguView(){
  view.innerHTML = `<a class="back" href="#/compte">← Retour</a><div class="card cgu">${cguHTML()}</div>`;
}

// ---------- Connexion / compte ----------
let loginMode = 'in';
// erreurs sur la page de connexion / création de compte : notées (sans données personnelles) pour comprendre un blocage
function noterErreurConnexion(action, message){
  try{ if (sb) sb.rpc('noter_erreur_connexion', { p_action: action, p_message: String(message || '').slice(0, 300), p_navigateur: navigator.userAgent.slice(0, 200) }).then(() => {}, () => {}); }catch(e){}
}
window.addEventListener('error', e => { if (/^#\/?connexion/.test(location.hash)) noterErreurConnexion('js', (e.message || '') + ' @' + (e.lineno || '')); });
window.addEventListener('unhandledrejection', e => { if (/^#\/?connexion/.test(location.hash)) noterErreurConnexion('js', String(e.reason && (e.reason.message || e.reason)).slice(0, 300)); });
function loginView(){
  if (session){ location.hash = '#/compte'; return; }
  // formulaire déjà affiché : un rafraîchissement de fond (fin du chargement, liste des équipes…) ne doit pas
  // le réafficher, sinon il repasse sur « Connexion » et efface ce qui a été tapé
  if ($('lf') && view.contains($('lf'))) return;
  // venu du bouton « Je veux être responsable score » : création de compte proposée d'abord
  if (lsGet('asm-login-mode', null) === 'up') loginMode = 'up';
  lsSet('asm-login-mode', null);
  let mode = loginMode;
  const apres = lsGet('asm-apres-connexion', null);
  const draw = (msg='') => {
    view.innerHTML = `<form class="card" id="lf">
      <h1>${mode==='in' ? 'Connexion' : 'Créer un compte'}</h1>
      <p class="sub">${apres && apres.demande ? `Pour être responsable score de <b>${esc(apres.titre || 'ce match')}</b>, ${mode==='in' ? 'connecte-toi' : 'crée ton compte (10 secondes)'} : ta demande partira toute seule.` : 'Réservé aux membres du club pour saisir les matchs. Pas besoin de compte pour suivre les matchs.'}</p>
      ${msg}
      ${mode==='up' ? `<div class="frow2"><label class="field"><span>Prénom</span><input id="lfPrenom" required minlength="2" autocomplete="given-name" autocapitalize="words"></label><label class="field"><span>Nom</span><input id="lfNom" required minlength="2" autocomplete="family-name" autocapitalize="words"></label></div>` : ''}
      <label class="field"><span>Email</span><input id="lfMail" type="email" required autocomplete="email"></label>
      <label class="field"><span>Mot de passe</span><input id="lfPw" type="password" required minlength="6" autocomplete="${mode==='in'?'current-password':'new-password'}">${mode==='up' ? '<small>6 caractères minimum.</small>' : ''}</label>
      ${mode==='up' ? '<label class="cgucase"><input type="checkbox" id="lfCgu" required><span>J’ai lu et j’accepte les <button type="button" class="link" id="lfCguVoir">conditions d’utilisation</button>, y compris l’utilisation de mes données.</span></label>' : ''}
      <div class="foot" style="margin-top:4px"><button class="fbtn primary" id="lfGo">${mode==='in' ? 'Se connecter' : 'Créer mon compte'}</button></div>
      <button type="button" class="link" id="lfSwitch">${mode==='in' ? 'Pas encore de compte ? Créer un compte' : 'Déjà un compte ? Se connecter'}</button>
    </form><p class="appver note" id="appVer"></p>`;
    versionAdmin();
    $('lfSwitch').onclick = () => { mode = loginMode = mode==='in' ? 'up' : 'in'; draw(); };
    if ($('lfCguVoir')) $('lfCguVoir').onclick = e => { e.preventDefault(); openSheet(`<div class="cgu">${cguHTML()}</div><button class="fbtn primary" id="cguOk" style="width:100%;margin-top:12px">J’ai compris</button>`, 'tall'); $('cguOk').onclick = () => { closeSheet(); if ($('lfCgu')) $('lfCgu').checked = true; }; };
    $('lf').onsubmit = async ev => {
      ev.preventDefault();
      $('lfGo').disabled = true;
      const email = $('lfMail').value.trim(), password = $('lfPw').value;
      let res;
      if (mode==='in') res = await sb.auth.signInWithPassword({email, password});
      else {
        if (!$('lfCgu').checked){ $('lfGo').disabled = false; toast('Coche la case des conditions d’utilisation'); return; }
        res = await sb.auth.signUp({email, password, options:{data:{nom: fmtNom($('lfPrenom').value) + ' ' + fmtNom($('lfNom').value), cgu: CGU_VERSION}}});
      }
      if (res.error){
        noterErreurConnexion(mode === 'in' ? 'connexion' : 'inscription', res.error.message);
        const m = /invalid login/i.test(res.error.message) ? 'Email ou mot de passe incorrect.' : /already registered/i.test(res.error.message) ? 'Un compte existe déjà avec cet email.' : res.error.message;
        return draw(`<div class="msg err">${esc(m)}</div>`);
      }
      if (!res.data.session){ mode = loginMode = 'in'; return draw('<div class="msg">Compte créé. Confirme ton adresse avec le lien reçu par email, puis connecte-toi.' + (apres && apres.demande ? ' Ta demande pour être responsable score partira à ce moment-là.' : '') + '</div>'); }
      if (mode === 'up'){
        // prévient les admins (une seule fois par compte, contrôlé par la base)
        fetch('api/notify-signup', { method: 'POST', keepalive: true, headers: { Authorization: 'Bearer ' + res.data.session.access_token } }).catch(() => {});
      }
      loginMode = 'in';
      await loadProfile();
      // retour sur le match : la demande « responsable score » y est envoyée automatiquement
      const ap = lsGet('asm-apres-connexion', null);
      location.hash = ap && ap.demande ? '#/match/' + ap.demande : isStaff() ? '#/' : '#/compte';
    };
  };
  draw();
}
// Changement de nom validé par un admin (Tristan, 25/10) : le premier nom (inscription, nom demandé à la connexion)
// s'enregistre tout de suite ; ensuite, un changement envoie une demande qu'un admin accepte ou refuse
// (supabase/nom-validation.sql). Les admins changent leur nom directement.
const nomAValider = () => !isAdmin() && nomOk(profile && profile.nom);
// retour à « Mon compte » (le formulaire s'ouvre sans changer d'adresse : il faut redessiner la page)
const versCompte = () => { if (location.hash === '#/compte') route(); else location.hash = '#/compte'; };
function nameView(force){
  const [p0, n0] = splitNom(profile && profile.nom);
  const demande = !force && nomAValider();
  view.innerHTML = `<form class="card" id="nmf">
    <h1>${force ? 'Ton prénom et ton nom' : 'Modifier mon nom'}</h1>
    <p class="sub">${force ? 'Pour que les responsables sachent qui saisit les matchs, indique ton prénom et ton nom.' : 'Il apparaît dans l’historique des matchs et dans la liste des responsables score.'}${demande ? ' Le changement sera fait quand un administrateur l’aura validé.' : ''}</p>
    <div class="frow2"><label class="field"><span>Prénom</span><input id="nmPrenom" required minlength="2" autocomplete="given-name" autocapitalize="words" value="${esc(p0)}"></label>
    <label class="field"><span>Nom</span><input id="nmNom" required minlength="2" autocomplete="family-name" autocapitalize="words" value="${esc(n0)}"></label></div>
    <p class="note" id="nmPrev"></p>
    <div class="foot" style="margin-top:4px"><button class="fbtn primary" id="nmGo">${demande ? 'Envoyer la demande' : 'Enregistrer'}</button>${force ? '' : '<a class="fbtn" href="#/compte">Annuler</a>'}</div>
    ${force ? '<button type="button" class="link" id="nmOut" style="width:100%;margin-top:10px">Se déconnecter</button>' : ''}
  </form>`;
  const prev = () => { const t = (fmtNom($('nmPrenom').value) + ' ' + fmtNom($('nmNom').value)).trim(); $('nmPrev').textContent = t ? 'Affiché : ' + t : ''; };
  $('nmPrenom').oninput = $('nmNom').oninput = prev; prev();
  if ($('nmOut')) $('nmOut').onclick = async () => { await sb.auth.signOut(); session = null; profile = null; lsSet('asm-profile', null); renderAcct(); location.hash = '#/'; route(); };
  $('nmf').onsubmit = async ev => {
    ev.preventDefault();
    $('nmGo').disabled = true;
    if (demande){
      const { data: id, error } = await sb.rpc('demander_nom', { p_nom: fmtNom($('nmPrenom').value) + ' ' + fmtNom($('nmNom').value) });
      if (error){ $('nmGo').disabled = false; toast(isNetErr(error) ? 'Pas de réseau' : /déjà ton nom/.test(error.message) ? 'C’est déjà ton nom' : 'Prénom et nom obligatoires'); return; }
      // les admins sont prévenus par une notification (une seule par demande)
      fetch('api/notify-signup', { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.access_token }, body: JSON.stringify({ type: 'nom', id }) }).catch(() => {});
      toast('Demande envoyée : un administrateur doit la valider');
      versCompte();
      return;
    }
    const { data, error } = await sb.rpc('set_mon_nom', { p_prenom: $('nmPrenom').value, p_nom: $('nmNom').value });
    if (error){ $('nmGo').disabled = false; toast(isNetErr(error) ? 'Pas de réseau' : /valider/.test(error.message) ? 'Le changement de nom doit être validé par un administrateur' : 'Prénom et nom obligatoires'); return; }
    profile = { ...profile, nom: data }; lsSet('asm-profile', profile); renderAcct(); people = null; delegues = null;
    toast('Nom enregistré : ' + data);
    if (force) route(); else versCompte();
  };
}
function accountView(){
  if (!session){ location.hash = '#/connexion'; return; }
  const ROLE = {pending:'En attente de validation', joueur:'Joueur', supporter:'Supporter', dirigeant:'Dirigeant', delegue:'Responsable d’équipe', admin:'Administrateur'};
  const role = profile ? profile.role : 'pending';
  view.innerHTML = `<div class="card">
    <h1>${esc(profile && profile.nom || 'Mon compte')}</h1>
    <p class="sub">${esc(session.user.email)} · ${ROLE[role]} · <button class="link" id="editNom" style="padding:0">Modifier mon nom</button></p>
    <div id="nomAttente"></div>
    ${role==='pending' ? '<div class="msg">Ton compte doit être validé par un administrateur du club avant de pouvoir saisir les matchs.</div>' : ''}
    ${role==='joueur' || role==='supporter' || role==='dirigeant' ? '<div class="msg">Tu peux saisir uniquement les matchs où tu es responsable score (choisi par un responsable, ou en faisant la demande sur la page du match). Ils apparaissent sur l’accueil avec la pastille « ✎ Gérer ».</div>' : ''}
    ${role==='delegue' ? `<div class="msg">${myTeams().length ? 'Tu gères les matchs des ' + esc(teamsText(myTeams())) + '.' : 'Aucune équipe ne t’est encore confiée : tu peux saisir uniquement les matchs où tu es responsable score.'}</div>` : ''}
    <div class="foot" style="margin-top:4px">
      ${canCreate() ? '<a class="fbtn club" href="#/nouveau">+ Nouveau match</a>' : ''}
      ${isAdmin() ? '<a class="fbtn" href="#/admin">Gérer les accès</a><a class="fbtn" href="#/admin/stats">📊 Statistiques du site</a>' : ''}
    </div>
    <div class="foot" style="margin-top:10px"><button class="fbtn" id="logout">Se déconnecter</button></div>
    ${isAdmin() ? '<p class="note appver" id="appVer"></p>' : ''}
    <a class="link" href="#/cgu" style="display:block;text-align:center;margin-top:14px">Conditions d’utilisation</a>
    <button class="link danger-link" id="delMe" style="width:100%;margin-top:8px">Supprimer mon compte</button>
  </div>
  <div class="card monjoueur" id="monJoueur"><div class="loading">Chargement de tes stats…</div></div>
  ${role !== 'pending' && role !== 'supprime' && profile && 'officiel_roles' in profile ? offCompteHTML() : ''}`;
  monJoueurBloc(); offCompteBind(); if (isAdmin()) versionAdmin(); nomAttente();
  $('editNom').onclick = () => nameView(false);
  $('delMe').onclick = () => askConfirm('Supprimer ton compte ?',
    'Tu ne pourras plus te connecter. Les matchs et actions que tu as saisis restent dans l’historique, avec ton nom. Cette suppression est définitive.',
    'Supprimer mon compte', async () => {
      const { error } = await sb.rpc('supprimer_compte', { p_id: myId() });
      if (error){ toast(/dernier admin/.test(error.message) ? 'Impossible : tu es le dernier admin du club' : isNetErr(error) ? 'Pas de réseau' : 'Suppression refusée'); return; }
      try{ await sb.auth.signOut(); }catch(e){}
      session = null; profile = null; lsSet('asm-profile', null); renderAcct(); location.hash = '#/'; toast('Compte supprimé');
    });
  $('logout').onclick = async () => {
    if (outbox.length && !confirm('Des actions ne sont pas encore envoyées. Se déconnecter quand même ?')) return;
    await sb.auth.signOut(); session = null; profile = null; lsSet('asm-profile', null); renderAcct(); location.hash = '#/';
  };
}
// « Mon compte » : demande de changement de nom en attente (annulable)
async function nomAttente(){
  const { data: d } = await sb.from('demandes_nom').select('id,nouveau,created_at').eq('user_id', myId()).eq('statut', 'attente').maybeSingle();
  const box = $('nomAttente');
  if (!box || !d) return;
  box.innerHTML = `<div class="msg">Changement de nom demandé : <b>${esc(d.nouveau)}</b> (le ${esc(new Date(d.created_at).toLocaleDateString('fr-FR'))}). Un administrateur doit le valider. <button type="button" class="link" id="nomAnnule" style="padding:0">Annuler la demande</button></div>`;
  $('nomAnnule').onclick = async () => {
    const { error } = await sb.rpc('annuler_demande_nom');
    if (error){ toast(isNetErr(error) ? 'Pas de réseau' : 'Annulation refusée'); return; }
    box.innerHTML = ''; toast('Demande annulée');
  };
}
// « Mon compte » : joueur lié (Mes stats) ou proposition de lien
async function monJoueurBloc(){
  const box = () => $('monJoueur');
  let data = lsGet('asm-stats', null);
  const dessine = () => {
    if (!box() || !data) return;
    const k = monJoueur(), tous = joueursClub(data.ms);
    if (k){
      const nom = (tous.find(j => j.k === k) || {}).name || profile.joueur;
      const b = bilanJoueur(data.ms, data.evs, k);
      box().innerHTML = `<div id="convocBox"></div><h2>⚽ Mes stats</h2><p class="sub">Tu es <b>${esc(nom)}</b> dans les compos · saison ${esc(b.saison)}${b.eq ? ' · surtout en <b>' + esc(teamLabel(b.eq)) + '</b>' : ''}</p>
        <div class="kpis"><div class="kpi"><b>${b.mj}</b><span>Matchs</span></div><div class="kpi"><b>${b.buts}</b><span>Buts</span></div>
        <div class="kpi"><b><span class="kcartes">${b.jaunes}<i class="kc y"></i>${b.blancs}<i class="kc w"></i>${b.rouges}<i class="kc r"></i></span></b><span>Cartons</span></div></div>
        <a class="fbtn" href="#/stats/joueur/${encodeURIComponent(k)}" style="width:100%;margin-top:10px">Voir ma fiche complète</a>
        <button type="button" class="link" id="mjNon" style="width:100%;margin-top:8px">Ce n’est pas moi</button>`;
      convocRemplir(k, $('convocBox')).catch(() => {});
      $('mjNon').onclick = () => askConfirm('Retirer le lien ?', 'Tes stats ne seront plus affichées dans ton compte. Tu pourras choisir à nouveau ton nom.', 'Retirer', () => lier(null));
      return;
    }
    // pas encore lié : joueurs dont le nom ressemble à celui du compte, sinon recherche dans la liste
    const moiNom = playerKey(profile && profile.nom || '');
    const proches = tous.filter(j => j.k === moiNom || (typeof memeJoueur === 'function' && memeJoueur(j.name, profile.nom || '')));
    box().innerHTML = `<h2>⚽ Mes stats</h2>
      ${proches.length ? `<p class="sub">C’est toi dans les compos ?</p>${proches.map(j => `<div class="arow"><div class="who"><b>${esc(j.name)}</b><small>${j.nb} match${j.nb > 1 ? 's' : ''}</small></div><button type="button" class="amod ok" data-moi="${esc(j.name)}">C’est moi</button></div>`).join('')}`
        : '<p class="sub">Choisis ton nom tel qu’il est écrit dans les compos pour voir tes stats.</p>'}
      <input id="mjQ" class="dpq" type="search" placeholder="🔍 Chercher mon nom dans les compos…" autocomplete="off" style="margin-top:10px">
      <div class="alist" id="mjList"></div>`;
    const q = $('mjQ'), list = $('mjList');
    const filtre = () => {
      const w = sansAccent(q.value).split(/\s+/).filter(Boolean);
      list.innerHTML = w.length ? (tous.filter(j => w.every(x => sansAccent(j.name).includes(x))).slice(0, 8)
        .map(j => `<div class="arow"><div class="who"><b>${esc(j.name)}</b><small>${j.nb} match${j.nb > 1 ? 's' : ''}</small></div><button type="button" class="amod" data-moi="${esc(j.name)}">C’est moi</button></div>`).join('')
        || '<div class="empty">Aucun joueur à ce nom dans les compos.</div>') : '';
      box().querySelectorAll('[data-moi]').forEach(b => b.onclick = () => lier(b.dataset.moi));
    };
    q.oninput = filtre; filtre();
  };
  const lier = async nom => {
    const { error } = await sb.rpc('lier_joueur', { p_user: myId(), p_nom: nom });
    if (error){ toast(isNetErr(error) ? 'Pas de réseau' : 'Modification refusée'); return; }
    // lié à un joueur des compos : la base fait passer un supporter en joueur (supabase/joueur-reconnu.sql)
    profile = { ...profile, joueur: nom, ...(nom && profile.role === 'supporter' ? { role: 'joueur' } : {}) }; lsSet('asm-profile', profile);
    toast(nom ? 'C’est noté : tu es ' + nom : 'Lien retiré'); dessine();
  };
  dessine();
  try{ data = await chargerStats(); if (location.hash.startsWith('#/compte')) dessine(); }
  catch(e){ if (!data && box()) box().innerHTML = '<div class="empty">Pas de réseau pour l’instant.</div>'; }
}
// Page Accès : à côté de « ⚽ joueur », son équipe (Tristan, 25/10) : celle où il a le plus joué (les deux en cas
// d'égalité), d'après les compos de nos matchs, y compris les compos privées des catégories anonymisées (lisibles par les admins)
async function equipesDesJoueurs(){
  const spans = [...view.querySelectorAll('.ajoueur[data-joueur]')];
  if (!spans.length) return;
  const [{ data: ms }, { data: pr }] = await Promise.all([
    toutLire(() => sb.from('matches').select('id,equipe,club_side,rosters')),
    sb.from('compos_privees').select('match_id,rosters')
  ]);
  const parId = new Map((ms || []).map(m => [m.id, m]));
  const fois = new Map();   // playerKey → { équipe : nombre de matchs }
  const compter = (m, ro) => ((ro || {})[m.club_side || 'H'] || []).forEach(p => {
    const k = playerKey(p.name || ''); if (!k) return;
    const e = fois.get(k) || {}; e[m.equipe || 1] = (e[m.equipe || 1] || 0) + 1; fois.set(k, e);
  });
  (ms || []).forEach(m => compter(m, m.rosters));
  (pr || []).forEach(c => { const m = parId.get(c.match_id); if (m) compter(m, c.rosters); });
  spans.forEach(sp => {
    const e = fois.get(playerKey(sp.dataset.joueur));
    if (!document.body.contains(sp)) return;
    if (!e){ if (sp.textContent.trim() === '⚽') sp.remove(); return; }   // relié mais pas encore joué : rien à montrer
    const max = Math.max(...Object.values(e)), ids = Object.keys(e).map(Number).filter(n => e[n] === max);
    const eq = n => (EQUIPES_BRUT || []).find(x => x.id === n) || {};   // catégories cachées comprises
    sp.insertAdjacentHTML('beforeend', `${sp.textContent.trim() === '⚽' ? ' ' : ' · '}<b>${esc(ids.map(n => eq(n).nom || teamLabel(n)).join(', '))}</b>`);
    // le filtre par catégorie compte aussi la catégorie où il joue
    const r = sp.closest('.arow');
    if (r) r.dataset.cats = [...new Set([...(r.dataset.cats || '').split('|').filter(Boolean), ...ids.map(n => eq(n).categorie).filter(Boolean)])].join('|');
  });
  if (accAppliquer) accAppliquer();
}
// Page Accès : changements de nom demandés par les comptes, à accepter ou refuser (supabase/nom-validation.sql)
async function nomDemandesAdmin(comptes){
  const { data: l } = await sb.from('demandes_nom').select('id,user_id,ancien,nouveau,created_at').eq('statut', 'attente').order('created_at');
  const box = $('nomDem');
  if (!box || !l || !l.length){ if (box) box.innerHTML = ''; return; }
  const email = id => ((comptes || []).find(p => p.id === id) || {}).email || '';
  const quand = d => new Date(d).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  box.innerHTML = `<div class="sec secwarn">Changements de nom à valider · ${l.length}</div>
    <div class="alist">${l.map(d => `<div class="arow"><span class="pav">${esc((d.nouveau || '?').charAt(0).toUpperCase())}</span>
      <div class="who"><b>${esc(d.ancien || 'Sans nom')} → ${esc(d.nouveau)}</b><small>${esc(email(d.user_id))}${email(d.user_id) ? ' · ' : ''}demandé le ${esc(quand(d.created_at))}</small></div>
      <div class="gonebtns"><button type="button" class="amod ok" data-nomok="${esc(d.id)}">Accepter</button><button type="button" class="amod danger" data-nomko="${esc(d.id)}">Refuser</button></div></div>`).join('')}</div>`;
  const decider = async (id, ok) => {
    const d = l.find(x => x.id === id);
    const { error } = await sb.rpc('decider_nom', { p_id: id, p_ok: ok });
    if (error){ toast(isNetErr(error) ? 'Pas de réseau' : /déjà traitée/.test(error.message) ? 'Demande déjà traitée' : 'Refusé'); nomDemandesAdmin(comptes); return; }
    people = null; delegues = null;
    toast(ok ? `${d.ancien || 'Le compte'} s’appelle maintenant ${d.nouveau}` : 'Changement de nom refusé');
    if (ok) adminView(); else nomDemandesAdmin(comptes);
  };
  box.querySelectorAll('[data-nomok]').forEach(b => b.onclick = () => decider(b.dataset.nomok, true));
  box.querySelectorAll('[data-nomko]').forEach(b => b.onclick = () => decider(b.dataset.nomko, false));
}
async function adminView(){
  if (!isAdmin()){ location.hash = '#/compte'; return; }
  if (!view.querySelector('.acc')) view.innerHTML = '<div class="loading">Chargement…</div>';
  const tok = route.cur;
  let { data, error } = await toutLire(() => sb.from('profiles').select('*').order('created_at'));
  if (route.cur !== tok) return;
  if (error) throw error;
  const deleted = data.filter(p => p.role === 'supprime' && !p.efface).sort((a, b) => String(b.deleted_at||'').localeCompare(String(a.deleted_at||'')));
  const supprimes = deleted.length;
  data = data.filter(p => p.role !== 'supprime');
  const GROUPS = [['pending', 'En attente de validation'], ['admin', 'Admins'], ['delegue', 'Responsables'], ['dirigeant', 'Dirigeants'], ['joueur', 'Joueurs'], ['supporter', 'Supporters']];
  const nameOf = p => p.nom || p.email || 'Sans nom';
  const initial = p => esc(nameOf(p).trim().charAt(0).toUpperCase());
  const teamsOf = p => p.role === 'delegue' ? (p.equipes || []) : [];

  // catégories d'une personne pour le filtre : celles dont elle est responsable (le joueur ajoute la sienne ensuite)
  const toutes = equipesToutes(), catDeEq = n => (toutes.find(e => e.id === n) || {}).categorie;
  const catsDe = p => [...new Set([...(p.categories || []), ...teamsOf(p).map(catDeEq)].filter(Boolean))];
  // une ligne par personne, rangée selon son rôle principal : le nom, ses rôles cumulés en pastilles, puis une ligne
  // discrète (équipe jouée, notifs, en ligne) ; la toucher ouvre sa fiche, « Modifier » ses rôles
  const row = p => `<div class="arow atap" data-uid="${esc(p.id)}" data-roles="${esc(rolesDe(p).join(' '))}" data-cats="${esc(catsDe(p).join('|'))}"
      data-confirm="${p.a_confirmer ? 1 : 0}" data-q="${esc([nameOf(p), p.email, p.joueur].filter(Boolean).join(' '))}" role="link" tabindex="0">
      <span class="pav">${initial(p)}</span>
      <div class="who"><b>${esc(nameOf(p))}${p.id === session.user.id ? ' <small>(toi)</small>' : ''}</b>
        ${p.a_confirmer ? `<small>${esc(p.email || '')}${p.created_at ? ' · inscrit le ' + esc(new Date(p.created_at).toLocaleDateString('fr-FR')) : ''}${nomAbrege(p.nom) ? ' · <b class="nabr">nom incomplet ?</b>' : ''}</small>` : ''}
        <span class="rbadges">${rolesBadges(p)}</span>
        <span class="ameta">${p.joueur ? `<span class="ajoueur" data-joueur="${esc(p.joueur)}">⚽${p.joueur !== nameOf(p) ? ' ' + esc(p.joueur) : ''}</span>` : ''}<span class="anotif"></span><span class="onstate"></span></span></div>
      ${p.a_confirmer ? `<button type="button" class="amod ok" data-edit="${esc(p.id)}">Valider</button>`
        : `<button type="button" class="amod" data-edit="${esc(p.id)}" aria-label="Modifier les rôles de ${esc(nameOf(p))}">Modifier</button>`}
    </div>`;
  // nouveaux comptes (joueurs d'office) : à confirmer, ou rôle à changer, ou compte à supprimer
  const nouveaux = data.filter(p => p.a_confirmer).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  const pendingN = data.filter(p => p.role === 'pending').length;
  view.innerHTML = `<div class="acc">${adminTabs('acces')}
    <div class="acctop"><h1>Accès</h1><a class="link" href="#/compte">← Mon compte</a></div>
    <div class="akpi" role="group" aria-label="Filtrer">
      <button type="button" data-fs=""><b>${data.length}</b><small>compte${data.length > 1 ? 's' : ''}</small></button>
      <button type="button" data-fs="on" class="kon"><b id="kOn">–</b><small>en ligne</small></button>
      <button type="button" data-fs="notif"><b id="kNotif">–</b><small>notifs</small></button>
      <button type="button" data-fs="confirm"${nouveaux.length ? ' class="kwarn"' : ''}><b>${nouveaux.length}</b><small>à valider</small></button>
    </div>
    <p class="note kanon" id="kAnon"></p>
    <div class="field accq"><input id="accQ" type="search" placeholder="🔎 Chercher (nom, e-mail, joueur)" autocomplete="off" value="${esc(accQ)}"></div>
    <div class="chipbar afiltre" id="fRole" role="group" aria-label="Rôle"></div>
    <div class="chipbar afiltre" id="fCat" role="group" aria-label="Catégorie"></div>
    <p class="note avide" id="accVide" hidden>Personne ne correspond à ces filtres.</p>
    <div id="nomDem"></div>
    <details class="anote"><summary>Qui peut faire quoi ?</summary><p>Un <b>responsable</b> crée et saisit les matchs de ses équipes (ou de toute une catégorie). Un <b>joueur</b>, un <b>supporter</b> ou un <b>dirigeant</b> ne peut saisir que les matchs où il est responsable score. Un <b>admin</b> gère tout. Les rôles se cumulent. Un nouveau compte est <b>supporter</b> : « Valider » choisit son rôle.</p></details>
    ${nouveaux.length ? `<div class="sec secwarn">Nouveaux comptes à confirmer · ${nouveaux.length}</div>
      <div class="alist">${nouveaux.map(row).join('')}</div>` : ''}
    ${GROUPS.map(([r, t]) => {
      // responsables : dans l'ordre des catégories (Admin › Catégories) ; dans une catégorie, ceux de toute la catégorie
      // d'abord, puis ceux d'équipes, par ordre alphabétique ; sans équipe à la fin. Les autres groupes : par nom
      // (catégories cachées comprises : l'ordre vient de la liste complète des équipes)
      const tout = (EQUIPES_BRUT || EQUIPES).slice().sort((a, b) => a.cat_ordre - b.cat_ordre || a.ordre - b.ordre);
      const ordreCats = [...new Set(tout.map(e => e.categorie))], catDe = n => (tout.find(e => e.id === n) || {}).categorie;
      const rangCat = p => { const i = [...(p.categories || []), ...teamsOf(p).map(catDe)].map(c => ordreCats.indexOf(c)).filter(x => x >= 0); return i.length ? Math.min(...i) : 999; };
      const deCat = p => (p.categories || []).some(c => ordreCats.indexOf(c) === rangCat(p)) ? 0 : 1;
      const l = data.filter(p => p.role === r && !p.a_confirmer)
        .sort((a, b) => (r === 'delegue' ? rangCat(a) - rangCat(b) || deCat(a) - deCat(b) : 0) || nameOf(a).localeCompare(nameOf(b), 'fr'));
      return l.length ? `<div class="sec${r === 'pending' ? ' secwarn' : ''}">${t} · ${l.length}</div><div class="alist">${l.map(row).join('')}</div>` : '';
    }).join('')}
    ${supprimes ? `<div class="sec">Comptes supprimés · ${supprimes}</div>
      <p class="note" style="margin:0 0 6px">Leur nom reste dans l’historique. <b>Rattacher</b> passe tout leur historique sur un compte recréé ; <b>Effacer</b> les retire définitivement.</p>
      <div class="alist">${deleted.map(p => `<div class="arow gone"><span class="pav">${initial(p)}</span><div class="who"><b>${esc(nameOf(p))}</b><small>${p.deleted_at ? 'Supprimé le ' + esc(new Date(p.deleted_at).toLocaleDateString('fr-FR')) : 'Compte supprimé'}</small></div><div class="gonebtns"><button type="button" class="amod" data-link="${esc(p.id)}">Rattacher</button><button type="button" class="amod danger" data-wipe="${esc(p.id)}">Effacer</button></div></div>`).join('')}</div>` : ''}
  </div>`;

  // la ligne (le nom) ouvre la fiche complète ; « Modifier » / « Valider » change les rôles tout de suite, dans une fenêtre
  const fiche = id => { location.hash = '#/admin/personne/' + id; };
  const modifier = id => {
    const p = data.find(x => x.id === id); if (!p) return;
    const st = rolesEtat(p, p.id === myId());
    let [pre, nm] = splitNom(p.nom);
    const dessine = () => {
      openSheet(`<h3 id="shTitle">${p.a_confirmer ? 'Nouveau compte' : 'Modifier'} : ${esc(nameOf(p))}</h3>
        <div class="frow2"><label class="field"><span>Prénom</span><input id="rqPre" value="${esc(pre)}" autocapitalize="words" autocomplete="off"></label><label class="field"><span>Nom</span><input id="rqNom" value="${esc(nm)}" autocapitalize="words" autocomplete="off"></label></div>
        ${nomAbrege(p.nom) ? '<p class="note nabr" style="margin:0 0 10px">Nom incomplet ? Corrige-le ici avant de valider.</p>' : ''}
        <p class="note" style="margin:0 0 8px">Les rôles se cumulent : par exemple responsable et joueur, ou admin et responsable des U18 B.</p>
        ${rolesEditeurHTML(st)}
        <div class="foot" style="margin-top:12px"><button class="fbtn primary" id="rqSave">${p.a_confirmer ? 'Valider le compte' : 'Enregistrer'}</button><button class="fbtn" id="rqFiche">Voir la fiche</button></div>`);
      rolesEditeurBind($('shBody'), st, dessine);
      $('rqPre').oninput = e => { pre = e.target.value; }; $('rqNom').oninput = e => { nm = e.target.value; };
      $('rqFiche').onclick = () => { closeSheet(); fiche(p.id); };
      $('rqSave').onclick = async () => {
        if (!nomOk(pre + ' ' + nm) || fmtNom(pre).length < 2 || fmtNom(nm).length < 2){ toast('Prénom et nom obligatoires'); return; }
        if (!st.roles.size){ toast('Choisis au moins un rôle'); return; }
        $('rqSave').disabled = true;
        const nom = fmtNom(pre) + ' ' + fmtNom(nm);
        let reconnu = false;
        if (nom !== p.nom || p.a_confirmer){
          const { data: upd, error } = await sb.from('profiles').update({ nom, a_confirmer: false }).eq('id', p.id).select('id,joueur');
          if (error || !upd || !upd.length){ $('rqSave').disabled = false; toast(isNetErr(error) ? 'Pas de réseau' : 'Modification refusée'); return; }
          reconnu = joueurReconnu(p, upd[0], st);
        }
        const refus = await rolesEnregistrer(p.id, st);
        if (refus){ $('rqSave').disabled = false; toast(refus); return; }
        if (st.me) await loadProfile().catch(() => {});
        people = null; delegues = null; closeSheet();
        toast((p.a_confirmer ? nom + ' validé' : nom !== p.nom ? nom + ' enregistré' : 'Rôles de ' + nom + ' enregistrés') + (reconnu ? ' · reconnu comme joueur' : ''));
        adminView();
      };
    };
    dessine();
  };
  view.querySelectorAll('[data-edit]').forEach(b => b.onclick = e => { e.stopPropagation(); modifier(b.dataset.edit); });
  view.querySelectorAll('.arow.atap').forEach(r => {
    r.onclick = () => fiche(r.dataset.uid);
    r.onkeydown = e => { if (e.key === 'Enter' || e.key === ' '){ e.preventDefault(); fiche(r.dataset.uid); } };
  });
  view.querySelectorAll('[data-link]').forEach(b => b.onclick = () => linkAccount(deleted.find(p => p.id === b.dataset.link)));
  view.querySelectorAll('[data-wipe]').forEach(b => b.onclick = () => {
    const old = deleted.find(p => p.id === b.dataset.wipe);
    askConfirm(`Effacer définitivement « ${nameOf(old)} » ?`,
      'Le compte disparaît de la page Accès. Les matchs, compos et actions qu’il avait saisis restent dans l’historique, avec son prénom et son nom. Impossible de le rattacher ensuite. C’est irréversible.',
      'Effacer définitivement', async () => {
        const { error } = await sb.rpc('effacer_compte', { p_id: old.id });
        if (error){ toast(isNetErr(error) ? 'Pas de réseau' : 'Effacement refusé'); return; }
        people = null; toast(`« ${nameOf(old)} » effacé définitivement`); adminView();
      });
  });
  renderAdminOnline();
  notifsAcces();
  nomDemandesAdmin(data);
  equipesDesJoueurs();
  // Filtres (Tristan, 25/10) : tuiles (tous / en ligne / notifs / à valider), rôle, catégorie et recherche se cumulent ;
  // les groupes vides disparaissent. Les comptes supprimés ne suivent que la recherche.
  const plat = t => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const lignes = () => [...view.querySelectorAll('.alist .arow[data-uid]')];
  const ROLES_F = [['admin', 'Admins'], ['responsable', 'Responsables'], ['dirigeant', 'Dirigeants'], ['joueur', 'Joueurs'], ['supporter', 'Supporters']];
  const pastilles = () => {
    const ls = lignes(), nb = f => ls.filter(f).length;
    $('fRole').innerHTML = [['', 'Tous']].concat(ROLES_F).map(([v, l]) => { const n = v ? nb(r => r.dataset.roles.split(' ').includes(v)) : 0;
      return v && !n ? '' : `<button type="button" data-fr="${v}" class="${accF.role === v ? 'on' : ''}" aria-pressed="${accF.role === v}">${l}${n ? `<small>${n}</small>` : ''}</button>`; }).join('');
    const cats = [...new Set(equipesToutes().map(e => e.categorie))].filter(c => nb(r => r.dataset.cats.split('|').includes(c)));
    $('fCat').innerHTML = cats.length ? [''].concat(cats).map(c => `<button type="button" data-fc="${esc(c)}" class="${accF.cat === c ? 'on' : ''}" aria-pressed="${accF.cat === c}">${c ? esc(c) + `<small>${nb(r => r.dataset.cats.split('|').includes(c))}</small>` : 'Toutes'}</button>`).join('') : '';
    $('fCat').hidden = !cats.length;
    $('fRole').querySelectorAll('[data-fr]').forEach(b => b.onclick = () => { accF.role = b.dataset.fr; appliquer(); });
    $('fCat').querySelectorAll('[data-fc]').forEach(b => b.onclick = () => { accF.cat = b.dataset.fc; appliquer(); });
  };
  const appliquer = () => {
    if (!$('accQ')) return;
    const q = plat(accQ).trim(), filtre = accF.statut || accF.role || accF.cat;
    view.querySelectorAll('.alist .arow').forEach(r => {
      const d = r.dataset;
      r.hidden = !d.uid ? !!filtre || (!!q && !plat(r.innerText).includes(q))
        : (!!q && !plat(d.q).includes(q))
          || (accF.statut === 'on' && d.on !== '1') || (accF.statut === 'notif' && d.notif !== '1') || (accF.statut === 'confirm' && d.confirm !== '1')
          || (!!accF.role && !d.roles.split(' ').includes(accF.role)) || (!!accF.cat && !d.cats.split('|').includes(accF.cat));
    });
    let visibles = 0;
    view.querySelectorAll('.alist').forEach(l => {
      const n = [...l.querySelectorAll('.arow')].filter(r => !r.hidden).length; visibles += n;
      l.hidden = !n;
      for (let s = l.previousElementSibling; s; s = s.previousElementSibling){ s.hidden = !n; if (s.classList.contains('sec')) break; }
    });
    $('accVide').hidden = visibles > 0;
    const ls = lignes();
    $('kOn').textContent = ls.filter(r => r.dataset.on === '1').length;
    $('kNotif').textContent = ls.filter(r => r.dataset.notif === '1').length;
    view.querySelectorAll('.akpi [data-fs]').forEach(b => { const on = (accF.statut || '') === b.dataset.fs; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
    pastilles();
  };
  accAppliquer = appliquer;
  view.querySelectorAll('.akpi [data-fs]').forEach(b => b.onclick = () => { accF.statut = accF.statut === b.dataset.fs ? '' : b.dataset.fs; appliquer(); });
  $('accQ').oninput = e => { accQ = e.target.value; appliquer(); };
  appliquer();

  // Rattacher un compte supprimé à un compte existant
  function linkAccount(old){
    const cands = data.slice().sort((a, b) => nameOf(a).localeCompare(nameOf(b), 'fr'));
    openSheet(`<h3 id="shTitle">Rattacher « ${esc(nameOf(old))} »</h3>
      <p>Choisis le nouveau compte de cette personne. Les matchs créés, compos saisies, actions et délégations de l’ancien compte lui seront transférés.</p>
      <input id="lkQ" class="dpq" type="search" placeholder="Rechercher un nom…" autocomplete="off">
      <div class="alist dplist" id="lkList"></div>
      <button class="cancel" id="lkNo">Annuler</button>`);
    const q = $('lkQ'), list = $('lkList');
    const drawList = () => {
      const w = sansAccent(q.value).split(/\s+/).filter(Boolean);
      const f = cands.filter(p => w.every(x => sansAccent(nameOf(p) + ' ' + (p.email||'')).includes(x)));
      list.innerHTML = f.map(p => `<button type="button" class="arow dprow" data-to="${esc(p.id)}"><div class="who"><b>${esc(nameOf(p))}</b><small>${esc(p.email || '')}</small></div></button>`).join('') || '<div class="empty">Aucun compte ne correspond.</div>';
      list.querySelectorAll('[data-to]').forEach(b => b.onclick = () => {
        const to = cands.find(p => p.id === b.dataset.to);
        askConfirm(`Rattacher à ${nameOf(to)} ?`,
          `Tout l’historique de « ${nameOf(old)} » (compte supprimé) passera sur le compte de ${nameOf(to)}, puis l’ancienne fiche sera effacée. Les droits de ${nameOf(to)} ne changent pas. C’est définitif.`,
          'Rattacher', async () => {
            const { data: r, error } = await sb.rpc('rattacher_compte', { p_ancien: old.id, p_nouveau: to.id });
            if (error){ toast(isNetErr(error) ? 'Pas de réseau' : 'Rattachement refusé'); return; }
            const n = (r.matchs||0) + (r.compos||0) + (r.delegations||0) + (r.actions||0);
            people = null; delegues = null;
            toast(n ? `Historique transféré à ${nameOf(to)} (${r.actions||0} action${r.actions>1?'s':''}, ${r.matchs||0} match${r.matchs>1?'s':''} créé${r.matchs>1?'s':''})` : `Rattaché à ${nameOf(to)} (aucun historique à transférer)`);
            adminView();
          });
      });
    };
    q.oninput = drawList; drawList();
    $('lkNo').onclick = closeSheet;
  }
}

// ---------- Admin › Fiche d'une personne : infos, activité, rôles cumulés, mot de passe ----------
// rôles cumulés en pastilles ; responsable : ses catégories entières puis ses autres équipes
function respTexte(p){
  const cats = Array.isArray(p.categories) ? p.categories : [];
  const dans = dansCatsDe(new Set(cats));
  const seules = (p.equipes || []).filter(n => !dans.has(n));
  // équipes à part, regroupées par catégorie (cachées comprises) : « Senior M B, C · U13 A »
  const parCat = [...new Set(equipesToutes().map(e => e.categorie))].map(c => {
    const l = equipesDeCat(c).filter(e => seules.includes(e.id));
    return !l.length ? '' : l.length === 1 ? l[0].nom : c + ' ' + l.map(e => e.court).join(', ');
  }).filter(Boolean);
  return [...cats.map(c => 'tout ' + c), ...parCat].join(' · ') || 'aucune équipe';
}
function rolesBadges(p){
  if (p.role === 'pending') return '<span class="rbadge r-pending">En attente</span>';
  return rolesDe(p).map(r => `<span class="rbadge r-${r === 'responsable' ? 'delegue' : r}">${r === 'admin' ? 'Admin'
    : r === 'responsable' ? 'Responsable · ' + esc(respTexte(p)) : esc((ROLES_LISTE.find(x => x[0] === r) || [r, r])[1])}</span>`).join('');
}
// Éditeur des rôles cumulables, partagé par la fiche et la fenêtre « Modifier » de la page Accès :
// st = { roles, cats (catégories entières), eqs (équipes choisies en plus, hors catégories cochées), me }
// toutes les équipes, catégories cachées comprises (on peut nommer un responsable avant de montrer sa catégorie)
const equipesToutes = () => (EQUIPES_BRUT || EQUIPES).slice().sort((a, b) => a.cat_ordre - b.cat_ordre || a.ordre - b.ordre);
const equipesDeCat = c => equipesToutes().filter(e => e.categorie === c);
const dansCatsDe = cats => new Set(equipesToutes().filter(e => cats.has(e.categorie)).map(e => e.id));
const rolesEtat = (p, me) => { const cats = new Set(p.categories || []); return { roles: new Set(rolesDe(p)), cats, eqs: new Set((p.equipes || []).filter(n => !dansCatsDe(cats).has(n))), me }; };
function rolesEditeurHTML(st){
  const resp = st.roles.has('admin') || st.roles.has('responsable'), inclus = dansCatsDe(st.cats);
  return `<div class="rmulti" role="group" aria-label="Rôles">${ROLES_LISTE.map(([v, l]) => `<button type="button" data-r="${v}" class="${st.roles.has(v) ? 'on' : ''}" aria-pressed="${st.roles.has(v)}"${st.me && v === 'admin' ? ' disabled title="Tu ne peux pas retirer ton propre rôle admin"' : ''}>${l}</button>`).join('')}</div>
    <small class="note">${st.roles.has('admin') ? 'Admin : gère toutes les équipes, les accès et les classements.' : st.roles.has('responsable') ? 'Responsable : crée et saisit les matchs des équipes choisies ci-dessous.' : 'Sans rôle admin ou responsable, il saisit seulement les matchs où il est responsable score.'}</small>
    ${resp ? `<div class="field" style="margin-top:12px"><span>Responsable de</span>
      <small style="margin:0 0 8px">Toute une catégorie : il gère aussi les équipes ajoutées plus tard dans cette catégorie.</small>
      ${[...new Set(equipesToutes().map(e => e.categorie))].map(c => `<div class="eqcat"><div class="ecath"><small>${esc(c)}</small><button type="button" class="catall${st.cats.has(c) ? ' on' : ''}" data-cat="${esc(c)}" aria-pressed="${st.cats.has(c)}">${st.cats.has(c) ? '✓ Toute la catégorie' : 'Toute la catégorie'}</button></div>
        <div class="eqpick">${equipesDeCat(c).map(e => { const n = e.id, on = inclus.has(n) || st.eqs.has(n); return `<button type="button" data-e="${n}" class="${on ? 'on' : ''}" aria-pressed="${on}"${inclus.has(n) ? ' disabled' : ''}><b>${esc(e.court)}</b><small>${esc(e.nom)}</small></button>`; }).join('')}</div></div>`).join('')}</div>` : ''}`;
}
function rolesEditeurBind(root, st, redraw){
  root.querySelectorAll('[data-r]').forEach(b => b.onclick = () => { const v = b.dataset.r; st.roles.has(v) ? st.roles.delete(v) : st.roles.add(v); redraw(); });
  root.querySelectorAll('[data-cat]').forEach(b => b.onclick = () => { const c = b.dataset.cat; st.cats.has(c) ? st.cats.delete(c) : st.cats.add(c); equipesDeCat(c).forEach(e => st.eqs.delete(e.id)); redraw(); });
  root.querySelectorAll('[data-e]').forEach(b => b.onclick = () => { const n = +b.dataset.e; st.eqs.has(n) ? st.eqs.delete(n) : st.eqs.add(n); redraw(); });
}
// renommé par un admin : la base vient peut-être de le reconnaître comme joueur de nos compos (profiles_joueur_reconnu,
// supporter → joueur) ; on garde ce rôle au lieu de le retirer en enregistrant les rôles cochés juste après
function joueurReconnu(avant, apres, st){
  if (!apres || !apres.joueur || avant.joueur) return false;
  st.roles.delete('supporter'); st.roles.add('joueur'); return true;
}
// enregistre les rôles ; renvoie le message à afficher en cas de refus, sinon null
async function rolesEnregistrer(id, st){
  const resp = st.roles.has('admin') || st.roles.has('responsable');
  const { error } = await sb.rpc('admin_roles', { p_id: id, p_roles: [...st.roles], p_equipes: resp ? [...st.eqs] : [], p_categories: resp ? [...st.cats] : [] });
  return !error ? null : isNetErr(error) ? 'Pas de réseau' : /propre rôle admin/.test(error.message) ? 'Tu ne peux pas retirer ton propre rôle admin' : /dernier admin/.test(error.message) ? 'Impossible : c’est le dernier admin' : 'Rôles refusés';
}
async function personneView(id){
  if (!isAdmin()){ location.hash = '#/compte'; return; }
  const tok = route.cur;
  if (!view.querySelector('.fiche')) view.innerHTML = `<div class="acc">${adminTabs('acces')}<div class="loading">Chargement…</div></div>`;
  const { data: F, error } = await sb.rpc('admin_profil', { p_id: id });
  if (route.cur !== tok) return;
  if (error || !F){ view.innerHTML = `<div class="acc">${adminTabs('acces')}<div class="empty">${isNetErr(error) ? 'Pas de réseau.' : 'Compte introuvable (ou supprimé).'}</div><a class="link" href="#/admin">← Accès</a></div>`; return; }
  const me = F.id === myId();
  const nameOf = p => p.nom || p.email || 'Sans nom';
  const jour = d => d ? new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) : '—';
  const jourHeure = d => d ? new Date(d).toLocaleString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'jamais';
  const plur = (n, w) => `${n} ${w}${n > 1 ? 's' : ''}`;
  // éditeur : rôles cochés, catégories entières, équipes à part (celles des catégories cochées sont comprises)
  const st = rolesEtat(F, me);
  let [pre, nm] = splitNom(F.nom);
  let joueur = F.joueur || '';
  const tous = joueursClub((lsGet('asm-stats', null) || {}).ms);
  const STATUT = { prevu: 'à venir', direct: 'en direct', termine: 'terminé' };
  const D = F.demandes || {}, N = F.notifs || {};
  const ligne = (t, v) => `<div><dt>${t}</dt><dd>${v}</dd></div>`;

  const draw = () => {
    view.innerHTML = `<div class="acc fiche">${adminTabs('acces')}
      <div class="acctop"><h1>Fiche</h1><a class="link" href="#/admin">← Accès</a></div>
      <section class="card">
        <div class="phead"><span class="pav">${esc(nameOf(F).trim().charAt(0).toUpperCase())}</span><div class="who"><b>${esc(nameOf(F))}${me ? ' <small>(toi)</small>' : ''}</b><small>${esc(F.email || '')}</small>
          <span class="rbadges">${rolesBadges(F)}</span>${F.joueur ? `<span class="ajoueur">⚽ ${esc(F.joueur)}</span>` : ''}</div></div>
        <dl class="fdl">
          ${ligne('Inscrit le', esc(jour(F.inscrit_le)))}
          ${ligne('Dernière connexion', esc(jourHeure(F.derniere_connexion)))}
          ${ligne('Adresse e-mail', F.email_confirme ? 'confirmée' : 'pas encore confirmée')}
          ${ligne('Conditions d’utilisation', F.cgu_at ? 'acceptées le ' + esc(jour(F.cgu_at)) + (F.cgu_version ? ' (version du ' + esc(new Date(F.cgu_version).toLocaleDateString('fr-FR')) + ')' : '') : 'pas encore acceptées')}
          ${F.mdp_a_changer ? ligne('Mot de passe', 'réinitialisé : à changer à la prochaine connexion') : ''}
        </dl>
      </section>
      <section class="card">
        <h2 class="fh">Identité</h2>
        <div class="frow2"><label class="field"><span>Prénom</span><input id="fiPre" value="${esc(pre)}" autocapitalize="words"></label><label class="field"><span>Nom</span><input id="fiNom" value="${esc(nm)}" autocapitalize="words"></label></div>
        <label class="field"><span>Joueur dans les compos</span><input id="fiJoueur" list="fiJoueurs" value="${esc(joueur)}" placeholder="Aucun (nom tel qu’écrit dans les compos)" autocomplete="off">
          <datalist id="fiJoueurs">${tous.map(j => `<option value="${esc(j.name)}">`).join('')}</datalist><small>Pour « Mes stats » dans son compte et ses actions mises en avant.</small></label>
      </section>
      <section class="card">
        <h2 class="fh">Activité</h2>
        <dl class="fdl">
          ${ligne('Responsable score', F.rs_total ? `${plur(F.rs_total, 'match')}${F.rs_termines !== F.rs_total ? ` (${F.rs_termines} terminé${F.rs_termines > 1 ? 's' : ''})` : ''}` : 'aucun match')}
          ${F.rs_dernier ? ligne('Dernier match saisi', esc(jour(F.rs_dernier))) : ''}
          ${ligne('Demandes « responsable score »', (D.attente || D.acceptee || D.refusee) ? [D.attente && `${D.attente} en attente`, D.acceptee && `${D.acceptee} acceptée${D.acceptee > 1 ? 's' : ''}`, D.refusee && `${D.refusee} refusée${D.refusee > 1 ? 's' : ''}`].filter(Boolean).join(', ') : 'aucune')}
          ${ligne('Matchs créés', F.matchs_crees || 0)}
          ${ligne('Compos saisies', F.compos_saisies || 0)}
          ${ligne('Actions saisies', `${F.actions_saisies || 0} <small>(buts, cartons, remplacements)</small>`)}
          ${ligne('Notifications', N.appareils ? `${plur(N.appareils, 'téléphone')}${(N.equipes || []).length ? ' · ' + esc(teamsText(N.equipes)) : ''}` : 'pas abonné')}
        </dl>
        ${(F.rs_matchs || []).length ? `<details class="fmatchs"><summary>Ses matchs comme responsable score</summary>${F.rs_matchs.map(m => `<a href="#/match/${esc(m.id)}"><span>${esc(new Date(m.kickoff).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }))} · ${esc(teamLetter(m.equipe))}</span><b>${esc(m.home_name)} – ${esc(m.away_name)}</b><small>${esc(STATUT[m.status] || m.status)}</small></a>`).join('')}</details>` : ''}
      </section>
      <section class="card">
        <h2 class="fh">Rôles</h2>
        <p class="note" style="margin:0 0 8px">Les rôles se cumulent : par exemple responsable et joueur, ou admin et responsable des U18 B.</p>
        ${rolesEditeurHTML(st)}
        ${F.a_confirmer ? '<p class="note" style="margin:8px 0 0">Nouveau compte : choisis ses rôles puis valide.</p>' : ''}
        <div class="foot" style="margin-top:12px"><button class="fbtn primary" id="fiSave">${F.a_confirmer ? 'Valider le compte' : 'Enregistrer'}</button><a class="fbtn" href="#/admin">Retour</a></div>
      </section>
      <section class="card">
        <h2 class="fh">Mot de passe</h2>
        <p class="note" style="margin:0 0 10px">S’il l’a oublié : l’appli lui crée un mot de passe provisoire, que tu lui transmets ; elle lui demande d’en choisir un nouveau dès sa prochaine connexion.</p>
        <button type="button" class="fbtn" id="fiMdp" style="width:100%">Réinitialiser le mot de passe</button>
      </section>
      ${me ? '' : '<button class="link danger-link" id="fiDel" style="width:100%;margin-top:4px">Supprimer ce compte</button>'}
    </div>`;
    rolesEditeurBind(view, st, draw);
    $('fiPre').oninput = e => { pre = e.target.value; }; $('fiNom').oninput = e => { nm = e.target.value; };
    $('fiJoueur').oninput = e => { joueur = e.target.value; };
    $('fiSave').onclick = enregistrer;
    $('fiMdp').onclick = () => askConfirm('Réinitialiser le mot de passe ?',
      `L’appli va créer un mot de passe provisoire pour ${nameOf(F)} (connexion avec ${F.email || 'aucune adresse'}). Tu devras le lui transmettre ; à sa prochaine connexion, l’appli lui demandera d’en choisir un nouveau.`,
      'Réinitialiser', async () => {
        const { data: provisoire, error } = await sb.rpc('admin_reset_mdp', { p_id: F.id });
        if (error){ toast(isNetErr(error) ? 'Pas de réseau' : /e-mail/.test(error.message) ? 'Ce compte n’a pas d’adresse e-mail' : 'Réinitialisation refusée'); return; }
        F.mdp_a_changer = true; draw(); mdpProvisoire(nameOf(F), provisoire);
      });
    if ($('fiDel')) $('fiDel').onclick = () => askConfirm('Supprimer le compte de ' + nameOf(F) + ' ?',
      'Cette personne ne pourra plus se connecter. Les matchs et actions qu’elle a saisis restent dans l’historique, avec son nom. Cette suppression est définitive.',
      'Supprimer le compte', async () => {
        const { error } = await sb.rpc('supprimer_compte', { p_id: F.id });
        if (error){ toast(/dernier admin/.test(error.message) ? 'Impossible : c’est le dernier admin' : 'Suppression refusée'); return; }
        people = null; toast('Compte supprimé'); location.hash = '#/admin';
      });
  };

  async function enregistrer(){
    if (!nomOk(pre + ' ' + nm) || fmtNom(pre).length < 2 || fmtNom(nm).length < 2){ toast('Prénom et nom obligatoires'); return; }
    if (!st.roles.size){ toast('Choisis au moins un rôle'); return; }
    $('fiSave').disabled = true;
    const nom = fmtNom(pre) + ' ' + fmtNom(nm);
    let reconnu = false;
    if (nom !== F.nom || F.a_confirmer){
      const { data: upd, error } = await sb.from('profiles').update({ nom, a_confirmer: false }).eq('id', F.id).select('id,joueur');
      if (error || !upd || !upd.length){ $('fiSave').disabled = false; toast(isNetErr(error) ? 'Pas de réseau' : 'Modification refusée'); return; }
      reconnu = joueurReconnu(F, upd[0], st);
    }
    const refus = await rolesEnregistrer(F.id, st);
    if (refus){ $('fiSave').disabled = false; toast(refus); return; }
    if ((joueur || '').trim() !== (F.joueur || '')) await sb.rpc('lier_joueur', { p_user: F.id, p_nom: joueur.trim() || null });
    if (me) await loadProfile().catch(() => {});
    people = null; delegues = null;
    toast((F.a_confirmer ? nameOf({ nom }) + ' validé' : 'Fiche de ' + nameOf({ nom }) + ' enregistrée') + (reconnu ? ' · reconnu comme joueur' : ''));
    personneView(F.id);
  }
  draw();
}

// Mot de passe réinitialisé par un admin (c'est l'adresse e-mail) : il faut en choisir un nouveau avant de continuer
function mdpView(){
  view.innerHTML = `<form class="card" id="mdpF">
    <h1>Choisis un nouveau mot de passe</h1>
    <p class="sub">Un administrateur du club a réinitialisé ton mot de passe. Choisis-en un nouveau pour continuer.</p>
    <label class="field"><span>Nouveau mot de passe</span><input id="mdp1" type="password" required minlength="8" autocomplete="new-password"><small>8 caractères minimum, autre que ton adresse e-mail.</small></label>
    <label class="field"><span>Confirme-le</span><input id="mdp2" type="password" required minlength="8" autocomplete="new-password"></label>
    <div class="foot" style="margin-top:4px"><button class="fbtn primary" id="mdpGo">Enregistrer</button></div>
    <button type="button" class="link" id="mdpOut" style="width:100%;margin-top:10px">Se déconnecter</button>
  </form>`;
  $('mdpOut').onclick = async () => { await sb.auth.signOut(); session = null; profile = null; lsSet('asm-profile', null); renderAcct(); location.hash = '#/'; route(); };
  $('mdpF').onsubmit = async ev => {
    ev.preventDefault();
    const a = $('mdp1').value, b = $('mdp2').value;
    if (a.length < 8){ toast('8 caractères minimum'); return; }
    if (a !== b){ toast('Les deux mots de passe ne sont pas identiques'); return; }
    if (session && session.user && a.trim().toLowerCase() === String(session.user.email || '').toLowerCase()){ toast('Choisis autre chose que ton adresse e-mail'); return; }
    $('mdpGo').disabled = true;
    const { error } = await sb.auth.updateUser({ password: a });
    if (error){ $('mdpGo').disabled = false; toast(isNetErr(error) ? 'Pas de réseau' : /different|différent|same/i.test(error.message) ? 'Choisis un mot de passe différent de l’ancien' : 'Mot de passe refusé : ' + error.message); return; }
    await sb.rpc('mdp_change_fait');
    profile = { ...profile, mdp_a_changer: false }; lsSet('asm-profile', profile);
    toast('Mot de passe changé');
    if (location.hash === '#/' || location.hash === '') route(); else location.hash = '#/';
  };
}

// ---------- Notifications de buts ----------
const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
// Guide : faire apparaître les notifications en pop-up en haut de l'écran (réglage du téléphone, le site ne peut pas le faire)
function popupGuideHTML(){
  const samsung = /samsung|SM-/i.test(navigator.userAgent);
  const nomAppli = isStandalone() ? '« AS Mésanger »' : '« Chrome »';
  const guideAndroid = `<ol>
      <li><b>Le plus simple :</b> quand tu reçois une notif de l’appli, fais un <b>appui long</b> dessus, puis choisis <b>« Par défaut »</b> ou <b>« Alerte »</b> (pas « Silencieux »).</li>
      <li>Touche ensuite <b>⚙️ Paramètres</b> (ou « Toutes les catégories ») et active <b>« Afficher en pop-up »</b>${samsung ? ' (sur Samsung : <b>« Notifications flottantes »</b>, style <b>« Bannière »</b>)' : ' / « Pop-up à l’écran »'}.</li>
      <li>Sinon : <b>Paramètres du téléphone → Applications → ${nomAppli} → Notifications</b>${isStandalone() ? '' : ' → <b>Sites</b> → asm-live.vercel.app'}, puis active le pop-up et le son.</li>
    </ol>`;
  const guideIOS = `<ol>
      <li>Ouvre <b>Réglages → Notifications → AS Mésanger</b>.</li>
      <li>Active <b>« Autoriser les notifications »</b> et coche <b>« Bannières »</b>.</li>
      <li>Style des bannières : <b>« Temporaire »</b> (ou <b>« Persistant »</b> pour qu’elle reste jusqu’à ce que tu la touches). Active aussi <b>« Sons »</b>.</li>
      <li>En mode <b>Concentration</b> (Ne pas déranger, Sommeil…), ajoute AS Mésanger aux applis autorisées.</li>
    </ol>`;
  return `<details class="popguide"><summary>📲 Les voir en pop-up en haut de l’écran</summary>
    <p>C’est le téléphone qui décide d’afficher les notifs en haut de l’écran. Ça se règle une seule fois :</p>
    ${isIOS ? '<p class="pgt">Sur iPhone</p>' + guideIOS : '<p class="pgt">Sur Android</p>' + guideAndroid}
    <details class="pgautre"><summary>${isIOS ? 'Sur Android' : 'Sur iPhone'}</summary>${isIOS ? guideAndroid : guideIOS}</details>
    <p>Ensuite, une fois abonné, touche <b>« Envoyer une notification d’essai »</b> (en bas de cette fenêtre) pour vérifier qu’elle apparaît bien en haut.</p></details>`;
}
const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
function b64ToBytes(b64){ const p = '='.repeat((4 - b64.length % 4) % 4); const s = atob((b64 + p).replace(/-/g,'+').replace(/_/g,'/')); return Uint8Array.from(s, c => c.charCodeAt(0)); }
async function saveFollow(teams, admin){
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!teams.length && !admin){
    if (sub){ const j = sub.toJSON(); await sb.rpc('push_subscribe', {p_endpoint:j.endpoint, p_p256dh:j.keys.p256dh, p_auth:j.keys.auth, p_equipes:[]}); await sub.unsubscribe(); }
    lsSet('asm-follow', []); return true;
  }
  if (Notification.permission !== 'granted'){
    const p = await Notification.requestPermission();
    if (p !== 'granted') return false;
  }
  if (!sub) sub = await reg.pushManager.subscribe({userVisibleOnly:true, applicationServerKey: b64ToBytes(VAPID_PUBLIC)});
  const j = sub.toJSON();
  const { error } = await sb.rpc('push_subscribe', {p_endpoint:j.endpoint, p_p256dh:j.keys.p256dh, p_auth:j.keys.auth, p_equipes:teams, p_admin:!!admin});
  if (error) throw error;
  lsSet('asm-follow', teams); return true;
}
function openBell(preselect){
  if (!pushSupported() || (isIOS && !isStandalone())){
    openSheet(`<h3 id="shTitle">Notifications de buts</h3>
      <p>${isIOS ? 'Sur iPhone, les notifications marchent seulement depuis l’appli installée : touche <b>Partager</b> puis <b>Sur l’écran d’accueil</b>, ouvre l’appli depuis l’icône, puis reviens sur cette cloche.' : 'Ce navigateur ne permet pas les notifications. Essaie avec Chrome, ou installe l’appli sur l’écran d’accueil.'}</p>
      <button class="fbtn primary" id="bOk" style="width:100%">Compris</button>`);
    $('bOk').onclick = closeSheet; return;
  }
  const cur = new Set(lsGet('asm-follow', []));
  if (preselect && !exceptionnelle(preselect) && !cur.size) cur.add(preselect);
  const denied = Notification.permission === 'denied';
  openSheet(`<h3 id="shTitle">Notifications de buts</h3>
    <p>Reçois une notification à chaque but et chaque carton des équipes choisies, à la sortie des convocations et pour la compo 15 min avant le match, même appli fermée.</p>
    ${denied ? '<div class="msg err">Les notifications sont bloquées pour ce site. Autorise-les dans les réglages du téléphone (ou du navigateur), puis reviens ici.</div>' : ''}
    <div class="msg" id="bState">Vérification de ce téléphone…</div>
    <div class="follow">${catsN().map(c => `<div class="fcat">${esc(c)}</div>` + catTeamsN(c).map(n => `<label class="fl"><input type="checkbox" value="${n}"${cur.has(n)?' checked':''}><span>${esc(teamLabel(n))}</span></label>`).join('')).join('')}</div>
    ${EQUIPES.some(e => e.exceptionnelle) ? `<p class="note" style="margin:6px 0 0">Matchs exceptionnels (${esc(teamsText(EQUIPES.filter(e => e.exceptionnelle).map(e => e.id)))}) : envoyés à tous ceux qui suivent au moins une équipe.</p>` : ''}
    ${isAdmin() ? `<label class="fl fladmin"><input type="checkbox" id="bAdmin"${lsGet('asm-follow-admin', false) ? ' checked' : ''}><span>👤 Nouveaux comptes à valider <small>(admins)</small></span></label>` : ''}
    <div class="foot" style="margin-top:12px"><button class="fbtn primary" id="bSave">Enregistrer</button><button class="fbtn" id="bNo">Annuler</button></div>
    ${popupGuideHTML()}
    <button class="link" id="bTest" hidden style="width:100%">Envoyer une notification d’essai</button>`);
  $('bNo').onclick = closeSheet;
  // État réel, lu dans la base (et non dans la mémoire du téléphone)
  pushState().then(st => {
    const el = $('bState'); if (!el) return;
    const parts = [];
    if (st.teams.length) parts.push('les buts de : ' + teamsText(st.teams));
    if (st.admin) parts.push('les nouveaux comptes à valider');
    el.textContent = parts.length ? 'Ce téléphone reçoit ' + parts.join(' et ') + '.' : 'Ce téléphone n’est pas encore abonné.';
    lsSet('asm-follow', st.teams); lsSet('asm-follow-admin', st.admin); renderBell();
    if ($('bAdmin')) $('bAdmin').checked = st.admin;
    if (st.sub && parts.length) $('bTest').hidden = false;
  }).catch(() => { const el = $('bState'); if (el) el.textContent = navigator.onLine ? 'État inconnu.' : 'Pas de réseau.'; });
  $('bTest').onclick = async () => { const st = await pushState(); toast(await sendTestPush(st.sub) ? 'Notification d’essai envoyée' : 'L’envoi d’essai a échoué'); };
  $('bSave').onclick = async () => {
    const teams = [...$('shBody').querySelectorAll('.follow input:checked')].map(i => +i.value);
    const admin = !!($('bAdmin') && $('bAdmin').checked);
    $('bSave').disabled = true;
    try{
      const ok = await saveFollow(teams, admin);
      if (!ok){ closeSheet(); renderBell(); toast('Notifications refusées'); return; }
      const st = await pushState();
      closeSheet(); renderBell();
      if (!teams.length && !admin){ toast('Notifications désactivées'); return; }
      if (st.teams.length !== teams.length || st.admin !== admin){ toast('Échec : l’abonnement n’a pas été enregistré'); return; }
      toast(await sendTestPush(st.sub) ? 'Activé : tu vas recevoir une notification d’essai' : 'Abonné, mais l’essai n’est pas arrivé');
    }catch(e){ console.error(e); $('bSave').disabled = false; toast(navigator.onLine ? 'Impossible d’activer : ' + (e && e.message || e) : 'Pas de réseau'); }
  };
}
async function pushState(){
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription();
  if (!sub) return { sub: null, teams: [], admin: false };
  const { data, error } = await sb.rpc('push_status', { p_endpoint: sub.endpoint });
  if (error) throw error;
  return { sub, teams: (data && data.equipes) || [], admin: !!(data && data.admin) };
}
async function sendTestPush(sub){
  if (!sub) return false;
  try{
    const r = await fetch('api/test-push', { method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({ subscription: sub.toJSON() }) });
    return r.ok;
  }catch(e){ return false; }
}
function renderBell(){ const b = $('bell'); if (b) b.classList.toggle('on', lsGet('asm-follow', []).length > 0 || !!lsGet('asm-follow-admin', false)); }
$('bell').onclick = () => openBell(homeF.team || 0);
// Thème : Auto (suit le téléphone) → Jour → Sombre
const THEMES = {
  auto: ['Auto (suit le téléphone)', '<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 0 0 18z" fill="currentColor"/>'],
  light: ['Jour', '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'],
  dark: ['Sombre', '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>'],
};
function applyTheme(t, say){
  if (!THEMES[t]) t = 'auto';
  if (t === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t;
  const b = $('themeBtn');
  b.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${THEMES[t][1]}</svg>`;
  b.title = b.ariaLabel = 'Thème : ' + THEMES[t][0];
  if (say) toast('Thème : ' + THEMES[t][0]);
}
applyTheme(lsGet('asm-theme', 'auto'));
$('themeBtn').onclick = () => {
  const order = ['auto', 'light', 'dark'];
  const t = order[(order.indexOf(lsGet('asm-theme', 'auto')) + 1) % 3];
  lsSet('asm-theme', t); applyTheme(t, true);
};
renderBell();

// ---------- Présence : qui est sur le site en ce moment ----------
// Chaque visiteur signale seulement la page ouverte et s'il est connecté (pas de nom, pas d'adresse).
const presKey = uuid();
let presCh = null, presReady = false, presState = {};
const presHooks = new Set();   // pages qui suivent la présence (bandeau « saisit aussi ce match »)
function presPage(){
  const [p, a] = (location.hash.replace(/^#\/?/, '') || '').split('/');
  return p === 'match' || p === 'gerer' ? 'match:' + a : (p || 'accueil');
}
function presTrack(){
  if (!presCh || !presReady) return;
  // sur la page « Gérer » : le match et le prénom, pour prévenir les autres personnes qui saisissent le même match
  const [p, a] = (location.hash.replace(/^#\/?/, '') || '').split('/');
  const gerer = p === 'gerer' ? a : null;
  presCh.track({ page: presPage(), compte: !!session, uid: myId(), gerer, nom: gerer && profile ? profile.nom || null : null }).catch(() => {});
}
function startPresence(){
  presCh = sb.channel('en-ligne', { config: { presence: { key: presKey } } });
  presCh.on('presence', { event: 'sync' }, () => { presState = presCh.presenceState(); renderOnline(); presHooks.forEach(f => { try{ f(); }catch(e){} }); });
  presCh.subscribe(st => { if (st === 'SUBSCRIBED'){ presReady = true; presTrack(); } });
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') presTrack(); });
// personnes en ligne : un même compte ouvert sur plusieurs écrans (téléphone + ordinateur) ne compte qu'une fois
function onlineCount(){
  const metas = Object.values(presState).map(a => (a && a[0]) || {});
  const comptes = new Set(metas.filter(m => m.compte).map(m => m.uid || '?')).size;
  return { n: comptes + metas.filter(m => !m.compte).length, comptes };
}
function renderOnline(){
  const b = $('online'); if (!b) return;
  b.hidden = !isAdmin();
  b.querySelector('span').textContent = onlineCount().n || '…';
  if (document.body.classList.contains('open') && $('onlineList')) $('onlineList').innerHTML = onlineHTML();
  renderAdminOnline();
}
function pageLabel(p){
  if (!p) return 'Autre';
  if (p.startsWith('match:')){
    const m = [...((lsGet('asm-home', null) || {}).matches || []), ...presMatches].find(x => x.id === p.slice(6));
    return m ? '⚽ ' + teamName(m, 'H') + ' – ' + teamName(m, 'A') : '⚽ un match';
  }
  return ({ accueil: 'Accueil', classements: 'Classements', stats: 'Stats joueurs', compte: 'Mon compte', admin: 'Accès', connexion: 'Connexion', nouveau: 'Nouveau match' })[p] || p;
}
// comptes en ligne : uid → pages ouvertes
function onlineUsers(){
  const u = new Map();
  Object.values(presState).forEach(a => (a || []).forEach(m => { if (m && m.uid){ if (!u.has(m.uid)) u.set(m.uid, new Set()); u.get(m.uid).add(m.page); } }));
  return u;
}
// ---------- Mesure d'audience anonyme (identifiant tiré au hasard, gardé sur l'appareil) ----------
let visiteOuverte = false;
function noterVisite(page){
  // les admins ne sont pas comptés : la base exclut l'appareil au premier passage connecté en admin, puis l'appli n'envoie plus rien
  if (!sb || lsGet('asm-vid-exclu', false)) return;
  let id = lsGet('asm-vid', null);
  if (!id){ id = (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12)).toLowerCase(); lsSet('asm-vid', id); }
  const ouverture = !visiteOuverte; visiteOuverte = true;
  const admin = isAdmin();
  sb.rpc('noter_visite', { p_visiteur: id, p_page: (page || 'accueil').replace(/[^a-z]/g, '') || 'accueil', p_ouverture: ouverture })
    .then(({ error }) => { if (admin && !error) lsSet('asm-vid-exclu', true); }, () => {});
}
// onglets de l'espace admin (onglet « Admin » du menu, visible des seuls admins)
const ADMIN_ONGLETS = [['acces', '#/admin', '👥 Accès'], ['categories', '#/admin/categories', '🗂️ Catégories'], ['arbitres', '#/officiels', '🟨 Arbitres'], ['pubs', '#/admin/publications', '📣 Publications'], ['stats', '#/admin/stats', '📊 Statistiques']];
const adminTabs = cur => `<div class="seg admtabs" role="tablist">${ADMIN_ONGLETS.map(([k, h, l]) => `<a href="${h}" class="${cur === k ? 'on' : ''}" role="tab" aria-selected="${cur === k}">${l}</a>`).join('')}</div>`;

// ---------- Admin › Catégories : montrer ou cacher chaque catégorie sur tout le site, l'anonymiser ----------
// Une ligne par catégorie (toutes ses équipes ensemble) ; fonction admin_categorie de la base (supabase/categories-admin.sql).
async function categoriesView(){
  if (!isAdmin()){ location.hash = '#/compte'; return; }
  const tok = route.cur;
  if (!view.querySelector('.catadm')) view.innerHTML = `<div class="acc">${adminTabs('categories')}<div class="loading">Chargement…</div></div>`;
  const { data, error } = await sb.from('equipes').select('*').order('cat_ordre').order('ordre');
  if (route.cur !== tok) return;
  if (error || !data || !data.length){ view.innerHTML = `<div class="acc">${adminTabs('categories')}<div class="empty">${isNetErr(error) ? 'Pas de réseau.' : 'Impossible de charger les catégories.'}</div></div>`; return; }
  // le reste du site suit tout de suite (pastilles, matchs, stats)
  lsSet('asm-equipes', data); setEquipes(data);
  const cats = [...new Set(data.map(e => e.categorie))];
  const etat = (l, k) => l.every(e => e[k]) ? 'on' : l.some(e => e[k]) ? 'mixte' : 'off';
  // équipes de la catégorie en court (« A · B · C · D ») ; rien si l'équipe porte le nom de la catégorie (U11, Loisirs…)
  const equipesCourt = (c, l) => l.length === 1 && l[0].nom === c ? '' : l.map(e => e.nom.startsWith(c + ' ') ? e.nom.slice(c.length + 1) : e.court).join(' · ');
  const tog = (c, k, val, label) => `<button type="button" class="vistog${val === 'on' ? '' : ' off'}" data-cat="${esc(c)}" data-k="${k}" aria-pressed="${val === 'on'}"><i></i>${label}${val === 'mixte' ? ' <small>(en partie)</small>' : ''}</button>`;
  view.innerHTML = `<div class="acc catadm">${adminTabs('categories')}
    <div class="acctop"><h1>Catégories</h1></div>
    <p class="note"><b>Visible</b> : la catégorie apparaît pour tout le monde (matchs, stats, classements, notifications). Cachée, elle disparaît pour tout le monde, admins compris ; un admin peut l’afficher avec la pastille « 👁 Masquées » (accueil, stats), elle est alors marquée « masquée ».</p>
    <p class="note"><b>Anonymiser</b> : aucun joueur n’est montré au public (compos, buteurs, cartons, stats des joueurs, homme du match) ; il reste les résultats et les stats de l’équipe. Ceux qui gèrent les matchs voient toujours les noms.</p>
    <p class="note"><b>Stats du club</b> : la catégorie compte dans « Tout le club » de la page Stats (matchs, victoires, buts, classement des joueurs). Coupée, elle n’y entre plus, mais ses stats restent visibles en choisissant la catégorie.</p>
    <div class="catlist">${cats.map(c => { const l = data.filter(e => e.categorie === c);
      return `<div class="catrow"><div class="catnom"><b>${esc(c)}</b><small>${esc(equipesCourt(c, l))}</small></div>
        <div class="cattog">${tog(c, 'actif', etat(l, 'actif'), 'Visible')}${tog(c, 'anonyme', etat(l, 'anonyme'), 'Anonymiser')}${tog(c, 'stats_club', etat(l, 'stats_club'), 'Stats du club')}</div></div>`; }).join('')}</div></div>`;
  const changer = async (b, c, k, val) => {
    b.disabled = true;
    const { error: e2 } = await sb.rpc('admin_categorie', { p_categorie: c, p_visible: k === 'actif' ? val : null, p_anonyme: k === 'anonyme' ? val : null, p_stats: k === 'stats_club' ? val : null });
    if (e2){ toast(isNetErr(e2) ? 'Pas de réseau' : 'Modification refusée'); b.disabled = false; return; }
    toast(k === 'actif' ? (val ? c + ' : visible par tous' : c + ' : cachée, admins seulement') : k === 'stats_club' ? (val ? c + ' : compte dans les stats du club' : c + ' : hors des stats du club')
      : (val ? c + ' : joueurs anonymisés' : c + ' : joueurs de nouveau visibles'));
    categoriesView();
  };
  view.querySelectorAll('.catrow [data-cat]').forEach(b => b.onclick = () => {
    const c = b.dataset.cat, k = b.dataset.k, val = b.getAttribute('aria-pressed') !== 'true';
    // ne plus anonymiser publie les compos de tous ses matchs : on demande d'abord
    if (k === 'anonyme' && !val) return askConfirm('Ne plus anonymiser ' + c + ' ?', 'Les compos de tous ses matchs (noms des joueurs, buteurs, cartons) redeviennent visibles par tout le monde.', 'Rendre les joueurs visibles', () => changer(b, c, k, val));
    changer(b, c, k, val);
  });
}

// ---------- Admin › Publications : post des résultats du week-end (photothèque par équipe, visuels, recadrage) ----------
// Facebook et Instagram ne sont pas encore reliés : le brouillon se prépare tout seul, l'admin télécharge ou partage
// les images et copie le texte. Données : pub_photos (photothèque), publications (un brouillon par week-end), pub_reglages.
const PUB_W = 1080, PUB_H = 1350;
// zoom par défaut d'une photo : toute sa largeur visible (1 pour une photo en hauteur, moins pour une photo en largeur)
const pubZAuto = (w, h) => w && h ? Math.min(1, (PUB_W / w) / Math.max(PUB_W / w, PUB_H / h)) : 1;
const pubZ = (f, p) => f.z || (p && p.largeur ? pubZAuto(p.largeur, p.hauteur) : 1);
let pubWe = null, pubSel = 0, pubEqPh = 0, pubSave = null;
const pubJour = iso => new Date(iso).toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' });
const pubAjJ = (s, n) => { const d = new Date(s + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
// samedi du week-end (semaine du lundi au dimanche) d'un match
const pubSamedi = iso => { const s = pubJour(iso), j = new Date(s + 'T12:00:00Z').getUTCDay(); return pubAjJ(s, j === 0 ? -1 : 6 - j); };
const pubWeLib = (sam, long) => { const d = new Date(sam + 'T12:00:00Z'), d2 = new Date(pubAjJ(sam, 1) + 'T12:00:00Z'), o = { timeZone: 'UTC' };
  const m1 = d.toLocaleDateString('fr-FR', { ...o, month: long ? 'long' : 'short' }), m2 = d2.toLocaleDateString('fr-FR', { ...o, month: long ? 'long' : 'short' });
  return d.getUTCDate() + (m1 === m2 ? '' : ' ' + m1) + '-' + d2.getUTCDate() + ' ' + m2 + (long ? ' ' + d2.getUTCFullYear() : ''); };
const pubImgs = new Map();
const pubCharger = (src, cors) => { if (!src) return Promise.resolve(null); if (pubImgs.has(src)) return pubImgs.get(src);
  const p = new Promise(r => { const i = new Image(); if (cors) i.crossOrigin = 'anonymous'; i.onload = () => r(i); i.onerror = () => r(null); i.src = src; }); pubImgs.set(src, p); return p; };
const pubUrl = ph => ph ? ph.url || sb.storage.from('photos').getPublicUrl(ph.chemin).data.publicUrl : null;
// relais des logos FFF (en local, celui du site en ligne)
const pubLogoAdv = m => { const id = ((m.opp_logo || '').match(/phlogos\/BC(\d+)\.jpg$/) || [])[1]; return id ? (location.hostname === 'localhost' ? 'https://asm-live.vercel.app' : '') + '/api/logo?id=' + id : null; };
// score vu du club, buteurs du club (« Mael Carette ×2 »), mot du résultat
function pubMatch(m, evs){
  const cs = clubSide(m), c = goals(evs, cs), o = goals(evs, oppSide(m)), r = resultOf(m, evs);
  const cnt = new Map(); let csc = 0;
  evs.filter(e => e.k === 'goal' && e.t === cs).sort((a, b) => (+a.sort || 0) - (+b.sort || 0)).forEach(e => {
    if (e.n === 'CSC'){ csc++; return; } const nm = nameOf(m, cs, e.n); if (nm) cnt.set(nm, (cnt.get(nm) || 0) + 1); });
  const buteurs = [...cnt].map(([n, k]) => n + (k > 1 ? ' ×' + k : '')).concat(csc ? [csc > 1 ? csc + ' CSC' : 'CSC'] : []);
  const tab = m.tab ? tabBilan(m.tab) : null, tabTxt = tab && tab.gagnant ? ` (t.a.b. ${tab.b[cs]}-${tab.b[oppSide(m)]})` : '';
  const mot = r === 'V' ? (c - o >= 5 ? 'Carton plein' : 'Victoire') : r === 'D' ? 'Défaite' : 'Match nul';
  return { c, o, r, buteurs, tabTxt, mot, h: goals(evs, 'H'), a: goals(evs, 'A') };
}
// texte du post
function pubTexte(sam, ms, evsDe){
  const lignes = ms.map(m => { const x = pubMatch(m, evsDe(m.id)), adv = teamName(m, oppSide(m));
    return `${x.r === 'V' ? '🟢' : x.r === 'D' ? '🔴' : '⚪'} ${teamLabel(m.equipe)} ${x.c}-${x.o}${x.tabTxt} ${adv}${m.competition ? ' (' + m.competition.split(' · ')[0] + ')' : ''}`
      + (x.buteurs.length ? `\n      ⚽ ${x.buteurs.join(', ')}` : ''); });
  return `⚽ RÉSULTATS DU WEEK-END (${pubWeLib(sam, true)})\n\n${lignes.join('\n')}\n\n📲 Tous les matchs en direct : asm-live.vercel.app\n#ASMésanger #FootAmateur 💛🖤`;
}
// dessin d'un visuel 1080×1350, à l'identique des « Résultats match » publiés par le club sur Instagram :
// photo plein cadre (fx, fy en %, z = zoom), « RÉSULTATS / MATCH COUPE » en haut à gauche, compétition, « DOMICILE X EXTÉRIEUR »
// (notre équipe en jaune), les deux logos ronds en haut à droite, le score à la verticale (le nôtre en jaune), les buteurs en bas.
const PUB_JAUNE = '#FFD400';
const pubTypeMatch = c => /coupe|challenge|troph/i.test(c || '') ? 'MATCH COUPE' : /amical/i.test(c || '') ? 'MATCH AMICAL' : 'MATCH CHAMPIONNAT';
// « Coupe des Pays de la Loire · 2e tour » → « COUPE PAYS DE LA LOIRE - TOUR 2 » ; « Régional 3 · J3 » → « RÉGIONAL 3 - JOURNÉE 3 »
const pubCompet = c => String(c || '').split(' · ').map(p => p.replace(/^Coupe des Pays de la Loire$/i, 'Coupe Pays de la Loire')
  .replace(/^(\d+)(?:er|e|ème) tour$/i, 'Tour $1').replace(/^J(\d+)$/i, 'Journée $1')).join(' - ').toUpperCase();
const pubNomEquipe = (m, t) => t === clubSide(m) ? ('AS MÉSANGER' + (teamLetter(m.equipe) !== 'A' ? ' ' + teamLetter(m.equipe) : '')) : teamName(m, t).toUpperCase();
// « Mael Carette » ×2 → « MAEL.C X2 »
const pubButeur = (nom, k) => { const w = String(nom).replace(/\./g, '').trim().split(/\s+/); return ((w[0] || '') + (w[1] ? '.' + w[1][0] : '')).toUpperCase() + (k > 1 ? ' X' + k : ''); };
// détourage d'un logo FFF : le fond blanc relié aux bords devient transparent (les blancs à l'intérieur du logo restent),
// bords adoucis, marges vides retirées. Résultat gardé par image.
const pubDetours = new WeakMap();
function pubDetourer(im){
  if (!im) return null; if (pubDetours.has(im)) return pubDetours.get(im);
  const w = im.naturalWidth || im.width, h = im.naturalHeight || im.height, c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); g.drawImage(im, 0, 0);
  let d; try{ d = g.getImageData(0, 0, w, h); }catch(e){ pubDetours.set(im, im); return im; }   // image protégée : laissée telle quelle
  const p = d.data, blanc = i => { const a = p[i], b = p[i + 1], c2 = p[i + 2]; return Math.min(a, b, c2) > 222 && Math.max(a, b, c2) - Math.min(a, b, c2) < 28; };
  const vu = new Uint8Array(w * h), pile = [];
  for (let x = 0; x < w; x++){ pile.push(x, (h - 1) * w + x); } for (let y = 0; y < h; y++){ pile.push(y * w, y * w + w - 1); }
  while (pile.length){ const k = pile.pop(); if (vu[k] || !blanc(k * 4)) continue; vu[k] = 1;
    const x = k % w, y = (k / w) | 0; if (x > 0) pile.push(k - 1); if (x < w - 1) pile.push(k + 1); if (y > 0) pile.push(k - w); if (y < h - 1) pile.push(k + w); }
  for (let k = 0; k < w * h; k++){
    if (vu[k]){ p[k * 4 + 3] = 0; continue; }
    // bord du logo touchant le fond retiré : transparence partielle selon sa clarté (anticrénelage)
    const x = k % w, y = (k / w) | 0, voisin = (x > 0 && vu[k - 1]) || (x < w - 1 && vu[k + 1]) || (y > 0 && vu[k - w]) || (y < h - 1 && vu[k + w]);
    if (voisin){ const m = Math.min(p[k * 4], p[k * 4 + 1], p[k * 4 + 2]); if (m > 170) p[k * 4 + 3] = Math.round(255 * Math.min(1, (255 - m) / 85)); }
  }
  g.putImageData(d, 0, 0);
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (p[(y * w + x) * 4 + 3] > 24){ if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  let res = c;
  if (x1 >= x0 && y1 >= y0){ res = document.createElement('canvas'); res.width = x1 - x0 + 1; res.height = y1 - y0 + 1; res.getContext('2d').drawImage(c, -x0, -y0); }
  pubDetours.set(im, res); return res;
}
async function pubDessiner(cv, img, ctx){
  const W = PUB_W, H = PUB_H, g = cv.getContext('2d'); cv.width = W; cv.height = H;
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  try{ await Promise.all([document.fonts.load('126px "Bebas Neue"'), document.fonts.load('168px Belleza')]); }catch(e){}
  const m = img.m, f = img.fond || {}, photo = f.photo === 'aucune' ? null : ctx.photos.find(p => p.id === f.photo) || null;
  const [bg, logo, adv] = await Promise.all([pubCharger(pubUrl(photo), !(photo && photo.url)), pubCharger('icons/notif-192.png'), pubCharger(pubLogoAdv(m) || m.opp_logo, true)]);
  g.fillStyle = '#1b1b18'; g.fillRect(0, 0, W, H);
  // z = zoom par rapport à « la photo remplit le cadre » (1) : en dessous, la photo entière reste visible
  // et le vide autour est comblé par la même photo, floutée et assombrie
  if (bg){ const cover = Math.max(W / bg.width, H / bg.height), z = f.z || pubZAuto(bg.width, bg.height), sc = cover * z, dw = bg.width * sc, dh = bg.height * sc;
    if (dw < W - 1 || dh < H - 1){
      g.save(); let flou = false; try{ g.filter = 'blur(26px) brightness(.5)'; flou = g.filter !== 'none'; }catch(e){}
      const s2 = cover * 1.12; g.drawImage(bg, (W - bg.width * s2) / 2, (H - bg.height * s2) / 2, bg.width * s2, bg.height * s2); g.restore();
      if (!flou){ g.fillStyle = 'rgba(0,0,0,.55)'; g.fillRect(0, 0, W, H); } }
    g.drawImage(bg, (W - dw) * (f.fx ?? 50) / 100, (H - dh) * (f.fy ?? 50) / 100, dw, dh); }
  // léger voile pour la lisibilité (plus marqué en haut et en bas, comme sur les publications du club)
  g.fillStyle = 'rgba(0,0,0,.26)'; g.fillRect(0, 0, W, H);
  const vh = g.createLinearGradient(0, 0, 0, H); vh.addColorStop(0, 'rgba(0,0,0,.38)'); vh.addColorStop(.42, 'rgba(0,0,0,0)'); vh.addColorStop(.72, 'rgba(0,0,0,0)'); vh.addColorStop(1, 'rgba(0,0,0,.42)');
  g.fillStyle = vh; g.fillRect(0, 0, W, H);
  const T = (txt, x, y, taille, coul, { police = '"Bebas Neue"', align = 'left', max = W - 170 } = {}) => {
    g.font = `400 ${taille}px ${police}, "Barlow Condensed", sans-serif`; g.fillStyle = coul; g.textAlign = align; g.textBaseline = 'alphabetic';
    const w = g.measureText(txt).width; if (w > max){ g.save(); g.translate(x, y); g.scale(max / w, 1); g.fillText(txt, 0, 0); g.restore(); } else g.fillText(txt, x, y);
    return Math.min(w, max); };
  const cs = clubSide(m), x = pubMatch(m, ctx.evsDe(m.id)), X0 = 112;
  T('RÉSULTATS', X0, 214, 126, '#ffffff', { max: 620 });
  T(pubTypeMatch(m.competition), X0, 326, 126, '#ffffff', { max: W - X0 - 60 });
  T(pubCompet(m.competition), X0, 404, 57, '#ffffff', { max: W - X0 - 60 });
  // « DOMICILE X EXTÉRIEUR », notre équipe en jaune
  let xx = X0; const parts = [[pubNomEquipe(m, 'H'), cs === 'H'], [' X ', false], [pubNomEquipe(m, 'A'), cs === 'A']];
  g.font = '400 34px "Bebas Neue", "Barlow Condensed", sans-serif'; const tot = parts.reduce((a, [t]) => a + g.measureText(t).width, 0), k = Math.min(1, (W - X0 - 60) / tot);
  g.save(); g.translate(X0, 460); g.scale(k, 1); parts.forEach(([t, nous]) => { g.fillStyle = nous ? PUB_JAUNE : '#ffffff'; g.textAlign = 'left'; g.fillText(t, xx - X0, 0); xx += g.measureText(t).width; }); g.restore();
  // logos en haut à droite : domicile puis extérieur. Le nôtre est rond (120 px) ; l'adverse est détouré, haut de 120 px
  // au plus et jusqu'à 200 px de large pour les logos en longueur. Alignés à droite, 16 px d'écart.
  const H0 = 120, CY = 150, DROITE = 1014, ECART = 16;
  const taille = (im, club) => { if (club) return { im, w: H0, h: H0, club };
    const l = pubDetourer(im); if (!l) return null; const k = Math.min(200 / l.width, H0 / l.height); return { im: l, w: l.width * k, h: l.height * k }; };
  const pose = (t, x) => { if (!t) return;
    if (t.club){ g.save(); g.beginPath(); g.arc(x + H0 / 2, CY, H0 / 2, 0, Math.PI * 2); g.clip(); if (t.im) g.drawImage(t.im, x, CY - H0 / 2, H0, H0); g.restore(); return; }
    g.save(); g.shadowColor = 'rgba(0,0,0,.45)'; g.shadowBlur = 14; g.drawImage(t.im, x, CY - t.h / 2, t.w, t.h); g.restore(); };
  const tH = taille(cs === 'H' ? logo : adv, cs === 'H'), tA = taille(cs === 'A' ? logo : adv, cs === 'A');
  const xA = DROITE - (tA ? tA.w : H0); pose(tA, xA); pose(tH, xA - ECART - (tH ? tH.w : H0));
  // score à la verticale : domicile en haut, extérieur en bas ; à droite si on reçoit, à gauche sinon (réglable)
  const cote = f.cote || (cs === 'H' ? 'd' : 'g'), sx = cote === 'd' ? 900 : 162;
  T(String(x.h), sx, 666, 168, cs === 'H' ? PUB_JAUNE : '#ffffff', { police: 'Belleza', align: 'center', max: 300 });
  g.fillStyle = '#ffffff'; g.fillRect(sx - 43, 754, 86, 5);
  T(String(x.a), sx, 989, 168, cs === 'A' ? PUB_JAUNE : '#ffffff', { police: 'Belleza', align: 'center', max: 300 });
  if (x.tabTxt) T('TIRS AU BUT ' + x.tabTxt.replace(/[^\d-]/g, ''), sx, 1052, 40, '#ffffff', { align: 'center', max: 360 });
  // buteurs
  const evs = ctx.evsDe(m.id).filter(e => e.k === 'goal' && e.t === cs).sort((a, b) => (+a.sort || 0) - (+b.sort || 0));
  const cnt = new Map(); evs.forEach(e => { const nm = e.n === 'CSC' ? 'CSC' : nameOf(m, cs, e.n); if (nm) cnt.set(nm, (cnt.get(nm) || 0) + 1); });
  if (cnt.size){
    const noms = [...cnt].map(([n, k]) => n === 'CSC' ? 'CSC' + (k > 1 ? ' X' + k : '') : pubButeur(n, k));
    g.font = '400 36px "Bebas Neue", "Barlow Condensed", sans-serif'; const lignes = []; let l = '';
    noms.forEach((n, i) => { const t = l ? l + ' / ' + n : n; if (g.measureText(t).width > W - X0 - 80 && l){ lignes.push(l + ' /'); l = n; } else l = t; }); if (l) lignes.push(l);
    const y0 = 1224 - (lignes.length - 1) * 50;
    T('BUTEURS :', X0, y0 - 53, 38, '#ffffff');
    lignes.forEach((t, i) => T(t, X0, y0 + i * 50, 36, '#ffffff'));
  }
}
// une photo concerne le club et/ou une ou plusieurs équipes ({ club, equipes })
const pubTags = p => ({ club: p.club != null ? !!p.club : p.equipe == null, equipes: Array.isArray(p.equipes) && (p.equipes.length || p.club != null) ? p.equipes : p.equipe ? [p.equipe] : [] });
const pubTagsTxt = t => [t.club ? 'Club' : ''].concat(EQUIPES.filter(e => t.equipes.includes(e.id)).map(e => e.court)).filter(Boolean).join(' · ') || 'Non triée';
// choix des étiquettes (feuille) : appelle ok(tags) ; suppr = bouton « Retirer cette photo »
function pubTagsFeuille(titre, t0, ok, suppr){
  const t = { club: t0.club, equipes: [...t0.equipes] };
  const dessine = () => openSheet(`<h3 id="shTitle">${esc(titre)}</h3><p class="note">Touche tout ce qui correspond : le club et/ou une ou plusieurs équipes.</p>
    <div class="chipbar pubtags"><button type="button" data-tg="club" class="${t.club ? 'on' : ''}">Club</button>${EQUIPES.map(e => `<button type="button" data-tg="${e.id}" class="${t.equipes.includes(e.id) ? 'on' : ''}">${esc(e.nom)}</button>`).join('')}</div>
    <div class="foot" style="margin-top:14px"><button class="fbtn primary" id="tgOk"${t.club || t.equipes.length ? '' : ' disabled'}>Valider</button><button class="fbtn" id="tgNo">Annuler</button></div>
    ${suppr ? '<button type="button" class="link" id="tgSuppr" style="margin-top:12px">Retirer cette photo de la photothèque</button>' : ''}`);
  const lier = () => {
    $('shBody').querySelectorAll('[data-tg]').forEach(b => b.onclick = () => { const k = b.dataset.tg;
      if (k === 'club') t.club = !t.club; else { const id = +k; t.equipes = t.equipes.includes(id) ? t.equipes.filter(x => x !== id) : t.equipes.concat(id); }
      dessine(); lier(); });
    $('tgOk').onclick = () => { closeSheet(); ok(t); }; $('tgNo').onclick = closeSheet;
    if ($('tgSuppr')) $('tgSuppr').onclick = () => { closeSheet(); suppr(); }; };
  dessine(); lier();
}
async function pubPhotoAjouter(files, tags){
  let n = 0;
  for (const f of files){
    try{
      const bmp = await createImageBitmap(f), s = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
      const cv = document.createElement('canvas'); cv.width = Math.round(bmp.width * s); cv.height = Math.round(bmp.height * s);
      cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
      const blob = await new Promise(r => cv.toBlob(r, 'image/jpeg', .86));
      const chemin = `${tags.equipes.length ? 'equipe-' + tags.equipes[0] : 'club'}/${uuid()}.jpg`;
      const up = await sb.storage.from('photos').upload(chemin, blob, { contentType: 'image/jpeg', upsert: false });
      if (up.error) throw up.error;
      const { error } = await sb.from('pub_photos').insert({ club: tags.club, equipes: tags.equipes, equipe: tags.club || !tags.equipes.length ? null : tags.equipes[0], chemin, largeur: cv.width, hauteur: cv.height });
      if (error) throw error; n++;
    }catch(e){ console.error(e); toast(isNetErr(e) ? 'Pas de réseau' : 'Une photo n’a pas pu être ajoutée'); }
  }
  return n;
}
// données de l'écran Publications, gardées entre deux appuis : le brouillon en cours n'est pas relu dans la base
// (sinon un choix pas encore enregistré était remplacé par l'ancien et il fallait toucher deux fois)
let pubCache = null, pubSaveFn = null;
async function publicationsView(recharger = true){
  if (!isAdmin()){ location.hash = '#/compte'; return; }
  const tok = route.cur;
  if (!view.querySelector('.pubw')) view.innerHTML = `<div class="acc">${adminTabs('pubs')}<div class="loading">Chargement…</div></div>`;
  if (recharger && pubSaveFn){ clearTimeout(pubSave); await pubSaveFn(); }   // brouillon en attente : enregistré avant de relire
  if (recharger || !pubCache){
    const depuis = new Date(Date.now() - 120 * 864e5).toISOString();
    const [rm, rp, rr] = await Promise.all([
      sb.from('matches').select('id,kickoff,competition,equipe,club_side,home_name,away_name,opp_logo,rosters,status,tab').eq('status', 'termine').gte('kickoff', depuis).order('kickoff'),
      sb.from('pub_photos').select('*').order('ajoute_le'),
      sb.from('pub_reglages').select('*').maybeSingle()]);
    if (route.cur !== tok) return;
    if (rm.error || rp.error){ view.innerHTML = `<div class="acc">${adminTabs('pubs')}<div class="empty">${isNetErr(rm.error || rp.error) ? 'Pas de réseau.' : 'Les publications ne sont pas encore installées dans la base (supabase/publications.sql).'}</div></div>`; return; }
    pubCache = { tous: (rm.data || []).filter(m => EQUIPES.some(e => e.id === m.equipe)), photos: rp.data || [], regl: rr.data || { auto: false, reseaux: ['instagram', 'facebook'] }, parWe: {} };
  }
  const { tous, photos, regl } = pubCache;
  const wes = [...new Set(tous.map(m => pubSamedi(m.kickoff)))].sort().reverse().slice(0, 8);
  if (!wes.length){ view.innerHTML = `<div class="acc">${adminTabs('pubs')}<div class="empty">Pas encore de match terminé à publier.</div></div>`; return; }
  if (!wes.includes(pubWe)) pubWe = wes[0];
  const ms = tous.filter(m => pubSamedi(m.kickoff) === pubWe).sort((a, b) => teamRank(a.equipe) - teamRank(b.equipe) || a.kickoff.localeCompare(b.kickoff));
  if (!pubCache.parWe[pubWe]){
    const [re, rpub] = await Promise.all([
      sb.from('events').select('match_id,t,k,n,sort,min').eq('k', 'goal').in('match_id', ms.map(m => m.id)),
      sb.from('publications').select('*').eq('id', pubWe).maybeSingle()]);
    if (route.cur !== tok) return;
    pubCache.parWe[pubWe] = { evs: re.data || [], pub: rpub.data || { id: pubWe, data: {}, statut: 'brouillon' } };
  }
  const { evs } = pubCache.parWe[pubWe], evsDe = id => evs.filter(e => e.match_id === id);
  const pub = pubCache.parWe[pubWe].pub, D = pub.data = { fonds: {}, exclus: [], ...(pub.data || {}) };
  // images du carrousel : le récap puis un visuel par match gardé
  let images = ms.filter(m => !D.exclus.includes(m.id)).map(m => ({ cle: m.id, m }));
  if (!images.length){ D.exclus = []; images = ms.map(m => ({ cle: m.id, m })); }
  if (pubSel >= images.length) pubSel = 0;
  // photo de fond par défaut : celles de l'équipe à tour de rôle, sinon celles du club, sinon n'importe laquelle
  const photosDe = eq => photos.filter(p => pubTags(p).equipes.includes(eq)), club = photos.filter(p => pubTags(p).club);
  const fondDe = (img, i) => { const f = D.fonds[img.cle]; if (f) return f;
    const l = photosDe(img.m.equipe).length ? photosDe(img.m.equipe) : club.length ? club : photos;
    const k = Math.abs([...pubWe].reduce((a, c) => a + c.charCodeAt(0), 0) + i) % (l.length || 1);
    const p = l.length ? l[k] : null;   // cadrage par défaut propre à la photo (ex. bandeau à cacher), sinon centré
    return { photo: p ? p.id : 'aucune', fx: 50, fy: 50, z: p && p.largeur ? pubZAuto(p.largeur, p.hauteur) : null, ...((p && p.cadrage) || {}) }; };
  images.forEach((img, i) => img.fond = fondDe(img, i));
  const texteAuto = pubTexte(pubWe, ms, evsDe), texte = D.texte != null ? D.texte : texteAuto;
  const ctx = { sam: pubWe, ms, evsDe, photos };
  const peutPartager = !!(navigator.canShare && window.File);
  const eqPh = pubEqPh, lPh = eqPh ? photosDe(eqPh) : club;
  const img = images[pubSel], f = img.fond, propos = [...new Set(photosDe(img.m.equipe).concat(club, photos))];
  view.innerHTML = `<div class="acc pubw">${adminTabs('pubs')}
    <section class="card pubauto"><label class="pubtog"><input type="checkbox" id="pAuto"${regl.auto ? ' checked' : ''}><span><b>Publication automatique</b><small>Le post des résultats se prépare tout seul chaque week-end. Il partira seul le dimanche à ${regl.heure ?? 20} h dès que Facebook et Instagram seront reliés.</small></span></label>
      <div class="pubnets">${[['instagram', 'Instagram'], ['facebook', 'Facebook']].map(([k, l]) => `<label class="pubnet"><input type="checkbox" data-net="${k}"${(regl.reseaux || []).includes(k) ? ' checked' : ''}> ${l}</label>`).join('')}<span class="pubwait">Accès à relier</span></div></section>
    <div class="chipbar pubwes">${wes.map(w => `<button type="button" data-we="${w}" class="${w === pubWe ? 'on' : ''}">${pubWeLib(w)}</button>`).join('')}</div>
    <p class="pubstat">${pub.statut === 'publiee' ? `✅ Marquée publiée${pub.publie_le ? ' le ' + esc(fmtDate(pub.publie_le)) : ''}` : '📝 Brouillon, enregistré automatiquement'} · ${ms.length} match${ms.length > 1 ? 's' : ''} · ${images.length} image${images.length > 1 ? 's' : ''}</p>
    <div class="pubprev"><canvas id="pCv"></canvas></div>
    <div class="pubthumbs">${images.map((x, i) => `<button type="button" class="pubth${i === pubSel ? ' on' : ''}" data-im="${i}"><canvas></canvas><span>${esc(teamLetter(x.m.equipe))}</span></button>`).join('')}</div>
    <section class="card pubcrop"><h3>Image ${pubSel + 1} · ${esc(teamLabel(img.m.equipe))} – ${esc(teamName(img.m, oppSide(img.m)))}</h3>
      <div class="pubphotos"><button type="button" class="pubph aucune${f.photo === 'aucune' ? ' on' : ''}" data-ph="aucune">Sans photo</button>${propos.map(p => `<button type="button" class="pubph${f.photo === p.id ? ' on' : ''}" data-ph="${p.id}" style="background-image:url('${esc(pubUrl(p))}')"></button>`).join('')}</div>
      ${f.photo !== 'aucune' ? [['z', '🔍 Zoom', 40, 300, Math.round(pubZ(f, photos.find(p => p.id === f.photo)) * 100)], ['fx', '↔ Gauche · droite', 0, 100, f.fx ?? 50], ['fy', '↕ Haut · bas', 0, 100, f.fy ?? 50]].map(([k, l, a, b, v]) => `<label class="pubsl"><span>${l}</span><input type="range" min="${a}" max="${b}" value="${v}" data-sl="${k}"></label>`).join('') : ''}
      <div class="pubcote"><span>Score</span><div class="seg">${[['g', '◀ À gauche'], ['d', 'À droite ▶']].map(([k, l]) => `<button type="button" data-cote="${k}" class="${(f.cote || (clubSide(img.m) === 'H' ? 'd' : 'g')) === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>
      <div class="publiens">${images.length > 1 ? '<button type="button" class="link" id="pExclure">Retirer ce match du carrousel</button>' : ''}${D.exclus.length ? `<button type="button" class="link" id="pRemettre">Remettre les ${D.exclus.length} match${D.exclus.length > 1 ? 's' : ''} retiré${D.exclus.length > 1 ? 's' : ''}</button>` : ''}</div></section>
    <section class="card"><h3>Texte du post</h3><textarea id="pTxt" rows="12">${esc(texte)}</textarea>
      <div class="foot"><button type="button" class="fbtn" id="pCopier">📋 Copier le texte</button>${D.texte != null ? '<button type="button" class="fbtn" id="pTxtAuto">↺ Texte automatique</button>' : ''}</div></section>
    <div class="foot pubact">${peutPartager ? '<button type="button" class="fbtn primary" id="pPartager">📲 Partager les images</button>' : ''}<button type="button" class="fbtn${peutPartager ? '' : ' primary'}" id="pTelech">⬇ Télécharger les images</button></div>
    <div class="foot pubact"><button type="button" class="fbtn" disabled title="Accès Facebook / Instagram à relier">Publier sur Instagram et Facebook</button><button type="button" class="fbtn" id="pStatut">${pub.statut === 'publiee' ? '↩ Repasser en brouillon' : '✅ Marquer publiée'}</button></div>
    <section class="card pubgal"><h3>🖼️ Photothèque</h3><p class="note">Les photos d’une équipe servent de fond à ses visuels, à tour de rôle. Les photos « Club » servent aux équipes qui n’ont pas encore de photo. Touche une photo pour changer ce qu’elle concerne ou la retirer.</p>
      <div class="chipbar">${[[0, 'Club']].concat(EQUIPES.map(e => [e.id, e.nom])).map(([id, l]) => `<button type="button" data-geq="${id}" class="${eqPh === id ? 'on' : ''}">${esc(l)} <small>${(id ? photosDe(id) : club).length}</small></button>`).join('')}</div>
      <div class="pubgrid">${lPh.map(p => `<button type="button" class="pubgi" data-tgph="${p.id}" style="background-image:url('${esc(pubUrl(p))}')"><span>${esc(pubTagsTxt(pubTags(p)))}</span></button>`).join('')}
        <label class="pubgi add"><input type="file" accept="image/*" multiple id="pAjout" hidden>＋ Ajouter</label></div></section></div>`;
  // dessins : grand aperçu + vignettes
  const cvs = images.map(() => document.createElement('canvas'));
  const vignette = i => { const t = view.querySelectorAll('.pubth canvas')[i]; if (!t) return; t.width = 108; t.height = 135; t.getContext('2d').drawImage(cvs[i], 0, 0, 108, 135); };
  const grand = () => { const c = $('pCv'); if (!c) return; c.width = PUB_W; c.height = PUB_H; c.getContext('2d').drawImage(cvs[pubSel], 0, 0); };
  await pubDessiner(cvs[pubSel], images[pubSel], ctx); if (route.cur !== tok) return; grand(); vignette(pubSel);
  images.forEach((x, i) => { if (i !== pubSel) pubDessiner(cvs[i], x, ctx).then(() => vignette(i)); });
  // enregistrement du brouillon (après chaque réglage)
  const enregistrer = () => { clearTimeout(pubSave); const we = pubWe;
    pubSaveFn = async () => { pubSaveFn = null;
      const { error } = await sb.from('publications').upsert({ id: we, data: D, statut: pub.statut, maj_le: new Date().toISOString() });
      if (error) toast(isNetErr(error) ? 'Pas de réseau : brouillon non enregistré' : 'Brouillon non enregistré'); };
    pubSave = setTimeout(() => pubSaveFn && pubSaveFn(), 700); };
  let enCours = false, encore = false;
  const redessiner = async () => { if (enCours){ encore = true; return; } enCours = true; await pubDessiner(cvs[pubSel], img, ctx); grand(); vignette(pubSel); enCours = false; if (encore){ encore = false; redessiner(); } };
  view.querySelectorAll('[data-sl]').forEach(s => s.oninput = () => { const k = s.dataset.sl; f[k] = k === 'z' ? +s.value / 100 : +s.value; D.fonds[img.cle] = f; redessiner(); enregistrer(); });
  view.querySelectorAll('[data-ph]').forEach(b => b.onclick = () => { const p = photos.find(x => x.id === b.dataset.ph);
    D.fonds[img.cle] = { ...f, photo: b.dataset.ph, ...(b.dataset.ph !== f.photo ? { fx: 50, fy: 50, z: p && p.largeur ? pubZAuto(p.largeur, p.hauteur) : null, ...((p && p.cadrage) || {}) } : {}) }; enregistrer(); publicationsView(false); });
  view.querySelectorAll('[data-im]').forEach(b => b.onclick = () => { pubSel = +b.dataset.im; publicationsView(false); });
  view.querySelectorAll('[data-cote]').forEach(b => b.onclick = () => { f.cote = b.dataset.cote; D.fonds[img.cle] = f; enregistrer(); view.querySelectorAll('[data-cote]').forEach(x => x.classList.toggle('on', x === b)); redessiner(); });
  view.querySelectorAll('[data-we]').forEach(b => b.onclick = () => { pubWe = b.dataset.we; pubSel = 0; publicationsView(false); });
  view.querySelectorAll('[data-geq]').forEach(b => b.onclick = () => { pubEqPh = +b.dataset.geq; publicationsView(false); });
  if ($('pExclure')) $('pExclure').onclick = () => { D.exclus = [...new Set(D.exclus.concat(img.m.id))]; pubSel = 0; enregistrer(); publicationsView(false); };
  if ($('pRemettre')) $('pRemettre').onclick = () => { D.exclus = []; enregistrer(); publicationsView(false); };
  $('pTxt').oninput = e => { D.texte = e.target.value; enregistrer(); };
  if ($('pTxtAuto')) $('pTxtAuto').onclick = () => { delete D.texte; enregistrer(); publicationsView(false); };
  $('pCopier').onclick = async () => { try{ await navigator.clipboard.writeText($('pTxt').value); toast('Texte copié'); }catch(e){ $('pTxt').select(); toast('Sélectionné : copie-le'); } };
  const fichiers = async () => { for (let i = 0; i < images.length; i++) await pubDessiner(cvs[i], images[i], ctx);
    return Promise.all(cvs.map((c, i) => new Promise(r => c.toBlob(b => r(b && new File([b], `asm-resultats-${pubWe}-${i + 1}.png`, { type: 'image/png' })), 'image/png')))); };
  $('pTelech').onclick = async () => { try{ const fs = await fichiers(); fs.forEach((fi, i) => setTimeout(() => { const a = document.createElement('a'); a.href = URL.createObjectURL(fi); a.download = fi.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }, i * 400)); }
    catch(e){ toast('Images impossibles à enregistrer'); } };
  if ($('pPartager')) $('pPartager').onclick = async () => { try{ const fs = (await fichiers()).filter(Boolean);
      try{ await navigator.clipboard.writeText($('pTxt').value); }catch(e){}
      if (!navigator.canShare({ files: fs })) return toast('Partage d’images non disponible ici');
      await navigator.share({ files: fs, text: $('pTxt').value }); }catch(e){ if (e && e.name !== 'AbortError') toast('Partage impossible'); } };
  $('pStatut').onclick = async () => { pub.statut = pub.statut === 'publiee' ? 'brouillon' : 'publiee';
    const { error } = await sb.from('publications').upsert({ id: pubWe, data: D, statut: pub.statut, publie_le: pub.statut === 'publiee' ? new Date().toISOString() : null, maj_le: new Date().toISOString() });
    if (error) return toast('Modification refusée'); pub.publie_le = pub.statut === 'publiee' ? new Date().toISOString() : null; publicationsView(false); };
  $('pAuto').onchange = async e => { regl.auto = e.target.checked; const { error } = await sb.from('pub_reglages').update({ auto: e.target.checked, maj_le: new Date().toISOString() }).eq('id', 1); toast(error ? 'Réglage non enregistré' : e.target.checked ? 'Publication automatique activée' : 'Publication automatique désactivée'); };
  view.querySelectorAll('[data-net]').forEach(c => c.onchange = async () => { const r = [...view.querySelectorAll('[data-net]:checked')].map(x => x.dataset.net);
    regl.reseaux = r; const { error } = await sb.from('pub_reglages').update({ reseaux: r, maj_le: new Date().toISOString() }).eq('id', 1); if (error) toast('Réglage non enregistré'); });
  $('pAjout').onchange = e => { const l = [...e.target.files]; e.target.value = ''; if (!l.length) return;
    pubTagsFeuille(l.length > 1 ? `Ces ${l.length} photos concernent…` : 'Cette photo concerne…', { club: !eqPh, equipes: eqPh ? [eqPh] : [] }, async t => {
      toast('Ajout de ' + l.length + ' photo' + (l.length > 1 ? 's' : '') + '…');
      const n = await pubPhotoAjouter(l, t); if (n) toast(n + ' photo' + (n > 1 ? 's' : '') + ' ajoutée' + (n > 1 ? 's' : '')); publicationsView(); }); };
  view.querySelectorAll('[data-tgph]').forEach(b => b.onclick = () => { const p = photos.find(x => x.id === b.dataset.tgph); if (!p) return;
    pubTagsFeuille('Cette photo concerne…', pubTags(p), async t => {
      const { error } = await sb.from('pub_photos').update({ club: t.club, equipes: t.equipes, equipe: t.club || !t.equipes.length ? null : t.equipes[0] }).eq('id', p.id);
      if (error) return toast('Modification refusée'); Object.assign(p, { club: t.club, equipes: t.equipes }); toast('Photo rangée : ' + pubTagsTxt(t)); publicationsView(false); },
    () => askConfirm('Retirer cette photo ?', 'Elle ne servira plus de fond aux visuels.', 'Retirer', async () => {
      const { error } = await sb.from('pub_photos').delete().eq('id', p.id); if (error) return toast('Suppression refusée');
      if (!p.url) sb.storage.from('photos').remove([p.chemin]).catch(() => {}); toast('Photo retirée'); publicationsView(); })); });
}

// ---------- Page admin « Statistiques » : visites, comptes connectés, inscriptions, pages vues ----------
let statsJours = 30;
const PAGES_NOM = { accueil: 'Accueil', match: 'Pages de match', gerer: 'Gérer (saisie)', stats: 'Stats joueurs', classements: 'Classements', compte: 'Mon compte', connexion: 'Connexion', admin: 'Admin', nouveau: 'Nouveau match', cgu: 'CGU' };
const graphes = [];   // données de chaque graphique affiché (pour le détail d'un jour au toucher)
function barresSVG(jours, series, { hauteur = 140, total = '' } = {}){
  // barres empilées, une par jour ; series = [{cle, coul, nom}] ; étiquettes de dates régulières en dessous.
  // Toucher (ou survoler) un jour affiche son détail au-dessus du graphique ; par défaut le dernier jour.
  const n = jours.length, W = 600, H = hauteur * 1.4, bas = 34, haut = 24, larg = W / n;
  const tot = j => series.reduce((a, s) => a + (+j[s.cle] || 0), 0), max = Math.max(1, ...jours.map(tot));
  const pas = Math.max(1, Math.ceil(n / 7)), y = v => haut + (H - haut - bas) * (1 - v / max);
  const lbl = d => new Date(d + 'T12:00:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
  let barres = '';
  jours.forEach((j, i) => {
    let cumul = 0; const x = i * larg + larg * .15, w = larg * .7;
    barres += `<g class="bj" data-i="${i}">`;
    series.forEach(s => { const v = +j[s.cle] || 0; if (!v) return; const y1 = y(cumul + v), y0 = y(cumul); barres += `<rect x="${x.toFixed(1)}" y="${y1.toFixed(1)}" width="${w.toFixed(1)}" height="${Math.max(1, y0 - y1).toFixed(1)}" rx="2" fill="${s.coul}"/>`; cumul += v; });
    barres += `<rect class="hit" x="${(i * larg).toFixed(1)}" y="0" width="${larg.toFixed(1)}" height="${H - bas}" fill="transparent"/></g>`;
    if (n <= 14 && tot(j)) barres += `<text x="${(x + w / 2).toFixed(1)}" y="${(y(tot(j)) - 4).toFixed(1)}" class="bv">${tot(j)}</text>`;
    if (i % pas === 0 || i === n - 1) barres += `<text x="${(x + w / 2).toFixed(1)}" y="${H - 8}" class="bl">${lbl(j.jour)}</text>`;
  });
  const k = graphes.push({ jours, series, total }) - 1;
  return `<p class="bdet" data-g="${k}"></p><svg class="barres" data-g="${k}" viewBox="0 0 ${W} ${H}" role="img"><line x1="0" x2="${W}" y1="${H - bas}" y2="${H - bas}" class="ax"/>${barres}</svg>`;
}
function barresActiver(root){
  root.querySelectorAll('svg.barres[data-g]').forEach(svg => {
    const g = graphes[+svg.dataset.g], det = root.querySelector(`.bdet[data-g="${svg.dataset.g}"]`); if (!g || !det) return;
    const montrer = i => {
      const j = g.jours[i]; if (!j) return;
      const jour = new Date(j.jour + 'T12:00:00').toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
      const vals = g.series.map(s => [s.nom, +j[s.cle] || 0]), t = vals.reduce((a, v) => a + v[1], 0);
      const pl = (nm, v) => Array.isArray(nm) ? nm[v > 1 ? 1 : 0] : nm;
      det.innerHTML = `<b>${esc(jour.charAt(0).toUpperCase() + jour.slice(1))}</b> : ${g.total ? `${t} ${esc(pl(g.total, t))}` : ''}${vals.length > 1 ? ` (${vals.map(([nm, v]) => v + ' ' + esc(pl(nm, v))).join(' · ')})` : g.total ? '' : vals.map(([nm, v]) => v + ' ' + esc(pl(nm, v))).join('')}`;
      svg.querySelectorAll('.bj').forEach(e => e.classList.toggle('sel', +e.dataset.i === i));
    };
    svg.querySelectorAll('.bj').forEach(e => { e.onclick = () => montrer(+e.dataset.i); e.onmouseenter = () => montrer(+e.dataset.i); });
    montrer(g.jours.length - 1);
  });
}
async function siteStatsView(){
  if (!isAdmin()){ location.hash = '#/compte'; return; }
  view.innerHTML = `<div class="acc">${adminTabs('stats')}<div class="loading">Chargement…</div></div>`;
  const draw = async () => {
    const { data: S, error } = await sb.rpc('stats_site', { p_jours: statsJours });
    if (!location.hash.startsWith('#/admin/stats')) return;
    if (error || !S){ view.innerHTML = `<div class="acc">${adminTabs('stats')}<div class="empty">Impossible de charger les statistiques.</div></div>`; return; }
    graphes.length = 0;
    const J = S.jours || [], auj = J[J.length - 1] || {};
    const somme = k => J.reduce((a, j) => a + (+j[k] || 0), 0);
    const pages = Object.entries(S.pages_vues || {}).sort((a, b) => b[1] - a[1]), maxP = Math.max(1, ...pages.map(p => p[1]));
    const debut = S.debut_mesure ? new Date(S.debut_mesure + 'T12:00:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' }) : null;
    const J2 = J.map(j => ({ ...j, anonymes: Math.max(0, j.visiteurs - j.comptes) }));
    view.innerHTML = `<div class="acc">${adminTabs('stats')}
      <div class="acctop"><h1>Statistiques</h1><a class="link" href="#/compte">← Mon compte</a></div>
      <div class="chipbar" role="group" aria-label="Période">${[7, 30, 90].map(d => `<button type="button" data-j="${d}" class="${statsJours === d ? 'on' : ''}" aria-pressed="${statsJours === d}">${d} jours</button>`).join('')}</div>
      <div class="kpis">
        <div class="kpi"><b>${auj.visiteurs || 0}</b><span>Visiteurs aujourd’hui</span></div>
        <div class="kpi"><b>${S.visiteurs_periode || 0}</b><span>Visiteurs sur ${statsJours} j</span></div>
        <div class="kpi"><b>${S.comptes_periode || 0}</b><span>Comptes connectés sur ${statsJours} j</span></div>
        <div class="kpi"><b>${somme('ouvertures')}</b><span>Ouvertures de l’appli</span></div>
      </div>
      <section class="schart"><h3>Visiteurs par jour</h3><p class="leg"><i style="background:var(--club)"></i>Connectés à un compte <i style="background:#8A8880"></i>Sans compte</p>
        ${barresSVG(J2, [{ cle: 'comptes', coul: 'var(--club)', nom: ['connecté', 'connectés'] }, { cle: 'anonymes', coul: '#8A8880', nom: 'sans compte' }], { total: ['visiteur', 'visiteurs'] })}</section>
      <section class="schart"><h3>Ouvertures de l’appli par jour</h3>${barresSVG(J, [{ cle: 'ouvertures', coul: 'var(--ok)', nom: ['ouverture de l’appli', 'ouvertures de l’appli'] }])}</section>
      <section class="schart"><h3>Nouveaux comptes par jour</h3>${barresSVG(J, [{ cle: 'inscriptions', coul: '#5B8DEF', nom: ['nouveau compte', 'nouveaux comptes'] }], { hauteur: 110 })}</section>
      ${pages.length ? `<section class="schart"><h3>Pages les plus vues (${statsJours} j)</h3><div class="pvues">${pages.map(([k, v]) => `<div><span>${esc(PAGES_NOM[k] || k)}</span><i style="width:${Math.round(100 * v / maxP)}%"></i><b>${v}</b></div>`).join('')}</div></section>` : ''}
      <div class="pfacts">
        <div><span>Comptes créés</span><b>${S.comptes_total}</b></div>
        <div><span>Comptes avec notifs</span><b>${S.notifs_comptes}</b></div>
        <div><span>Appareils abonnés aux notifs</span><b>${S.notifs_appareils}</b></div>
      </div>
      <p class="note">Mesure anonyme : chaque téléphone ou ordinateur compte pour un visiteur par jour (un identifiant tiré au hasard, sans adresse IP). ${debut ? 'Mesure commencée le ' + esc(debut) + ' : les jours d’avant sont vides.' : ''} Les inscriptions ont tout leur historique.</p>
    </div>`;
    barresActiver(view);
    view.querySelectorAll('[data-j]').forEach(b => b.onclick = () => { statsJours = +b.dataset.j; draw(); });
  };
  await draw();
}

// ---------- Officiels : délégués et arbitres bénévoles des matchs seniors ----------
// Règles : à domicile toujours un délégué ; sans officiel désigné, le club qui reçoit fournit le central et chaque club
// une touche ; central officiel → une touche ; trio → rien. Coordinateurs : admins et responsables.
// Le bloc de « Mon compte » n'apparaît que si la base a les colonnes (supabase/officiels.sql exécuté).
const OFF_ROLES = { delegue: 'Délégué', central: 'Arbitre central', touche: 'Arbitre de touche' };
const OFF_DESIG = [['aucun', 'Aucun officiel'], ['central', 'Arbitre central officiel'], ['trio', 'Trio officiel']];
const offBesoins = (m, desig) => { const dom = m.club_side === 'H', l = []; if (dom) l.push('delegue'); if (desig === 'aucun'){ if (dom) l.push('central'); l.push('touche'); } else if (desig === 'central') l.push('touche'); return l; };
const offParis = iso => new Date(new Date(iso).toLocaleString('en-US', { timeZone: 'Europe/Paris' }));
const offCle = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
// samedi du week-end (le dimanche renvoie au samedi d'avant) ; les 4 prochains week-ends
const offSamedi = iso => { const p = offParis(iso), s = new Date(p); s.setDate(p.getDate() + (p.getDay() === 0 ? -1 : 6 - p.getDay())); return offCle(s); };
const offWeekends = () => { const l = [offSamedi(new Date().toISOString())]; for (let i = 1; i < 5; i++){ const d = new Date(l[0] + 'T12:00:00'); d.setDate(d.getDate() + 7 * i); l.push(offCle(d)); } return l; };
const offEstSamedi = m => offParis(m.kickoff).getDay() === 6;
// deux matchs impossibles à enchaîner : < 2 h 30 s'ils sont à Mésanger, < 3 h 30 s'il y a un déplacement
const offChevauche = (a, b) => Math.abs(new Date(a.kickoff) - new Date(b.kickoff)) < (a.club_side === 'H' && b.club_side === 'H' ? 150 : 210) * 60000;
const offAdv = m => m.club_side === 'H' ? m.away_name : m.home_name;
const offLib = m => `${teamLetter(m.equipe)} ${m.club_side === 'H' ? 'contre' : 'à'} ${offAdv(m)}`;
const offJour = m => new Date(m.kickoff).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/Paris' }) + ' · ' + new Date(m.kickoff).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Paris' });
const offNotif = (match_id, type, users) => { if (session) return fetch('api/notify-officiels', { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.access_token }, body: JSON.stringify({ match_id, type, users }) }).then(r => r.ok ? r.json() : { sent: 0 }).catch(() => ({ sent: 0 })); return Promise.resolve({ sent: 0 }); };
let offWk = null, offMode = null;

async function officielsView(){
  if (!session){ location.hash = '#/connexion'; return; }
  const wks = offWeekends(); if (!wks.includes(offWk)) offWk = wks[0];
  view.innerHTML = '<div class="loading">Chargement…</div>';
  const { data: D, error } = await sb.rpc('officiels_semaine', { p_samedi: offWk });
  if (!location.hash.startsWith('#/officiels')) return;
  if (error || !D){ view.innerHTML = `<div class="empty">${isNetErr(error) ? 'Pas de réseau.' : /groupe arbitres/.test(error && error.message) ? 'Cette page est réservée au groupe arbitres. Ce sont les responsables qui y ajoutent les bénévoles.' : 'Impossible de charger les officiels.'}</div>`; return; }
  const benevole = (D.moi.roles || []).length > 0;
  if (!offMode || (offMode !== 'moi' && !D.staff) || (offMode === 'moi' && !benevole)) offMode = D.staff ? 'coord' : 'moi';
  const M = D.matchs || [], B = D.benevoles || [];
  const dispoDe = id => (D.dispos || []).find(d => d.user_id === id) || null;
  const jour = m => offEstSamedi(m) ? 'sam' : 'dim';
  const joueEn = b => M.filter(x => b.joueur && (x.joueurs || []).some(n => playerKey(n) === playerKey(b.joueur)));
  const poste = (m, r) => (m.postes || []).find(p => p.poste === r);

  function candidats(m, r, plan){
    return B.filter(b => (b.roles || []).includes(r)).map(b => {
      const d = dispoDe(b.id), dj = d ? d[jour(m)] : null, raisons = [];
      let ok = true, score = 0;
      if (dj === 'non'){ ok = false; raisons.push('pas dispo'); }
      if (dj == null) score -= 2;
      joueEn(b).forEach(x => { if (x.id === m.id || offChevauche(x, m)){ ok = false; raisons.push(x.id === m.id ? 'joue ce match' : 'joue en ' + teamLetter(x.equipe) + ' à ' + offJour(x).split(' · ')[1]); } });
      M.forEach(x => (x.postes || []).concat((plan || []).filter(p => p.m === x.id).map(p => ({ poste: p.r, user_id: p.u, statut: 'propose' }))).forEach(p => {
        if (p.user_id !== b.id || p.statut === 'refuse') return;
        if (x.id === m.id && p.poste !== r){ ok = false; raisons.push('déjà ' + OFF_ROLES[p.poste].toLowerCase() + ' sur ce match'); }
        else if (x.id !== m.id && offChevauche(x, m)){ ok = false; raisons.push('déjà pris en ' + teamLetter(x.equipe)); }
      }));
      const pr = ((d && d.prefs) || {})[m.id] || [];
      if (pr.includes(r)){ score += 5; raisons.unshift('⭐ a demandé ce poste'); } else if (pr.length){ score += 2; raisons.unshift('veut ce match'); }
      score -= (b.saison || 0) * 0.6;
      return { b, ok, score, raisons, dj };
    }).sort((a, c) => (c.ok - a.ok) || (c.score - a.score));
  }
  const recharger = () => officielsView();

  // ----- Coordinateur -----
  function coord(){
    let manque = 0, pourvus = 0, attente = 0; const alertes = [];
    const sansRep = B.filter(b => { const d = dispoDe(b.id); return !d || (d.sam == null && d.dim == null); });
    const cartes = M.map(m => {
      const b = offBesoins(m, m.officiels);
      const lignes = b.map(r => {
        const p = poste(m, r), libres = candidats(m, r).filter(c => c.ok);
        if (!p || p.statut === 'refuse'){ manque++; if (!libres.length) alertes.push(`<b>${esc(offLib(m))}</b> : personne de libre pour ${OFF_ROLES[r].toLowerCase()}`); }
        else { pourvus++; if (p.statut === 'propose') attente++; }
        const etat = !p ? '<span class="ost vide">À pourvoir</span>' : p.statut === 'refuse' ? `<span class="ost vide">${esc(p.nom || '?')} ne peut pas</span>` : `<span class="ost ${p.statut}">${esc(p.nom || '?')} · ${p.statut === 'confirme' ? 'confirmé ✓' : p.notif ? 'prévenu, en attente' : 'pas encore prévenu'}</span>`;
        return `<div class="oposte"><span class="orole">${OFF_ROLES[r]}</span>${etat}<button class="amod" data-choisir="${m.id}|${r}">${p && p.statut !== 'refuse' ? 'Changer' : 'Choisir'}</button></div>`;
      }).join('');
      return `<section class="ocard"><div class="ohead"><span class="tchip">${teamLetter(m.equipe)}</span><div><b>${m.club_side === 'H' ? '🏠 contre' : '🚌 à'} ${esc(offAdv(m))}</b><small>${esc(offJour(m))} · ${esc(m.competition || '')}${m.club_side !== 'H' && m.lieu ? ' · ' + esc(m.lieu) : ''}</small></div></div>
        <label class="odesig">Désignation FFF (MyFFF)${m.officiels_fff ? ' <em class="offfff">· relevée sur la FFF</em>' : m.officiels_saisi ? '' : ' <em>· par défaut, à vérifier</em>'}<select data-desig="${m.id}">${OFF_DESIG.map(([v, l]) => `<option value="${v}"${v === m.officiels ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
        ${lignes || '<p class="note" style="margin:6px 0 0">Rien à fournir pour ce match 👍</p>'}
        ${m.officiels !== 'aucun' ? `<button class="link" data-absent="${m.id}">🚨 L’officiel ne vient pas</button>` : ''}</section>`;
    }).join('');
    const aPrevenir = M.some(m => (m.postes || []).some(p => p.statut === 'propose' && !p.notif));
    return `<div class="kpis"><div class="kpi"><b>${pourvus}</b><span>Postes pourvus</span></div><div class="kpi"><b class="${manque ? 'rouge' : ''}">${manque}</b><span>À pourvoir</span></div><div class="kpi"><b>${attente}</b><span>Pas encore confirmés</span></div><div class="kpi"><b class="${sansRep.length ? 'rouge' : ''}">${sansRep.length}</b><span>Sans dispo</span></div></div>
      ${!B.length ? '<div class="msg">Le groupe arbitres est vide : ajoute les bénévoles et leurs postes dans l’onglet <a href="javascript:void 0" data-mode="groupe">« Groupe arbitres »</a>.</div>' : ''}
      ${alertes.length ? `<div class="msg err">${alertes.join('<br>')}</div>` : ''}
      ${sansRep.length && M.length ? `<div class="msg">Pas encore de dispos : ${sansRep.map(b => esc(b.nom)).join(', ')}. <button class="link" id="offRelance">Relancer</button> <small>(relance automatique le jeudi à 19 h)</small></div>` : ''}
      ${M.length ? `<div class="foot" style="margin:6px 0 14px"><button class="fbtn primary" id="offAuto">✨ Proposer automatiquement</button><button class="fbtn${aPrevenir ? ' club' : ''}" id="offPub"${aPrevenir ? '' : ' disabled'}>📣 Prévenir les désignés</button></div>` : '<div class="empty">Pas de match seniors ce week-end.</div>'}
      ${cartes}
      ${M.length ? `<details class="ocard"><summary><b>Règles utilisées</b></summary><table class="oregles"><tr><th>Désignation FFF</th><th>Domicile</th><th>Extérieur</th></tr><tr><td>Aucun officiel</td><td>délégué + central + 1 touche</td><td>1 touche</td></tr><tr><td>Central officiel</td><td>délégué + 1 touche</td><td>1 touche</td></tr><tr><td>Trio officiel</td><td>délégué</td><td>rien</td></tr></table><p class="note">Par défaut : trio en Régional et en Coupe des Pays de la Loire, aucun officiel en District ; à corriger selon MyFFF. Personne n’est proposé s’il joue ou s’il est déjà pris sur un match trop proche (2 h 30 d’écart à Mésanger, 3 h 30 avec un déplacement).</p></details>
      <div class="foot" style="margin-top:10px"><button class="fbtn" id="offWa">📋 Texte pour WhatsApp</button></div>` : ''}`;
  }
  function bindCoord(){
    view.querySelectorAll('[data-desig]').forEach(s => s.onchange = async () => {
      const { data: retires, error } = await sb.rpc('officiels_set_designation', { p_match: s.dataset.desig, p_desig: s.value });
      if (error){ toast(isNetErr(error) ? 'Pas de réseau' : 'Modification refusée'); return; }
      if (retires && retires.length) offNotif(s.dataset.desig, 'retire', retires);
      recharger();
    });
    view.querySelectorAll('[data-choisir]').forEach(b => b.onclick = () => { const [id, r] = b.dataset.choisir.split('|'); choisir(M.find(m => m.id === id), r); });
    view.querySelectorAll('[data-absent]').forEach(b => b.onclick = () => askConfirm('L’officiel ne vient pas ?', 'Le match passe en « aucun officiel » : les postes de central et de touche s’ouvrent, et les bénévoles libres reçoivent une notification urgente.', 'Oui, prévenir', async () => {
      const { error } = await sb.rpc('officiels_set_designation', { p_match: b.dataset.absent, p_desig: 'aucun' });
      if (error){ toast('Modification refusée'); return; }
      const r = await offNotif(b.dataset.absent, 'urgence'); toast(`Postes ouverts · ${r.sent || 0} notification(s) envoyée(s)`); recharger();
    }));
    if ($('offAuto')) $('offAuto').onclick = async () => {
      const plan = [], postes = [];
      M.forEach(m => offBesoins(m, m.officiels).forEach(r => { const p = poste(m, r); if (!p || p.statut === 'refuse') postes.push([m, r]); }));
      postes.sort((a, c) => candidats(...a).filter(x => x.ok).length - candidats(...c).filter(x => x.ok).length);
      postes.forEach(([m, r]) => { const c = candidats(m, r, plan).find(x => x.ok && x.dj === 'oui'); if (c) plan.push({ m: m.id, r, u: c.b.id }); });
      for (const p of plan){ const { error } = await sb.rpc('officiels_affecter', { p_match: p.m, p_poste: p.r, p_user: p.u }); if (error){ toast('Modification refusée'); break; } }
      toast(`${plan.length} poste(s) proposé(s) sur ${postes.length}${plan.length < postes.length ? ' · les autres n’ont personne de dispo' : ''}`); recharger();
    };
    if ($('offPub')) $('offPub').onclick = async () => {
      let n = 0; for (const m of M) if ((m.postes || []).some(p => p.statut === 'propose' && !p.notif)){ const r = await offNotif(m.id, 'designe'); n += r.sent || 0; }
      toast(`Désignés prévenus · ${n} notification(s)`); recharger();
    };
    if ($('offRelance')) $('offRelance').onclick = async () => { const r = await offNotif(M[0].id, 'relance'); toast(`${r.sent || 0} relance(s) envoyée(s)`); };
    if ($('offWa')) $('offWa').onclick = () => {
      const t = '⚽ Officiels du week-end\n' + M.map(m => `\n${offLib(m)} – ${offJour(m)}\n` + (offBesoins(m, m.officiels).map(r => { const p = poste(m, r); return `  • ${OFF_ROLES[r]} : ${p && p.statut !== 'refuse' ? (p.nom || '?') + (p.statut === 'confirme' ? ' ✅' : ' (à confirmer)') : '❓ on cherche quelqu’un'}`; }).join('\n') || '  • rien à fournir')).join('\n') + '\n\nDispos et réponses dans l’appli : asm-live.vercel.app/#/officiels';
      openSheet(`<h3 id="shTitle">Texte pour WhatsApp</h3><textarea id="offTxt" style="width:100%;height:240px">${esc(t)}</textarea><div class="foot" style="margin-top:8px"><button class="fbtn primary" id="offCopy">Copier</button><button class="fbtn" id="offClose">Fermer</button></div>`);
      $('offCopy').onclick = async () => { try{ await navigator.clipboard.writeText(t); toast('Texte copié'); closeSheet(); }catch(e){ $('offTxt').select(); } };
      $('offClose').onclick = closeSheet;
    };
  }
  function choisir(m, r){
    const cs = candidats(m, r), p = poste(m, r);
    openSheet(`<h3 id="shTitle">${OFF_ROLES[r]} · ${esc(offLib(m))}</h3><p>${esc(offJour(m))}. Du plus au moins adapté : dispo, choix de la personne, nombre de fois cette saison.</p>
      <div class="alist">${cs.map(c => `<button type="button" class="arow ocand${c.ok ? '' : ' off'}" data-u="${c.b.id}"${c.ok ? '' : ' disabled'}><div class="who"><b>${esc(c.b.nom)}</b><small>${c.dj === 'oui' ? '✅ dispo' : c.dj === 'non' ? '❌ pas dispo' : '❔ pas répondu'} · ${c.b.saison || 0} fois cette saison${c.raisons.length ? ' · ' + esc(c.raisons.join(' · ')) : ''}</small></div></button>`).join('') || '<div class="empty">Personne du groupe arbitres n’a ce poste : ajoute-le dans l’onglet « Groupe arbitres ».</div>'}</div>
      <div class="foot" style="margin-top:8px">${p ? '<button class="fbtn" id="offVide">Laisser vide</button>' : ''}<button class="fbtn" id="offNo">Annuler</button></div>`);
    view.ownerDocument.querySelectorAll('#shBody [data-u]').forEach(b => b.onclick = async () => {
      const { error } = await sb.rpc('officiels_affecter', { p_match: m.id, p_poste: r, p_user: b.dataset.u });
      closeSheet(); if (error){ toast('Modification refusée'); return; } recharger();
    });
    if ($('offVide')) $('offVide').onclick = async () => { await sb.rpc('officiels_affecter', { p_match: m.id, p_poste: r, p_user: null }); closeSheet(); recharger(); };
    $('offNo').onclick = closeSheet;
  }

  // ----- Bénévole (moi) -----
  function moi(){
    const d = dispoDe(D.moi.id) || { sam: null, dim: null, prefs: {} };
    const jours = [['sam', 'Samedi'], ['dim', 'Dimanche']].filter(([k]) => M.some(m => (offEstSamedi(m)) === (k === 'sam')));
    const mes = M.flatMap(m => (m.postes || []).filter(p => p.user_id === D.moi.id && p.statut !== 'refuse').map(p => [m, p]));
    const joue = joueEn(D.moi);
    const role = { touche: '', delegue: '🧾 Accueil des officiels et des adversaires, tablette de la feuille de match, sécurité autour du terrain.', central: '📣 Sifflet, cartons, montre. Tu remplis la tablette avec le délégué.' };
    return `${mes.length ? `<div class="sec">Mes désignations</div>${mes.map(([m, p]) => `<section class="ocard moi"><b>${OFF_ROLES[p.poste]}</b> · ${esc(offLib(m))}<br><small>${esc(offJour(m))}${m.club_side === 'H' ? ' · à Mésanger' : m.lieu ? ' · ' + esc(m.lieu) : ''}</small>
        ${role[p.poste] ? `<p class="note" style="margin:6px 0">${role[p.poste]}</p>` : ''}
        ${p.statut === 'confirme' ? `<span class="ost confirme">Confirmé ✓</span> <button class="link" data-non="${m.id}|${p.poste}">Je ne peux plus</button>` : `<div class="foot" style="margin-top:6px"><button class="fbtn primary" data-oui="${m.id}|${p.poste}">Je confirme</button><button class="fbtn" data-non="${m.id}|${p.poste}">Je ne peux pas</button></div>`}</section>`).join('')}` : ''}
      ${M.length ? `<div class="sec">Mes dispos ce week-end</div>
      <section class="ocard">${jours.map(([k, l]) => `<div class="odispo"><span>${l}</span><div class="seg">${[['oui', 'Dispo'], ['non', 'Pas dispo']].map(([v, t]) => `<button type="button" data-d="${k}|${v}" class="${d[k] === v ? 'on' : ''}">${t}</button>`).join('')}</div></div>`).join('')}
        ${joue.length ? `<p class="note">⚽ Tu es dans la compo de la ${joue.map(x => teamLetter(x.equipe)).join(', ')} : tu ne seras pas proposé aux mêmes heures.</p>` : ''}
        <p class="note">Tu peux faire : ${(D.moi.roles || []).map(r => OFF_ROLES[r].toLowerCase()).join(', ')} <small>(fixé par les responsables)</small></p></section>
      <div class="sec">Où tu aimerais être (facultatif)</div>
      ${M.map(m => { const b = offBesoins(m, m.officiels).filter(r => (D.moi.roles || []).includes(r)), pr = (d.prefs || {})[m.id] || [];
        return `<section class="ocard"><div class="ohead"><span class="tchip">${teamLetter(m.equipe)}</span><div><b>${m.club_side === 'H' ? '🏠 contre' : '🚌 à'} ${esc(offAdv(m))}</b><small>${esc(offJour(m))}</small></div></div>
          ${b.length ? `<div class="chipbar">${b.map(r => `<button type="button" data-pref="${m.id}|${r}" class="${pr.includes(r) ? 'on' : ''}">${OFF_ROLES[r]}</button>`).join('')}</div>` : '<p class="note" style="margin:6px 0 0">Pas de besoin pour toi sur ce match.</p>'}</section>`; }).join('')}` : '<div class="empty">Pas de match seniors ce week-end.</div>'}`;
  }
  function bindMoi(){
    const d = dispoDe(D.moi.id) || { sam: null, dim: null, prefs: {} };
    const enregistrer = async () => { const { error } = await sb.rpc('officiels_set_dispo', { p_samedi: offWk, p_sam: d.sam || '', p_dim: d.dim || '', p_prefs: d.prefs || {} }); if (error){ toast(isNetErr(error) ? 'Pas de réseau' : 'Enregistrement refusé'); return; } toast('Dispos enregistrées'); recharger(); };
    view.querySelectorAll('[data-d]').forEach(b => b.onclick = () => { const [k, v] = b.dataset.d.split('|'); d[k] = d[k] === v ? null : v; enregistrer(); });
    view.querySelectorAll('[data-pref]').forEach(b => b.onclick = () => { const [id, r] = b.dataset.pref.split('|'); d.prefs = d.prefs || {}; const l = d.prefs[id] || []; d.prefs[id] = l.includes(r) ? l.filter(x => x !== r) : [...l, r]; enregistrer(); });
    view.querySelectorAll('[data-oui]').forEach(b => b.onclick = async () => { const [id, r] = b.dataset.oui.split('|'); const { error } = await sb.rpc('officiels_repondre', { p_match: id, p_poste: r, p_ok: true }); toast(error ? 'Refusé' : 'Merci, c’est noté !'); recharger(); });
    view.querySelectorAll('[data-non]').forEach(b => b.onclick = () => askConfirm('Tu ne peux pas ?', 'Les responsables sont prévenus tout de suite pour trouver quelqu’un d’autre.', 'Je ne peux pas', async () => {
      const [id, r] = b.dataset.non.split('|'); const { error } = await sb.rpc('officiels_repondre', { p_match: id, p_poste: r, p_ok: false });
      if (error){ toast('Refusé'); return; } offNotif(id, 'refus'); toast('C’est noté, les responsables sont prévenus'); recharger();
    }));
  }

  view.innerHTML = `<div class="offwrap">${isAdmin() ? adminTabs('arbitres') : ''}
    <div class="acctop"><h1>Officiels</h1>${isAdmin() ? '' : '<a class="link" href="#/compte">← Mon compte</a>'}</div>
    ${D.staff ? `<div class="seg admtabs offtabs">${[['coord', 'Coordination'], ['groupe', 'Groupe arbitres']].concat(benevole ? [['moi', 'Mes dispos']] : []).map(([k, l]) => `<a href="javascript:void 0" data-mode="${k}" class="${offMode === k ? 'on' : ''}">${l}</a>`).join('')}</div>` : ''}
    ${offMode === 'groupe' ? '<div id="offGrp"><div class="loading">Chargement…</div></div>' : `<select id="offWk" class="offsel">${wks.map(w => `<option value="${w}"${w === offWk ? ' selected' : ''}>Week-end du ${new Date(w + 'T12:00:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}</option>`).join('')}</select>
    ${offMode === 'coord' ? coord() : moi()}`}</div>`;
  if ($('offWk')) $('offWk').onchange = e => { offWk = e.target.value; officielsView(); };
  view.querySelectorAll('[data-mode]').forEach(a => a.onclick = () => { offMode = a.dataset.mode; officielsView(); });
  if (offMode === 'groupe') offGroupe(); else if (offMode === 'coord') bindCoord(); else bindMoi();
}

// Groupe arbitres : les coordinateurs choisissent qui en fait partie et ce que chacun peut faire
async function offGroupe(){
  const box = $('offGrp'); if (!box) return;
  const { data: C, error } = await sb.rpc('officiels_comptes');
  if (!$('offGrp')) return;
  if (error || !C){ box.innerHTML = '<div class="empty">Impossible de charger les comptes.</div>'; return; }
  const membres = C.filter(c => (c.roles || []).length);
  box.innerHTML = `<p class="note" style="margin:0 0 10px">Seuls les membres du groupe reçoivent le sondage des dispos et peuvent être désignés. Tu choisis pour chacun les postes qu’il peut tenir.</p>
    <button class="fbtn primary" id="offAjout" style="width:100%;margin-bottom:12px">+ Ajouter au groupe</button>
    <div class="sec">Membres · ${membres.length}</div>
    ${membres.length ? '<div class="alist">' + membres.map(c => `<div class="arow"><div class="who"><b>${esc(c.nom)}</b><small>${c.roles.map(r => OFF_ROLES[r]).join(' · ')}${c.licence ? ' · licence ' + esc(c.licence) : ''}</small></div><button type="button" class="amod" data-grp="${c.id}">Modifier</button></div>`).join('') + '</div>' : '<div class="empty">Personne pour l’instant. Ajoute les bénévoles qui font délégué ou arbitre.</div>'}`;
  const editer = c => {
    const r = c.roles || [];
    openSheet(`<h3 id="shTitle">${esc(c.nom)}</h3><p>Postes qu’il ou elle peut tenir :</p>
      <div class="offroles">${Object.entries(OFF_ROLES).map(([k, l]) => `<label class="fl"><input type="checkbox" value="${k}"${r.includes(k) ? ' checked' : ''}><span>${l}</span></label>`).join('')}</div>
      <label class="field"><span>Numéro de licence <small>(feuille de match, facultatif)</small></span><input id="grpLic" inputmode="numeric" autocomplete="off" value="${esc(c.licence || '')}"></label>
      <div class="foot" style="margin-top:8px"><button class="fbtn primary" id="grpOk">Enregistrer</button>${r.length ? '<button class="fbtn danger" id="grpOut">Retirer du groupe</button>' : '<button class="fbtn" id="grpNo">Annuler</button>'}</div>`);
    const save = async roles => {
      const { error: e } = await sb.rpc('officiels_set_roles', { p_user: c.id, p_roles: roles, p_licence: $('grpLic').value });
      closeSheet(); if (e){ toast(isNetErr(e) ? 'Pas de réseau' : 'Modification refusée'); return; }
      toast(roles.length ? (r.length ? 'Postes mis à jour' : c.nom + ' ajouté au groupe') : c.nom + ' retiré du groupe'); offGroupe();
    };
    $('grpOk').onclick = () => { const roles = [...document.querySelectorAll('#shBody input[type=checkbox]:checked')].map(i => i.value); if (!roles.length){ toast('Coche au moins un poste (ou « Retirer du groupe »)'); return; } save(roles); };
    if ($('grpOut')) $('grpOut').onclick = () => save([]);
    if ($('grpNo')) $('grpNo').onclick = closeSheet;
  };
  box.querySelectorAll('[data-grp]').forEach(b => b.onclick = () => editer(C.find(c => c.id === b.dataset.grp)));
  $('offAjout').onclick = () => {
    const autres = C.filter(c => !(c.roles || []).length);
    openSheet(`<h3 id="shTitle">Ajouter au groupe arbitres</h3><input id="grpQ" class="dpq" type="search" placeholder="Rechercher un nom…" autocomplete="off"><div class="alist dplist" id="grpList"></div><button class="cancel" id="grpNo2">Annuler</button>`);
    const q = $('grpQ'), list = $('grpList');
    const dessine = () => { const w = sansAccent(q.value).split(/\s+/).filter(Boolean);
      list.innerHTML = autres.filter(c => w.every(x => sansAccent(c.nom).includes(x))).slice(0, 40).map(c => `<button type="button" class="arow dprow" data-add="${c.id}"><div class="who"><b>${esc(c.nom)}</b></div></button>`).join('') || '<div class="empty">Aucun compte ne correspond.</div>';
      list.querySelectorAll('[data-add]').forEach(b => b.onclick = () => editer(autres.find(c => c.id === b.dataset.add))); };
    q.oninput = dessine; dessine(); $('grpNo2').onclick = closeSheet;
  };
}

// « Mon compte » : je peux aider comme délégué / arbitre
function offCompteHTML(){
  const roles = (profile && profile.officiel_roles) || [];
  if (!roles.length && !isStaff()) return '';
  return `<div class="card" id="offCard"><h2>🧑‍⚖️ Délégués et arbitres</h2>
    ${roles.length ? `<p class="sub">Tu fais partie du groupe arbitres : ${roles.map(r => OFF_ROLES[r].toLowerCase()).join(', ')}. Donne tes dispos chaque semaine pour les matchs seniors.</p>` : '<p class="sub">Organise les délégués et arbitres des matchs seniors, et gère le groupe arbitres.</p>'}
    <a class="fbtn primary" href="#/officiels" style="width:100%">${roles.length ? 'Mes dispos et désignations' : 'Officiels du week-end'}</a></div>`;
}
function offCompteBind(){}

// Admins : version de l'appli installée sur ce téléphone et dernière version en ligne
async function versionAdmin(){
  const el = $('appVer'); if (!el) return;
  const num = t => { const m = String(t || '').match(/asm-v(\d+)/); return m ? +m[1] : null; };
  let ici = null, enLigne = null;
  try{ ici = Math.max(...(await caches.keys()).map(num).filter(Boolean)); if (!isFinite(ici)) ici = null; }catch(e){}
  try{ enLigne = num(await (await fetch('sw.js?v=' + Date.now(), { cache: 'no-store' })).text()); }catch(e){}
  if (!$('appVer')) return;
  const fv = n => 'v' + String(n).split('').join('.');   // 148 → v1.4.8
  el.innerHTML = `Version de l’appli : <b>${ici ? fv(ici) : enLigne ? fv(enLigne) : '?'}</b>` + (enLigne && ici && enLigne > ici ? ` · <span class="majdispo">${fv(enLigne)} disponible : ferme et rouvre l’appli</span>` : enLigne && ici ? ' · à jour' : '');
}

// Accès : qui a activé les notifications (nombre d'appareils, équipes dont il suit les buts)
async function notifsAcces(){
  const { data, error } = await sb.rpc('notifs_comptes');
  if (error || !data) return;
  const par = new Map(data.filter(x => x.user_id).map(x => [x.user_id, x])), anonymes = (data.find(x => !x.user_id) || {}).appareils || 0;
  // sur la ligne : « 🔔 A, B » (équipes suivies), rien sans notifs ; le filtre « notifs » lit data-notif
  document.querySelectorAll('.arow[data-uid]').forEach(r => {
    const x = par.get(r.dataset.uid), el = r.querySelector('.anotif'); if (!el) return;
    r.dataset.notif = x ? '1' : '0';
    el.classList.toggle('on', !!x);
    el.textContent = x ? '🔔 ' + ((x.equipes || []).length ? x.equipes.map(teamLetter).join(', ') : 'notifs') + (x.appareils > 1 ? ' (' + x.appareils + ' tél.)' : '') : '';
  });
  const sum = $('kAnon');
  if (sum) sum.textContent = anonymes ? '📱 ' + anonymes + ' téléphone' + (anonymes > 1 ? 's' : '') + ' sans compte reçoi' + (anonymes > 1 ? 'vent' : 't') + ' aussi les notifs.' : '';
  if (accAppliquer) accAppliquer();
}
function renderAdminOnline(){
  const rows = document.querySelectorAll('.arow[data-uid]'); if (!rows.length) return;
  const u = onlineUsers();
  rows.forEach(r => {
    const pages = u.get(r.dataset.uid), el = r.querySelector('.onstate');
    r.classList.toggle('isOn', !!pages);
    r.dataset.on = pages ? '1' : '0';
    if (el) el.textContent = pages ? '🟢 ' + [...pages].map(pageLabel).join(', ') : '';
  });
  if (accAppliquer) accAppliquer();
}
function onlineHTML(){
  const metas = Object.values(presState).map(a => (a && a[0]) || {});
  const { n, comptes } = onlineCount();
  const matches = [...((lsGet('asm-home', null) || {}).matches || []), ...presMatches];
  const NOMS = { accueil: 'Accueil', classements: 'Classements', stats: 'Stats joueurs', compte: 'Mon compte', admin: 'Accès', connexion: 'Connexion', nouveau: 'Nouveau match' };
  const label = p => {
    if (!p) return 'Autre';
    if (p.startsWith('match:')){ const m = matches.find(x => x.id === p.slice(6)); return m ? '⚽ ' + teamName(m, 'H') + ' – ' + teamName(m, 'A') : '⚽ Un match'; }
    return NOMS[p] || p;
  };
  const byPage = {}; metas.forEach(m => { byPage[m.page] = (byPage[m.page] || 0) + 1; });
  const rows = Object.entries(byPage).sort((a, b) => b[1] - a[1]);
  return `<div class="onbig"><b>${n}</b><span>personne${n > 1 ? 's' : ''} sur le site en ce moment</span></div>
    <p class="note" style="margin:0 0 10px">${comptes} connecté${comptes > 1 ? 's' : ''} à un compte (toi compris) · ${n - comptes} visiteur${n - comptes > 1 ? 's' : ''}</p>
    <div class="alist">${rows.map(([p, c]) => `<div class="arow"><div class="who"><b>${esc(label(p))}</b></div><span class="oncount">${c}</span></div>`).join('') || '<div class="arow">Personne</div>'}</div>`;
}
let presMatches = [];
async function openOnline(){
  // noms des matchs pas encore chargés sur ce téléphone
  const known = new Set([...((lsGet('asm-home', null) || {}).matches || []), ...presMatches].map(m => m.id));
  const ids = [...new Set(Object.values(presState).map(a => (a && a[0] || {}).page).filter(p => p && p.startsWith('match:')).map(p => p.slice(6)))].filter(id => !known.has(id));
  if (ids.length){ const { data } = await sb.from('matches').select('id,home_name,away_name').in('id', ids); presMatches.push(...(data || [])); }
  openSheet(`<h3 id="shTitle">En ligne</h3><p>Mis à jour en direct.</p><div id="onlineList">${onlineHTML()}</div>
    <button class="cancel" id="onNo">Fermer</button>`);
  $('onNo').onclick = closeSheet;
}
$('online').onclick = openOnline;

// ---------- Démarrage ----------
renderAcct();
if (sb){
  sb.auth.onAuthStateChange((ev, s) => {
    session = s;
    if (ev === 'SIGNED_OUT'){ profile = null; lsSet('asm-profile', null); setEquipes(EQUIPES_BRUT); renderAcct(); }
  });
  loadProfile().catch(()=>{}).finally(() => { routePret = true; route(); flush(); });
  // réseau très lent : on n'attend pas le compte plus de 4 s
  setTimeout(() => { if (!routePret){ routePret = true; route(); } }, 4000);
  // liste des équipes à jour (nouvelle catégorie ajoutée dans la base) : on réaffiche si elle a changé
  sb.from('equipes').select('*').then(({ data }) => {
    if (!data || !data.length || JSON.stringify(data) === JSON.stringify(lsGet('asm-equipes', null))) return;
    lsSet('asm-equipes', data); setEquipes(data); if (!location.hash.startsWith('#/gerer')) route();
  });
  startPresence();
} else { routePret = true; route(); }

// PWA : fonctionnement hors ligne
if ('serviceWorker' in navigator) {
  // clic sur une notification alors que l'appli est déjà ouverte : aller sur la page concernée
  navigator.serviceWorker.addEventListener('message', e => {
    if (!e.data || e.data.type !== 'ouvrir') return;
    const h = new URL(e.data.url, location.href).hash || '#/';
    if (location.hash !== h) location.hash = h; else route();
  });
  navigator.serviceWorker.startMessages();
  // nouvelle version installée : l'appli se recharge toute seule (sauf pendant la saisie d'un match)
  const avaitControleur = !!navigator.serviceWorker.controller;
  let recharge = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!avaitControleur || recharge) return;
    if (location.hash.startsWith('#/gerer')) return toast('Mise à jour prête : relance l\'appli après le match');
    recharge = true; location.reload();
  });
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').then(reg => {
      reg.addEventListener('updatefound', () => {
        const nw = reg.installing;
        nw && nw.addEventListener('statechange', () => {
          if (nw.state === 'installed' && navigator.serviceWorker.controller && location.hash.startsWith('#/gerer')) toast('Mise à jour prête : relance l\'appli');
        });
      });
      // appli restée ouverte en arrière-plan : vérifie s'il y a une nouvelle version quand on revient dessus
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
    }).catch(()=>{});
  });
}
