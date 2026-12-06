// Ciudades/provincias y municipios de España con códigos oficiales INE (provincia y municipio)
// para consultar anuncios reales en vivo en Fotocasa, más datos orientativos (€/m²) de respaldo.

const MADRID_MUNICIPALITIES = require('./madridMunicipalities');

const SPAIN_LOCATIONS = [
  {
    id: 'madrid',
    name: 'Madrid',
    provinceIne: 28,
    municipalities: MADRID_MUNICIPALITIES
  },
  {
    id: 'barcelona',
    name: 'Barcelona',
    provinceIne: 8,
    municipalities: [
      { id: 'barcelona-capital', name: 'Barcelona Capital', ineCode: 8019, avgSaleM2: 4700, avgRentM2: 23.0, lat: 41.3874, lng: 2.1686, neighborhoods: ['Eixample', 'Gràcia', 'Sarrià-Sant Gervasi', 'Poblenou', 'Sants', 'Les Corts', 'El Born', 'Barceloneta', 'Horta', 'Sant Andreu'] },
      { id: 'sant-cugat', name: 'Sant Cugat del Vallès', ineCode: 8205, avgSaleM2: 4550, avgRentM2: 17.5, lat: 41.4735, lng: 2.0853, neighborhoods: ['Eixample', 'Volpelleres', 'Mirasol', 'Valldoreix', 'Parc Central'] },
      { id: 'sitges', name: 'Sitges', ineCode: 8270, avgSaleM2: 4850, avgRentM2: 18.8, lat: 41.2372, lng: 1.8059, neighborhoods: ['Vinyet', 'Terramar', 'Centro', 'Aiguadolç', 'La Plana'] },
      { id: 'castelldefels', name: 'Castelldefels', ineCode: 8056, avgSaleM2: 4150, avgRentM2: 18.0, lat: 41.28, lng: 1.9766, neighborhoods: ['La Pineda', 'Baixador', 'Montemar', 'Centro', 'Bellamar'] },
      { id: 'badalona', name: 'Badalona', ineCode: 8015, avgSaleM2: 2600, avgRentM2: 15.2, lat: 41.45, lng: 2.2474, neighborhoods: ['Centre', 'Gorg', 'Progrés', 'Casagemes', 'Bufalà'] },
      { id: 'hospitalet', name: "L'Hospitalet de Llobregat", ineCode: 8101, avgSaleM2: 2700, avgRentM2: 16.5, lat: 41.3597, lng: 2.1003, neighborhoods: ['Santa Eulàlia', 'Centre', 'Collblanc', 'Granvia Sud', 'La Torrassa'] },
      { id: 'sabadell', name: 'Sabadell', ineCode: 8187, avgSaleM2: 2250, avgRentM2: 12.8, lat: 41.5463, lng: 2.1086, neighborhoods: ['Centre', 'Eix Macià', 'Creu Alta', 'Can Gambús', 'Gràcia'] },
      { id: 'terrassa', name: 'Terrassa', ineCode: 8279, avgSaleM2: 2150, avgRentM2: 12.4, lat: 41.5632, lng: 2.0089, neighborhoods: ['Centre', 'Vallparadís', 'Sant Pere', "Ca n'Aurell", 'Can Roca'] }
    ]
  },
  {
    id: 'valencia',
    name: 'Valencia',
    provinceIne: 46,
    municipalities: [
      { id: 'valencia-capital', name: 'Valencia Capital', ineCode: 46250, avgSaleM2: 2850, avgRentM2: 15.0, lat: 39.4699, lng: -0.3763, neighborhoods: ['Ruzafa', 'El Carmen', 'Pla del Remei', 'Benimaclet', 'Camins al Grau', 'Patraix', 'Campanar', 'Malvarrosa', 'Quatre Carreres'] },
      { id: 'paterna', name: 'Paterna', ineCode: 46190, avgSaleM2: 2050, avgRentM2: 11.8, lat: 39.5028, lng: -0.4408, neighborhoods: ['La Cañada', 'Valterna', 'Mas del Rosari', 'Centro', 'Campamento'] },
      { id: 'torrent', name: 'Torrent', ineCode: 46244, avgSaleM2: 1750, avgRentM2: 10.6, lat: 39.4371, lng: -0.4655, neighborhoods: ['El Vedat', 'Parc Central', 'Avenida al Vedat', 'Centro', 'Monte-Sión'] },
      { id: 'sagunto', name: 'Sagunto', ineCode: 46220, avgSaleM2: 1680, avgRentM2: 10.2, lat: 39.6798, lng: -0.2784, neighborhoods: ['Puerto de Sagunto', 'Playa de Almardà', 'Centro Histórico', 'Nuevo Centro'] },
      { id: 'gandia', name: 'Gandía', ineCode: 46131, avgSaleM2: 1620, avgRentM2: 9.8, lat: 38.968, lng: -0.1845, neighborhoods: ['Playa de Gandía', 'Grao', 'Centro', 'Corea', 'República Argentina'] },
      { id: 'betera', name: 'Bétera', ineCode: 46070, avgSaleM2: 2350, avgRentM2: 12.2, lat: 39.5917, lng: -0.4622, neighborhoods: ['Torre en Conill', 'Mas Camarena', 'Centro', 'Montesano'] }
    ]
  },
  {
    id: 'malaga',
    name: 'Málaga',
    provinceIne: 29,
    municipalities: [
      { id: 'malaga-capital', name: 'Málaga Capital', ineCode: 29067, avgSaleM2: 3350, avgRentM2: 15.4, lat: 36.7213, lng: -4.4214, neighborhoods: ['Centro Histórico', 'Soho', 'El Limonar', 'Teatinos', 'Pedregalejo', 'Huelin', 'La Malagueta', 'Carretera de Cádiz'] },
      { id: 'marbella', name: 'Marbella', ineCode: 29069, avgSaleM2: 5150, avgRentM2: 19.5, lat: 36.5101, lng: -4.8824, neighborhoods: ['Nueva Andalucía', 'Puerto Banús', 'Milla de Oro', 'San Pedro de Alcántara', 'Elviria', 'Centro'] },
      { id: 'estepona', name: 'Estepona', ineCode: 29051, avgSaleM2: 3750, avgRentM2: 15.8, lat: 36.4256, lng: -5.151, neighborhoods: ['Cancelada', 'Selwo', 'Puerto Deportivo', 'Casco Antiguo', 'Atalaya'] },
      { id: 'benalmadena', name: 'Benalmádena', ineCode: 29025, avgSaleM2: 3450, avgRentM2: 15.2, lat: 36.5988, lng: -4.5168, neighborhoods: ['Arroyo de la Miel', 'Benalmádena Costa', 'Torrequebrada', 'Benalmádena Pueblo'] },
      { id: 'fuengirola', name: 'Fuengirola', ineCode: 29054, avgSaleM2: 3600, avgRentM2: 15.5, lat: 36.5441, lng: -4.6249, neighborhoods: ['Los Boliches', 'Carvajal', 'Centro', 'Torreblanca', 'Sohail'] },
      { id: 'mijas', name: 'Mijas', ineCode: 29070, avgSaleM2: 3200, avgRentM2: 14.0, lat: 36.5959, lng: -4.6373, neighborhoods: ['La Cala de Mijas', 'Las Lagunas', 'Riviera del Sol', 'Mijas Pueblo', 'Calahonda'] }
    ]
  },
  {
    id: 'sevilla',
    name: 'Sevilla',
    provinceIne: 41,
    municipalities: [
      { id: 'sevilla-capital', name: 'Sevilla Capital', ineCode: 41091, avgSaleM2: 2450, avgRentM2: 12.6, lat: 37.3891, lng: -5.9845, neighborhoods: ['Triana', 'Nervión', 'Los Remedios', 'Santa Cruz', 'Alameda', 'Porvenir', 'Macarena', 'Sevilla Este'] },
      { id: 'dos-hermanas', name: 'Dos Hermanas', ineCode: 41038, avgSaleM2: 1650, avgRentM2: 9.8, lat: 37.2829, lng: -5.9209, neighborhoods: ['Montequinto', 'Entrenúcleos', 'Centro', 'Arco Norte', 'Vistazul'] },
      { id: 'mairena-aljarafe', name: 'Mairena del Aljarafe', ineCode: 41059, avgSaleM2: 2050, avgRentM2: 10.9, lat: 37.3444, lng: -6.0653, neighborhoods: ['Ciudad Expo', 'Simón Verde', 'Cavaleri', 'Los Alcores', 'Nuevo Bulevar'] },
      { id: 'tomares', name: 'Tomares', ineCode: 41093, avgSaleM2: 2150, avgRentM2: 11.2, lat: 37.3728, lng: -6.0458, neighborhoods: ['Santa Eufemia', 'Las Almenas', 'Centro', 'Villares Altos'] }
    ]
  },
  {
    id: 'vizcaya',
    name: 'Bilbao / Vizcaya',
    provinceIne: 48,
    municipalities: [
      { id: 'bilbao', name: 'Bilbao', ineCode: 48020, avgSaleM2: 3550, avgRentM2: 14.8, lat: 43.263, lng: -2.935, neighborhoods: ['Abando', 'Indautxu', 'Casco Viejo', 'Deusto', 'Santutxu', 'Basurto', 'Miribilla'] },
      { id: 'getxo', name: 'Getxo', ineCode: 48044, avgSaleM2: 4250, avgRentM2: 15.6, lat: 43.3569, lng: -3.0115, neighborhoods: ['Las Arenas', 'Neguri', 'Algorta', 'Romo', 'Andra Mari'] },
      { id: 'barakaldo', name: 'Barakaldo', ineCode: 48013, avgSaleM2: 2550, avgRentM2: 12.2, lat: 43.2973, lng: -2.9895, neighborhoods: ['Centro', 'Cruces', 'San Vicente', 'Urban Galindo', 'Lutxana'] },
      { id: 'leioa', name: 'Leioa', ineCode: 48054, avgSaleM2: 3250, avgRentM2: 13.4, lat: 43.3289, lng: -2.9858, neighborhoods: ['Lamiako', 'Artaza', 'Centro', 'Pinueta'] }
    ]
  },
  {
    id: 'alicante',
    name: 'Alicante',
    provinceIne: 3,
    municipalities: [
      { id: 'alicante-capital', name: 'Alicante Capital', ineCode: 3014, avgSaleM2: 2350, avgRentM2: 12.4, lat: 38.3452, lng: -0.481, neighborhoods: ['Playa de San Juan', 'Centro', 'Ensanche-Diputación', 'Cabo de las Huertas', 'Carolinas', 'PAU 5'] },
      { id: 'benidorm', name: 'Benidorm', ineCode: 3031, avgSaleM2: 3100, avgRentM2: 14.6, lat: 38.5411, lng: -0.1225, neighborhoods: ['Playa de Poniente', 'Playa de Levante', 'Rincón de Loix', 'La Cala', 'Centro'] },
      { id: 'elche', name: 'Elche', ineCode: 3065, avgSaleM2: 1520, avgRentM2: 9.2, lat: 38.2699, lng: -0.7126, neighborhoods: ['Altabix', 'Centro', 'Arenales del Sol', 'Sector V', 'Nuevo Altabix'] },
      { id: 'denia', name: 'Dénia', ineCode: 3063, avgSaleM2: 2850, avgRentM2: 12.5, lat: 38.8408, lng: 0.1057, neighborhoods: ['Las Marinas', 'Las Rotas', 'Puerto', 'Centro', 'Montgó'] },
      { id: 'javea', name: 'Jávea / Xàbia', ineCode: 3082, avgSaleM2: 3650, avgRentM2: 14.2, lat: 38.7895, lng: 0.1661, neighborhoods: ['El Arenal', 'Puerto', 'Pueblo', 'Balcón al Mar', 'Montañar'] }
    ]
  },
  {
    id: 'baleares',
    name: 'Palma / Baleares',
    provinceIne: 7,
    municipalities: [
      { id: 'palma', name: 'Palma de Mallorca', ineCode: 7040, avgSaleM2: 4550, avgRentM2: 17.6, lat: 39.5696, lng: 2.6502, neighborhoods: ['Santa Catalina', 'Casco Antiguo', 'Portixol', 'Son Armadams', 'Avenidas', 'El Terreno', 'Foners'] },
      { id: 'calvia', name: 'Calvià', ineCode: 7011, avgSaleM2: 6150, avgRentM2: 21.0, lat: 39.5657, lng: 2.5062, neighborhoods: ['Santa Ponsa', 'Portals Nous', 'Bendinat', 'Palmanova', 'Peguera'] },
      { id: 'ibiza', name: 'Ibiza / Eivissa', ineCode: 7026, avgSaleM2: 6600, avgRentM2: 25.5, lat: 38.9067, lng: 1.4206, neighborhoods: ['Marina Botafoch', 'Dalt Vila', 'Talamanca', 'Figueretas', "Playa d'en Bossa"] },
      { id: 'alcudia', name: 'Alcúdia', ineCode: 7003, avgSaleM2: 4100, avgRentM2: 15.4, lat: 39.8532, lng: 3.1214, neighborhoods: ['Puerto de Alcúdia', 'Alcanada', 'Bonaire', 'Casco Antiguo'] }
    ]
  },
  {
    id: 'zaragoza',
    name: 'Zaragoza',
    provinceIne: 50,
    municipalities: [
      { id: 'zaragoza-capital', name: 'Zaragoza Capital', ineCode: 50297, avgSaleM2: 2050, avgRentM2: 10.8, lat: 41.6488, lng: -0.8891, neighborhoods: ['Centro', 'Universidad', 'Romareda', 'Actur', 'Delicias', 'Valdespartera', 'Parque Venecia'] },
      { id: 'cuarte-huerva', name: 'Cuarte de Huerva', ineCode: 50089, avgSaleM2: 2100, avgRentM2: 10.2, lat: 41.5947, lng: -0.9333, neighborhoods: ['Santa Fe', 'Centro', 'Amelia', 'Bulevar'] },
      { id: 'utebo', name: 'Utebo', ineCode: 50272, avgSaleM2: 1650, avgRentM2: 9.4, lat: 41.7145, lng: -0.9968, neighborhoods: ['Malpica', 'Centro', 'Parque Europa'] }
    ]
  },
  {
    id: 'gipuzkoa',
    name: 'San Sebastián / Gipuzkoa',
    provinceIne: 20,
    municipalities: [
      { id: 'donostia', name: 'Donostia-San Sebastián', ineCode: 20069, avgSaleM2: 5850, avgRentM2: 18.4, lat: 43.3183, lng: -1.9812, neighborhoods: ['Centro', 'Gros', 'Antiguo', 'Amara', 'Parte Vieja', 'Aiete', 'Intxaurrondo'] },
      { id: 'zarautz', name: 'Zarautz', ineCode: 20079, avgSaleM2: 5100, avgRentM2: 16.0, lat: 43.2845, lng: -2.1726, neighborhoods: ['Playa', 'Centro', 'Vista Alegre', 'Mitxelena'] },
      { id: 'irun', name: 'Irún', ineCode: 20045, avgSaleM2: 3150, avgRentM2: 12.5, lat: 43.339, lng: -1.7896, neighborhoods: ['Centro', 'Anaka', 'Dunboa', 'Palmerá Montero'] }
    ]
  },
  {
    id: 'coruna',
    name: 'A Coruña',
    provinceIne: 15,
    municipalities: [
      { id: 'a-coruna', name: 'A Coruña', ineCode: 15030, avgSaleM2: 2650, avgRentM2: 11.4, lat: 43.3623, lng: -8.4115, neighborhoods: ['Ensanche', 'Ciudad Vieja', 'Riazor', 'Monte Alto', 'Cuatro Caminos', 'Matogrande'] },
      { id: 'oleiros', name: 'Oleiros', ineCode: 15058, avgSaleM2: 2550, avgRentM2: 10.8, lat: 43.3333, lng: -8.3167, neighborhoods: ['Santa Cristina', 'Santa Cruz', 'Perillo', 'Bastiagueiro', 'Mera'] },
      { id: 'santiago', name: 'Santiago de Compostela', ineCode: 15078, avgSaleM2: 2250, avgRentM2: 10.2, lat: 42.8782, lng: -8.5448, neighborhoods: ['Ensanche', 'Zona Vieja', 'Fontiñas', 'San Lázaro', 'Conxo'] }
    ]
  },
  {
    id: 'granada',
    name: 'Granada',
    provinceIne: 18,
    municipalities: [
      { id: 'granada-capital', name: 'Granada Capital', ineCode: 18087, avgSaleM2: 2250, avgRentM2: 10.6, lat: 37.1773, lng: -3.5986, neighborhoods: ['Centro', 'Realejo', 'Albaicín', 'Zaidín', 'Ronda', 'Bola de Oro', 'PTS'] },
      { id: 'armilla', name: 'Armilla', ineCode: 18021, avgSaleM2: 1850, avgRentM2: 9.5, lat: 37.1436, lng: -3.6272, neighborhoods: ['Centro', 'Campus de la Salud', 'San Miguel'] },
      { id: 'almunecar', name: 'Almuñécar', ineCode: 18017, avgSaleM2: 2550, avgRentM2: 11.0, lat: 36.7339, lng: -3.6907, neighborhoods: ['La Herradura', 'Playa San Cristóbal', 'Velilla', 'Centro'] }
    ]
  }
];

function getCities() {
  return SPAIN_LOCATIONS.map((c) => ({
    id: c.id,
    name: c.name,
    provinceIne: c.provinceIne,
    municipalities: c.municipalities.map((m) => ({
      id: m.id,
      name: m.name,
      ineCode: m.ineCode,
      avgSaleM2: m.avgSaleM2,
      avgRentM2: m.avgRentM2
    }))
  }));
}

function findLocation(cityId, municipalityId) {
  const city = SPAIN_LOCATIONS.find((c) => c.id === cityId) || SPAIN_LOCATIONS[0];
  if (!municipalityId || municipalityId === 'all') {
    return { city, municipality: null, municipalities: city.municipalities };
  }
  const municipality = city.municipalities.find((m) => m.id === municipalityId) || city.municipalities[0];
  return { city, municipality, municipalities: [municipality] };
}

module.exports = {
  SPAIN_LOCATIONS,
  getCities,
  findLocation
};
