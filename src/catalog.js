const { findLocation } = require('./spainLocations');

// Colección de fotografías arquitectónicas e interiores de alta resolución (Unsplash)
const PHOTO_SETS = {
  modernApartment: [
    'https://images.unsplash.com/photo-1502672260266-1c1ef2d93688?auto=format&fit=crop&w=1200&q=80',
    'https://images.unsplash.com/photo-1560448204-e02f11c3d0e2?auto=format&fit=crop&w=1200&q=80',
    'https://images.unsplash.com/photo-1556911220-bff31c812dba?auto=format&fit=crop&w=1200&q=80',
    'https://images.unsplash.com/photo-1522708323590-d24dbb6b0267?auto=format&fit=crop&w=1200&q=80'
  ],
  penthouse: [
    'https://images.unsplash.com/photo-1600607687939-ce8a6c25118c?auto=format&fit=crop&w=1200&q=80',
    'https://images.unsplash.com/photo-1600566753376-12c8ab7fb75b?auto=format&fit=crop&w=1200&q=80',
    'https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=1200&q=80',
    'https://images.unsplash.com/photo-1512917774080-9991f1c4c750?auto=format&fit=crop&w=1200&q=80'
  ],
  classicFlat: [
    'https://images.unsplash.com/photo-1484154218962-a197022b5858?auto=format&fit=crop&w=1200&q=80',
    'https://images.unsplash.com/photo-1493809842364-78817add7ffb?auto=format&fit=crop&w=1200&q=80',
    'https://images.unsplash.com/photo-1505691938895-1758d7feb511?auto=format&fit=crop&w=1200&q=80',
    'https://images.unsplash.com/photo-1560185007-cde436f6a4d0?auto=format&fit=crop&w=1200&q=80'
  ],
  chalet: [
    'https://images.unsplash.com/photo-1600596542815-ffad4c1539a9?auto=format&fit=crop&w=1200&q=80',
    'https://images.unsplash.com/photo-1613977257363-707ba9348227?auto=format&fit=crop&w=1200&q=80',
    'https://images.unsplash.com/photo-1600585154526-990dced4db0d?auto=format&fit=crop&w=1200&q=80',
    'https://images.unsplash.com/photo-1564013799919-ab600027ffc6?auto=format&fit=crop&w=1200&q=80'
  ],
  studio: [
    'https://images.unsplash.com/photo-1536376072261-38c75010e6c9?auto=format&fit=crop&w=1200&q=80',
    'https://images.unsplash.com/photo-1554995207-c18c203602cb?auto=format&fit=crop&w=1200&q=80',
    'https://images.unsplash.com/photo-1586023492125-27b2c045efd7?auto=format&fit=crop&w=1200&q=80'
  ],
  duplex: [
    'https://images.unsplash.com/photo-1600210492486-724fe5c67fb0?auto=format&fit=crop&w=1200&q=80',
    'https://images.unsplash.com/photo-1600566753190-17f0baa2a6c3?auto=format&fit=crop&w=1200&q=80',
    'https://images.unsplash.com/photo-1600585152220-90363fe7e115?auto=format&fit=crop&w=1200&q=80',
    'https://images.unsplash.com/photo-1560185127-6ed189bf02f4?auto=format&fit=crop&w=1200&q=80'
  ]
};

const ARCHETYPES = [
  {
    type: 'Piso',
    photoKey: 'modernApartment',
    minM2: 65,
    maxM2: 115,
    roomsRange: [2, 3],
    bathsRange: [1, 2],
    priceFactor: 1.0,
    floors: ['2ª planta exterior', '3ª planta exterior', '4ª planta exterior', '1ª planta exterior'],
    descriptions: [
      'Luminoso piso totalmente exterior con cocina americana equipada, suelos de tarima y armarios empotrados.',
      'Vivienda recién reformada con excelente distribución, salón amplio con balcón y calefacción individual.',
      'Piso bien conservado junto a transporte público y zonas comerciales, con mucha luz natural de tarde.'
    ]
  },
  {
    type: 'Ático',
    photoKey: 'penthouse',
    minM2: 80,
    maxM2: 155,
    roomsRange: [2, 4],
    bathsRange: [2, 3],
    priceFactor: 1.24,
    floors: ['6ª planta exterior', '7ª planta exterior', '5ª planta exterior'],
    descriptions: [
      'Espectacular ático con terraza privada de 35 m², vistas despejadas, aire acondicionado por conductos y garaje incluido.',
      'Ático moderno de diseño con gran terraza orientada al sur, cocina con isla y acabados de primera calidad.',
      'Exclusivo ático muy luminoso en finca representativa con ascensor, trastero y terraza equipada.'
    ]
  },
  {
    type: 'Estudio / Loft',
    photoKey: 'studio',
    minM2: 32,
    maxM2: 55,
    roomsRange: [0, 1],
    bathsRange: [1, 1],
    priceFactor: 1.08,
    floors: ['Bajo exterior', '1ª planta interior', '2ª planta exterior', 'Entreplanta exterior'],
    descriptions: [
      'Estudio coqueto y funcional en edificio rehabilitado, ideal para una persona o pareja, listo para entrar a vivir.',
      'Loft de techos altos con espacio diáfano, cocina integrada y grandes ventanales hacia patio ajardinado.',
      'Pequeño apartamento totalmente amueblado, recién pintado y con bomba de frío/calor.'
    ]
  },
  {
    type: 'Piso a reformar',
    photoKey: 'classicFlat',
    minM2: 75,
    maxM2: 130,
    roomsRange: [3, 4],
    bathsRange: [1, 2],
    priceFactor: 0.82,
    floors: ['1ª planta interior', '2ª planta interior', '3ª planta exterior', '4ª planta sin ascensor'],
    descriptions: [
      'Amplia vivienda con enormes posibilidades de reforma, techos altos, molduras originales y buena finca.',
      'Piso clásico de origen con cuatro estancias y patio interior, perfecto para diseñar a tu gusto.',
      'Oportunidad en buena zona: vivienda espaciosa para actualizar, con orientación este y gastos de comunidad reducidos.'
    ]
  },
  {
    type: 'Dúplex',
    photoKey: 'duplex',
    minM2: 95,
    maxM2: 160,
    roomsRange: [2, 4],
    bathsRange: [2, 3],
    priceFactor: 1.14,
    floors: ['4ª planta exterior', '5ª planta exterior', 'Bajo dúplex con jardín'],
    descriptions: [
      'Dúplex contemporáneo en urbanización cerrada con piscina comunitaria, plaza de garaje y zona infantil.',
      'Vivienda en dos alturas con salón a doble altura, dormitorio principal en suite y vestidor.',
      'Dúplex muy tranquilo con terraza en planta superior, cocina independiente y buenas calidades.'
    ]
  },
  {
    type: 'Chalet / Adosado',
    photoKey: 'chalet',
    minM2: 155,
    maxM2: 290,
    roomsRange: [4, 5],
    bathsRange: [3, 4],
    priceFactor: 1.12,
    floors: ['2 plantas + buhardilla', '3 plantas con jardín', 'Chalet independiente'],
    descriptions: [
      'Chalet adosado con jardín privado, porche cubierto, garaje para dos coches y piscina comunitaria.',
      'Casa unifamiliar muy luminosa con parcela ajardinada, salón con chimenea y zona de barbacoa.',
      'Chalet moderno de obra seminueva con placas solares, aerotermia y piscina privada.'
    ]
  }
];

const EXTRA_FEATURES = [
  'Ascensor',
  'Garaje incluido',
  'Terraza',
  'Aire acondicionado',
  'Piscina comunitaria',
  'Trastero',
  'Armarios empotrados',
  'Calefacción central',
  'Balcón',
  'Urbanización privada',
  'Obra nueva',
  'Recién reformado'
];

function randInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function roundPrice(raw, operation) {
  if (operation === 'rent') {
    if (raw < 1000) return Math.round(raw / 25) * 25;
    if (raw < 2500) return Math.round(raw / 50) * 50;
    return Math.round(raw / 100) * 100;
  }
  if (raw < 150000) return Math.round(raw / 1000) * 1000;
  if (raw < 500000) return Math.round(raw / 5000) * 5000;
  return Math.round(raw / 10000) * 10000;
}

function generateListing(city, municipality, operation, index) {
  const archetype = ARCHETYPES[index % ARCHETYPES.length];
  const m2 = randInt(archetype.minM2, archetype.maxM2);
  const rooms = randInt(archetype.roomsRange[0], archetype.roomsRange[1]);
  const baths = randInt(archetype.bathsRange[0], archetype.bathsRange[1]);
  const neighborhood = pick(municipality.neighborhoods || ['Centro', 'Ensanche', 'Zona Norte', 'Zona Sur']);
  const floor = pick(archetype.floors);

  // Variación realista por barrio y estado (±18%)
  const neighborhoodVariance = 0.84 + Math.random() * 0.34;
  const baseM2 = operation === 'rent' ? municipality.avgRentM2 : municipality.avgSaleM2;

  // En alquiler los pisos pequeños tienen mayor €/m² y los chalets algo menos
  const sizeAdj = operation === 'rent'
    ? (m2 < 55 ? 1.15 : m2 > 140 ? 0.82 : 1.0)
    : (m2 < 55 ? 1.06 : m2 > 180 ? 0.92 : 1.0);

  const rawPrice = m2 * baseM2 * archetype.priceFactor * neighborhoodVariance * sizeAdj;
  const price = Math.max(operation === 'rent' ? 500 : 75000, roundPrice(rawPrice, operation));

  const featureCount = randInt(3, 5);
  const features = shuffle(EXTRA_FEATURES).slice(0, featureCount);
  if (archetype.type === 'Ático' && !features.includes('Terraza')) features[0] = 'Terraza 35 m²';
  if (archetype.type === 'Chalet / Adosado' && !features.includes('Garaje incluido')) features[0] = 'Jardín privado';

  const photoPool = shuffle(PHOTO_SETS[archetype.photoKey]);
  const energyCerts = ['A', 'B', 'C', 'D', 'E'];

  return {
    id: `cat-${municipality.id}-${operation}-${Date.now()}-${index}-${randInt(100, 999)}`,
    title: `${archetype.type} en ${neighborhood}`,
    propertyType: archetype.type,
    cityId: city.id,
    cityName: city.name,
    municipalityId: municipality.id,
    municipalityName: municipality.name,
    neighborhood,
    ubication: `${neighborhood}, ${municipality.name}`,
    lat: municipality.lat || 40.4168,
    lng: municipality.lng || -3.7038,
    operation,
    price,
    m2,
    rooms,
    baths,
    floor,
    energyCert: pick(energyCerts),
    features,
    description: pick(archetype.descriptions),
    photos: photoPool.slice(0, 3),
    source: 'mercado-es',
    sourceLabel: 'Mercado España (referencia €/m²)',
    url: null
  };
}

function generateRoundDeck({ cityId, municipalityId, operation = 'sale', count = 6, customListings = [] }) {
  const { city, municipalities } = findLocation(cityId, municipalityId);

  // Priorizar anuncios reales importados de Idealista que coincidan con ciudad/municipio/operación
  const matchingCustom = customListings.filter((item) => {
    const opMatch = !item.operation || item.operation === operation;
    if (!opMatch) return false;
    const cityText = `${item.cityName || ''} ${item.cityId || ''}`.toLowerCase();
    const muniText = `${item.municipalityName || ''} ${item.municipalityId || ''} ${item.neighborhood || ''}`.toLowerCase();
    const targetCity = city.name.toLowerCase();
    if (municipalityId && municipalityId !== 'all') {
      const targetMuni = municipalities[0].name.toLowerCase();
      return muniText.includes(targetMuni) || item.municipalityId === municipalityId;
    }
    return cityText.includes(targetCity) || item.cityId === city.id || municipalities.some((m) => muniText.includes(m.name.toLowerCase()));
  });

  const deck = shuffle(matchingCustom).slice(0, count);

  // Completar el resto de rondas con el catálogo realista del municipio elegido
  const shuffledArchetypeOffset = randInt(0, ARCHETYPES.length - 1);
  let i = 0;
  while (deck.length < count) {
    const muni = municipalities[i % municipalities.length];
    deck.push(generateListing(city, muni, operation, shuffledArchetypeOffset + i));
    i++;
  }

  return shuffle(deck);
}

module.exports = {
  generateRoundDeck,
  PHOTO_SETS
};
