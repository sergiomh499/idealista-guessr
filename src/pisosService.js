const { findLocation } = require('./spainLocations');
const { detectSpecialAlerts } = require('./fotocasaService');

const cache = new Map();
const CACHE_TTL_MS = 5 * 60 * 1000;

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&euro;/g, '€')
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function toPisosSlug(name) {
  return String(name || '')
    .replace(/\bCapital\b/gi, '')
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
}

const CAPITAL_SLUGS = {
  28079: 'madrid_capital_zona_urbana',
  8019: 'barcelona_capital_zona_urbana',
  46250: 'valencia_capital_zona_urbana',
  29067: 'malaga_capital_zona_urbana',
  41091: 'sevilla_capital_zona_urbana',
  50297: 'zaragoza_capital_zona_urbana',
  48020: 'bilbao',
  3014: 'alicante_capital_zona_urbana',
  7040: 'palma_de_mallorca',
  20069: 'donostia_san_sebastian',
  15030: 'a_coruna_capital_zona_urbana',
  18087: 'granada_capital_zona_urbana'
};

async function fetchPisosHtml(url) {
  const cached = cache.get(url);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) return cached.html;

  const res = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      Accept: 'text/html,application/xhtml+xml',
      'Accept-Language': 'es-ES,es;q=0.9'
    },
    signal: AbortSignal.timeout(8000)
  });

  if (!res.ok) throw new Error(`Pisos.com HTTP ${res.status}`);
  const html = await res.text();
  cache.set(url, { ts: Date.now(), html });
  return html;
}

function parsePisosHtml(html, city, municipality, operation) {
  // 1. Extraer coordenadas GPS por URL desde los bloques JSON-LD SingleFamilyResidence
  const geoByUrl = new Map();
  for (const m of html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const obj = JSON.parse(m[1]);
      if (obj && obj.url && obj.geo && obj.geo.latitude && obj.geo.longitude) {
        const lat = Number(String(obj.geo.latitude).replace(',', '.'));
        const lng = Number(String(obj.geo.longitude).replace(',', '.'));
        if (Number.isFinite(lat) && Number.isFinite(lng)) {
          geoByUrl.set(obj.url, { lat, lng, image: obj.image || obj.photo?.contentUrl || null });
        }
      }
    } catch {
      // Ignorar bloques inválidos
    }
  }

  // 2. Separar tarjetas div.ad-preview
  const parts = html.split(/class="ad-preview\s+/);
  const listings = [];

  for (let i = 1; i < parts.length; i++) {
    const block = parts[i].slice(0, 7500);
    const hrefMatch = block.match(/data-lnk-href="([^"]+)"/);
    const relUrl = hrefMatch ? hrefMatch[1] : null;
    if (!relUrl || (!relUrl.startsWith('/comprar/') && !relUrl.startsWith('/alquilar/'))) continue;

    const priceMatch = block.match(/class="ad-preview__price"[^>]*>([\s\S]*?)<\/span>/);
    const priceRaw = priceMatch ? decodeHtmlEntities(priceMatch[1]).replace(/[^\d]/g, '') : '';
    const price = Number(priceRaw);
    if (!Number.isFinite(price) || price < (operation === 'rent' ? 250 : 25000)) continue;

    const titleMatch = block.match(/class="ad-preview__title"[^>]*>([\s\S]*?)<\/a>/);
    const title = titleMatch ? decodeHtmlEntities(titleMatch[1]) : `Vivienda en ${municipality?.name || city.name}`;

    const subMatch = block.match(/class="[^"]*ad-preview__subtitle[^"]*"[^>]*>([\s\S]*?)<\/p>/);
    const subtitle = subMatch ? decodeHtmlEntities(subMatch[1]) : municipality?.name || city.name;
    const neighborhood = subtitle.split('(')[0].trim() || municipality?.name || city.name;

    const chars = [...block.matchAll(/class="ad-preview__char[^"]*"[^>]*>([\s\S]*?)<\/p>/g)].map((c) =>
      decodeHtmlEntities(c[1])
    );
    const m2Str = chars.find((c) => /m²|m2/i.test(c)) || '';
    const habStr = chars.find((c) => /hab/i.test(c)) || '';
    const bathStr = chars.find((c) => /bañ/i.test(c)) || '';
    const floorStr = chars.find((c) => /planta|bajo|ático|entreplanta/i.test(c)) || 'Exterior';

    const m2 = Number(m2Str.replace(/[^\d]/g, '')) || 85;
    const rooms = habStr ? Number(habStr.replace(/[^\d]/g, '')) : 2;
    const baths = bathStr ? Math.max(1, Number(bathStr.replace(/[^\d]/g, ''))) : 1;

    const descMatch = block.match(/class="ad-preview__description"[^>]*>([\s\S]*?)<\/p>/);
    const description = descMatch
      ? decodeHtmlEntities(descMatch[1]).slice(0, 4000)
      : `${title} en ${subtitle}. Anuncio real publicado en Pisos.com.`;

    // Extraer fotos únicas (mejorar /m-wp/ a /mm-wp/ para mayor nitidez)
    const photoSet = new Set();
    for (const pm of block.matchAll(/https:\/\/fotos\.imghs\.net\/[^"'\s>]+?\.(?:jpg|jpeg|webp)/gi)) {
      const cleanUrl = pm[0].replace('/m-wp/', '/mm-wp/');
      photoSet.add(cleanUrl);
      if (photoSet.size >= 6) break;
    }
    const geo = geoByUrl.get(relUrl);
    if (geo?.image && photoSet.size === 0) photoSet.add(geo.image);
    const photos = [...photoSet];
    if (photos.length === 0) continue;

    const alerts = detectSpecialAlerts(`${title} ${description}`);
    const features = [];
    if (/ascensor/i.test(description)) features.push('Ascensor');
    if (/garaje|parking/i.test(description)) features.push('Garaje');
    if (/terraza/i.test(description)) features.push('Terraza');
    if (/piscina/i.test(description)) features.push('Piscina');
    if (/aire acondicionado/i.test(description)) features.push('Aire acondicionado');
    if (/calefacci/i.test(description)) features.push('Calefacción');

    listings.push({
      id: `pisos-${relUrl.replace(/[^a-z0-9]/gi, '').slice(-18)}`,
      title,
      propertyType: title.split(' ')[0] || 'Vivienda',
      cityId: city.id,
      cityName: city.name,
      municipalityId: municipality ? municipality.id : 'all',
      municipalityName: municipality ? municipality.name : city.name,
      neighborhood,
      ubication: subtitle,
      lat: geo?.lat || 40.4168,
      lng: geo?.lng || -3.7038,
      operation,
      price,
      m2,
      rooms: Number.isFinite(rooms) ? rooms : 2,
      baths,
      floor: floorStr,
      energyCert: '',
      features: features.slice(0, 6),
      alerts,
      description,
      photos,
      source: 'pisos-live',
      sourceLabel: 'Pisos.com (anuncio real)',
      url: `https://www.pisos.com${relUrl}`
    });
  }

  return listings;
}

async function fetchLivePisosListings({ cityId, municipalityId, neighborhood = 'all', operation = 'sale', count = 8 }) {
  const { city, municipality } = findLocation(cityId, municipalityId);
  const opPath = operation === 'rent' ? 'alquiler' : 'venta';

  const slug = municipality
    ? CAPITAL_SLUGS[municipality.ineCode] || toPisosSlug(municipality.name)
    : toPisosSlug(city.name);

  const pageNum = Math.random() < 0.5 ? 1 : 2;
  const baseUrl = `https://www.pisos.com/${opPath}/pisos-${slug}/`;
  const url = pageNum > 1 ? `${baseUrl}${pageNum}/` : baseUrl;

  let html;
  try {
    html = await fetchPisosHtml(url);
  } catch {
    if (pageNum > 1) html = await fetchPisosHtml(baseUrl);
    else return [];
  }

  let items = parsePisosHtml(html, city, municipality, operation);
  if (!items.length && pageNum > 1) {
    html = await fetchPisosHtml(baseUrl);
    items = parsePisosHtml(html, city, municipality, operation);
  }

  // Barajar
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }

  if (neighborhood && neighborhood !== 'all') {
    const norm = neighborhood.trim().toLowerCase();
    const exact = items.filter(
      (it) =>
        (it.neighborhood || '').toLowerCase().includes(norm) ||
        (it.ubication || '').toLowerCase().includes(norm)
    );
    const rest = items.filter((it) => !exact.includes(it));
    return [...exact, ...rest].slice(0, count);
  }

  return items.slice(0, count);
}

module.exports = {
  fetchLivePisosListings
};
