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
async function requireAdmin(req, res, next) {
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
app.use('/api/admin', requireAdmin);

// Route de test : elle ne répond que si on est connecté en administrateur.
// Ici req.session.utilisateur existe forcément, car requireAdmin a déjà tout vérifié.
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


// GET /api/admin/professions : liste des professions, pour la liste déroulante du formulaire
// (on lit la table au lieu d'écrire la liste en dur dans React : une seule source de vérité, la base)
app.get('/api/admin/professions', async (req, res) => {
  try {
    const [professions] = await db.execute(
      `SELECT id_profession AS id, libelle_profession AS libelle
         FROM profession ORDER BY libelle_profession`
    );
    res.json({ professions });
  } catch (e) {
    console.error(e);
    res.status(500).json({ erreur: 'Une erreur est survenue.' });
  }
});

// Fabrique un mot de passe temporaire aléatoire (10 caractères).
// crypto.randomInt = hasard "cryptographique", impossible à deviner (contrairement à Math.random).
// On évite les caractères qui se ressemblent (0/O, 1/l/I) car l'admin doit le transmettre à la main.
function generateTemporaryPassword() {
  const caracteres = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  let mdp = '';
  for (let i = 0; i < 10; i++) mdp += caracteres[crypto.randomInt(caracteres.length)];
  return mdp;
}

// Nettoie et vérifie les champs d'un compte envoyés par le formulaire.
// Utilisée par la création (POST) ET la modification (PUT) : les règles sont écrites une seule fois.
// Renvoie { erreur } si un champ est faux, sinon { compte } avec les valeurs propres.
// On vérifie côté serveur car on ne fait jamais confiance au navigateur
// (n'importe qui peut envoyer une requête sans passer par notre formulaire).
function validateAccount(body) {
  // String() évite les valeurs bizarres (objet, tableau...) ; trim() enlève les espaces autour
  const prenom = String(body.prenom || '').trim();
  const nom = String(body.nom || '').trim();
  const email = String(body.email || '').trim().toLowerCase();
  const role = String(body.role || '');
  const estClient = role === 'Client';

  if (!prenom || !nom || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    return { erreur: 'Prénom, nom et e-mail valide obligatoires.' };
  if (role !== 'Client' && role !== 'Administrateur')
    return { erreur: 'Rôle invalide.' };

  // Un client a une profession et une adresse de livraison ; un administrateur n'en a pas (NULL)
  const idProfession = estClient ? Number(body.idProfession) || null : null;
  const etablissement = estClient ? String(body.etablissement || '').trim() : null;
  const adresse = estClient ? String(body.adresse || '').trim() : null;
  const codePostal = estClient ? String(body.codePostal || '').trim() : null;
  const ville = estClient ? String(body.ville || '').trim() : null;
  if (estClient && (!idProfession || !etablissement || !adresse || !ville || !/^\d{5}$/.test(codePostal)))
    return { erreur: 'Profession, établissement et adresse complète (code postal à 5 chiffres) obligatoires.' };

  return { compte: { prenom, nom, email, role, idProfession, etablissement, adresse, codePostal, ville } };
}

// POST /api/admin/comptes : créer un compte (client ou administrateur)
app.post('/api/admin/comptes', async (req, res) => {
  try {
    // 1) et 2) Nettoyage + vérification des champs (fonction commune à la création et à la modification)
    const { erreur, compte } = validateAccount(req.body);
    if (erreur) return res.status(400).json({ erreur });
    const { prenom, nom, email, role, idProfession, etablissement, adresse, codePostal, ville } = compte;

    // 3) Mot de passe temporaire : seul son hash va en base.
    //    doit_changer_mdp = 1 : l'utilisateur devra le changer à sa première connexion (RG-07)
    const motDePasseTemporaire = generateTemporaryPassword();
    const hash = await bcrypt.hash(motDePasseTemporaire, 12);

    // 4) Insertion. Le sous-SELECT retrouve l'id du rôle à partir de son nom.
    const [resultat] = await db.execute(
      `INSERT INTO utilisateur
         (email, mot_de_passe_hache, nom, prenom, etablissement, adresse, code_postal, ville,
          doit_changer_mdp, actif, id_role, id_profession)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 1, (SELECT id_role FROM role WHERE libelle_role = ?), ?)`,
      [email, hash, nom, prenom, etablissement, adresse, codePostal, ville, role, idProfession]
    );

    // 5) On renvoie le mot de passe temporaire UNE seule fois, pour que l'admin le transmette.
    //    201 = "Created" : code HTTP d'une création réussie
    res.status(201).json({ id: resultat.insertId, motDePasseTemporaire });
  } catch (e) {
    // RG-01 : la colonne email est UNIQUE ; MySQL refuse le doublon avec l'erreur ER_DUP_ENTRY
    if (e.code === 'ER_DUP_ENTRY')
      return res.status(409).json({ erreur: 'Cette adresse e-mail est déjà utilisée par un autre compte.' });
    // Profession inexistante : la clé étrangère id_profession est refusée par MySQL
    if (e.code === 'ER_NO_REFERENCED_ROW_2')
      return res.status(400).json({ erreur: 'Profession inconnue.' });
    console.error(e);
    res.status(500).json({ erreur: 'Une erreur est survenue.' });
  }
});

// PUT /api/admin/comptes/:id : modifier un compte existant (le mot de passe n'est pas touché)
// :id est un "paramètre de route" : pour /api/admin/comptes/7, req.params.id vaut "7"
app.put('/api/admin/comptes/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { erreur, compte } = validateAccount(req.body);
    if (erreur) return res.status(400).json({ erreur });

    // Sécurité : l'admin connecté ne peut pas retirer son propre rôle d'administrateur
    // (sinon il se bloquerait lui-même hors de l'espace admin)
    if (id === req.session.utilisateur.id && compte.role !== 'Administrateur')
      return res.status(400).json({ erreur: 'Vous ne pouvez pas retirer votre propre rôle administrateur.' });

    const [resultat] = await db.execute(
      `UPDATE utilisateur
          SET prenom = ?, nom = ?, email = ?, etablissement = ?, adresse = ?, code_postal = ?, ville = ?,
              id_role = (SELECT id_role FROM role WHERE libelle_role = ?), id_profession = ?
        WHERE id_utilisateur = ?`,
      [compte.prenom, compte.nom, compte.email, compte.etablissement, compte.adresse, compte.codePostal,
        compte.ville, compte.role, compte.idProfession, id]
    );
    // affectedRows = nombre de lignes trouvées par le WHERE : 0 = ce compte n'existe pas -> 404
    if (resultat.affectedRows === 0) return res.status(404).json({ erreur: 'Compte introuvable.' });
    res.json({ message: 'Compte mis à jour.' });
  } catch (e) {
    // Même gestion d'erreurs que la création (e-mail déjà pris, profession inconnue)
    if (e.code === 'ER_DUP_ENTRY')
      return res.status(409).json({ erreur: 'Cette adresse e-mail est déjà utilisée par un autre compte.' });
    if (e.code === 'ER_NO_REFERENCED_ROW_2')
      return res.status(400).json({ erreur: 'Profession inconnue.' });
    console.error(e);
    res.status(500).json({ erreur: 'Une erreur est survenue.' });
  }
});

// PATCH /api/admin/comptes/:id/statut : désactiver ou réactiver un compte
// On ne SUPPRIME jamais un compte : il est lié à des commandes (clé étrangère dans commande).
// Désactivé (actif = 0), il ne peut simplement plus se connecter.
app.patch('/api/admin/comptes/:id/statut', async (req, res) => {
  try {
    const id = Number(req.params.id);
    // Le formulaire envoie { actif: true } ou { actif: false } ; on accepte uniquement un vrai booléen
    if (typeof req.body.actif !== 'boolean')
      return res.status(400).json({ erreur: 'Statut invalide.' });
    const actif = req.body.actif;

    // L'admin connecté ne peut pas désactiver son propre compte
    if (id === req.session.utilisateur.id && !actif)
      return res.status(400).json({ erreur: 'Vous ne pouvez pas désactiver votre propre compte.' });

    const [resultat] = await db.execute(
      'UPDATE utilisateur SET actif = ? WHERE id_utilisateur = ?',
      [actif ? 1 : 0, id] // MySQL stocke un booléen en tinyint : 1 = vrai, 0 = faux
    );
    if (resultat.affectedRows === 0) return res.status(404).json({ erreur: 'Compte introuvable.' });
    res.json({ message: actif ? 'Compte réactivé.' : 'Compte désactivé.' });
  } catch (e) {
    console.error(e);
    res.status(500).json({ erreur: 'Une erreur est survenue.' });
  }
});

// ---------- ADMIN : CATALOGUE ----------
// GET /api/admin/produits : tous les produits (actifs ET désactivés), pour la page Catalogue
app.get('/api/admin/produits', async (req, res) => {
  try {
    // 2 jointures : on récupère le nom de la catégorie et du fournisseur au lieu de simples numéros.
    // JOIN classique : un produit a forcément une catégorie et un fournisseur (colonnes NOT NULL)
    const [produits] = await db.execute(
      `SELECT p.id_produit AS id, p.nom_produit AS nom, p.description_produit AS description,
              p.image_produit AS image, p.prix_ht AS prixHT, p.taux_tva AS tauxTVA, p.actif,
              p.id_categorie AS idCategorie, c.libelle_categorie AS categorie,
              p.id_fournisseur AS idFournisseur, f.raison_sociale AS fournisseur
         FROM produit p
         JOIN categorie c ON c.id_categorie = p.id_categorie
         JOIN fournisseur f ON f.id_fournisseur = p.id_fournisseur
        ORDER BY p.nom_produit`
    );
    // mysql2 renvoie les colonnes DECIMAL sous forme de texte ("41.58") pour ne pas perdre de précision :
    // on les convertit en nombres pour que React puisse calculer le prix TTC.
    // La base stocke la TVA en pourcentage (20.00) ; React l'utilise en décimal (0.2) : on divise par 100.
    res.json({
      produits: produits.map((p) => ({ ...p, prixHT: Number(p.prixHT), tauxTVA: Number(p.tauxTVA) / 100 })),
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ erreur: 'Une erreur est survenue.' });
  }
});

// Taux de TVA autorisés pour un produit (en décimal : 0.2 = 20 %)
const TAUX_TVA_AUTORISES = [0.2, 0.1, 0.055, 0.021];

// Nettoie et vérifie les champs d'un produit (utilisée par la création ET la modification)
// Renvoie { erreur } ou { produit } avec les valeurs propres
function validateProduct(body) {
  const nom = String(body.nom || '').trim();
  const description = String(body.description || '').trim();
  const image = String(body.image || '').trim() || null; // image facultative
  const prixHT = Number(body.prixHT);
  const tauxTVA = Number(body.tauxTVA);
  const idCategorie = Number(body.idCategorie);
  const idFournisseur = Number(body.idFournisseur);

  if (!nom || !description) return { erreur: 'Nom et description obligatoires.' };
  // Number.isFinite refuse NaN (texte non numérique) et Infinity
  if (!Number.isFinite(prixHT) || prixHT <= 0) return { erreur: 'Le prix HT doit être un nombre positif.' };
  if (!TAUX_TVA_AUTORISES.includes(tauxTVA)) return { erreur: 'Taux de TVA invalide.' };
  if (!idCategorie || !idFournisseur) return { erreur: 'Catégorie et fournisseur obligatoires.' };

  return { produit: { nom, description, image, prixHT, tauxTVA, idCategorie, idFournisseur } };
}

// Erreurs MySQL communes aux routes produit : catégorie ou fournisseur inexistant (clé étrangère)
function handleProductError(e, res) {
  if (e.code === 'ER_NO_REFERENCED_ROW_2')
    return res.status(400).json({ erreur: 'Catégorie ou fournisseur inconnu.' });
  console.error(e);
  res.status(500).json({ erreur: 'Une erreur est survenue.' });
}

// POST /api/admin/produits : ajouter un produit au catalogue
app.post('/api/admin/produits', async (req, res) => {
  try {
    const { erreur, produit } = validateProduct(req.body);
    if (erreur) return res.status(400).json({ erreur });
    const [resultat] = await db.execute(
      `INSERT INTO produit (nom_produit, description_produit, image_produit, prix_ht, taux_tva, actif,
                            statut, id_categorie, id_fournisseur)
       VALUES (?, ?, ?, ?, ?, 1, 'Disponible', ?, ?)`,
      // tauxTVA * 100 : retour au pourcentage stocké en base (0.2 -> 20)
      [produit.nom, produit.description, produit.image, produit.prixHT, produit.tauxTVA * 100,
        produit.idCategorie, produit.idFournisseur]
    );
    res.status(201).json({ id: resultat.insertId });
  } catch (e) {
    handleProductError(e, res);
  }
});

// PUT /api/admin/produits/:id : modifier un produit
// CMD-03 : changer le prix ici ne change PAS les commandes passées,
// car la table conserver garde le prix figé au moment de l'achat
app.put('/api/admin/produits/:id', async (req, res) => {
  try {
    const { erreur, produit } = validateProduct(req.body);
    if (erreur) return res.status(400).json({ erreur });
    const [resultat] = await db.execute(
      `UPDATE produit
          SET nom_produit = ?, description_produit = ?, image_produit = ?, prix_ht = ?, taux_tva = ?,
              id_categorie = ?, id_fournisseur = ?
        WHERE id_produit = ?`,
      [produit.nom, produit.description, produit.image, produit.prixHT, produit.tauxTVA * 100,
        produit.idCategorie, produit.idFournisseur, Number(req.params.id)]
    );
    if (resultat.affectedRows === 0) return res.status(404).json({ erreur: 'Produit introuvable.' });
    res.json({ message: 'Produit mis à jour.' });
  } catch (e) {
    handleProductError(e, res);
  }
});

// PATCH /api/admin/produits/:id/statut : désactiver / réactiver un produit
// RG-04 : un produit désactivé disparaît du catalogue client mais reste en base
// (il est lié aux lignes de commande de la table conserver)
app.patch('/api/admin/produits/:id/statut', async (req, res) => {
  try {
    if (typeof req.body.actif !== 'boolean') return res.status(400).json({ erreur: 'Statut invalide.' });
    const [resultat] = await db.execute(
      'UPDATE produit SET actif = ? WHERE id_produit = ?',
      [req.body.actif ? 1 : 0, Number(req.params.id)]
    );
    if (resultat.affectedRows === 0) return res.status(404).json({ erreur: 'Produit introuvable.' });
    res.json({ message: req.body.actif ? 'Produit réactivé.' : 'Produit désactivé.' });
  } catch (e) {
    console.error(e);
    res.status(500).json({ erreur: 'Une erreur est survenue.' });
  }
});

// GET /api/admin/fournisseurs : liste des fournisseurs, pour la liste déroulante du formulaire produit
app.get('/api/admin/fournisseurs', async (req, res) => {
  try {
    const [fournisseurs] = await db.execute(
      `SELECT id_fournisseur AS id, raison_sociale AS raisonSociale, actif
         FROM fournisseur ORDER BY raison_sociale`
    );
    res.json({ fournisseurs });
  } catch (e) {
    console.error(e);
    res.status(500).json({ erreur: 'Une erreur est survenue.' });
  }
});

// GET /api/admin/categories : catégories + nombre de produits de chacune
app.get('/api/admin/categories', async (req, res) => {
  try {
    // LEFT JOIN + COUNT : une catégorie vide doit apparaître avec 0 produit.
    // GROUP BY regroupe les lignes par catégorie pour pouvoir compter ses produits.
    const [categories] = await db.execute(
      `SELECT c.id_categorie AS id, c.libelle_categorie AS libelle, c.description_categorie AS description,
              COUNT(p.id_produit) AS nbProduits
         FROM categorie c
         LEFT JOIN produit p ON p.id_categorie = c.id_categorie
        GROUP BY c.id_categorie
        ORDER BY c.libelle_categorie`
    );
    res.json({ categories });
  } catch (e) {
    console.error(e);
    res.status(500).json({ erreur: 'Une erreur est survenue.' });
  }
});

// Vérifie le libellé d'une catégorie et qu'aucune AUTRE catégorie ne porte déjà ce nom.
// (la table n'a pas de contrainte UNIQUE sur le libellé, donc on le vérifie nous-mêmes)
// idIgnore = la catégorie en cours de modification (null pour une création)
async function validateCategory(body, idIgnore) {
  const libelle = String(body.libelle || '').trim();
  const description = String(body.description || '').trim() || null;
  if (!libelle) return { erreur: 'Le nom de la catégorie est obligatoire.' };
  const [doublons] = await db.execute(
    'SELECT id_categorie FROM categorie WHERE LOWER(libelle_categorie) = LOWER(?) AND id_categorie <> ?',
    [libelle, idIgnore ?? 0]
  );
  if (doublons.length > 0) return { erreur: 'Cette catégorie existe déjà.' };
  return { categorie: { libelle, description } };
}

// POST /api/admin/categories : créer une catégorie
app.post('/api/admin/categories', async (req, res) => {
  try {
    const { erreur, categorie } = await validateCategory(req.body, null);
    if (erreur) return res.status(400).json({ erreur });
    const [resultat] = await db.execute(
      'INSERT INTO categorie (libelle_categorie, description_categorie) VALUES (?, ?)',
      [categorie.libelle, categorie.description]
    );
    res.status(201).json({ id: resultat.insertId });
  } catch (e) {
    console.error(e);
    res.status(500).json({ erreur: 'Une erreur est survenue.' });
  }
});

// PUT /api/admin/categories/:id : renommer une catégorie
// Les produits suivent automatiquement : ils pointent vers l'id, pas vers le nom
app.put('/api/admin/categories/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { erreur, categorie } = await validateCategory(req.body, id);
    if (erreur) return res.status(400).json({ erreur });
    // COALESCE(?, description_categorie) : si on n'envoie pas de description, on garde l'ancienne
    const [resultat] = await db.execute(
      `UPDATE categorie SET libelle_categorie = ?, description_categorie = COALESCE(?, description_categorie)
        WHERE id_categorie = ?`,
      [categorie.libelle, categorie.description, id]
    );
    if (resultat.affectedRows === 0) return res.status(404).json({ erreur: 'Catégorie introuvable.' });
    res.json({ message: 'Catégorie renommée.' });
  } catch (e) {
    console.error(e);
    res.status(500).json({ erreur: 'Une erreur est survenue.' });
  }
});

// DELETE /api/admin/categories/:id : supprimer une catégorie VIDE
// Si elle contient des produits, la clé étrangère produit.id_categorie bloque la suppression :
// MySQL renvoie l'erreur ER_ROW_IS_REFERENCED_2, qu'on transforme en message clair
app.delete('/api/admin/categories/:id', async (req, res) => {
  try {
    const [resultat] = await db.execute('DELETE FROM categorie WHERE id_categorie = ?', [Number(req.params.id)]);
    if (resultat.affectedRows === 0) return res.status(404).json({ erreur: 'Catégorie introuvable.' });
    res.json({ message: 'Catégorie supprimée.' });
  } catch (e) {
    if (e.code === 'ER_ROW_IS_REFERENCED_2')
      return res.status(409).json({ erreur: 'Impossible : cette catégorie contient des produits.' });
    console.error(e);
    res.status(500).json({ erreur: 'Une erreur est survenue.' });
  }
});

// ---------- ADMIN : COMMANDES ----------
// RG-06 : changements de statut autorisés (statut actuel -> statuts suivants possibles).
// Le cahier des charges prévoit Validée -> Expédiée -> Livrée, ou Validée -> Annulée.
// "En attente" et "En préparation" existent aussi dans la table statut_commande, on les gère donc aussi.
const STATUTS_SUIVANTS = {
  'En attente': ['Validée', 'Annulée'],
  'Validée': ['Expédiée', 'Annulée'],
  'En préparation': ['Expédiée', 'Annulée'],
  'Expédiée': ['Livrée'],
  'Livrée': [],
  'Annulée': [],
};

// Calcul SQL du total TTC d'une commande à partir des prix FIGÉS de la table conserver (CMD-03)
// (taux stocké en pourcentage : 20.00 -> on divise par 100)
const TOTAL_TTC_SQL = 'SUM(l.quantite * l.prix_ht_unitaire_fige * (1 + l.taux_tva_applique_fige / 100))';

// GET /api/admin/statuts-commande : liste des statuts, pour le filtre de la page Commandes
app.get('/api/admin/statuts-commande', async (req, res) => {
  try {
    const [statuts] = await db.execute(
      'SELECT id_statut AS id, libelle_statut AS libelle FROM statut_commande ORDER BY ordre_affichage'
    );
    res.json({ statuts });
  } catch (e) {
    console.error(e);
    res.status(500).json({ erreur: 'Une erreur est survenue.' });
  }
});

// GET /api/admin/commandes : toutes les commandes, de la plus récente à la plus ancienne
app.get('/api/admin/commandes', async (req, res) => {
  try {
    // LEFT JOIN conserver : une commande sans ligne apparaît quand même (0 article)
    // COALESCE(x, 0) remplace NULL par 0 ; GROUP BY : une ligne de résultat par commande
    const [commandes] = await db.execute(
      `SELECT c.id_commande AS id, c.numero_commande AS numero, c.date_commande AS date,
              c.livraison_etablissement AS etablissement, s.libelle_statut AS statut,
              u.prenom, u.nom,
              COALESCE(SUM(l.quantite), 0) AS nbArticles,
              COALESCE(${TOTAL_TTC_SQL}, 0) AS totalTTC
         FROM commande c
         JOIN utilisateur u ON u.id_utilisateur = c.id_utilisateur
         JOIN statut_commande s ON s.id_statut = c.id_statut
         LEFT JOIN conserver l ON l.id_commande = c.id_commande
        GROUP BY c.id_commande
        ORDER BY c.date_commande DESC`
    );
    res.json({
      commandes: commandes.map((c) => ({ ...c, nbArticles: Number(c.nbArticles), totalTTC: Number(c.totalTTC) })),
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ erreur: 'Une erreur est survenue.' });
  }
});

// GET /api/admin/commandes/:id : détail d'une commande (client, livraison, lignes, statuts possibles)
app.get('/api/admin/commandes/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    // 1) La commande + son client + son statut
    const [lignesCommande] = await db.execute(
      `SELECT c.id_commande AS id, c.numero_commande AS numero, c.date_commande AS date,
              c.livraison_etablissement AS etablissement, c.livraison_adresse AS adresse,
              c.livraison_code_postal AS codePostal, c.livraison_ville AS ville,
              s.libelle_statut AS statut,
              u.prenom, u.nom, u.email, p.libelle_profession AS profession
         FROM commande c
         JOIN utilisateur u ON u.id_utilisateur = c.id_utilisateur
         JOIN statut_commande s ON s.id_statut = c.id_statut
         LEFT JOIN profession p ON p.id_profession = u.id_profession
        WHERE c.id_commande = ?`,
      [id]
    );
    const commande = lignesCommande[0];
    if (!commande) return res.status(404).json({ erreur: 'Commande introuvable.' });

    // 2) Ses lignes : prix et TVA FIGÉS au moment de l'achat (table conserver), nom actuel du produit
    const [lignes] = await db.execute(
      `SELECT l.id_produit AS idProduit, pr.nom_produit AS nom, l.quantite,
              l.prix_ht_unitaire_fige AS prixHT, l.taux_tva_applique_fige AS tauxTVA
         FROM conserver l
         JOIN produit pr ON pr.id_produit = l.id_produit
        WHERE l.id_commande = ?`,
      [id]
    );

    res.json({
      commande: {
        ...commande,
        lignes: lignes.map((l) => ({ ...l, prixHT: Number(l.prixHT), tauxTVA: Number(l.tauxTVA) / 100 })),
        // Le serveur dit au front quels statuts sont possibles : la règle RG-06 n'est écrite qu'ici
        statutsPossibles: STATUTS_SUIVANTS[commande.statut] ?? [],
      },
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ erreur: 'Une erreur est survenue.' });
  }
});

// PATCH /api/admin/commandes/:id/statut : faire avancer le statut d'une commande (RG-06)
app.patch('/api/admin/commandes/:id/statut', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const nouveauStatut = String(req.body.statut || '');

    // 1) Statut actuel de la commande
    const [lignes] = await db.execute(
      `SELECT s.libelle_statut AS statut FROM commande c
         JOIN statut_commande s ON s.id_statut = c.id_statut WHERE c.id_commande = ?`,
      [id]
    );
    if (lignes.length === 0) return res.status(404).json({ erreur: 'Commande introuvable.' });

    // 2) Le changement est-il autorisé par RG-06 ? (ex : Livrée -> Validée est interdit)
    const autorises = STATUTS_SUIVANTS[lignes[0].statut] ?? [];
    if (!autorises.includes(nouveauStatut))
      return res.status(400).json({ erreur: `Passage de « ${lignes[0].statut} » à « ${nouveauStatut} » interdit.` });

    // 3) Mise à jour (sous-requête : id du statut à partir de son libellé)
    await db.execute(
      `UPDATE commande SET id_statut = (SELECT id_statut FROM statut_commande WHERE libelle_statut = ?)
        WHERE id_commande = ?`,
      [nouveauStatut, id]
    );
    res.json({ message: `Statut passé à « ${nouveauStatut} ».` });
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