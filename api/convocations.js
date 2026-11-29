// Convocations du week-end → compos des matchs (sans numéros). Appelé le samedi par le minuteur de la base (pg_cron),
// avec une clé. Lit la feuille Google publiée sur asmfootball.fr/convocations/seniors, retrouve le match de chaque
// équipe à la date indiquée et envoie les noms à la base, qui ne remplit que les compos encore vides,
// ainsi que l'heure de rendez-vous au stade (« RDV au STADE à »).
const SUPABASE_URL = 'https://xzzttulqlydcespgkpnx.supabase.co';
const SUPABASE_KEY = 'sb_publishable_VwLyp5ROGzidc4oHWehoLg_kIehYAcE';
// une feuille par catégorie : « Equipe A, B… » de la feuille Seniors = Senior A, B… ; « Equipe A » de la feuille Seniors F = Senior F
const FEUILLES = [
  { url: 'https://docs.google.com/spreadsheets/d/e/2PACX-1vTRVvGcXBPj8hUXVcxWVH-9fnv0juykXnyFc79hu2C_J_dmNnZ209hxm1eqDdwjMsHfonsRB3dYjImv/pub?gid=1926192979&single=true&output=csv',
    equipe: (equipes, l) => equipes.find(e => e.court === l && /^Seniors?( M)?$/.test(e.categorie)) },
  { url: 'https://docs.google.com/spreadsheets/d/e/2PACX-1vQTEKqydj3AM5AB6gvqEjItZY02MNngvkr7H5kGTvKoDFoTr8FjZGZgi-ooJsmWvDQnMvyMalJ_KXH1/pub?gid=977973456&single=true&output=csv',
    equipe: (equipes, l) => l === 'A' ? equipes.find(e => e.categorie === 'Senior F') : null }
];
const H = { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + SUPABASE_KEY, 'Content-Type': 'application/json' };
const webpush = require('web-push');
const { matchsMasques } = require('./_notif-evenement');
const VAPID_PUBLIC = 'BHA2nAZhD5cIT_AR11aLFpXaH9RZyg32nn5W088Es3meXzr0aBAfM6gCCW1lgR7ZTOoKIofXqjZml7s8Prmyh80';
const heureFr = iso => new Date(iso).toLocaleTimeString('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' }).replace(':', 'h').replace(/^0/, '');
const jourFr = iso => new Date(iso).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris', weekday: 'long' });

// « Convocations sorties » (Tristan, 15/11) : une notification par téléphone, une seule fois par match (la base marque le match).
// Plusieurs équipes : une seule notification qui les liste. Téléphone abonné avec son compte connecté : on lui dit en plus s'il
// joue (et avec quelle équipe), s'il est dirigeant, arbitre, arbitre de touche ou à la police de terrain, même pour une équipe
// qu'il ne suit pas (reconnu par le nom du compte ou le joueur lié, sans accents, majuscules ni ordre prénom / nom).
const ROLES = ['joueur', 'dirigeant', 'arbitre', 'touche', 'police'];
function texteRole(role, x, long){
  const eq = x.loisirs ? 'les Loisirs' : 'la ' + x.court, match = `${x.m.home_name} – ${x.m.away_name}`;
  const quand = `${jourFr(x.m.kickoff)} ${heureFr(x.m.kickoff)}`, rdv = x.rdv ? `, RDV ${heureFr(x.rdv)}` : '';
  return {
    joueur: long ? `Tu joues avec ${eq} : ${quand}${rdv}` : `Tu joues avec ${eq}`,
    dirigeant: long ? `Tu fais partie des dirigeants de ${eq} : ${quand}${rdv}` : `Tu fais partie des dirigeants de ${eq}`,
    arbitre: long ? `Tu arbitres ${match} : ${quand}` : 'Tu arbitres ce match',
    touche: long ? `Tu es à la touche pour ${match} : ${quand}` : 'Tu es à la touche',
    police: long ? `Tu fais la police de terrain pour ${match} : ${quand}` : 'Tu fais la police de terrain'
  }[role];
}
async function notifierConvocations(cleSecrete, convoc, matchs, equipes, dirigeants){
  if (!convoc.length || !process.env.VAPID_PRIVATE_KEY) return 0;
  const r = await fetch(SUPABASE_URL + '/rest/v1/rpc/convoc_targets', { method: 'POST', headers: H, body: JSON.stringify({ p_cle: cleSecrete, p_matches: convoc.map(d => d.match_id) }) });
  if (!r.ok) throw new Error('base ' + r.status);
  const cibles = await r.json();
  if (!Array.isArray(cibles) || !cibles.length) return 0;
  const masques = await matchsMasques([...new Set(cibles.map(c => c.match_id))]);
  // nom → clé de comparaison (au moins prénom + nom, pour ne pas reconnaître quelqu'un sur un seul mot)
  const clePers = n => { const c = cle(n); return c.includes(' ') ? c : ''; };
  const humain = v => v && v !== 'officiel' && v !== 'adversaire' ? clePers(v) : '';
  const info = new Map(convoc.map(d => {
    const m = matchs.find(x => x.id === d.match_id) || {}, eq = equipes.find(e => e.id === m.equipe) || {}, a = d.arbitrage || {};
    const pers = { joueur: new Set(d.joueurs.map(clePers)), dirigeant: new Set((dirigeants.get(d.match_id) || []).map(clePers)),
      arbitre: new Set([humain(a.arbitre)]), touche: new Set([humain(a.touche)]), police: new Set([humain(a.police)]) };
    Object.values(pers).forEach(s => s.delete(''));
    return [d.match_id, { m, nous: (m.club_side === 'A' ? m.away_name : m.home_name) || 'AS Mésanger', court: eq.court || '', loisirs: eq.categorie === 'Loisirs',
      fem: /(^|\s)F$/.test(eq.categorie || ''), n: d.joueurs.length, rdv: d.rdv, pers }];
  }));
  // par téléphone : les matchs des équipes suivies, et ceux où la personne du compte a un rôle
  const parTel = new Map();
  cibles.forEach(c => {
    const x = info.get(c.match_id);
    if (masques.has(c.match_id) || !x || !x.m.id) return;
    const moi = [clePers(c.nom), clePers(c.joueur)].filter(Boolean);
    const roles = ROLES.filter(ro => moi.some(k => x.pers[ro].has(k)));
    const suivi = c.suivi !== false;
    if (!suivi && !roles.length) return;
    const e = parTel.get(c.endpoint) || { s: c, ids: [], roles: new Map() };
    if (!e.ids.includes(c.match_id)) e.ids.push(c.match_id);
    if (roles.length) e.roles.set(c.match_id, roles);
    parTel.set(c.endpoint, e);
  });
  const maj = t => t.charAt(0).toUpperCase() + t.slice(1);
  webpush.setVapidDetails('https://asm-live.vercel.app', VAPID_PUBLIC, process.env.VAPID_PRIVATE_KEY);
  let sent = 0;
  await Promise.all([...parTel.values()].map(async ({ s, ids, roles }) => {
    const ms = ids.map(id => info.get(id)).sort((a, b) => new Date(a.m.kickoff) - new Date(b.m.kickoff)), x = ms[0];
    const perso = ms.flatMap(y => (roles.get(y.m.id) || []).map(ro => '👉 ' + texteRole(ro, y, ms.length > 1)));
    const payload = ms.length === 1 ? {
      title: `📋 Convocations sorties · ${x.nous}`,
      body: (perso.length ? perso.join('\n') + '\n' : '') + `${maj(jourFr(x.m.kickoff))} à ${heureFr(x.m.kickoff)} · ${x.m.home_name} – ${x.m.away_name}\n`
        + (x.rdv ? `RDV au stade à ${heureFr(x.rdv)} · ` : '') + `${x.n} ${x.fem ? 'joueuses convoquées' : 'joueurs convoqués'}`,
      url: `/#/match/${x.m.id}`, tag: `convoc-${x.m.id}`, team: x.m.equipe
    } : {
      title: `📋 Convocations sorties · ${ms.length} équipes`,
      body: [...perso, ...ms.filter(y => !roles.has(y.m.id)).map(y => `${y.nous} : ${jourFr(y.m.kickoff)} ${heureFr(y.m.kickoff)}` + (y.rdv ? `, RDV ${heureFr(y.rdv)}` : ''))].join('\n'),
      url: '/', tag: 'convoc-' + ms.map(y => y.m.id.slice(0, 8)).join('-')
    };
    try { await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload), { TTL: 43200, urgency: 'normal' }); sent++; }
    catch (e) { /* téléphone désabonné : ignoré */ }
  }));
  return sent;
}

// CSV simple (champs entre guillemets possibles)
function csv(t) {
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"' && t[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
    else cur += c;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows.map(r => r.map(x => x.replace(/\s+/g, ' ').trim()));
}
const cle = n => String(n || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z ]/g, ' ').split(/\s+/).filter(Boolean).sort().join(' ');
// fautes récurrentes de la feuille du club → orthographe exacte (Tristan, 09/11)
const CORRECTIONS = { [cle('Audrey Walgreaf')]: 'Audrey Walgraef' };
const cap = w => w.toLowerCase().replace(/(^|[-' ])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
// « BENARD Romain » → « Romain Benard » (mots en majuscules = nom de famille)
const prenomNom = s => {
  const mots = s.split(' ').filter(Boolean);
  const nom = mots.filter(w => w === w.toUpperCase() && /\p{L}/u.test(w)), pre = mots.filter(w => !(w === w.toUpperCase() && /\p{L}/u.test(w)));
  return (pre.length && nom.length ? cap(pre.join(' ')) + ' ' + cap(nom.join(' ')) : cap(s)).trim();
};
// « 04/10/2026 » + « 13H30 » (heure de Paris) → instant ISO
function rdvISO(date, h) {
  const d = String(date).match(/^(\d{2})\/(\d{2})\/(\d{4})$/), t = String(h || '').match(/(\d{1,2})\s*[Hh:]\s*(\d{2})?/);
  if (!d || !t) return null;
  const guess = Date.UTC(+d[3], +d[2] - 1, +d[1], +t[1], +(t[2] || 0));
  const off = n => { const p = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Paris', timeZoneName: 'shortOffset' }).formatToParts(new Date(n)).find(x => x.type === 'timeZoneName').value; const m = p.match(/GMT([+-]\d+)?/); return (m && m[1] ? +m[1] : 0) * 3600000; };
  return new Date(guess - off(guess - off(guess))).toISOString();
}
const jourParis = iso => new Date(iso).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', year: 'numeric' });

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST uniquement' });
  const k = req.body && req.body.cle;
  if (!k || typeof k !== 'string' || k.length > 200) return res.status(400).json({ error: 'requête invalide' });
  // clé vérifiée avant tout (audit du 29/11) : sans elle, rien n'est lu (ni la base, ni les feuilles Google)
  // convoc_targets avec une liste vide ne fait que contrôler la clé
  const ctl = await fetch(SUPABASE_URL + '/rest/v1/rpc/convoc_targets', { method: 'POST', headers: H, body: JSON.stringify({ p_cle: k, p_matches: [] }) }).catch(() => null);
  if (!ctl || !ctl.ok) return res.status(403).json({ error: 'refusé' });
  // le minuteur (en heure UTC) appelle aux deux heures possibles été/hiver : on ne garde que vendredi 22 h 45 (l'heure où elles
  // sortent souvent, Tristan 15/11) et 23 h, samedi 10 h et 18 h, à l'heure de Paris (sauf appel à la main avec force)
  if (!req.body.force){
    const p = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date());
    const jour = (p.find(x => x.type === 'weekday') || {}).value || '', h = +((p.find(x => x.type === 'hour') || {}).value), mn = +((p.find(x => x.type === 'minute') || {}).value);
    const ok = (/^ven/i.test(jour) && ((h === 23 && mn < 30) || (h === 22 && mn >= 30))) || (/^sam/i.test(jour) && (h === 10 || h === 18));
    if (!ok) return res.json({ compos: 0, info: 'pas l’heure (' + jour + ' ' + h + ' h ' + String(mn).padStart(2, '0') + ' à Paris)' });
  }

  const [equipes, matchs, connus] = await Promise.all([
    fetch(SUPABASE_URL + '/rest/v1/equipes?select=id,court,categorie', { headers: H }).then(r => r.json()),
    fetch(SUPABASE_URL + '/rest/v1/matches?select=id,equipe,kickoff,status,club_side,home_name,away_name&status=eq.prevu', { headers: H }).then(r => r.json()),
    fetch(SUPABASE_URL + '/rest/v1/matches?select=club_side,rosters&rosters=not.is.null&order=kickoff.desc', { headers: H }).then(r => r.json())
  ]);
  // orthographe déjà utilisée dans l'appli pour chaque joueur
  const vus = new Map();
  connus.forEach(m => ((m.rosters || {})[m.club_side] || []).forEach(p => {
    if (!p.name) return; const c = cle(p.name), e = vus.get(c) || {}; e[p.name] = (e[p.name] || 0) + 1; vus.set(c, e);
  }));
  const nomConnu = s => { if (CORRECTIONS[cle(s)]) return CORRECTIONS[cle(s)]; const e = vus.get(cle(s)); return e ? Object.entries(e).sort((a, b) => b[1] - a[1])[0][0] : prenomNom(s); };

  const data = [], detail = [], dirigeants = new Map();
  for (const F of FEUILLES) {
  let rows;
  try { rows = csv(await (await fetch(F.url)).text()); } catch (e) { detail.push('feuille illisible'); continue; }
  const tete = rows.find(r => r.some(c => /^Equipe\s+\S+/i.test(c)));
  if (!tete) { detail.push('feuille illisible'); continue; }
  const dateRow = rows.find(r => /^Date/i.test(r[0] || '')) || [];
  const rdvRow = rows.find(r => /^RDV/i.test(r[0] || '')) || [];
  // arbitrage (bas de la convocation) : « OFFICIEL », « ADVERSAIRE » ou le nom d'un bénévole du club
  const ligne = re => rows.find(r => re.test(r[0] || '')) || [];
  const arbRow = ligne(/^Arbitre\s*:?$/i), toucheRow = ligne(/^Arbitre de touche/i), policeRow = ligne(/^Police/i);
  const poste = v => { v = String(v || '').trim(); return !v ? null : /^officiel/i.test(v) ? 'officiel' : /^advers/i.test(v) ? 'adversaire' : prenomNom(v); };
  const cols = tete.map((c, i) => [i, (c.match(/^Equipe\s+(\S+)/i) || [])[1]]).filter(x => x[1]);
  for (const [c, lettre] of cols) {
    const eq = F.equipe(equipes, lettre), court = eq ? eq.court : lettre;
    const date = dateRow[c];
    if (!eq || !/^\d{2}\/\d{2}\/\d{4}$/.test(date || '')) continue;
    // le vendredi soir, la feuille peut encore montrer la convocation de la semaine passée :
    // on ne prend qu'un match à venir (dans les 3 jours) dont la date est exactement celle de la convocation
    const maintenant = Date.now();
    const m = matchs.find(x => x.equipe === eq.id && jourParis(x.kickoff) === date
      && new Date(x.kickoff).getTime() > maintenant && new Date(x.kickoff).getTime() < maintenant + 3 * 86400000);
    if (!m) { detail.push(court + ' : pas de match à venir le ' + date + ' (convocation ancienne ou autre date)'); continue; }
    const joueurs = rows.filter(r => /^\d+$/.test(r[c] || '') && (r[c + 1] || '').length > 1).map(r => nomConnu(r[c + 1]));
    const rdv = rdvISO(date, rdvRow[c]);
    const arbitrage = { arbitre: poste(arbRow[c + 1]), touche: poste(toucheRow[c + 1]), police: poste(policeRow[c + 1]) };
    const aArb = Object.values(arbitrage).some(Boolean);
    // dirigeants (sous les joueurs, jusqu'à la rubrique suivante) : seulement pour la notification personnelle
    const iDir = rows.findIndex(r => /^Dirigeants/i.test(r[0] || ''));
    if (iDir >= 0) for (let i = iDir; i < Math.min(rows.length, iDir + 6); i++){
      if (i > iDir && ((rows[i][0] || '').trim() || rows[i].every(v => !v))) break;
      if ((rows[i][c + 1] || '').length > 1) dirigeants.set(m.id, [...(dirigeants.get(m.id) || []), prenomNom(rows[i][c + 1])]);
    }
    if (joueurs.length || rdv || aArb) {
      data.push({ match_id: m.id, joueurs, rdv, ...(aArb ? { arbitrage } : {}) });
      detail.push(court + ' : ' + joueurs.length + ' joueurs' + (rdv ? ', RDV ' + rdvRow[c] : '') + (aArb ? ', arbitrage' : ''));
    }
  }
  }
  if (!data.length) return res.json({ compos: 0, detail });
  const r = await fetch(SUPABASE_URL + '/rest/v1/rpc/convocations_compos', { method: 'POST', headers: H, body: JSON.stringify({ p_cle: k, p_data: data }) });
  if (!r.ok) return res.status(403).json({ error: 'refusé' });
  const compos = await r.json();
  let notifs = 0;
  try { notifs = await notifierConvocations(k, data.filter(d => d.joueurs.length), matchs, equipes, dirigeants); }
  catch (e) { detail.push('notification impossible : ' + e.message); }
  res.json({ compos, notifs, detail });
};
