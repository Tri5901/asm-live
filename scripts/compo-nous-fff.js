// NOTRE compo et NOS remplacements alignés sur la feuille de match FFF, après le match (tâche du dimanche ; Tristan, 29/11 :
// « la feuille FFF fait foi »). Remplace scripts/numeros-fff.js, qui ne savait que numéroter les joueurs déjà présents.
//   node scripts/compo-nous-fff.js <id du match> <json> [--essai]
//   json = {"joueurs":[{"n":"1","name":"Romain G.","sub":false}, ...], "remplacements":[{"min":"25'","entrant":"Thomas V.","sortant":"Lilian F."}, ...]}
//          (la composition de MESANGER sur la feuille, et ses « Changement pour MESANGER … »)
// Ce que fait le script, joueur par joueur (la FFF écrit « PRÉNOM N. ») :
//   - joueur de notre compo reconnu (prénom + initiale du nom) : numéro de la feuille s'il n'en a pas, titulaire/remplaçant
//     comme sur la feuille ; un numéro déjà saisi et différent n'est jamais changé (les buts et cartons s'y rapportent) ;
//   - homonymes (deux « ROMAIN G. ») : départagés par les numéros qu'ils ont portés dans nos autres matchs ;
//   - joueur de la feuille absent de notre compo : ajouté avec son nom complet, retrouvé dans nos compos (sauf ceux qui ont
//     joué un autre de nos matchs le même jour) ; introuvable : ajouté tel qu'écrit par la FFF ;
//   - joueur de notre compo absent de la feuille et SANS numéro (convoqué qui n'a pas joué) : retiré ; avec un numéro : gardé ;
//   - nos remplacements de la feuille : ajoutés seulement si aucun n'a été saisi pour ce match.
// Jamais les buts, les cartons, ni l'équipe adverse. --essai : montre ce qui serait fait, sans rien écrire.
// Clé lue dans C:\Users\Utilisateur\.asm-live\classements.key (jamais affichée).
const fs = require('fs');
const path = require('path');
const os = require('os');

const URL_ = 'https://xzzttulqlydcespgkpnx.supabase.co';
const KEY = 'sb_publishable_VwLyp5ROGzidc4oHWehoLg_kIehYAcE';
const H = { apikey: KEY, Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json' };
const [id, fichier, opt] = process.argv.slice(2);
const essai = opt === '--essai';
if (!/^[0-9a-f-]{36}$/.test(id || '') || !fichier) { console.error('usage : compo-nous-fff.js <id du match> <json> [--essai]'); process.exit(1); }

const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z\s-]/g, '').replace(/\s+/g, ' ').trim();
// « ROMAIN G. » → « romain g »
const cleFFF = nom => { const w = String(nom || '').trim().split(/\s+/); const der = w.pop() || ''; return norm(w.join(' ')) + ' ' + norm(der).charAt(0); };
// « Wilhelm Jourdon Alleau » → [« wilhelm j », « wilhelm jourdon a »] (le prénom peut avoir plusieurs mots)
const clesNom = nom => { const w = String(nom || '').trim().split(/\s+/); const out = []; for (let i = 1; i < w.length; i++) out.push(norm(w.slice(0, i).join(' ')) + ' ' + norm(w[i]).charAt(0)); return out; };
const correspond = (nom, cle) => clesNom(nom).includes(cle);
const prenom = nom => norm(String(nom || '').trim().split(/\s+/)[0]);
const abrege = nom => /^\S+(\s\S+)*\s\S\.?$/.test(String(nom).trim());
const titre = s => String(s).toLowerCase().replace(/(^|[\s'-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
const num = n => String(n == null ? '' : n).trim();
const minute = m => String(m || '').replace(/[’‘`´]/g, "'").replace(/\s/g, '').replace(/^(\d+(\+\d+)?)'?$/, "$1'");

async function lireTout(chemin){
  const out = [];
  for (let de = 0; ; de += 1000){
    const r = await fetch(URL_ + chemin, { headers: { ...H, Range: `${de}-${de + 999}` } });
    if (!r.ok) throw new Error('lecture ' + r.status + ' ' + await r.text());
    const d = await r.json(); out.push(...d); if (d.length < 1000) return out;
  }
}

(async () => {
  const feuille = JSON.parse(fs.readFileSync(fichier, 'utf8'));
  const F = (feuille.joueurs || []).filter(f => num(f.n) && String(f.name || '').trim()).map(f => ({ n: num(f.n), name: String(f.name).trim(), sub: !!f.sub, cle: cleFFF(f.name) }));
  if (F.length < 7) throw new Error('composition de la feuille trop courte (' + F.length + ' joueurs)');
  const [m] = await (await fetch(URL_ + `/rest/v1/matches?id=eq.${id}&select=id,equipe,kickoff,status,club_side,compo_cachee,rosters,half`, { headers: H })).json();
  if (!m) throw new Error('match introuvable');
  if (m.status !== 'termine' || m.compo_cachee) return console.log('RIEN (match non terminé ou compo cachée)');
  const cs = m.club_side || 'H';
  const tous = await lireTout('/rest/v1/matches?select=id,equipe,kickoff,status,club_side,rosters&rosters=not.is.null&order=id');
  const evs = await lireTout(`/rest/v1/events?match_id=eq.${id}&select=t,k&order=id`);
  const jour = iso => new Date(iso).toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' });
  const autres = tous.filter(x => x.id !== id);
  const nosCompos = autres.map(x => ({ x, ro: ((x.rosters || {})[x.club_side || 'H'] || []) }));
  // numéros portés par un nom dans nos autres matchs ; joueurs qui ont joué un autre de nos matchs le même jour
  const hist = (nom, n) => nosCompos.filter(({ ro }) => ro.some(p => p.name === nom && num(p.n) === n)).length;
  const ailleurs = new Set(nosCompos.filter(({ x }) => x.status === 'termine' && jour(x.kickoff) === jour(m.kickoff)).flatMap(({ ro }) => ro.filter(p => num(p.n)).map(p => p.name)));
  const apparitions = new Map(), dansEquipe = new Map();
  nosCompos.forEach(({ x, ro }) => ro.forEach(p => { if (!p.name || abrege(p.name)) return; apparitions.set(p.name, (apparitions.get(p.name) || 0) + 1); if (x.equipe === m.equipe) dansEquipe.set(p.name, (dansEquipe.get(p.name) || 0) + 1); }));

  const R = ((m.rosters || {})[cs] || []).filter(p => String(p.name || '').trim()).map(p => ({ ...p, n: num(p.n), sub: !!p.sub }));
  const rapport = [], lie = new Map(), garde = new Set();   // lie : index F → index R
  const libresR = () => R.map((r, i) => i).filter(i => ![...lie.values()].includes(i));
  // meilleure répartition (la plus conforme aux numéros déjà portés), unique sinon rien
  // fs_ : joueurs de la feuille, rs : joueurs de notre compo, même clé ; toutes les répartitions possibles sont essayées
  const repartir = (fs_, rs) => {
    if (!fs_.length || !rs.length || fs_.length > 4 || rs.length > 4) return null;
    const fPetit = fs_.length <= rs.length, A = fPetit ? fs_ : rs, B = fPetit ? rs : fs_;
    let best = -1, nb = 0, choix = null;
    const rec = (i, pris, acc) => {
      if (i === A.length){
        const paires = acc.map(([a, b]) => fPetit ? [a, b] : [b, a]);
        const sc = paires.reduce((s, [fi, ri]) => s + hist(R[ri].name, F[fi].n), 0);
        if (sc > best){ best = sc; nb = 1; choix = paires; } else if (sc === best) nb++;
        return;
      }
      for (const b of B) if (!pris.has(b)){ pris.add(b); rec(i + 1, pris, [...acc, [A[i], b]]); pris.delete(b); }
    };
    rec(0, new Set(), []);
    return nb === 1 && best > 0 ? choix : null;
  };
  // 1) même numéro déjà saisi
  F.forEach((f, fi) => { const ri = libresR().find(i => R[i].n === f.n && correspond(R[i].name, f.cle)); if (ri != null) lie.set(fi, ri); });
  // 2) par prénom + initiale, homonymes départagés par l'historique
  for (const cle of [...new Set(F.map(f => f.cle))]){
    const fs_ = F.map((f, i) => i).filter(i => F[i].cle === cle && !lie.has(i));
    const rs = libresR().filter(i => correspond(R[i].name, cle));
    if (!fs_.length || !rs.length) continue;
    if (fs_.length === 1 && rs.length === 1){ lie.set(fs_[0], rs[0]); continue; }
    const c = repartir(fs_, rs);
    if (c){ c.forEach(([fi, ri]) => lie.set(fi, ri)); rapport.push(`homonymes « ${F[fs_[0]].name} » départagés par l'historique : ${c.map(([fi, ri]) => R[ri].name + ' n°' + F[fi].n).join(', ')}`); }
    else { rs.forEach(i => garde.add(i)); rapport.push(`homonymes « ${F[fs_[0]].name} » NON départagés (${rs.map(i => R[i].name).join(', ')}) : à faire à la main`); }
  }
  // 3) même prénom, seul de chaque côté (la FFF écrit parfois un autre nom de famille)
  F.forEach((f, fi) => { if (lie.has(fi)) return;
    const rs = libresR().filter(i => !garde.has(i) && prenom(R[i].name) === prenom(f.name));
    const fs_ = F.map((g, i) => i).filter(i => !lie.has(i) && prenom(F[i].name) === prenom(f.name));
    if (rs.length === 1 && fs_.length === 1){ lie.set(fi, rs[0]); rapport.push(`${R[rs[0]].name} rapproché de « ${f.name} » (n°${f.n}) par le prénom`); } });

  // compo finale
  const pris = new Set(R.filter(r => r.n).map(r => r.n));
  const final = R.map(r => ({ ...r })), retires = [], ajoutes = [];
  for (const [fi, ri] of lie){ const f = F[fi], r = final[ri];
    if (!r.n){ if (!pris.has(f.n)){ r.n = f.n; pris.add(f.n); rapport.push(`${r.name} : n°${f.n}`); } else rapport.push(`${r.name} : n°${f.n} déjà pris dans la compo, laissé sans numéro`); }
    else if (r.n !== f.n) rapport.push(`${r.name} : n°${r.n} saisi, n°${f.n} sur la feuille (gardé tel quel)`);
    if (r.sub !== f.sub){ r.sub = f.sub; rapport.push(`${r.name} : ${f.sub ? 'remplaçant' : 'titulaire'} comme sur la feuille`); } }
  F.forEach((f, fi) => { if (lie.has(fi)) return;
    const dejaLa = new Set(final.map(r => r.name));
    let cands = [...apparitions.keys()].filter(nm => correspond(nm, f.cle) && !dejaLa.has(nm) && !ailleurs.has(nm));
    if (cands.length > 1){ const h = cands.map(nm => hist(nm, f.n)), mx = Math.max(...h); if (mx > 0 && h.filter(v => v === mx).length === 1) cands = [cands[h.indexOf(mx)]]; }
    if (cands.length > 1){ const h = cands.map(nm => dansEquipe.get(nm) || 0), mx = Math.max(...h); if (mx > 0 && h.filter(v => v === mx).length === 1) cands = [cands[h.indexOf(mx)]]; }
    const nom = cands.length === 1 ? cands[0] : titre(f.name);
    if (pris.has(f.n)){ rapport.push(`« ${f.name} » (n°${f.n}) pas ajouté : numéro déjà pris dans la compo`); return; }
    final.push({ n: f.n, name: nom, sub: f.sub }); pris.add(f.n); ajoutes.push(nom);
    rapport.push(`ajouté : ${nom} n°${f.n}${f.sub ? ' (remplaçant)' : ''}${cands.length === 1 ? '' : cands.length ? ` (plusieurs joueurs possibles : ${cands.join(', ')})` : ' (nom complet inconnu)'}`); });
  const lies = new Set(lie.values());
  const compo = final.filter((r, i) => { if (i >= R.length || lies.has(i) || garde.has(i)) return true;
    if (!r.n){ retires.push(r.name); rapport.push(`retiré : ${r.name} (convoqué, pas sur la feuille, sans numéro)`); return false; }
    rapport.push(`gardé : ${r.name} n°${r.n} (pas sur la feuille, mais un numéro a été saisi)`); return true; })
    .sort((a, b) => (a.sub - b.sub) || ((+a.n || 999) - (+b.n || 999)));
  const change = JSON.stringify(compo) !== JSON.stringify(R.slice().sort((a, b) => (a.sub - b.sub) || ((+a.n || 999) - (+b.n || 999))));

  // nos remplacements (seulement si aucun n'a été saisi)
  const numDe = nm => { const c = cleFFF(nm), l = F.filter(f => f.cle === c); return l.length === 1 ? l[0].n : null; };
  const dejaSubs = evs.some(e => e.t === cs && e.k === 'sub');
  const subs = [];
  for (const s of feuille.remplacements || []){
    const min = minute(s.min), in_n = numDe(s.entrant), out_n = numDe(s.sortant), base = +(min.match(/^(\d+)/) || [])[1];
    if (!/^\d{1,3}(\+\d{1,2})?'$/.test(min) || !in_n || !out_n){ rapport.push(`remplacement ${s.min} ${s.entrant} ← ${s.sortant} : joueur non identifié, pas ajouté`); continue; }
    subs.push({ min, in_n, out_n, p: base <= (m.half || 45) ? 1 : 2 });   // 1re mi-temps : minute ≤ durée de la mi-temps (45, 40…) ou 45+x
  }
  if (dejaSubs && subs.length) rapport.push(`remplacements : déjà saisis pendant le match, rien d'ajouté`);
  else subs.forEach(s => rapport.push(`remplacement ${s.min} : n°${s.in_n} entre, n°${s.out_n} sort`));

  rapport.forEach(l => console.log('  · ' + l));
  if (!change && (dejaSubs || !subs.length)) return console.log('RIEN (notre compo est conforme à la feuille)');
  console.log(`COMPO ${compo.length} joueurs : ` + compo.map(p => `${p.n || '—'} ${p.name}${p.sub ? ' (r)' : ''}`).join(', '));
  if (essai) return console.log('ESSAI : rien n\'a été écrit');
  const secret = fs.readFileSync(path.join(os.homedir(), '.asm-live', 'classements.key'), 'utf8').trim();
  const r = await fetch(URL_ + '/rest/v1/rpc/compo_fff', { method: 'POST', headers: H, body: JSON.stringify({ p_secret: secret, p_match: id,
    p_roster: change ? compo : null, p_subs: dejaSubs ? null : subs, p_source: 'feuille FFF (tâche du dimanche)' }) });
  const t = await r.text();
  if (!r.ok) throw new Error('refus : ' + t);
  const res = JSON.parse(t);
  console.log(`ENREGISTRE compo ${res.compo ? 'mise à jour' : 'inchangée'}${ajoutes.length ? ` (+${ajoutes.length})` : ''}${retires.length ? ` (−${retires.length})` : ''}, ${res.remplacements} remplacement(s) ajouté(s)`);
})().catch(e => { console.error('ERREUR ' + e.message); process.exit(1); });
