/**
 * Script utilitaire pour le panier et les commandes
 * Ajoute des fonctionnalités complémentaires sans modifier index.html
 */

window.deliverySummary = {
    subtotal: 0,
    deliveryFee: 0,
    total: 0,
    freeDelivery: false,
    freeThreshold: 0,
    promoCode: '',
    discountAmount: 0,
    discountPercent: 0
};

let deliveryZonesPromise = null;
let deliveryLocationsPromise = null;
let deliverySummaryRequestId = 0;

async function loadDeliveryLocations() {
    if (deliveryLocationsPromise) return deliveryLocationsPromise;

    const request = (endpoint) => fetch(`${window.API_BASE_URL}${endpoint}`, {
        method: 'GET',
        headers: { 'Content-Type': 'application/json' }
    }).then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json();
    });

    deliveryLocationsPromise = Promise.all([
        request('/delivery-cities'),
        request('/delivery-communes'),
        request('/delivery-locations')
    ])
        .then(([citiesPayload, communesPayload, locationsPayload]) => {
            const cities = Array.isArray(citiesPayload?.data) ? citiesPayload.data : [];
            const communes = Array.isArray(communesPayload?.data) ? communesPayload.data : [];
            const locations = Array.isArray(locationsPayload?.data) ? locationsPayload.data : [];
            const locationMap = {};
            cities.forEach((row) => {
                const city = String(row?.name || '').trim();
                if (city) locationMap[city] ||= {};
            });
            communes.forEach((row) => {
                const city = String(row?.city || '').trim();
                const commune = String(row?.name || '').trim();
                if (!city || !commune) return;
                locationMap[city] ||= {};
                locationMap[city][commune] ||= [];
            });
            locations.forEach((row) => {
                const city = String(row?.city || row?.ville || '').trim();
                const commune = String(row?.commune || '').trim();
                const quartier = String(row?.quartier || '').trim();
                if (!city || !commune || !quartier) return;
                locationMap[city] ||= {};
                locationMap[city][commune] ||= [];
                if (!locationMap[city][commune].includes(quartier)) {
                    locationMap[city][commune].push(quartier);
                }
            });
            window.DELIVERY_LOCATION_MAP = locationMap;
            window.DELIVERY_CITIES = Object.keys(locationMap).sort((a, b) => a.localeCompare(b, 'fr'));
            return locationMap;
        })
        .catch((error) => {
            console.warn('Localisations de livraison indisponibles:', error);
            window.DELIVERY_LOCATION_MAP = {};
            window.DELIVERY_CITIES = [];
            return {};
        })
        .finally(() => {
            deliveryLocationsPromise = null;
        });

    return deliveryLocationsPromise;
}

async function loadDeliveryZones() {
    if (Array.isArray(window.deliveryZones)) return window.deliveryZones;
    if (deliveryZonesPromise) return deliveryZonesPromise;

    deliveryZonesPromise = fetch(`${window.API_BASE_URL}/delivery-zones`, {
        method: 'GET',
        headers: { 'Content-Type': 'application/json' }
    })
        .then((response) => {
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            return response.json();
        })
        .then((payload) => {
            const zones = Array.isArray(payload?.data)
                ? payload.data
                : Array.isArray(payload) ? payload : [];
            window.deliveryZones = zones;
            return zones;
        })
        .catch((error) => {
            console.warn('Frais de livraison indisponibles:', error);
            window.deliveryZones = [];
            return [];
        })
        .finally(() => {
            deliveryZonesPromise = null;
        });

    return deliveryZonesPromise;
}

function normalizeDeliveryLocation(value) {
    return String(value || '').trim().toLowerCase()
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]/g, '');
}

function getCartSubtotal(subtotalOverride) {
    if (typeof subtotalOverride === 'number') return subtotalOverride;
    return Number(window.cartSubtotal || 0);
}

async function updateDeliverySummary(subtotalOverride) {
    const requestId = ++deliverySummaryRequestId;
    const subtotal = getCartSubtotal(subtotalOverride);
    const city = document.getElementById('customer-city')?.value || '';
    const commune = document.getElementById('customer-commune')?.value || '';
    const zones = await loadDeliveryZones();
    // Un calcul plus récent est prioritaire: ne jamais réafficher les seuls frais
    // issus d'un ancien calcul lancé avec un sous-total à zéro.
    if (requestId !== deliverySummaryRequestId) {
        return window.deliverySummary;
    }
    const zone = zones.find((item) =>
        normalizeDeliveryLocation(item?.city) === normalizeDeliveryLocation(city) &&
        normalizeDeliveryLocation(item?.commune) === normalizeDeliveryLocation(commune)
    );
    const deliveryFee = Number(zone?.delivery_fee ?? 0);
    const freeThreshold = Number(zone?.free_delivery_threshold ?? 0);
    const freeDelivery = freeThreshold > 0 && subtotal >= freeThreshold;
    const discountAmount = Number(window.deliverySummary.discountAmount || 0);
    const effectiveDeliveryFee = freeDelivery ? 0 : (Number.isFinite(deliveryFee) ? deliveryFee : 0);

    window.deliverySummary = {
        subtotal,
        deliveryFee: effectiveDeliveryFee,
        total: Math.max(0, subtotal - discountAmount) + effectiveDeliveryFee,
        freeDelivery,
        freeThreshold,
        promoCode: window.deliverySummary.promoCode || '',
        discountAmount,
        discountPercent: Number(window.deliverySummary.discountPercent || 0)
    };

    const feeField = document.getElementById('cart-delivery-fee');
    const totalField = document.getElementById('cart-total');
    const freeDeliveryField = document.getElementById('cart-free-delivery');
    const deliveryNote = document.getElementById('cart-delivery-note');
    if (feeField) feeField.textContent = `${effectiveDeliveryFee.toLocaleString()} FCFA`;
    if (totalField) totalField.textContent = `${window.deliverySummary.total.toLocaleString()} FCFA`;
    const discountRow = document.getElementById('cart-discount-row');
    const discountField = document.getElementById('cart-discount');
    if (discountRow) discountRow.style.display = discountAmount > 0 ? 'flex' : 'none';
    if (discountField) discountField.textContent = `-${discountAmount.toLocaleString()} FCFA`;
    if (freeDeliveryField) {
        freeDeliveryField.textContent = freeDelivery
            ? `Livraison gratuite dès ${freeThreshold.toLocaleString()} FCFA`
            : '';
        freeDeliveryField.classList.toggle('hidden', !freeDelivery);
    }
    if (deliveryNote) {
        deliveryNote.innerHTML = freeDelivery
            ? '<i class="fas fa-truck mr-1"></i> Livraison gratuite appliquée'
            : '<i class="fas fa-truck mr-1"></i> Frais selon la zone';
    }
    return window.deliverySummary;
}

async function applyPromoCode() {
    const input = document.getElementById('promo-code-input');
    const message = document.getElementById('promo-message');
    const code = input?.value.trim().toUpperCase();
    if (!code) return;

    try {
        const user = JSON.parse(localStorage.getItem('userData') || sessionStorage.getItem('userData') || '{}');
        const response = await fetch(`${window.API_BASE_URL}/promo-codes/validate`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ code, subtotal: window.cartSubtotal || 0, user_id: user.id || null })
        });
        const data = await response.json();
        if (!response.ok || !data.success) throw new Error(data.error || 'Code promo invalide');

        window.deliverySummary.promoCode = data.promo.code;
        window.deliverySummary.discountAmount = Number(data.promo.discount_amount || 0);
        window.deliverySummary.discountPercent = data.promo.discount_type === 'percentage'
            ? Number(data.promo.discount_value || 0)
            : 0;
        message.textContent = `Code appliqué: -${window.deliverySummary.discountAmount.toLocaleString()} FCFA`;
        message.className = 'text-xs font-semibold mb-2 text-green-600';
        await updateDeliverySummary(window.cartSubtotal || 0);
    } catch (error) {
        window.deliverySummary.promoCode = '';
        window.deliverySummary.discountAmount = 0;
        window.deliverySummary.discountPercent = 0;
        message.textContent = error.message || 'Code promo invalide';
        message.className = 'text-xs font-semibold mb-2 text-red-600';
        await updateDeliverySummary(window.cartSubtotal || 0);
    }
}

function populateDeliverySelects() {
    const cityField = document.getElementById('customer-city');
    const communeField = document.getElementById('customer-commune');
    const quartierField = document.getElementById('customer-quartier');
    const addressField = document.getElementById('customer-address');
    if (!cityField || !communeField || !quartierField || !addressField) return;

    const city = cityField.value || '';
    const zones = window.DELIVERY_LOCATION_MAP?.[city] || {};
    const currentCommune = communeField.value;
    communeField.innerHTML = '<option value="">Commune/Expedictions *</option>';
    Object.keys(zones).forEach((commune) => {
        communeField.add(new Option(commune, commune));
    });
    communeField.value = Object.prototype.hasOwnProperty.call(zones, currentCommune) ? currentCommune : '';
    communeField.disabled = Object.keys(zones).length === 0;

    const quartiers = zones[communeField.value] || [];
    const currentQuartier = quartierField.value;
    quartierField.innerHTML = '<option value="">Choisir un quartier *</option>';
    quartiers.forEach((quartier) => {
        quartierField.add(new Option(quartier, quartier));
    });
    quartierField.value = quartiers.includes(currentQuartier) ? currentQuartier : '';
    quartierField.disabled = quartiers.length === 0;
    addressField.value = quartierField.value
        ? `${quartierField.value}, ${communeField.value}, ${city}`
        : '';
}

function populateCitySelect() {
    const cityField = document.getElementById('customer-city');
    if (!cityField || !Array.isArray(window.DELIVERY_CITIES)) return;

    cityField.innerHTML = '<option value="">Sélectionnez votre ville *</option>';
    window.DELIVERY_CITIES.forEach((city) => {
        cityField.add(new Option(city, city));
    });
    cityField.value = '';
}

async function initializeDeliverySelectors() {
    const cityField = document.getElementById('customer-city');
    const communeField = document.getElementById('customer-commune');
    const quartierField = document.getElementById('customer-quartier');
    if (!cityField || !communeField || !quartierField) return;

    await loadDeliveryLocations();
    populateCitySelect();

    cityField.addEventListener('change', () => {
        communeField.value = '';
        quartierField.value = '';
        document.getElementById('customer-address').value = '';
        populateDeliverySelects();
        updateDeliverySummary();
    });
    communeField.addEventListener('change', () => {
        quartierField.value = '';
        document.getElementById('customer-address').value = '';
        populateDeliverySelects();
        updateDeliverySummary();
    });
    quartierField.addEventListener('change', () => {
        populateDeliverySelects();
        updateDeliverySummary();
    });
    populateDeliverySelects();
    updateDeliverySummary();
}

// Fonction pour pré-remplir le formulaire de commande avec les données utilisateur
function autofillCustomerForm() {
    const userData = JSON.parse(localStorage.getItem('userData') || sessionStorage.getItem('userData') || '{}');
    
    if (userData && userData.id) {
        // Remplir le nom si vide
        const nameField = document.getElementById('customer-name');
        if (nameField && !nameField.value.trim()) {
            nameField.value = `${userData.prenom || ''} ${userData.nom || ''}`.trim();
        }
        
        // Remplir le téléphone si vide
        const phoneField = document.getElementById('customer-phone');
        if (phoneField && !phoneField.value.trim()) {
            phoneField.value = userData.telephone || userData.numero || '';
        }

        populateDeliverySelects();
        updateDeliverySummary();
    }
}

// Surveillance l'ouverture du panier et auto-remplissage
const originalToggleCart = window.toggleCart;
if (originalToggleCart) {
    window.toggleCart = function() {
        const modal = document.getElementById('cart-modal');
        if (modal.classList.contains('hidden')) {
            // Le panier va s'ouvrir, on attend qu'il soit affiché
            setTimeout(() => {
                autofillCustomerForm();
            }, 100);
        }
        originalToggleCart.apply(this, arguments);
    };
}

// Surveillance également de displayCart
const originalDisplayCart = window.displayCart;
if (originalDisplayCart) {
    window.displayCart = function() {
        const result = originalDisplayCart.apply(this, arguments);
        // Après affichage du panier, pré-remplir le formulaire
        setTimeout(() => {
            autofillCustomerForm();
        }, 100);
        return result;
    };
}

console.log('✅ Script cart-utils chargé - Auto-remplissage du formulaire activé');

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initializeDeliverySelectors);
} else {
    initializeDeliverySelectors();
}
