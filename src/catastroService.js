const CATASTRO_BASE = 'https://ovc.catastro.meh.es/OVCServWeb/OVCWcfCallejero';

async function fetchJson(url, headers = {}) {
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'PrecioJustoInmobiliaria/1.0',
      Accept: 'application/json',
      ...headers
    },
    signal: AbortSignal.timeout(10000)
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} en ${url}`);
  return res.json();
}

function formatCatastroRC(rcObj) {
  if (!rcObj) return '';
  return `${rcObj.pc1 || ''}${rcObj.pc2 || ''}${rcObj.car || ''}${rcObj.cc1 || ''}${rcObj.cc2 || ''}`.trim();
}

function parseFloorInfo(loint) {
  if (!loint || !loint.pt) return { label: 'Exterior', type: 'mid', num: 1 };
  const pt = String(loint.pt).trim().toUpperCase();
  const pu = loint.pu ? ` · Puerta ${String(loint.pu).trim()}` : '';

  if (pt === 'BJ' || pt === '00' || pt === 'PB') {
    return { label: `Bajo${pu}`, type: 'ground', num: 0 };
  }
  if (pt === 'EN' || pt === 'ENT') {
    return { label: `Entresuelo${pu}`, type: 'ground', num: 0 };
  }
  if (pt === 'AT' || pt === 'ATIC') {
    return { label: `Ático${pu}`, type: 'penthouse', num: 6 };
  }
  if (pt.startsWith('-') || pt === 'SM' || pt === 'SS' || pt === 'SO') {
    return { label: `Sótano${pu}`, type: 'basement', num: -1 };
  }
  if (/^\d+$/.test(pt)) {
    const n = Number(pt);
    if (n === 0) return { label: `Bajo${pu}`, type: 'ground', num: 0 };
    if (n >= 4) return { label: `Planta ${n}${pu}`, type: 'high', num: n };
    return { label: `Planta ${n}${pu}`, type: 'mid', num: n };
  }
  return { label: `Planta ${pt}${pu}`, type: 'mid', num: 1 };
}

function haversineKm(lat1, lng1, lat2, lng2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function weightedMedian(items) {
  // items: [{ value, weight }]
  const sorted = [...items].sort((a, b) => a.value - b.value);
  const totalWeight = sorted.reduce((acc, x) => acc + x.weight, 0);
  let cum = 0;
  for (const item of sorted) {
    cum += item.weight;
    if (cum >= totalWeight / 2) return item.value;
  }
  return sorted[sorted.length - 1]?.value || 0;
}

async function getCoordsByRefCat(refCat) {
  const ref14 = String(refCat || '').trim().toUpperCase().slice(0, 14);
  if (ref14.length < 14) return null;
  try {
    const url = `${CATASTRO_BASE}/COVCCoordenadas.svc/json/Consulta_CPMRC?SRS=EPSG:4326&RefCat=${encodeURIComponent(ref14)}`;
    const data = await fetchJson(url);
    const coord = data?.Consulta_CPMRCResult?.coordenadas?.coord?.[0];
    if (coord?.geo) {
      return {
        lat: Number(coord.geo.ycen),
        lng: Number(coord.geo.xcen),
        ldt: coord.ldt || ''
      };
    }
  } catch {
    // Opcional
  }
  return null;
}

async function geocodeAddress(address) {
  const url = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(address)}&countrycodes=es&format=json&addressdetails=1&limit=1`;
  const list = await fetchJson(url);
  if (!Array.isArray(list) || list.length === 0) return null;
  const hit = list[0];
  return {
    lat: Number(hit.lat),
    lng: Number(hit.lon),
    displayName: hit.display_name,
    address: hit.address || {}
  };
}

async function findNearestRefCatByCoords(lat, lng) {
  const url = `${CATASTRO_BASE}/COVCCoordenadas.svc/json/Consulta_RCCOOR_Distancia?SRS=EPSG:4326&CoorX=${lng}&CoorY=${lat}`;
  const data = await fetchJson(url);
  const coordd = data?.Consulta_RCCOOR_DistanciaResult?.coordenadas_distancias?.coordd?.[0];
  const lpcd = coordd?.lpcd;
  if (!Array.isArray(lpcd) || lpcd.length === 0) return null;
  const best = lpcd[0];
  const ref14 = best?.pc ? `${best.pc.pc1 || ''}${best.pc.pc2 || ''}` : null;
  return {
    ref14,
    ldt: best.ldt || '',
    cp: best.dt?.loine?.cp || '',
    cm: best.dt?.loine?.cm || '',
    distanceMeters: Number(best.dis) || 0
  };
}

async function queryCatastroDNPRC(refCat) {
  const clean = String(refCat || '').trim().toUpperCase().replace(/\s+/g, '');
  const url = `${CATASTRO_BASE}/COVCCallejero.svc/json/Consulta_DNPRC?RefCat=${encodeURIComponent(clean)}`;
  const data = await fetchJson(url);
  const res = data?.consulta_dnprcResult;
  if (!res) throw new Error('Respuesta vacía del Catastro.');
  if (res.lerr && res.lerr.length > 0) {
    throw new Error(res.lerr[0].des || 'Referencia catastral no encontrada.');
  }

  if (res.bico?.bi) {
    const bi = res.bico.bi;
    const rc = formatCatastroRC(bi.idbi?.rc) || clean;
    const cp = bi.dt?.loine?.cp || '';
    const cm = bi.dt?.loine?.cm || '';
    const ineCode = cp && cm ? Number(cp) * 1000 + Number(cm) : null;
    const loint = bi.dt?.locs?.lous?.lourb?.loint || null;
    const floorInfo = parseFloorInfo(loint);
    return {
      mode: 'single',
      refCat: rc,
      address: bi.ldt || '',
      province: bi.dt?.np || '',
      municipality: bi.dt?.nm || '',
      ineCode,
      use: bi.debi?.luso || 'Residencial',
      m2: Number(bi.debi?.sfc) || 0,
      yearBuilt: Number(bi.debi?.ant) || null,
      floor: floorInfo.label,
      floorType: floorInfo.type,
      floorNum: floorInfo.num,
      units: []
    };
  }

  const unitsRaw = res.lrcdnp?.rcdnp;
  if (Array.isArray(unitsRaw) && unitsRaw.length > 0) {
    const units = unitsRaw.slice(0, 40).map((u) => {
      const rc20 = formatCatastroRC(u.rc);
      const loint = u.dt?.locs?.lous?.lourb?.loint || null;
      const fi = parseFloorInfo(loint);
      return {
        refCat: rc20,
        label: `${fi.label} (${rc20.slice(-6)})`,
        municipality: u.dt?.nm || '',
        province: u.dt?.np || ''
      };
    });

    const firstDetail = await queryCatastroDNPRC(units[0].refCat);
    return {
      ...firstDetail,
      mode: 'building',
      units
    };
  }

  throw new Error('No se encontraron datos de vivienda para esa referencia catastral.');
}

async function fetchFotocasaComparables(ineCode, operation = 'sale', maxPages = 3) {
  if (!ineCode) return [];
  const txType = operation === 'rent' ? 3 : 1;
  const combinedLocationIds = `724,0,0,0,0,${ineCode},0,0,0`;
  const all = [];

  for (let page = 1; page <= maxPages; page++) {
    try {
      const params = new URLSearchParams({
        combinedLocationIds,
        culture: 'es-ES',
        isMap: 'false',
        isNewConstruction: 'false',
        pageNumber: String(page),
        platformId: '1',
        propertyTypeId: '2',
        sortOrderDesc: 'true',
        sortType: 'scoring',
        transactionTypeId: String(txType)
      });
      const data = await fetchJson(`https://web.gw.fotocasa.es/v2/propertysearch/search?${params.toString()}`);
      const estates = Array.isArray(data.realEstates) ? data.realEstates : [];
      for (const e of estates) {
        const price = Number(e.transactions?.[0]?.value?.[0]);
        const surface = Number(e.features?.find((f) => f.key === 'surface')?.value?.[0]);
        const cLat = Number(e.address?.coordinates?.latitude);
        const cLng = Number(e.address?.coordinates?.longitude);
        if (price > (operation === 'rent' ? 250 : 25000) && surface >= 22 && surface <= 650) {
          all.push({
            id: e.id,
            price,
            surface,
            perM2: price / surface,
            lat: Number.isFinite(cLat) ? cLat : null,
            lng: Number.isFinite(cLng) ? cLng : null,
            neighborhood: e.address?.location?.level8 || e.address?.location?.level7 || e.address?.ubication || '',
            hasElevator: Boolean(e.features?.find((f) => f.key === 'elevator')?.value?.[0]),
            hasParking: Boolean(e.features?.find((f) => f.key === 'parking')?.value?.[0]),
            hasPool: Boolean(e.features?.find((f) => f.key === 'swimmingPool')?.value?.[0]),
            hasTerrace: Boolean(e.features?.find((f) => f.key === 'terrace')?.value?.[0])
          });
        }
      }
      if (estates.length < 25) break;
    } catch {
      break;
    }
  }
  return all;
}

// Modelo AVM (Automated Valuation Model) con:
// - Recolección multi-página de testigos reales (hasta 90 anuncios de Fotocasa)
// - Filtrado de outliers por rango intercuartílico (IQR Tukey 1.5x)
// - Ponderación espacial Haversine (kernel Gaussiano de proximidad real) + similitud de superficie
// - Elasticidad de tamaño + ajustes hedónicos (antigüedad Catastro, planta, estado, extras)
// - Intervalo de confianza y puntuación de fiabilidad (0-100%)
async function runAvmValuation({
  ineCode,
  municipalityName,
  lat,
  lng,
  m2,
  yearBuilt,
  floorType = 'mid',
  floorNum = 1,
  operation = 'sale',
  extras = {}
}) {
  const safeM2 = Math.max(20, Number(m2) || 85);
  const rawComps = await fetchFotocasaComparables(ineCode, operation, 3);

  let basePerM2 = operation === 'rent' ? 12.5 : 2350;
  let stdDevPerM2 = basePerM2 * 0.18;
  let usedCompsCount = 0;
  let nearbyCount1km = 0;
  let avgCompM2 = safeM2;
  let closestComps = [];
  const breakdown = [];

  if (rawComps.length >= 4) {
    // 1. Filtrado estadístico de outliers (IQR sobre €/m²)
    const sortedRates = rawComps.map((c) => c.perM2).sort((a, b) => a - b);
    const q1 = sortedRates[Math.floor(sortedRates.length * 0.25)];
    const q3 = sortedRates[Math.floor(sortedRates.length * 0.75)];
    const iqr = Math.max(q3 - q1, 1);
    const lowFence = q1 - 1.5 * iqr;
    const highFence = q3 + 1.5 * iqr;

    const cleanComps = rawComps.filter((c) => c.perM2 >= lowFence && c.perM2 <= highFence);
    const pool = cleanComps.length >= 3 ? cleanComps : rawComps;
    usedCompsCount = pool.length;

    // 2. Ponderación espacial (Haversine) + similitud de superficie
    const weighted = pool.map((c) => {
      const distKm =
        lat && lng && c.lat && c.lng ? haversineKm(lat, lng, c.lat, c.lng) : 2.5;
      if (distKm <= 1.0) nearbyCount1km += 1;

      // Kernel espacial: máxima influencia < 850m, suelo suave para no quedarse sin masa
      const wDist = 0.08 + 0.92 * Math.exp(-Math.pow(distKm / 0.85, 2));
      // Kernel de similitud de m²
      const sizeDiffRatio = Math.abs(c.surface - safeM2) / Math.max(safeM2, 40);
      const wSize = 0.25 + 0.75 * Math.exp(-Math.pow(sizeDiffRatio / 0.45, 2));

      return {
        ...c,
        distKm: Number(distKm.toFixed(2)),
        weight: wDist * wSize
      };
    });

    const totalW = weighted.reduce((acc, x) => acc + x.weight, 0);
    const wMean = weighted.reduce((acc, x) => acc + x.perM2 * x.weight, 0) / totalW;
    const wMed = weightedMedian(weighted.map((x) => ({ value: x.perM2, weight: x.weight })));
    avgCompM2 = weighted.reduce((acc, x) => acc + x.surface * x.weight, 0) / totalW;

    // Combinación robusta 50% media ponderada + 50% mediana ponderada
    basePerM2 = 0.5 * wMean + 0.5 * wMed;

    // Desviación estándar ponderada para intervalo de confianza
    const wVar = weighted.reduce((acc, x) => acc + x.weight * Math.pow(x.perM2 - basePerM2, 2), 0) / totalW;
    stdDevPerM2 = Math.sqrt(wVar);

    closestComps = weighted
      .sort((a, b) => a.distKm - b.distKm)
      .slice(0, 4)
      .map((c) => ({
        price: c.price,
        surface: c.surface,
        perM2: Math.round(c.perM2),
        distKm: c.distKm,
        neighborhood: c.neighborhood
      }));

    breakdown.push(`Base local (${usedCompsCount} testigos, ${nearbyCount1km} a <1 km): ${Math.round(basePerM2).toLocaleString('es-ES')} €/m²`);
  } else {
    breakdown.push(`Estimación base municipal (sin testigos suficientes): ${Math.round(basePerM2).toLocaleString('es-ES')} €/m²`);
  }

  // 3. Elasticidad de superficie respecto a la media de testigos cercanos
  let mult = 1.0;
  const sizeRatio = safeM2 / Math.max(avgCompM2, 40);
  if (sizeRatio < 0.75) {
    const boost = Math.min(0.08, (0.75 - sizeRatio) * 0.18);
    mult *= 1 + boost;
    breakdown.push(`Efecto vivienda compacta (${safeM2} m²): +${(boost * 100).toFixed(1)}%`);
  } else if (sizeRatio > 1.35) {
    const disc = Math.min(0.1, (sizeRatio - 1.35) * 0.1);
    mult *= 1 - disc;
    breakdown.push(`Economía de escala (${safeM2} m²): -${(disc * 100).toFixed(1)}%`);
  }

  // 4. Ajuste hedónico por antigüedad real del Catastro
  const currentYear = new Date().getFullYear();
  if (yearBuilt && yearBuilt > 1800 && yearBuilt <= currentYear + 2) {
    const age = Math.max(0, currentYear - yearBuilt);
    let ageAdj = 0;
    if (age <= 5) ageAdj = 0.11;
    else if (age <= 15) ageAdj = 0.05;
    else if (age <= 30) ageAdj = 0.0;
    else if (age <= 50) ageAdj = -0.05;
    else ageAdj = -0.085;

    if (ageAdj !== 0) {
      mult *= 1 + ageAdj;
      breakdown.push(`Antigüedad Catastro (${yearBuilt}, ${age} años): ${ageAdj > 0 ? '+' : ''}${(ageAdj * 100).toFixed(1)}%`);
    }
  }

  // 5. Ajuste por planta (Catastro)
  if (floorType === 'penthouse') {
    mult *= 1.11;
    breakdown.push('Altura (Ático): +11%');
  } else if (floorType === 'high') {
    mult *= 1.035;
    breakdown.push(`Altura (Planta ${floorNum}): +3.5%`);
  } else if (floorType === 'ground') {
    mult *= 0.935;
    breakdown.push('Altura (Bajo / Entresuelo): -6.5%');
  } else if (floorType === 'basement') {
    mult *= 0.82;
    breakdown.push('Altura (Sótano): -18%');
  }

  // 6. Ajustes hedónicos por estado y extras (opcionales)
  if (extras.condition === 'renovated') {
    mult *= 1.1;
    breakdown.push('Estado (Reformado): +10%');
  } else if (extras.condition === 'needs_work') {
    mult *= 0.85;
    breakdown.push('Estado (A reformar): -15%');
  }

  if (extras.elevator === true && floorNum >= 2) {
    mult *= 1.04;
    breakdown.push('Ascensor: +4%');
  } else if (extras.elevator === false && floorNum >= 3) {
    mult *= 0.91;
    breakdown.push('Sin ascensor en planta alta: -9%');
  }

  if (extras.terrace) {
    mult *= 1.045;
    breakdown.push('Terraza: +4.5%');
  }
  if (extras.pool) {
    mult *= 1.05;
    breakdown.push('Piscina: +5%');
  }

  const adjustedPerM2 = basePerM2 * mult;
  let rawTotal = adjustedPerM2 * safeM2;

  if (extras.garage) {
    const garageVal = operation === 'rent' ? 85 : 15000;
    rawTotal += garageVal;
    breakdown.push(`Plaza de garaje: +${garageVal.toLocaleString('es-ES')} €`);
  }

  const roundStep = operation === 'rent' ? 25 : 1000;
  const estimatedPrice = Math.max(
    operation === 'rent' ? 400 : 40000,
    Math.round(rawTotal / roundStep) * roundStep
  );

  // Intervalo de confianza (basado en dispersión real de los testigos)
  const cv = Math.min(0.22, Math.max(0.05, stdDevPerM2 / Math.max(basePerM2, 1)));
  const marginPct = Math.min(0.16, Math.max(0.05, cv * 0.75));
  const minPrice = Math.round((estimatedPrice * (1 - marginPct)) / roundStep) * roundStep;
  const maxPrice = Math.round((estimatedPrice * (1 + marginPct)) / roundStep) * roundStep;

  // Índice de fiabilidad (0-98%)
  const sampleScore = Math.min(45, usedCompsCount * 0.9);
  const proximityScore = Math.min(35, nearbyCount1km * 3.5);
  const consistencyScore = Math.max(5, 20 - cv * 80);
  const confidenceScore = usedCompsCount >= 4 ? Math.min(97, Math.round(sampleScore + proximityScore + consistencyScore)) : 35;

  const sourceDetail =
    usedCompsCount >= 4
      ? `AVM con ${usedCompsCount} testigos reales (${nearbyCount1km} a <1 km) en ${municipalityName || 'el municipio'} · Fiabilidad ${confidenceScore}%`
      : `Estimación orientativa municipal (${municipalityName || 'España'})`;

  return {
    estimatedPrice,
    estimatedPerM2: Math.round(estimatedPrice / safeM2),
    minPrice,
    maxPrice,
    confidenceScore,
    usedCompsCount,
    nearbyCount1km,
    closestComps,
    breakdown,
    sourceDetail
  };
}

function buildPnoaOrthoPhotoUrl(lat, lng) {
  const delta = 0.0012;
  const bbox = `${(lng - delta).toFixed(6)},${(lat - delta * 0.72).toFixed(6)},${(lng + delta).toFixed(6)},${(lat + delta * 0.72).toFixed(6)}`;
  return `https://www.ign.es/wms-inspire/pnoa-ma?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetMap&LAYERS=OI.OrthoimageCoverage&STYLES=&SRS=EPSG:4326&BBOX=${bbox}&WIDTH=960&HEIGHT=600&FORMAT=image/jpeg`;
}

function buildCatastroParcelPhotoUrl(lat, lng) {
  const delta = 0.0009;
  const bbox = `${(lng - delta).toFixed(6)},${(lat - delta * 0.72).toFixed(6)},${(lng + delta).toFixed(6)},${(lat + delta * 0.72).toFixed(6)}`;
  return `https://ovc.catastro.meh.es/Cartografia/WMS/ServidorWMS.aspx?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetMap&LAYERS=Catastro&STYLES=&SRS=EPSG:4326&BBOX=${bbox}&WIDTH=960&HEIGHT=600&FORMAT=image/png`;
}

async function lookupAddressOrCatastro({ query, refCat, operation = 'sale', m2Override, extras = {} }) {
  let targetRef = String(refCat || '').trim().toUpperCase().replace(/\s+/g, '');
  let lat = null;
  let lng = null;
  let geocodedAddress = '';

  if (!targetRef && query) {
    const cleanQ = String(query).trim().toUpperCase().replace(/\s+/g, '');
    if (/^[0-9A-Z]{14}([0-9A-Z]{6})?$/.test(cleanQ) && /\d/.test(cleanQ) && /[A-Z]/.test(cleanQ)) {
      targetRef = cleanQ;
    } else {
      const geo = await geocodeAddress(query);
      if (!geo) throw new Error('No se encontró esa dirección en España. Prueba con calle, número y municipio.');
      lat = geo.lat;
      lng = geo.lng;
      geocodedAddress = geo.displayName;
      const nearest = await findNearestRefCatByCoords(lat, lng);
      if (nearest && nearest.ref14) {
        targetRef = nearest.ref14;
      }
    }
  }

  let catastro = null;
  if (targetRef) {
    catastro = await queryCatastroDNPRC(targetRef);
    const coords = await getCoordsByRefCat(catastro.refCat);
    if (coords) {
      lat = coords.lat;
      lng = coords.lng;
    }
  }

  if (!catastro && !lat) {
    throw new Error('Introduce una dirección válida en España o una Referencia Catastral (14 o 20 caracteres).');
  }

  const m2 = Number(m2Override) > 0 ? Number(m2Override) : catastro?.m2 || 90;
  const municipalityName = catastro?.municipality || '';
  const provinceName = catastro?.province || '';
  const address = catastro?.address || geocodedAddress || query;

  const valuation = await runAvmValuation({
    ineCode: catastro?.ineCode,
    municipalityName,
    lat,
    lng,
    m2,
    yearBuilt: catastro?.yearBuilt,
    floorType: catastro?.floorType || 'mid',
    floorNum: catastro?.floorNum || 1,
    operation,
    extras
  });

  const photos = [];
  if (lat && lng) {
    photos.push(buildPnoaOrthoPhotoUrl(lat, lng));
    photos.push(buildCatastroParcelPhotoUrl(lat, lng));
  }

  return {
    refCat: catastro?.refCat || targetRef || '',
    address,
    municipalityName: municipalityName || 'España',
    provinceName: provinceName || '',
    ineCode: catastro?.ineCode || null,
    use: catastro?.use || 'Residencial',
    m2,
    yearBuilt: catastro?.yearBuilt || null,
    floor: catastro?.floor || 'Exterior',
    floorType: catastro?.floorType || 'mid',
    floorNum: catastro?.floorNum || 1,
    lat: lat || 40.4168,
    lng: lng || -3.7038,
    units: catastro?.units || [],
    operation,
    ...valuation,
    photos
  };
}

function buildListingFromCatastro(data, overrides = {}) {
  const op = overrides.operation || data.operation || 'sale';
  const m2 = Math.max(15, Number(overrides.m2) || Number(data.m2) || 90);
  const rooms = overrides.rooms !== undefined && overrides.rooms !== '' ? Number(overrides.rooms) : Math.max(1, Math.min(5, Math.round(m2 / 30)));
  const baths = overrides.baths !== undefined && overrides.baths !== '' ? Number(overrides.baths) : m2 >= 100 ? 2 : 1;
  const manualPrice = Number(overrides.customPrice);
  const hasManualPrice = Number.isFinite(manualPrice) && manualPrice > 0;
  const price = hasManualPrice ? Math.round(manualPrice) : Number(data.estimatedPrice) || 220000;

  const photos = [];
  if (overrides.photoUrl && String(overrides.photoUrl).startsWith('http')) {
    photos.push(String(overrides.photoUrl).trim());
  }
  if (Array.isArray(data.photos)) {
    photos.push(...data.photos);
  }

  const features = [
    data.use ? `Uso: ${data.use}` : null,
    data.yearBuilt ? `Año ${data.yearBuilt}` : null,
    data.refCat ? `RC: ${data.refCat}` : null,
    overrides.extras?.condition === 'renovated' ? 'Reformado' : null,
    overrides.extras?.condition === 'needs_work' ? 'A reformar' : null,
    overrides.extras?.garage ? 'Garaje' : null,
    overrides.extras?.terrace ? 'Terraza' : null,
    overrides.extras?.pool ? 'Piscina' : null,
    overrides.extras?.elevator ? 'Ascensor' : null
  ].filter(Boolean);

  return {
    id: `catastro-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    title: overrides.title?.trim() || `Vivienda en ${data.address || data.municipalityName}`,
    propertyType: 'Catastro / Dirección',
    cityId: '',
    cityName: data.provinceName || data.municipalityName,
    municipalityId: '',
    municipalityName: data.municipalityName || 'España',
    neighborhood: data.municipalityName || '',
    ubication: data.address || data.municipalityName,
    lat: Number(data.lat) || 40.4168,
    lng: Number(data.lng) || -3.7038,
    operation: op,
    price,
    m2,
    rooms,
    baths,
    floor: data.floor || 'Exterior',
    energyCert: '',
    features,
    description: hasManualPrice
      ? `Vivienda real añadida por dirección/Catastro (${data.address}). Precio real introducido en secreto por el anfitrión.`
      : `Tasación AVM (${data.sourceDetail}). Rango estimado: ${Number(data.minPrice || price).toLocaleString('es-ES')} € - ${Number(data.maxPrice || price).toLocaleString('es-ES')} €.`,
    photos,
    source: 'catastro',
    sourceLabel: hasManualPrice ? 'Dirección / Catastro (precio secreto)' : `Tasación AVM · Fiabilidad ${data.confidenceScore || 80}%`,
    url: data.refCat
      ? `https://www1.sedecatastro.gob.es/CYCBienInmueble/OVCConCiud.aspx?RefC=${encodeURIComponent(data.refCat)}`
      : null
  };
}

module.exports = {
  lookupAddressOrCatastro,
  buildListingFromCatastro
};
