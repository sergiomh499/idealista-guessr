const fs = require('fs');
const path = require('path');
const { findLocation } = require('./spainLocations');
const { PHOTO_SETS } = require('./catalog');

const DATA_FILE = path.join(__dirname, '..', 'data', 'custom-listings.json');

function loadCustomListings() {
  try {
    if (!fs.existsSync(DATA_FILE)) return [];
    const raw = fs.readFileSync(DATA_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveCustomListings(list) {
  fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
  fs.writeFileSync(DATA_FILE, JSON.stringify(list, null, 2), 'utf8');
}

function normalizeImportedListing(raw) {
  const priceNum = Number(String(raw.price || '').replace(/[^\d]/g, ''));
  const m2Num = Number(String(raw.m2 || raw.size || '').replace(/[^\d]/g, '')) || 85;
  const roomsNum = Number(String(raw.rooms ?? '').replace(/[^\d]/g, ''));
  const bathsNum = Number(String(raw.baths ?? '').replace(/[^\d]/g, ''));

  if (!priceNum || priceNum < 200) return null;

  const operation = raw.operation === 'rent' || (priceNum < 12000 && raw.operation !== 'sale') ? 'rent' : 'sale';
  const photos = Array.isArray(raw.photos) && raw.photos.length > 0
    ? raw.photos.filter((u) => typeof u === 'string' && u.startsWith('http')).slice(0, 6)
    : PHOTO_SETS.modernApartment.slice(0, 2);

  return {
    id: raw.id || `imp-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
    title: String(raw.title || 'Vivienda en Idealista').trim().slice(0, 120),
    propertyType: String(raw.propertyType || 'Vivienda').trim(),
    cityId: raw.cityId || '',
    cityName: String(raw.cityName || '').trim(),
    municipalityId: raw.municipalityId || '',
    municipalityName: String(raw.municipalityName || raw.cityName || 'España').trim(),
    neighborhood: String(raw.neighborhood || raw.municipalityName || '').trim(),
    operation,
    price: priceNum,
    m2: m2Num,
    rooms: Number.isFinite(roomsNum) ? roomsNum : 2,
    baths: Number.isFinite(bathsNum) && bathsNum > 0 ? bathsNum : 1,
    floor: String(raw.floor || 'Exterior').trim(),
    energyCert: String(raw.energyCert || '').trim(),
    features: Array.isArray(raw.features) ? raw.features.slice(0, 6).map(String) : [],
    description: String(raw.description || 'Anuncio importado de Idealista.').trim().slice(0, 320),
    photos,
    source: raw.source || 'idealista-import',
    sourceLabel: raw.source === 'idealista-api' ? 'Idealista API oficial' : 'Anuncio real de Idealista',
    url: typeof raw.url === 'string' && raw.url.startsWith('http') ? raw.url : null,
    importedAt: new Date().toISOString()
  };
}

function addImportedListings(items) {
  const existing = loadCustomListings();
  const arr = Array.isArray(items) ? items : [items];
  const added = [];

  for (const raw of arr) {
    const clean = normalizeImportedListing(raw);
    if (!clean) continue;
    // Evitar duplicados exactos por URL o título+precio
    const dup = existing.some(
      (e) => (clean.url && e.url === clean.url) || (e.title === clean.title && e.price === clean.price)
    );
    if (!dup) {
      existing.unshift(clean);
      added.push(clean);
    }
  }

  saveCustomListings(existing.slice(0, 300));
  return { addedCount: added.length, totalCount: existing.length, added };
}

function deleteCustomListing(id) {
  const existing = loadCustomListings();
  const next = existing.filter((item) => item.id !== id);
  saveCustomListings(next);
  return { remaining: next.length };
}

// Integración opcional con la API oficial de Idealista (si el usuario configura IDEALISTA_API_KEY y IDEALISTA_API_SECRET)
let cachedToken = null;
let cachedTokenExp = 0;

async function getOfficialIdealistaToken() {
  const apiKey = process.env.IDEALISTA_API_KEY;
  const apiSecret = process.env.IDEALISTA_API_SECRET;
  if (!apiKey || !apiSecret) return null;

  if (cachedToken && Date.now() < cachedTokenExp - 30000) {
    return cachedToken;
  }

  const credentials = Buffer.from(`${apiKey}:${apiSecret}`).toString('base64');
  const res = await fetch('https://api.idealista.com/oauth/token', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${credentials}`,
      'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8'
    },
    body: 'grant_type=client_credentials&scope=read'
  });

  if (!res.ok) {
    throw new Error(`Idealista OAuth error (${res.status})`);
  }

  const data = await res.json();
  cachedToken = data.access_token;
  cachedTokenExp = Date.now() + (data.expires_in || 3600) * 1000;
  return cachedToken;
}

async function fetchFromOfficialIdealistaApi({ cityId, municipalityId, operation = 'sale', maxItems = 10 }) {
  const token = await getOfficialIdealistaToken();
  if (!token) return [];

  const { city, municipalities } = findLocation(cityId, municipalityId);
  const target = municipalities[0];

  const form = new URLSearchParams({
    center: `${target.lat},${target.lng}`,
    distance: '6000',
    propertyType: 'homes',
    operation: operation === 'rent' ? 'rent' : 'sale',
    maxItems: String(Math.min(maxItems, 20)),
    numPage: '1',
    language: 'es'
  });

  const res = await fetch('https://api.idealista.com/3.5/es/search', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: form.toString()
  });

  if (!res.ok) {
    throw new Error(`Idealista API search error (${res.status})`);
  }

  const data = await res.json();
  const elements = Array.isArray(data.elementList) ? data.elementList : [];

  return elements
    .map((el) =>
      normalizeImportedListing({
        id: `api-${el.propertyCode}`,
        title: el.suggestedTexts?.title || `${el.propertyType || 'Piso'} en ${el.neighborhood || el.municipality || target.name}`,
        propertyType: el.propertyType || 'Piso',
        cityId: city.id,
        cityName: city.name,
        municipalityId: target.id,
        municipalityName: el.municipality || target.name,
        neighborhood: el.neighborhood || el.district || target.name,
        operation: el.operation === 'rent' ? 'rent' : 'sale',
        price: el.price,
        m2: Math.round(el.size || 80),
        rooms: el.rooms ?? 2,
        baths: el.bathrooms ?? 1,
        floor: el.floor ? `Planta ${el.floor}${el.exterior ? ' exterior' : ''}` : 'Exterior',
        features: [
          el.hasLift ? 'Ascensor' : null,
          el.parkingSpace?.hasParkingSpace ? 'Garaje' : null,
          el.exterior ? 'Exterior' : null,
          el.newDevelopment ? 'Obra nueva' : null
        ].filter(Boolean),
        description: el.description || el.suggestedTexts?.subtitle || 'Anuncio obtenido desde la API oficial de Idealista.',
        photos: el.thumbnail ? [el.thumbnail] : [],
        source: 'idealista-api',
        url: el.url
      })
    )
    .filter(Boolean);
}

// Genera el código JavaScript del Bookmarklet gratuito para capturar anuncios reales
// directamente desde la pestaña de Idealista del propio usuario.
function getBookmarkletCode(baseUrl) {
  const endpoint = `${baseUrl.replace(/\/$/, '')}/api/import/idealista`;
  const script = `(()=>{try{const items=[];const cards=document.querySelectorAll('article.item');if(cards.length){cards.forEach(c=>{const link=c.querySelector('a.item-link');const priceEl=c.querySelector('.item-price');const detailEls=[...c.querySelectorAll('.item-detail')].map(e=>e.textContent.trim());const img=c.querySelector('img');const desc=c.querySelector('.item-description');if(!link||!priceEl)return;const price=parseInt(priceEl.textContent.replace(/[^\\d]/g,''),10);const m2Str=detailEls.find(d=>d.includes('m²'))||'85';const habStr=detailEls.find(d=>d.includes('hab'))||'2';const floorStr=detailEls.find(d=>d.includes('Planta')||d.includes('Bajo'))||'Exterior';const op=location.pathname.includes('alquiler')?'rent':'sale';const photo=img?(img.getAttribute('data-ondemand-img')||img.src):'';items.push({title:link.textContent.trim(),price,m2:parseInt(m2Str.replace(/[^\\d]/g,''),10)||85,rooms:parseInt(habStr.replace(/[^\\d]/g,''),10)||2,floor:floorStr,operation:op,municipalityName:document.title.split('—')[0].split('-')[0].trim(),description:desc?desc.textContent.trim():'',photos:photo?[photo]:[],url:link.href});});}else{const priceEl=document.querySelector('.info-data-price');const titleEl=document.querySelector('h1');const imgs=[...document.querySelectorAll('img')].map(i=>i.src).filter(s=>s&&s.includes('idealista')&&s.includes('.jpg')).slice(0,5);if(priceEl&&titleEl){const price=parseInt(priceEl.textContent.replace(/[^\\d]/g,''),10);const info=[...document.querySelectorAll('.info-features span')].map(s=>s.textContent.trim());const m2Str=info.find(d=>d.includes('m²'))||'85';const habStr=info.find(d=>d.includes('hab'))||'2';items.push({title:titleEl.textContent.trim(),price,m2:parseInt(m2Str.replace(/[^\\d]/g,''),10)||85,rooms:parseInt(habStr.replace(/[^\\d]/g,''),10)||2,operation:location.pathname.includes('alquiler')?'rent':'sale',photos:imgs,url:location.href});}}if(!items.length){alert('No se detectaron anuncios en esta página de Idealista.');return;}fetch('${endpoint}',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({items})}).then(r=>r.json()).then(d=>alert('Importados '+d.addedCount+' anuncios reales al juego (total: '+d.totalCount+').')).catch(()=>{navigator.clipboard&&navigator.clipboard.writeText(JSON.stringify(items));alert('Copiados '+items.length+' anuncios al portapapeles. Pégalos en el juego en "Importar de Idealista".');});}catch(e){alert('Error capturando anuncios: '+e.message);}})();`;
  return `javascript:${encodeURIComponent(script)}`;
}

module.exports = {
  loadCustomListings,
  addImportedListings,
  deleteCustomListing,
  fetchFromOfficialIdealistaApi,
  getBookmarkletCode,
  hasOfficialApiKeys: () => Boolean(process.env.IDEALISTA_API_KEY && process.env.IDEALISTA_API_SECRET)
};
