const { findLocation } = require('./spainLocations');
const { detectSpecialAlerts } = require('./fotocasaService');

const cache = new Map();
const CACHE_TTL_MS = 5 * 60 * 1000;
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

function decodeHtml(str) {
  return String(str || '')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&euro;/g, '€')
    .trim();
}

function slugDash(name) {
  return String(name || '')
    .replace(/\bCapital\b/gi, '')
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

async function fetchHtmlCached(url) {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.ts < CACHE_TTL_MS) return hit.html;
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, 'Accept-Language': 'es-ES,es;q=0.9', Accept: 'text/html' },
    signal: AbortSignal.timeout(6500)
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const html = await res.text();
  cache.set(url, { ts: Date.now(), html });
  return html;
}

function shuffle(arr) {
  const c = [...arr];
  for (let i = c.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [c[i], c[j]] = [c[j], c[i]];
  }
  return c;
}

// ==========================================
// 3. TECNOCASA (tecnocasa.es)
// ==========================================
const TECNOCASA_CCAA = {
  28: 'comunidad-de-madrid',
  8: 'cataluna',
  46: 'comunidad-valenciana',
  3: 'comunidad-valenciana',
  29: 'andalucia',
  41: 'andalucia',
  18: 'andalucia',
  48: 'pais-vasco',
  20: 'pais-vasco',
  50: 'aragon',
  7: 'islas-baleares',
  15: 'galicia',
  45: 'castilla-la-mancha',
  30: 'region-de-murcia'
};

async function fetchTecnocasaListings({ cityId, municipalityId, operation = 'sale', count = 5 }) {
  const { city, municipality } = findLocation(cityId, municipalityId);
  const ccaa = TECNOCASA_CCAA[city.provinceIne];
  if (!ccaa) return [];
  const op = operation === 'rent' ? 'alquiler' : 'venta';
  const provSlug = slugDash(city.name);
  const muniSlug = municipality ? slugDash(municipality.name) : provSlug;
  const url = `https://www.tecnocasa.es/${op}/inmuebles/${ccaa}/${provSlug}/${muniSlug}.html`;

  try {
    const html = await fetchHtmlCached(url);
    const items = [];
    for (const m of html.matchAll(/:estate="(\{[\s\S]*?\})"/g)) {
      try {
        const raw = JSON.parse(decodeHtml(m[1]));
        const detailUrl = String(raw.detail_url || '');
        if (/garaje|plaza|local|terreno|nave|trastero|oficina/i.test(detailUrl + ' ' + (raw.title || ''))) continue;

        const price = Number(String(raw.numeric_price || raw.price || '').replace(/[^\d]/g, ''));
        if (!Number.isFinite(price) || price < (operation === 'rent' ? 300 : 35000)) continue;

        const photos = (Array.isArray(raw.images) ? raw.images : [])
          .map((im) => im?.url?.gallery_media || im?.url?.gallery_preview || im?.url?.original)
          .filter((u) => typeof u === 'string' && u.startsWith('http'))
          .slice(0, 6);
        if (!photos.length) continue;

        const m2Match = String(raw.surface || '').match(/(\d+)/);
        const m2 = m2Match ? Number(m2Match[1]) : 80;
        const roomsMatch = String(raw.rooms || '').match(/(\d+)/);
        const rooms = roomsMatch ? Number(roomsMatch[1]) : 2;
        const bathsMatch = String(raw.bathrooms || '').match(/(\d+)/);
        const baths = bathsMatch ? Number(bathsMatch[1]) : 1;
        const title = String(raw.title || `Vivienda en ${municipality?.name || city.name}`).trim();
        const subtitle = String(raw.subtitle || municipality?.name || city.name).trim();
        const desc = String(raw.description || `${title}. ${subtitle}. Anuncio real en Tecnocasa.`).trim().slice(0, 4000);

        items.push({
          id: `tecno-${raw.id}`,
          title,
          propertyType: 'Vivienda',
          cityId: city.id,
          cityName: city.name,
          municipalityId: municipality ? municipality.id : 'all',
          municipalityName: municipality ? municipality.name : city.name,
          neighborhood: subtitle,
          ubication: subtitle,
          lat: Number(raw.latitude) || 40.4168,
          lng: Number(raw.longitude) || -3.7038,
          operation,
          price,
          m2,
          rooms,
          baths,
          floor: raw.floor ? `${raw.floor}ª planta` : 'Exterior',
          energyCert: '',
          features: ['Tecnocasa'],
          alerts: detectSpecialAlerts(`${title} ${desc}`),
          description: desc,
          photos,
          source: 'tecnocasa-live',
          sourceLabel: 'Tecnocasa (anuncio real)',
          url: detailUrl.startsWith('http') ? detailUrl : null
        });
      } catch {
        // Ignorar tarjeta mal formada
      }
    }
    return shuffle(items).slice(0, count);
  } catch {
    return [];
  }
}

// ==========================================
// 4. REDPISO (redpiso.es)
// ==========================================
async function fetchRedpisoListings({ cityId, municipalityId, operation = 'sale', count = 5 }) {
  const { city, municipality } = findLocation(cityId, municipalityId);
  const opPath = operation === 'rent' ? 'alquiler-viviendas' : 'venta-viviendas';
  const provSlug = slugDash(city.name);
  const muniSlug = municipality ? slugDash(municipality.name) : '';
  const url = muniSlug && muniSlug !== provSlug
    ? `https://www.redpiso.es/${opPath}/${provSlug}/${muniSlug}`
    : `https://www.redpiso.es/${opPath}/${provSlug}`;

  try {
    const html = await fetchHtmlCached(url);
    const items = [];
    // Cada tarjeta tiene enlace /inmueble/... + precio + m² + h3 título + fotos de redpiso
    const blocks = html.split(/href="(\/inmueble\/[^"]+)"/);
    const seenUrls = new Set();
    for (let i = 1; i < blocks.length - 1; i += 2) {
      const relUrl = blocks[i];
      if (seenUrls.has(relUrl)) continue;
      seenUrls.add(relUrl);
      const chunk = blocks[i + 1];
      const priceM = chunk.match(/(\d{1,3}(?:\.\d{3})+|\d{3,4})\s*€/);
      const price = priceM ? Number(priceM[1].replace(/\./g, '')) : 0;
      if (!price || price < (operation === 'rent' ? 300 : 35000)) continue;

      const m2M = chunk.match(/(\d{2,4})\s*m²/);
      const m2 = m2M ? Number(m2M[1]) : 85;
      const bedM = chunk.match(/fa-bed[^>]*><\/i>\s*(\d+)/);
      const bathM = chunk.match(/fa-bath[^>]*><\/i>\s*(\d+)/);
      const titleM = chunk.match(/<h3[^>]*>([\s\S]*?)<\/h3>/);
      const title = titleM
        ? decodeHtml(titleM[1].replace(/<[^>]+>/g, '')).replace(/[^\p{L}\p{N}\s,.\-¡!¿?()²€]/gu, '').trim().slice(0, 110)
        : `Vivienda en ${municipality?.name || city.name}`;

      const photos = [...new Set(
        [...chunk.matchAll(/https:\/\/assets\.redpiso\.es\/static\/[^"'\s>]+\.(?:jpg|jpeg|webp)/gi)].map((m) => m[0])
      )].slice(0, 5);
      if (!photos.length) continue;

      items.push({
        id: `redpiso-${relUrl.replace(/[^a-z0-9]/gi, '').slice(-16)}`,
        title: title || `Vivienda en ${municipality?.name || city.name}`,
        propertyType: 'Vivienda',
        cityId: city.id,
        cityName: city.name,
        municipalityId: municipality ? municipality.id : 'all',
        municipalityName: municipality ? municipality.name : city.name,
        neighborhood: municipality ? municipality.name : city.name,
        ubication: municipality ? `${municipality.name}, ${city.name}` : city.name,
        lat: 40.4168,
        lng: -3.7038,
        operation,
        price,
        m2,
        rooms: bedM ? Number(bedM[1]) : 2,
        baths: bathM ? Math.max(1, Number(bathM[1])) : 1,
        floor: 'Exterior',
        energyCert: '',
        features: ['Redpiso'],
        alerts: detectSpecialAlerts(title),
        description: `${title}. Anuncio real publicado en Redpiso (${municipality?.name || city.name}).`,
        photos,
        source: 'redpiso-live',
        sourceLabel: 'Redpiso (anuncio real)',
        url: `https://www.redpiso.es${relUrl}`
      });
    }
    return shuffle(items).slice(0, count);
  } catch {
    return [];
  }
}

// ==========================================
// 5. GLOBALIZA (globaliza.com)
// ==========================================
async function fetchGlobalizaListings({ cityId, municipalityId, operation = 'sale', count = 5 }) {
  const { city, municipality } = findLocation(cityId, municipalityId);
  const opPath = operation === 'rent' ? 'alquiler' : 'venta';
  const targetSlug = slugDash(municipality ? municipality.name : city.name);
  const url = `https://www.globaliza.com/${opPath}/viviendas/${targetSlug}`;

  try {
    const html = await fetchHtmlCached(url);
    const items = [];
    const blocks = html.split(/<div class="ad-data">/);
    for (let i = 1; i < blocks.length; i++) {
      const prevChunk = blocks[i - 1].slice(-2500);
      const chunk = blocks[i].slice(0, 2600);

      const priceM = chunk.match(/<div class="price">([\s\S]*?)<\/div>/);
      const price = priceM ? Number(decodeHtml(priceM[1].replace(/<[^>]+>/g, '')).replace(/[^\d]/g, '')) : 0;
      if (!price || price < (operation === 'rent' ? 300 : 35000)) continue;

      const titleM = chunk.match(/<a[^>]*href="(\/inmueble\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/);
      if (!titleM) continue;
      const relUrl = titleM[1];
      const title = decodeHtml(titleM[2]);

      const descM = chunk.match(/<p[^>]*class="description[^"]*"[^>]*>([\s\S]*?)<\/p>/);
      const desc = descM ? decodeHtml(descM[1].replace(/<[^>]+>/g, '')).slice(0, 4000) : `${title}. Anuncio real en Globaliza.`;

      const m2M = chunk.match(/(\d{2,4})\s*m²/);
      const habM = chunk.match(/(\d+)\s*hab/i);
      const bathM = chunk.match(/(\d+)\s*bañ/i);

      const photos = [...new Set(
        [...prevChunk.matchAll(/src="(https:\/\/[^"]+(?:\.jpg|\.jpeg|\.webp|inmofactory|resem)[^"]*)"/gi)].map((m) => m[1])
      )].filter((u) => !u.includes('logo')).slice(0, 4);
      if (!photos.length) continue;

      items.push({
        id: `glob-${relUrl.replace(/[^a-z0-9]/gi, '').slice(-16)}`,
        title,
        propertyType: title.split(' ')[0] || 'Vivienda',
        cityId: city.id,
        cityName: city.name,
        municipalityId: municipality ? municipality.id : 'all',
        municipalityName: municipality ? municipality.name : city.name,
        neighborhood: title.split(' en ')[1]?.split(',')[0] || municipality?.name || city.name,
        ubication: title.split(' en ')[1] || municipality?.name || city.name,
        lat: 40.4168,
        lng: -3.7038,
        operation,
        price,
        m2: m2M ? Number(m2M[1]) : 85,
        rooms: habM ? Number(habM[1]) : 2,
        baths: bathM ? Math.max(1, Number(bathM[1])) : 1,
        floor: 'Exterior',
        energyCert: '',
        features: ['Globaliza'],
        alerts: detectSpecialAlerts(`${title} ${desc}`),
        description: desc,
        photos,
        source: 'globaliza-live',
        sourceLabel: 'Globaliza (anuncio real)',
        url: `https://www.globaliza.com${relUrl}`
      });
    }
    return shuffle(items).slice(0, count);
  } catch {
    return [];
  }
}

// ==========================================
// 6. THINKSPAIN (thinkspain.com)
// ==========================================
async function fetchThinkSpainListings({ cityId, municipalityId, operation = 'sale', count = 5 }) {
  if (operation === 'rent') return []; // ThinkSpain destaca principalmente en venta
  const { city, municipality } = findLocation(cityId, municipalityId);
  const provSlug = slugDash(city.name);
  const url = `https://www.thinkspain.com/property-for-sale/${provSlug}`;

  try {
    const html = await fetchHtmlCached(url);
    const items = [];
    const cards = html.split(/data-property-id="/);
    for (let i = 1; i < cards.length; i++) {
      const chunk = cards[i].slice(0, 6500);
      const id = chunk.split('"')[0];
      const ecomM = chunk.match(/data-ecommerce-event="([^"]+)"/);
      if (!ecomM) continue;

      let price = 0;
      let propType = 'Vivienda';
      let variant = '';
      try {
        const parsed = JSON.parse(decodeHtml(ecomM[1]).replace(/\\"/g, '"'));
        price = Number(parsed?.ecommerce?.value) || 0;
        const firstIt = parsed?.ecommerce?.items?.[0];
        if (firstIt?.item_category2) propType = firstIt.item_category2;
        if (firstIt?.item_variant) variant = firstIt.item_variant;
      } catch {
        continue;
      }
      if (!price || price < 35000) continue;

      const photos = [...new Set(
        [...chunk.matchAll(/https:\/\/cdn\.thinkwebcontent\.com\/property\/[^"'\s>]+\.(?:jpg|jpeg|webp)/gi)].map((m) => m[0])
      )].slice(0, 5);
      if (!photos.length) continue;

      const m2M = chunk.match(/(\d{2,4})\s*m(?:²|&sup2;)/i);
      const bedM = chunk.match(/(\d+)\s*(?:bed|hab)/i);
      const bathM = chunk.match(/(\d+)\s*(?:bath|bañ)/i);
      const titleM = chunk.match(/<h2[^>]*>([\s\S]*?)<\/h2>/) || chunk.match(/title="([^"]{10,120})"/);
      const title = titleM ? decodeHtml(titleM[1].replace(/<[^>]+>/g, '')) : `${propType} en ${city.name}`;

      const featMap = { 'air-con': 'Aire acondicionado', lift: 'Ascensor', pool: 'Piscina', garage: 'Garaje', 'terrace-balcony': 'Terraza' };
      const features = variant
        .split(',')
        .map((v) => featMap[v.trim()])
        .filter(Boolean);

      items.push({
        id: `ts-${id}`,
        title,
        propertyType: propType,
        cityId: city.id,
        cityName: city.name,
        municipalityId: municipality ? municipality.id : 'all',
        municipalityName: municipality ? municipality.name : city.name,
        neighborhood: city.name,
        ubication: `${city.name}, España`,
        lat: 40.4168,
        lng: -3.7038,
        operation: 'sale',
        price,
        m2: m2M ? Number(m2M[1]) : 95,
        rooms: bedM ? Number(bedM[1]) : 2,
        baths: bathM ? Math.max(1, Number(bathM[1])) : 1,
        floor: 'Exterior',
        energyCert: '',
        features: features.length ? features : ['ThinkSpain'],
        alerts: detectSpecialAlerts(title),
        description: `${title}. Anuncio real publicado en ThinkSpain (${city.name}).`,
        photos,
        source: 'thinkspain-live',
        sourceLabel: 'ThinkSpain (anuncio real)',
        url: `https://www.thinkspain.com/property-for-sale/${id}`
      });
    }
    return shuffle(items).slice(0, count);
  } catch {
    return [];
  }
}

module.exports = {
  fetchTecnocasaListings,
  fetchRedpisoListings,
  fetchGlobalizaListings,
  fetchThinkSpainListings
};
