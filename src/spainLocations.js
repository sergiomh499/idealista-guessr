// Todas las 52 provincias y 8.124 municipios oficiales de España con códigos INE
const SPAIN_LOCATIONS = require('./spainAllData.json');

function getCities() {
  return SPAIN_LOCATIONS;
}

function findLocation(cityId, municipalityId) {
  const city = SPAIN_LOCATIONS.find((c) => c.id === cityId) || SPAIN_LOCATIONS[0];
  if (!municipalityId || municipalityId === 'all') {
    return { city, municipality: null, municipalities: city.municipalities };
  }
  const municipality =
    city.municipalities.find((m) => m.id === municipalityId) ||
    city.municipalities.find((m) => m.id.startsWith(`${municipalityId}-`)) ||
    city.municipalities[0];
  return { city, municipality, municipalities: [municipality] };
}

module.exports = {
  SPAIN_LOCATIONS,
  getCities,
  findLocation
};
