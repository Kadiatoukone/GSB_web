// Outils partagés par les pages admin : listes de valeurs et fonctions de calcul / d'affichage.

// Taux de TVA possibles pour un produit, en décimal (0.2 = 20 %).
// La base les stocke en pourcentage (20.00) : l'API fait la conversion dans les deux sens.
// Même liste que TAUX_TVA_AUTORISES dans server/server.js
export const TAUX_TVA = [
    { valeur: 0.2, libelle: '20 % (taux normal)' },
    { valeur: 0.1, libelle: '10 % (taux intermédiaire)' },
    { valeur: 0.055, libelle: '5,5 % (taux réduit)' },
    { valeur: 0.021, libelle: '2,1 % (médicaments remboursables)' },
];

// Clés = libellés de la table role (renvoyés par l'API) ; valeurs = texte affiché
export const LIBELLES_ROLES = {
    Client: 'Professionnel de santé',
    Administrateur: 'Administrateur',
};


const formatPrix = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });
const formatDate = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short' });

export function formaterPrix(montant) {
    return formatPrix.format(montant);
}

export function formaterDate(date) {
    return formatDate.format(new Date(date));
}

export function formaterTaux(taux) {
    return `${(taux * 100).toLocaleString('fr-FR', { minimumFractionDigits: 2 })} %`;
}

export function calculerPrixTTC(prixHT, tauxTVA) {
    return prixHT * (1 + tauxTVA);
}

// Totaux d'une commande, calculés à partir des prix FIGÉS de ses lignes (RG-03)
export function calculerTotaux(lignes) {
    let totalHT = 0;
    let totalTVA = 0;
    let nbArticles = 0;

    lignes.forEach((ligne) => {
        const sousTotalHT = ligne.prixHT * ligne.quantite;
        totalHT += sousTotalHT;
        totalTVA += sousTotalHT * ligne.tauxTVA;
        nbArticles += ligne.quantite;
    });

    return { totalHT, totalTVA, totalTTC: totalHT + totalTVA, nbArticles };
}

