import { useState } from 'react';
import { NavLink, Outlet, useNavigate, useOutletContext } from 'react-router';
import { LayoutDashboard, Users, Package, ClipboardList, LogOut } from 'lucide-react';
// logout() = POST /api/auth/logout : le serveur détruit la session
import { logout } from '../api.js';
import './AdminLayout.css';
import Logo from '../assets/logo-GSB.png';
import {
    comptesInitiaux,
    categoriesInitiales,
    produitsInitiaux,
    commandesInitiales,
} from '../data/donneesAdmin.js';

// Cadre commun à toutes les pages admin :
// la barre latérale reste, seule la page dans <Outlet /> change.
function AdminLayout() {
    // Utilisateur connecté, transmis par RouteAdmin (le garde placé au-dessus de ce cadre)
    const { utilisateur } = useOutletContext();
    const navigate = useNavigate();

    // Déconnexion : on prévient le serveur, puis on retourne sur la page de connexion
    // (finally : même si le serveur ne répond pas, on quitte l'espace admin)
    const handleLogout = async () => {
        try { await logout(); } finally { navigate('/login'); }
    };

    // Les données de l'admin sont gardées ICI, dans le cadre, et pas dans chaque page :
    // comme le cadre reste affiché quand on change de page admin, les modifications
    // (compte désactivé, statut de commande changé...) sont conservées pendant la navigation.
    // PROVISOIRE : elles reviennent à zéro si on recharge la page, en attendant l'API.
    const [comptes, setComptes] = useState(comptesInitiaux);
    const [categories, setCategories] = useState(categoriesInitiales);
    const [produits, setProduits] = useState(produitsInitiaux);
    const [commandes, setCommandes] = useState(commandesInitiales);

    return (
        <div className="admin-layout">
            <aside className="admin-layout__menu">
                <div className="admin-layout__logo">
                    <img src={Logo} alt="" />
                    <h3>GSB Admin</h3>
                </div>

                <p className="admin-layout__rubrique">PILOTAGE</p>
                <NavLink className="admin-layout__link" to="/admin" end>
                    <LayoutDashboard size={18} /> Tableau de bord
                </NavLink>

                <p className="admin-layout__rubrique">GESTION</p>
                <NavLink className="admin-layout__link" to="/admin/comptes">
                    <Users size={18} /> Comptes
                </NavLink>
                <NavLink className="admin-layout__link" to="/admin/catalogue">
                    <Package size={18} /> Catalogue
                </NavLink>
                <NavLink className="admin-layout__link" to="/admin/commandes">
                    <ClipboardList size={18} /> Commandes
                </NavLink>

                {/* Nom et rôle lus dans la session (plus de nom écrit en dur) */}
                <p className="admin-layout__connecte">
                    Connecté : {utilisateur.prenom} {utilisateur.nom}<br />{utilisateur.role}
                </p>
                <button type="button" className="admin-layout__deconnexion" onClick={handleLogout}>
                    <LogOut size={18} /> Déconnexion
                </button>
            </aside>

            <main className="admin-layout__contenu">
                {/* context : les données sont transmises à la page affichée (lue avec useOutletContext) */}
                <Outlet
                    context={{
                        utilisateur, // l'admin connecté (utilisé par la page Comptes)
                        comptes, setComptes,
                        categories, setCategories,
                        produits, setProduits,
                        commandes, setCommandes,
                    }}
                />
            </main>
        </div>
    );
}

export default AdminLayout;
