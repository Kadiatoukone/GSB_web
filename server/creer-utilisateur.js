// Script qui crée (ou met à jour) un compte dans la table utilisateur.
// Le mot de passe n'est JAMAIS stocké en clair : on stocke seulement son "hash" bcrypt.
//
// Utilisation (depuis le dossier GSB_web) :
//   npm run creer-user -- <email> <motDePasse> <prenom> <nom> [role]
// Exemple :
//   npm run creer-user -- admin@gsb.fr Admin2026! Alice Berthier Administrateur
// role = Client, Administrateur ou Fournisseur (Administrateur si on ne met rien).
import bcrypt from 'bcrypt';
import { db } from './db.js';

// process.argv = les mots tapés dans le terminal. Les 2 premiers sont "node" et le nom du script,
// donc on les saute avec slice(2). La "déstructuration" range chaque mot dans une variable.
const [email, motDePasse, prenom = '', nom = '', role = 'Administrateur'] = process.argv.slice(2);

if (!email || !motDePasse) {
  console.log('Usage : npm run creer-user -- <email> <motDePasse> <prenom> <nom> [role]');
  process.exit(1);
}
if (motDePasse.length < 8) {
  console.log('Le mot de passe doit faire au moins 8 caractères.');
  process.exit(1);
}

try {
  // 1) On cherche l'identifiant du rôle à partir de son nom (table role)
  const [roles] = await db.execute('SELECT id_role FROM role WHERE libelle_role = ?', [role]);
  if (roles.length === 0) {
    console.log(`Rôle inconnu : ${role}. Rôles possibles : Client, Administrateur, Fournisseur.`);
    process.exit(1);
  }

  // 2) On hache le mot de passe. 12 = le "coût" : plus il est haut, plus le calcul est lent,
  //    donc plus un pirate met de temps à tester des millions de mots de passe.
  const hash = await bcrypt.hash(motDePasse, 12);
  const emailPropre = email.trim().toLowerCase(); // même format que dans la route de connexion

  // 3) On insère le compte. Les ? sont remplacés par les valeurs du tableau (requête préparée :
  //    protège de l'injection SQL). Si l'e-mail existe déjà (il est UNIQUE), on met à jour le compte.
  await db.execute(
    `INSERT INTO utilisateur (email, mot_de_passe_hache, prenom, nom, id_role, actif, doit_changer_mdp)
     VALUES (?, ?, ?, ?, ?, 1, 0)
     ON DUPLICATE KEY UPDATE mot_de_passe_hache = VALUES(mot_de_passe_hache),
       prenom = VALUES(prenom), nom = VALUES(nom), id_role = VALUES(id_role), actif = 1`,
    [emailPropre, hash, prenom, nom, roles[0].id_role]
  );
  console.log(`Compte prêt : ${emailPropre} (${role})`);
} catch (e) {
  console.error('Erreur :', e.message);
  process.exitCode = 1;
} finally {
  // 4) On ferme les connexions à la base, sinon le script ne s'arrêterait jamais
  await db.end();
}
