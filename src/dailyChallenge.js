const { SPAIN_LOCATIONS } = require('./spainLocations');
const { fetchLiveFotocasaListings } = require('./fotocasaService');
const { generateRoundDeck } = require('./catalog');

let dailyCache = { dateKey: null, listings: [] };

function getTodayKey() {
  return new Date().toISOString().slice(0, 10); // YYYY-MM-DD
}

function seededIndex(seedStr, mod) {
  let h = 2166136261;
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h) % mod;
}

async function getDailyChallenge() {
  const dateKey = getTodayKey();
  if (dailyCache.dateKey === dateKey && dailyCache.listings.length >= 5) {
    return { dateKey, listings: dailyCache.listings };
  }

  // Elegir 5 provincias distintas deterministas para hoy
  const topCities = SPAIN_LOCATIONS.slice(0, 20);
  const chosen = [];
  let salt = 0;
  while (chosen.length < 5 && salt < 40) {
    const idx = seededIndex(`${dateKey}-${salt++}`, topCities.length);
    const city = topCities[idx];
    if (!chosen.some((c) => c.id === city.id)) chosen.push(city);
  }

  const results = await Promise.allSettled(
    chosen.map((city) =>
      fetchLiveFotocasaListings({
        cityId: city.id,
        municipalityId: city.municipalities[0]?.id || 'all',
        operation: 'sale',
        count: 6
      })
    )
  );

  const listings = [];
  for (let i = 0; i < chosen.length; i++) {
    const r = results[i];
    const pool = r.status === 'fulfilled' && Array.isArray(r.value) ? r.value : [];
    if (pool.length > 0) {
      const pickIdx = seededIndex(`${dateKey}-pick-${i}`, pool.length);
      listings.push(pool[pickIdx]);
    } else {
      const fallback = generateRoundDeck({
        cityId: chosen[i].id,
        municipalityId: chosen[i].municipalities[0]?.id || 'all',
        operation: 'sale',
        count: 1
      });
      if (fallback[0]) listings.push(fallback[0]);
    }
  }

  dailyCache = { dateKey, listings };
  return { dateKey, listings };
}

module.exports = { getDailyChallenge, getTodayKey };
