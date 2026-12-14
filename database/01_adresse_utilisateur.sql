-- Modification n°1 de la base gsb_boutique (à lancer UNE fois, dans phpMyAdmin > onglet SQL)
-- But : rattacher l'établissement et l'adresse de livraison au compte de l'utilisateur
-- (cahier des charges : « informations rattachées à un utilisateur : ... adresse de livraison »).
-- Colonnes facultatives (NULL autorisé) : un administrateur n'a pas d'adresse de livraison.
-- Mêmes tailles que les colonnes livraison_* de la table commande, pour pouvoir les recopier.
ALTER TABLE `utilisateur`
  ADD COLUMN `etablissement` varchar(150) DEFAULT NULL AFTER `prenom`,
  ADD COLUMN `adresse` varchar(255) DEFAULT NULL AFTER `etablissement`,
  ADD COLUMN `code_postal` varchar(5) DEFAULT NULL AFTER `adresse`,
  ADD COLUMN `ville` varchar(100) DEFAULT NULL AFTER `code_postal`;
