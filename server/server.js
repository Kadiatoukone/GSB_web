import 'dotenv/config';
import crypto from 'node:crypto';
import express from 'express';
import cors from 'cors';
import session from 'express-session';
import bcrypt from 'bcrypt';
import { db } from './db.js';

const app = express();
const PORT = process.env.PORT || 3000;

if (!process.env.SESSION_SECRET) {
  console.error('SESSION_SECRET manquant dans le fichier .env');
  process.exit(1);
}

// Autorise le front React (Vite) à appeler l'API et à envoyer le cookie de session
app.use(cors({ origin: process.env.FRONT_URL || 'http://localhost:5173', credentials: true }));
app.use(express.json({ limit: '100kb' }));
app.use(
  session({
    name: 'gsb.sid',
    secret: process.env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true, // illisible par le JavaScript du navigateur
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      maxAge: 1000 * 60 * 60 * 2, // 2 heures
    },
  })
);

// Jeton CSRF : le front le demande puis l'envoie dans l'en-tête X-CSRF-Token pour les POST
app.get('/api/csrf-token', (req, res) => {
  if (!req.session.csrf) req.session.csrf = crypto.randomBytes(32).toString('hex');
  res.json({ csrfToken: req.session.csrf });
});

app.use('/api', (req, res, next) => {
  if (req.method === 'GET') return next();
  const recu = String(req.get('X-CSRF-Token') || '');
  const attendu = String(req.session.csrf || '');
  const ok = recu.length > 0 && recu.length === attendu.length &&
    crypto.timingSafeEqual(Buffer.from(recu), Buffer.from(attendu));
  if (!ok) return res.status(403).json({ erreur: 'Requête refusée.' });
  next();
});

// ---------- CONNEXION ----------
// Faux hachage : on compare toujours un mot de passe, même si l'e-mail n'existe pas
const FAUX_HASH = bcrypt.hashSync('mot-de-passe-factice', 12);

app.post('/api/auth/login', async (req, res) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const motDePasse = String(req.body.motDePasse || '');

    // Requête préparée (?) : protège de l'injection SQL
    const [lignes] = await db.execute(
      `SELECT u.id_utilisateur, u.email, u.mot_de_passe_hache, u.nom, u.prenom, u.actif, u.doit_changer_mdp, r.libelle_role
        FROM utilisateur u JOIN role r ON r.id_role = u.id_role
        WHERE u.email = ?`,
      [email]
    ); 
    const user = lignes[0];
    const valide = await bcrypt.compare(motDePasse, user ? user.mot_de_passe_hache : FAUX_HASH);

    // Même message pour tous les échecs : on ne révèle pas si l'e-mail existe
    if (!user || !valide || !user.actif)
      return res.status(401).json({ erreur: 'E-mail ou mot de passe incorrect.' });

    // Nouvel identifiant de session après connexion (évite la fixation de session)
    req.session.regenerate((err) => {
      if (err) { console.error(err); return res.status(500).json({ erreur: 'Une erreur est survenue.' }); }
      req.session.csrf = crypto.randomBytes(32).toString('hex');
      req.session.utilisateur = {
        id: user.id_utilisateur,
        email: user.email,
        nom: user.nom,
        prenom: user.prenom,
        role: user.libelle_role,
      };
      res.json({
        utilisateur: req.session.utilisateur,
        doitChangerMdp: !!user.doit_changer_mdp,
        csrfToken: req.session.csrf,
      });
    });
  } catch (e) {
    console.error(e); // détail uniquement dans la console du serveur
    res.status(500).json({ erreur: 'Une erreur est survenue.' });
  }
});

app.post('/api/auth/logout', (req, res) => {
  req.session.destroy(() => {
    res.clearCookie('gsb.sid');
    res.json({ message: 'Déconnecté.' });
  });
});

app.get('/api/auth/me', (req, res) => {
  if (!req.session.utilisateur) return res.status(401).json({ erreur: 'Non connecté.' });
  res.json({ utilisateur: req.session.utilisateur });
});

// ---------- PROTECTION DE L'ESPACE ADMIN ----------
// Middleware : fonction qui s'exécute AVANT une route. Si elle n'appelle pas next(), la requête s'arrête.
async function exigerAdmin(req, res, next) {
  // 1) Pas d'utilisateur dans la session = pas connecté -> 401
  if (!req.session.utilisateur) return res.status(401).json({ erreur: 'Non connecté.' });
  try {
    // 2) On relit le compte en base : s'il a été désactivé ou a changé de rôle depuis sa connexion,
    //    on le bloque tout de suite au lieu de croire la session sur parole
    const [lignes] = await db.execute(
      `SELECT u.actif, r.libelle_role FROM utilisateur u JOIN role r ON r.id_role = u.id_role
        WHERE u.id_utilisateur = ?`,
      [req.session.utilisateur.id]
    );
    const compte = lignes[0];
    // 3) Connecté mais pas (ou plus) administrateur -> 403
    if (!compte || !compte.actif || compte.libelle_role !== 'Administrateur')
      return res.status(403).json({ erreur: 'Accès réservé aux administrateurs.' });
    next(); // tout est bon : on laisse passer vers la route
  } catch (e) {
    // Erreur imprévue (ex : base arrêtée) : détail dans la console du serveur, message neutre pour le client
    console.error(e);
    res.status(500).json({ erreur: 'Une erreur est survenue.' });
  }
}

// On place le "vigile" devant TOUTES les adresses qui commencent par /api/admin
app.use('/api/admin', exigerAdmin);

// Route de test : elle ne répond que si on est connecté en administrateur.
// Ici req.session.utilisateur existe forcément, car exigerAdmin a déjà tout vérifié.
app.get('/api/admin/verification', (req, res) => {
  res.json({ message: `Bienvenue ${req.session.utilisateur.prenom}, vous êtes administrateur.` });
});

// Les prochaines routes admin (comptes, catalogue, commandes, statistiques) iront ici.

// ---------- ADMIN : COMPTES ----------
// GET /api/admin/comptes : liste de tous les comptes, pour la page Comptes
app.get('/api/admin/comptes', async (req, res) => {
  try {
    // LEFT JOIN profession : un admin n'a pas de profession (id_profession NULL), on le garde quand même
    // "AS" renomme les colonnes au format attendu par React (camelCase)
    // On ne renvoie JAMAIS mot_de_passe_hache au navigateur
    const [comptes] = await db.execute(
      `SELECT u.id_utilisateur AS id, u.prenom, u.nom, u.email, u.actif,
              u.doit_changer_mdp AS doitChangerMdp, u.date_creation AS dateCreation,
              r.libelle_role AS role, p.libelle_profession AS profession, u.id_profession AS idProfession,
              u.etablissement, u.adresse, u.code_postal AS codePostal, u.ville
         FROM utilisateur u
         JOIN role r ON r.id_role = u.id_role
         LEFT JOIN profession p ON p.id_profession = u.id_profession
        ORDER BY u.nom, u.prenom`
    );
    res.json({ comptes });
  } catch (e) {
    console.error(e);
    res.status(500).json({ erreur: 'Une erreur est survenue.' });
  }
});


// Vérifie la connexion à MySQL au démarrage
try {
  await db.query('SELECT 1');
  console.log('Connecté à la base de données.');
} catch (e) {
  console.error('Connexion à la base impossible :', e.message);
  process.exit(1);
}

app.listen(PORT, () => console.log(`Serveur démarré sur http://localhost:${PORT}`));