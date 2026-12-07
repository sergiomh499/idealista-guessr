const { findLocation } = require('./spainLocations');

const SUBTYPE_LABELS = {
  1: 'Piso',
  2: 'Apartamento',
  3: 'Casa o chalet',
  4: 'Casa adosada',
  5: 'Loft',
  6: 'Ático',
  7: 'Dúplex',
  8: 'Planta baja',
  9: 'Finca rústica',
  52: 'Estudio',
  54: 'Chalet pareado'
};

const FLOOR_LABELS = {
  1: 'Sótano',
  2: 'Subsótano',
  3: 'Bajo',
  4: 'Entresuelo',
  5: '1ª planta',
  6: '2ª planta',
  7: '3ª planta',
  8: '4ª planta',
  9: '5ª planta',
  10: '6ª planta',
  11: '7ª planta',
  12: '8ª planta o más',
  22: 'Última planta'
};

const FEATURE_LABELS = {
  elevator: 'Ascensor',
  heater: 'Calefacción',
  airConditioner: 'Aire acondicionado',
  terrace: 'Terraza',
  balcony: 'Balcón',
  parking: 'Garaje',
  swimmingPool: 'Piscina',
  garden: 'Jardín',
  boxRoom: 'Trastero',
  furnished: 'Amueblado',
  wardrobes: 'Armarios empotrados',
  exterior: 'Exterior'
};

// Caché en memoria (5 minutos) para ser rápidos y respetuosos con el gateway
const cache = new Map();
const CACHE_TTL_MS = 5 * 60 * 1000;

function getFeatureVal(features, key) {
  if (!Array.isArray(features)) return null;
  const f = features.find((x) => x.key === key);
  if (!f || !Array.isArray(f.value) || !f.value.length) return null;
  return f.value[0];
}

function optimizePhotoUrl(url) {
  if (!url || typeof url !== 'string') return null;
  if (url.includes('static.fotocasa.es/images/ads/')) {
    return url.replace(/\?rule=original$/, '?rule=web_948x542');
  }
  return url;
}

function detectSpecialAlerts(text) {
  const s = String(text || '').toLowerCase();
  const alerts = [];
  if (/(nuda\s+propiedad|usufructo\s+vitalicio|usufructuari[oa])/.test(s)) {
    alerts.push({ type: 'nuda', label: 'Nuda propiedad' });
  }
  if (/(okupad[oa]|ocupad[oa]\s+ilegal|inmueble\s+ocupad|vivienda\s+ocupad|sin\s+posesi[oó]n|ocupaci[oó]n\s+ilegal|no\s+se\s+puede\s+visitar|no\s+visitable)/.test(s)) {
    alerts.push({ type: 'ocupado', label: 'Okupado / Sin posesión' });
  }
  if (/(cesi[oó]n\s+de\s+remate|subasta\s+judicial|compra\s+de\s+cr[eé]dito)/.test(s)) {
    alerts.push({ type: 'subasta', label: 'Cesión de remate / Subasta' });
  }
  if (
    !alerts.some((a) => a.type === 'ocupado') &&
    /(actualmente\s+alquilad|vivienda\s+(est[aá]\s+)?alquilad|inmueble\s+alquilad|con\s+inquilino|contrato\s+de\s+alquiler\s+vigente|solo\s+para\s+inversores)/.test(s)
  ) {
    alerts.push({ type: 'alquilado', label: 'Con inquilino / Alquilado' });
  }
  return alerts;
}

function mapFotocasaEstate(raw, fallbackCity, fallbackMuni, operation) {
  const tx = Array.isArray(raw.transactions) ? raw.transactions[0] : null;
  const price = tx && Array.isArray(tx.value) ? Number(tx.value[0]) : 0;
  if (!Number.isFinite(price) || price < (operation === 'rent' ? 250 : 25000)) return null;

  const photos = (Array.isArray(raw.multimedias) ? raw.multimedias : [])
    .filter((m) => m && m.typeId === 2 && typeof m.url === 'string' && m.url.startsWith('http'))
    .map((m) => optimizePhotoUrl(m.url))
    .filter(Boolean)
    .slice(0, 8);

  if (photos.length === 0) return null;

  const features = raw.features || [];
  const surface = Number(getFeatureVal(features, 'surface')) || 0;
  const rooms = Number(getFeatureVal(features, 'rooms'));
  const baths = Number(getFeatureVal(features, 'bathrooms')) || 1;
  const floorCode = Number(getFeatureVal(features, 'floor'));

  const loc = raw.address?.location || {};
  const propertyType = SUBTYPE_LABELS[raw.subtypeId] || 'Vivienda';
  const neighborhood = (loc.level8 || loc.level7 || loc.upperLevel || '').trim();
  const muniName = (loc.level5 || fallbackMuni?.name || fallbackCity.name || '').trim();
  const cityName = (loc.level2 || fallbackCity.name || '').trim();
  const ubication = (raw.address?.ubication || '').trim();

  const title = neighborhood
    ? `${propertyType} en ${neighborhood}`
    : ubication
      ? `${propertyType} en ${ubication}`
      : `${propertyType} en ${muniName}`;

  const featureTags = [];
  for (const [k, label] of Object.entries(FEATURE_LABELS)) {
    const val = getFeatureVal(features, k);
    if (val && Number(val) > 0) featureTags.push(label);
  }
  if (raw.isNew) featureTags.unshift('Obra nueva');

  const detailPath = raw.detail?.es || '';
  const url = detailPath ? `https://www.fotocasa.es${detailPath}` : null;

  const fullDesc = String(raw.description || '')
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, 4000);

  const alerts = detectSpecialAlerts(`${title} ${fullDesc}`);

  const coords = raw.address?.coordinates || {};
  const lat = Number(coords.latitude) || fallbackMuni?.lat || 40.4168;
  const lng = Number(coords.longitude) || fallbackMuni?.lng || -3.7038;

  return {
    id: `fc-${raw.id}`,
    title,
    propertyType,
    cityId: fallbackCity.id,
    cityName,
    municipalityId: fallbackMuni ? fallbackMuni.id : 'all',
    municipalityName: muniName,
    neighborhood: neighborhood || muniName,
    ubication: ubication || neighborhood || muniName,
    lat,
    lng,
    operation,
    price: Math.round(price),
    m2: surface > 0 ? Math.round(surface) : 80,
    rooms: Number.isFinite(rooms) ? rooms : 2,
    baths: Math.max(1, Math.round(baths)),
    floor: FLOOR_LABELS[floorCode] || (propertyType.includes('Casa') || propertyType.includes('Chalet') ? 'Unifamiliar' : 'Exterior'),
    energyCert: '',
    features: featureTags.slice(0, 8),
    alerts,
    description: fullDesc || `${propertyType} real publicado en Fotocasa en ${muniName}.`,
    photos,
    source: 'fotocasa-live',
    sourceLabel: 'Fotocasa (anuncio real)',
    url
  };
}

async function fetchFotocasaPage(combinedLocationIds, operation, pageNumber = 1) {
  const txType = operation === 'rent' ? 3 : 1;
  const cacheKey = `${combinedLocationIds}|${txType}|${pageNumber}`;
  const cached = cache.get(cacheKey);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    return cached.data;
  }

  const params = new URLSearchParams({
    combinedLocationIds,
    culture: 'es-ES',
    isMap: 'false',
    isNewConstruction: 'false',
    pageNumber: String(pageNumber),
    platformId: '1',
    propertyTypeId: '2',
    sortOrderDesc: 'true',
    sortType: 'scoring',
    transactionTypeId: String(txType)
  });

  const url = `https://web.gw.fotocasa.es/v2/propertysearch/search?${params.toString()}`;
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      Accept: 'application/json, text/plain, */*',
      'Accept-Language': 'es-ES,es;q=0.9'
    },
    signal: AbortSignal.timeout(8000)
  });

  if (!res.ok) {
    throw new Error(`Fotocasa HTTP ${res.status}`);
  }

  const data = await res.json();
  cache.set(cacheKey, { ts: Date.now(), data });
  return data;
}

// Catálogo de respaldo de barrios oficiales para ciudades principales (se fusiona con los detectados en vivo)
const KNOWN_BARRIOS = {
  28079: [
    'Acacias', 'Almagro', 'Aluche', 'Aravaca', 'Arganzuela', 'Argüelles', 'Barajas', 'Barrio de Salamanca',
    'Batán', 'Bellas Vistas', 'Berruguete', 'Butarque', 'Campamento', 'Canillas', 'Carabanchel', 'Castellana',
    'Castillejos', 'Centro', 'Chamartín', 'Chamberí', 'Chueca', 'Ciudad Lineal', 'Comillas', 'Concepción',
    'Cortes', 'Cuatro Caminos', 'Delicias', 'El Cañaveral', 'El Pardo', 'El Viso', 'Embajadores', 'Ensanche de Vallecas',
    'Estrella', 'Fuencarral', 'Fuente del Berro', 'Gaztambide', 'Goya', 'Guindalera', 'Hispanoamérica', 'Hortaleza',
    'Ibiza', 'Imperial', 'Jerónimos', 'Justicia', 'La Latina', 'Las Tablas', 'Lavapiés', 'Legazpi', 'Lista',
    'Malasaña', 'Mirasierra', 'Moncloa', 'Montecarmelo', 'Moratalaz', 'Nueva España', 'Numancia', 'Opañel',
    'Pacífico', 'Palacio', 'Palos de la Frontera', 'Pau de Carabanchel', 'Peñagrande', 'Pilar', 'Pinar del Rey',
    'Prosperidad', 'Puente de Vallecas', 'Puerta del Ángel', 'Quintana', 'Recoletos', 'Retiro', 'Ríos Rosas',
    'San Blas', 'San Diego', 'Sanchinarro', 'Santa Eugenia', 'Sol', 'Tetuán', 'Trafalgar', 'Universidad',
    'Usera', 'Valdebebas', 'Valdebernardo', 'Valdemarin', 'Valdezarza', 'Vallehermoso', 'Ventas', 'Vicálvaro',
    'Villa de Vallecas', 'Villaverde', 'Vista Alegre'
  ],
  28106: [
    'Calle Pinto - San Roque', 'Centro', 'El Nido - Las Fuentes', 'Fuentebella - San Félix - El Leguario',
    'La Ermita', 'La Laguna', 'Las Américas', 'Parla Este', 'Parque Inlasa', 'Pintores - Ferial',
    'Pryconsa', 'Reyes', 'Villayuventus - Renfe'
  ],
  8019: [
    'Barceloneta', 'Camp d\'en Grassot', 'Ciutat Vella', 'Clot', 'Diagonal Mar', 'DreTa de l\'Eixample',
    'Eixample', 'El Born', 'El Carmel', 'El Gòtic', 'El Raval', 'Fort Pienc', 'Gràcia', 'Guinardó',
    'Horta', 'Hostafrancs', 'La Marina', 'La Sagrera', 'Les Corts', 'Les Tres Torres', 'Navas', 'Nou Barris',
    'Pedralbes', 'Poble Sec', 'Poblenou', 'Putxet', 'Sagrada Família', 'Sant Andreu', 'Sant Antoni',
    'Sant Gervasi', 'Sant Martí', 'Sants', 'Sarrià', 'Vallcarca', 'Vila Olímpica'
  ],
  46250: [
    'Abastos', 'Algirós', 'Arrancapins', 'Benicalap', 'Benimaclet', 'Benimàmet', 'Cabanyal', 'Camins al Grau',
    'Campanar', 'Ciutat Vella', 'El Botànic', 'El Carmen', 'Extramurs', 'Jesús', 'La Petxina', 'La Saidia',
    'L\'Eixample', 'Malvarrosa', 'Mestalla', 'Monteolivete', 'Nou Campanar', 'Orriols', 'Patraix', 'Penya-Roja',
    'Pla del Real', 'Pla del Remei', 'Quatre Carreres', 'Ruzafa', 'San Pau', 'Torrefiel'
  ]
};

async function fetchNeighborhoodsForMunicipality({ cityId, municipalityId, operation = 'sale' }) {
  const { municipality } = findLocation(cityId, municipalityId);
  if (!municipality || !municipality.ineCode) {
    return [];
  }

  const combinedLocationIds = `724,0,0,0,0,${municipality.ineCode},0,0,0`;
  const barrioMap = new Map();

  // Precargar barrios conocidos del municipio si existen
  const known = KNOWN_BARRIOS[municipality.ineCode] || [];
  for (const name of known) {
    barrioMap.set(name.toLowerCase(), { name, count: 0 });
  }

  // Escanear hasta 6 páginas en paralelo (180 anuncios) para detectar todos los barrios activos
  const pagePromises = [1, 2, 3, 4, 5, 6].map((p) =>
    fetchFotocasaPage(combinedLocationIds, operation, p).catch(() => null)
  );
  const pages = await Promise.all(pagePromises);

  for (const data of pages) {
    const estates = Array.isArray(data?.realEstates) ? data.realEstates : [];
    for (const raw of estates) {
      const loc = raw.address?.location || {};
      const candidates = [loc.level8, loc.level7]
        .map((s) => String(s || '').trim())
        .filter((s) => s && s.toLowerCase() !== municipality.name.toLowerCase());
      for (const name of candidates) {
        const key = name.toLowerCase();
        const prev = barrioMap.get(key);
        if (prev) {
          prev.count += 1;
        } else {
          barrioMap.set(key, { name, count: 1 });
        }
      }
    }
  }

  return [...barrioMap.values()].sort((a, b) =>
    a.name.localeCompare(b.name, 'es', { sensitivity: 'base' })
  );
}

async function fetchLiveFotocasaListings({ cityId, municipalityId, neighborhood = 'all', operation = 'sale', count = 10 }) {
  const { city, municipality } = findLocation(cityId, municipalityId);

  const combinedLocationIds = municipality && municipality.ineCode
    ? `724,0,0,0,0,${municipality.ineCode},0,0,0`
    : `724,0,${city.provinceIne},0,0,0,0,0,0`;

  const hasBarrioFilter = Boolean(neighborhood && neighborhood !== 'all');
  const normBarrio = hasBarrioFilter ? neighborhood.trim().toLowerCase() : '';

  const page1 = await fetchFotocasaPage(combinedLocationIds, operation, 1);
  const totalCount = Number(page1.count) || 0;
  let rawPool = Array.isArray(page1.realEstates) ? [...page1.realEstates] : [];

  const maxPage = Math.min(12, Math.max(1, Math.floor(totalCount / 30)));
  if (hasBarrioFilter && maxPage >= 2) {
    // Si hay filtro de barrio, inspeccionamos hasta 4 páginas para juntar suficientes pisos de ese barrio
    for (let p = 2; p <= Math.min(4, maxPage); p++) {
      try {
        const extra = await fetchFotocasaPage(combinedLocationIds, operation, p);
        if (Array.isArray(extra.realEstates)) rawPool.push(...extra.realEstates);
      } catch {
        break;
      }
    }
  } else if (maxPage >= 2) {
    const randomPage = 2 + Math.floor(Math.random() * (maxPage - 1));
    try {
      const extra = await fetchFotocasaPage(combinedLocationIds, operation, randomPage);
      if (Array.isArray(extra.realEstates)) {
        rawPool = [...extra.realEstates, ...rawPool];
      }
    } catch {
      // Nos quedamos con página 1
    }
  }

  const seenIds = new Set();
  const mapped = [];
  for (const raw of rawPool) {
    if (!raw || !raw.id || seenIds.has(raw.id)) continue;
    seenIds.add(raw.id);
    const item = mapFotocasaEstate(raw, city, municipality, operation);
    if (item) mapped.push(item);
  }

  // Barajar
  for (let i = mapped.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [mapped[i], mapped[j]] = [mapped[j], mapped[i]];
  }

  if (hasBarrioFilter) {
    const exact = mapped.filter(
      (it) =>
        (it.neighborhood || '').toLowerCase().includes(normBarrio) ||
        (it.ubication || '').toLowerCase().includes(normBarrio)
    );
    const rest = mapped.filter((it) => !exact.includes(it));
    return [...exact, ...rest].slice(0, count);
  }

  return mapped.slice(0, count);
}

module.exports = {
  fetchLiveFotocasaListings,
  fetchNeighborhoodsForMunicipality,
  detectSpecialAlerts
};
