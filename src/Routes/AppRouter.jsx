import { Routes, Route, Link } from 'react-router';

import Login from '../pages/login/Login.jsx';
import Catalogue from '../pages/catalogue/Catalogue.jsx';
import Details from '../pages/fiche-produit/Details.jsx';
import Panier from '../pages/panier/Panier.jsx';
import Commandes from '../pages/commandes/Commandes.jsx';
import Compte from '../pages/compte/Compte.jsx';
import AdminLayout from '../components/AdminLayout.jsx';
import RouteAdmin from '../components/RouteAdmin.jsx';
import TableauDeBord from '../pages/admin/tableau-de-bord/TableauDeBord.jsx';
import ComptesAdmin from '../pages/admin/comptes/ComptesAdmin.jsx';
import CatalogueAdmin from '../pages/admin/catalogue/CatalogueAdmin.jsx';
import CommandesAdmin from '../pages/admin/commandes/CommandesAdmin.jsx';
import DetailCommandeAdmin from '../pages/admin/commandes/DetailCommandeAdmin.jsx';

function NotFound() {
    return (
        <main className="not-found">
            <h1>Page introuvable</h1>
            <p>Cette page n’existe pas dans la démonstration GSB.</p>
            <Link to="/">Retour au catalogue</Link>
        </main>
    );
}

function AppRouter() {
    return (
        <Routes>
            <Route path="/login" element={<Login />} />
            <Route path="/" element={<Catalogue />} />
            <Route path="/details/:id" element={<Details />} />
            <Route path="/panier" element={<Panier />} />
            <Route path="/commandes" element={<Commandes />} />
            <Route path="/compte" element={<Compte />} />

            {/* Espace admin : RouteAdmin (le garde) vérifie d'abord qu'on est administrateur,
                puis AdminLayout dessine le cadre, et la route enfant va dans son <Outlet /> */}
            <Route element={<RouteAdmin />}>
                <Route path="/admin" element={<AdminLayout />}>
                    <Route index element={<TableauDeBord />} />
                    <Route path="comptes" element={<ComptesAdmin />} />
                    <Route path="catalogue" element={<CatalogueAdmin />} />
                    <Route path="commandes" element={<CommandesAdmin />} />
                    <Route path="commandes/:id" element={<DetailCommandeAdmin />} />
                </Route>
            </Route>

            <Route path="*" element={<NotFound />} />
        </Routes>
    )
}

export default AppRouter;
