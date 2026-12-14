import { useEffect, useState } from 'react';
import { Navigate, Outlet } from 'react-router';
// me() = GET /api/auth/me : demande au serveur qui est connecté
import { me } from '../api.js';

// "Garde" de l'espace admin : avant d'afficher une page /admin,
// on demande au serveur qui est connecté (GET /api/auth/me).
function RouteAdmin() {
    // undefined = on attend la réponse du serveur
    // null      = personne n'est connecté
    // objet     = l'utilisateur connecté (id, nom, prenom, role...)
    const [utilisateur, setUtilisateur] = useState(undefined);

    // useEffect avec [] : s'exécute une seule fois, à l'affichage du composant
    useEffect(() => {
        me()
            .then((data) => setUtilisateur(data.utilisateur))
            .catch(() => setUtilisateur(null)); // le serveur a répondu 401 : pas connecté
    }, []);

    // Tant que le serveur n'a pas répondu, on n'affiche rien de l'admin
    if (utilisateur === undefined) return <p style={{ padding: '2rem' }}>Chargement…</p>;
    // <Navigate> redirige dès qu'il s'affiche ; replace évite que « Retour » ramène sur /admin
    if (utilisateur === null) return <Navigate to="/login" replace />;          // pas connecté
    if (utilisateur.role !== 'Administrateur') return <Navigate to="/" replace />; // pas admin

    // Administrateur : on affiche la page demandée à la place de <Outlet />.
    // context transmet l'utilisateur au cadre admin (lu avec useOutletContext)
    return <Outlet context={{ utilisateur }} />;
}

export default RouteAdmin;
