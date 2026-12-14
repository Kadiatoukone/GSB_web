// Fichier côté React : toutes les requêtes du front vers le serveur passent par ici.
// Il ajoute le cookie de session (credentials) et le jeton CSRF à chaque requête.
const API = 'http://localhost:3000/api';
let csrfToken = null;

async function jeton() {
    if (!csrfToken) {
        const r = await fetch(`${API}/csrf-token`, { credentials: 'include' });
        csrfToken = (await r.json()).csrfToken;
    }
    return csrfToken;
}

export async function appel(url, options = {}) {
    const methode = options.method || 'GET';
    const headers = { 'Content-Type': 'application/json' };
    if (methode !== 'GET') headers['X-CSRF-Token'] = await jeton();
    const r = await fetch(`${API}${url}`, {
        ...options,
        headers,
        credentials: 'include', // envoie le cookie de session
        body: options.body ? JSON.stringify(options.body) : undefined,
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(data.erreur || 'Erreur'), { status: r.status });
    if (data.csrfToken) csrfToken = data.csrfToken; // nouveau jeton après connexion
    return data;
}

export const me = () => appel('/auth/me');
export const login = (email, motDePasse) => appel('/auth/login', { method: 'POST', body: { email, motDePasse } });
export const logout = async () => { await appel('/auth/logout', { method: 'POST' }); csrfToken = null; };

// ---------- Admin : comptes ----------
// Chaque fonction appelle une route du serveur (voir server/server.js) et renvoie sa réponse JSON
export const getAccounts = () => appel('/admin/comptes');
export const getProfessions = () => appel('/admin/professions');
export const createAccount = (compte) => appel('/admin/comptes', { method: 'POST', body: compte });
export const updateAccount = (id, compte) => appel(`/admin/comptes/${id}`, { method: 'PUT', body: compte });
export const setAccountStatus = (id, actif) => appel(`/admin/comptes/${id}/statut`, { method: 'PATCH', body: { actif } });

// ---------- Admin : catalogue ----------
export const getProducts = () => appel('/admin/produits');
export const createProduct = (produit) => appel('/admin/produits', { method: 'POST', body: produit });
export const updateProduct = (id, produit) => appel(`/admin/produits/${id}`, { method: 'PUT', body: produit });
export const setProductStatus = (id, actif) => appel(`/admin/produits/${id}/statut`, { method: 'PATCH', body: { actif } });
export const getSuppliers = () => appel('/admin/fournisseurs');
export const getCategories = () => appel('/admin/categories');
export const createCategory = (libelle) => appel('/admin/categories', { method: 'POST', body: { libelle } });
export const renameCategory = (id, libelle) => appel(`/admin/categories/${id}`, { method: 'PUT', body: { libelle } });
export const deleteCategory = (id) => appel(`/admin/categories/${id}`, { method: 'DELETE' });

// ---------- Admin : commandes ----------
export const getOrders = () => appel('/admin/commandes');
export const getOrder = (id) => appel(`/admin/commandes/${id}`);
export const getOrderStatuses = () => appel('/admin/statuts-commande');
export const setOrderStatus = (id, statut) => appel(`/admin/commandes/${id}/statut`, { method: 'PATCH', body: { statut } });
