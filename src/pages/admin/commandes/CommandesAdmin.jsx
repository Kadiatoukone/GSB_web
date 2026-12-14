import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Search, ChevronRight } from 'lucide-react';
import '../Admin.css';
import BadgeStatut from '../../../components/BadgeStatut.jsx';
import { formaterDate, formaterPrix } from '../adminUtils.js';
import { getOrders, getOrderStatuses } from '../../../api.js';

// ADMIN-03 : consulter l'ensemble des commandes passées
function CommandesAdmin() {
    // Données chargées depuis l'API. Le serveur renvoie déjà, pour chaque commande :
    // le nom du client (jointure), le nombre d'articles et le total TTC (calculés en SQL),
    // triées de la plus récente à la plus ancienne (ORDER BY).
    const [commandes, setCommandes] = useState([]);
    const [statuts, setStatuts] = useState([]); // pour le filtre (table statut_commande)
    const [chargement, setChargement] = useState(true);
    const [erreur, setErreur] = useState('');

    const [recherche, setRecherche] = useState('');
    const [filtreStatut, setFiltreStatut] = useState('tous');

    useEffect(() => {
        Promise.all([getOrders(), getOrderStatuses()])
            .then(([dataCommandes, dataStatuts]) => {
                setCommandes(dataCommandes.commandes);
                setStatuts(dataStatuts.statuts);
            })
            .catch((err) => setErreur(err.message))
            .finally(() => setChargement(false));
    }, []);

    const texte = recherche.trim().toLowerCase();
    const commandesAffichees = commandes.filter((commande) => {
        // ?? '' : l'établissement de livraison peut être vide (NULL)
        const correspondRecherche = `${commande.numero} ${commande.prenom} ${commande.nom} ${commande.etablissement ?? ''}`
            .toLowerCase()
            .includes(texte);
        const correspondStatut = filtreStatut === 'tous' || commande.statut === filtreStatut;
        return correspondRecherche && correspondStatut;
    });

    return (
        <>
            <div className="admin-page__top">
                <div>
                    <h1 className="admin-page__title">Commandes</h1>
                    <p className="admin-page__subtitle">Toutes les commandes passées sur l'e-boutique</p>
                </div>
            </div>

            {erreur && <p className="admin-page__erreur" role="alert">{erreur}</p>}

            <div className="admin-page__toolbar">
                <label className="admin-page__search">
                    <Search size={16} />
                    <input
                        type="search"
                        placeholder="N° de commande, client ou établissement…"
                        aria-label="Rechercher une commande"
                        value={recherche}
                        onChange={(event) => setRecherche(event.target.value)}
                    />
                </label>
                <select className="admin-page__select" aria-label="Filtrer par statut"
                    value={filtreStatut} onChange={(event) => setFiltreStatut(event.target.value)}>
                    <option value="tous">Tous les statuts</option>
                    {statuts.map((statut) => (
                        <option key={statut.id} value={statut.libelle}>{statut.libelle}</option>
                    ))}
                </select>
            </div>

            <div className="admin-page__table-wrapper">
                <table className="admin-page__table">
                    <thead>
                        <tr>
                            <th>N° de commande</th>
                            <th>Client</th>
                            <th>Date</th>
                            <th className="admin-page__nombre">Articles</th>
                            <th className="admin-page__nombre">Total TTC</th>
                            <th>Statut</th>
                            <th className="admin-page__nombre"><span className="sr-only">Détail</span></th>
                        </tr>
                    </thead>
                    <tbody>
                        {commandesAffichees.map((commande) => {
                            const { totalTTC, nbArticles } = commande; // déjà calculés par le serveur

                            return (
                                <tr key={commande.id}>
                                    <td className="admin-page__mono admin-page__principal">{commande.numero}</td>
                                    <td>
                                        <span className="admin-page__principal">{commande.prenom} {commande.nom}</span>
                                        <span className="admin-page__secondaire">{commande.etablissement}</span>
                                    </td>
                                    <td>{formaterDate(commande.date)}</td>
                                    <td className="admin-page__nombre">{nbArticles}</td>
                                    <td className="admin-page__nombre admin-page__mono">{formaterPrix(totalTTC)}</td>
                                    <td><BadgeStatut statut={commande.statut} /></td>
                                    <td className="admin-page__nombre">
                                        <Link className="admin-page__lien" to={`/admin/commandes/${commande.id}`}>
                                            Détail <ChevronRight size={15} />
                                        </Link>
                                    </td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>

                {chargement && <p className="admin-page__vide">Chargement des commandes…</p>}
                {!chargement && commandesAffichees.length === 0 && (
                    <p className="admin-page__vide">Aucune commande ne correspond à votre recherche.</p>
                )}
            </div>
        </>
    );
}

export default CommandesAdmin;
