-- FACULTATIF : commandes de démonstration pour tester les pages admin Commandes.
-- Prérequis : au moins un compte "Client" (créé depuis la page Comptes).
-- Les commandes sont rattachées au premier client trouvé (sous-requête MIN).
-- Les prix et TVA de conserver sont FIGÉS : ils restent identiques même si le produit change ensuite (CMD-03).
SET @client = (SELECT MIN(id_utilisateur) FROM utilisateur WHERE id_role = 1);

INSERT INTO commande (numero_commande, date_commande, livraison_etablissement, livraison_adresse,
                      livraison_code_postal, livraison_ville, id_utilisateur, id_statut) VALUES
('CMD-2026-0001', '2026-12-01 10:00:00', 'Cabinet médical', '14 rue des Lilas', '75011', 'Paris', @client, 2),
('CMD-2026-0002', '2026-12-05 15:30:00', 'Cabinet médical', '14 rue des Lilas', '75011', 'Paris', @client, 5),
('CMD-2026-0003', '2026-12-10 09:00:00', 'Cabinet médical', '14 rue des Lilas', '75011', 'Paris', @client, 1);

-- Lignes : on retrouve chaque commande par son numéro
INSERT INTO conserver (id_commande, id_produit, quantite, prix_ht_unitaire_fige, taux_tva_applique_fige) VALUES
((SELECT id_commande FROM commande WHERE numero_commande = 'CMD-2026-0001'), 1, 2, 41.58, 20.00),
((SELECT id_commande FROM commande WHERE numero_commande = 'CMD-2026-0001'), 8, 3, 8.44, 5.50),
((SELECT id_commande FROM commande WHERE numero_commande = 'CMD-2026-0002'), 5, 10, 9.58, 20.00),
((SELECT id_commande FROM commande WHERE numero_commande = 'CMD-2026-0003'), 7, 4, 5.42, 20.00);
