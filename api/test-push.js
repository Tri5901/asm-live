// Notification d'essai envoyée au seul téléphone qui la demande (il fournit son propre abonnement).
const webpush = require('web-push');
const VAPID_PUBLIC = 'BHA2nAZhD5cIT_AR11aLFpXaH9RZyg32nn5W088Es3meXzr0aBAfM6gCCW1lgR7ZTOoKIofXqjZml7s8Prmyh80';
// Seuls les services de notification des navigateurs sont acceptés
const PUSH_HOSTS = /(^|\.)(fcm\.googleapis\.com|push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com)$/;

// Limite (audit du 29/11) : pas plus de 6 essais par téléphone en 10 min, ni 30 en tout par minute,
// pour qu'on ne puisse pas bombarder un téléphone d'essais en boucle.
const essais = new Map();
let minute = 0, ceMinute = 0;
function tropDEssais(endpoint){
  const t = Date.now();
  if (t - minute > 60000){ minute = t; ceMinute = 0; }
  if (++ceMinute > 30) return true;
  for (const [k, v] of essais) if (!v.some(x => t - x < 600000)) essais.delete(k);
  const l = (essais.get(endpoint) || []).filter(x => t - x < 600000);
  if (l.length >= 6) return true;
  l.push(t); essais.set(endpoint, l);
  return false;
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST uniquement' });
  const sub = req.body && req.body.subscription;
  let host = '';
  try { host = new URL(sub.endpoint).hostname; } catch (e) {}
  if (!sub || !sub.keys || !sub.keys.p256dh || !sub.keys.auth || !PUSH_HOSTS.test(host)) return res.status(400).json({ error: 'abonnement invalide' });
  if (tropDEssais(String(sub.endpoint))) return res.status(429).json({ error: 'trop d’essais, réessaie dans quelques minutes' });
  if (!process.env.VAPID_PRIVATE_KEY) return res.status(500).json({ error: 'clé VAPID manquante' });
  webpush.setVapidDetails('https://asm-live.vercel.app', VAPID_PUBLIC, process.env.VAPID_PRIVATE_KEY);
  try {
    // aperçu d'une notification réelle (envoyé seulement à ce téléphone)
    const APERCUS = {
      debut: { title: "▶️ C'est parti ! AS Mésanger C – Ancenis RCASG 2", body: "Coup d'envoi : suis le match en direct.", url: '/#/match/a927dc47-0726-4752-8b0e-fba9963c578c', tag: 'essai-debut' },
      but: { title: '⚽ BUT DE MÉSANGER ! (AS Mésanger B)', body: "Score 0-𝟭 · FC Le Cellier Mauves 2 contre AS Mésanger B · 27' · n°9 Simon Bodier", url: '/', tag: 'essai-but' },
      carton: { title: '🟨 Carton jaune pour Nathan Vigneron', body: "Nathan Vigneron (n°5) prend un carton jaune à la 20'.\nScore 𝟭-0 · AS Mésanger C contre Riaillé UFCE Donneau", url: '/', tag: 'essai-carton' }
    };
    const msg = APERCUS[req.body.apercu] || { title: '✅ Notifications activées', body: 'Tu recevras ici chaque but et chaque carton des équipes choisies.', url: '/', tag: 'essai' };
    await webpush.sendNotification(sub, JSON.stringify(msg), { TTL: 60, urgency: 'high' });
    res.json({ ok: true });
  } catch (e) {
    res.status(502).json({ error: 'envoi refusé par le service de notification', status: e.statusCode || null });
  }
};
