const { generateRoundDeck } = require('./catalog');
const { loadCustomListings, fetchFromOfficialIdealistaApi, hasOfficialApiKeys } = require('./idealistaService');
const { fetchLiveFotocasaListings } = require('./fotocasaService');
const { fetchLivePisosListings } = require('./pisosService');
const {
  fetchTecnocasaListings,
  fetchRedpisoListings,
  fetchGlobalizaListings,
  fetchThinkSpainListings
} = require('./extraPortalsService');
const { recordCompletedGame } = require('./leaderboardService');
const { findLocation } = require('./spainLocations');

const MAX_PLAYERS = 20;
const PLAYER_COLORS = [
  '#B62682', '#1D4ED8', '#0F766E', '#C2410C', '#6D28D9',
  '#B45309', '#BE123C', '#0369A1', '#15803D', '#7E22CE',
  '#DC2626', '#0E7490', '#4D7C0F', '#A21CAF', '#EA580C',
  '#2563EB', '#047857', '#9333EA', '#CA8A04', '#E11D48'
];
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

class GameEngine {
  constructor(io) {
    this.io = io;
    this.rooms = new Map();
  }

  generateRoomCode() {
    let code = '';
    do {
      code = Array.from({ length: 4 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');
    } while (this.rooms.has(code));
    return code;
  }

  createRoom(hostSocketId, initialSettings = {}) {
    const code = this.generateRoomCode();
    const room = {
      code,
      hostSocketId,
      createdAt: Date.now(),
      phase: 'lobby', // lobby | guessing | reveal | finished
      settings: {
        cityId: initialSettings.cityId || 'madrid',
        municipalityId: initialSettings.municipalityId || 'madrid-capital-28079',
        neighborhood: initialSettings.neighborhood || 'all',
        operation: initialSettings.operation || 'sale', // sale | rent
        roundsCount: Number(initialSettings.roundsCount) || 5,
        timerSeconds: initialSettings.timerSeconds !== undefined ? Number(initialSettings.timerSeconds) : 60,
        speedBonus: initialSettings.speedBonus !== undefined ? Boolean(initialSettings.speedBonus) : true,
        gameMode: initialSettings.gameMode === 'no_overbid' ? 'no_overbid' : 'classic',
        finalDouble: initialSettings.finalDouble !== undefined ? Boolean(initialSettings.finalDouble) : true,
        excludeSpecialAlerts: Boolean(initialSettings.excludeSpecialAlerts),
        propertyFilter: ['all', 'flats', 'houses'].includes(initialSettings.propertyFilter)
          ? initialSettings.propertyFilter
          : 'all'
      },
      players: [],
      deck: [],
      currentRoundIndex: -1,
      guesses: new Map(), // playerId -> { amount, submittedAt, elapsedMs }
      roundStartedAt: null,
      roundEndsAt: null,
      timerHandle: null,
      lastRoundResults: null,
      finalStats: null,
      activePhotoIndex: 0
    };
    this.rooms.set(code, room);
    return room;
  }

  getRoom(code) {
    if (!code) return null;
    return this.rooms.get(String(code).trim().toUpperCase()) || null;
  }

  updateSettings(code, partial) {
    const room = this.getRoom(code);
    if (!room) return null;

    if (partial.cityId) {
      room.settings.cityId = partial.cityId;
      // Si cambia la ciudad y no se especifica un municipio válido de esa ciudad, usar el primero
      const { city } = findLocation(partial.cityId, partial.municipalityId);
      const validMuni =
        partial.municipalityId === 'all' ||
        city.municipalities.some((m) => m.id === partial.municipalityId);
      room.settings.municipalityId = validMuni ? partial.municipalityId : city.municipalities[0].id;
      room.settings.neighborhood = 'all';
    } else if (partial.municipalityId) {
      room.settings.municipalityId = partial.municipalityId;
      room.settings.neighborhood = 'all';
    }

    if (partial.neighborhood !== undefined) {
      room.settings.neighborhood = String(partial.neighborhood || 'all').trim() || 'all';
    }

    if (partial.operation === 'sale' || partial.operation === 'rent') {
      room.settings.operation = partial.operation;
    }
    if (partial.roundsCount !== undefined) {
      const n = Number(partial.roundsCount);
      if (n >= 1 && n <= 15) room.settings.roundsCount = n;
    }
    if (partial.timerSeconds !== undefined) {
      const t = Number(partial.timerSeconds);
      if ([0, 20, 30, 45, 60].includes(t)) room.settings.timerSeconds = t;
    }
    if (partial.speedBonus !== undefined) {
      room.settings.speedBonus = Boolean(partial.speedBonus);
    }
    if (partial.gameMode === 'classic' || partial.gameMode === 'no_overbid') {
      room.settings.gameMode = partial.gameMode;
    }
    if (partial.finalDouble !== undefined) {
      room.settings.finalDouble = Boolean(partial.finalDouble);
    }
    if (partial.excludeSpecialAlerts !== undefined) {
      room.settings.excludeSpecialAlerts = Boolean(partial.excludeSpecialAlerts);
    }
    if (['all', 'flats', 'houses'].includes(partial.propertyFilter)) {
      room.settings.propertyFilter = partial.propertyFilter;
    }

    this.broadcastRoom(room);
    return room;
  }

  joinPlayer(code, { socketId, name, playerId, avatar }) {
    const room = this.getRoom(code);
    if (!room) return { error: 'Sala no encontrada. Comprueba el código de 4 letras.' };

    const cleanName = String(name || '').trim().slice(0, 18);
    if (!cleanName) return { error: 'Escribe tu nombre para unirte.' };
    const cleanAvatar = ['none', 'casco', 'gafas', 'chistera', 'boina', 'gorra'].includes(avatar) ? avatar : 'none';

    // Intentar reconexión por playerId
    if (playerId) {
      const existing = room.players.find((p) => p.id === playerId);
      if (existing) {
        existing.socketId = socketId;
        existing.connected = true;
        if (cleanName) existing.name = cleanName;
        if (avatar) existing.avatar = cleanAvatar;
        this.broadcastRoom(room);
        return { room, player: existing };
      }
    }

    if (room.players.length >= MAX_PLAYERS) {
      return { error: `La sala está llena (máximo ${MAX_PLAYERS} jugadores).` };
    }

    // Evitar nombres duplicados exactos
    const nameTaken = room.players.some((p) => p.name.toLowerCase() === cleanName.toLowerCase());
    const finalName = nameTaken ? `${cleanName} ${room.players.length + 1}` : cleanName;

    const newPlayer = {
      id: `p-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
      socketId,
      name: finalName,
      avatar: cleanAvatar,
      color: PLAYER_COLORS[room.players.length % PLAYER_COLORS.length],
      score: 0,
      connected: true,
      isController: room.players.length === 0, // El primer móvil tiene control remoto de la sala
      stats: {
        totalErrorPct: 0,
        totalSignedPct: 0,
        totalResponseMs: 0,
        guessesCount: 0,
        bestErrorPct: Infinity,
        bestRoundTitle: '',
        worstErrorPct: -1,
        worstRoundTitle: '',
        speedBonusTotal: 0,
        roundsWon: 0
      }
    };

    room.players.push(newPlayer);
    this.broadcastRoom(room);
    return { room, player: newPlayer };
  }

  kickPlayer(code, playerId) {
    const room = this.getRoom(code);
    if (!room) return;
    room.players = room.players.filter((p) => p.id !== playerId);
    room.guesses.delete(playerId);
    if (room.players.length > 0 && !room.players.some((p) => p.isController)) {
      room.players[0].isController = true;
    }
    this.broadcastRoom(room);
  }

  handleDisconnect(socketId) {
    for (const room of this.rooms.values()) {
      const player = room.players.find((p) => p.socketId === socketId);
      if (player) {
        player.connected = false;
        this.broadcastRoom(room);
      }
    }
  }

  async startGame(code) {
    const room = this.getRoom(code);
    if (!room) return { error: 'Sala no encontrada.' };
    if (room.players.length === 0) {
      return { error: 'Espera a que se una al menos 1 jugador desde su móvil.' };
    }

    this.clearTimer(room);

    // Reiniciar puntuaciones
    for (const p of room.players) {
      p.score = 0;
      p.stats = {
        totalErrorPct: 0,
        totalSignedPct: 0,
        totalResponseMs: 0,
        guessesCount: 0,
        bestErrorPct: Infinity,
        bestRoundTitle: '',
        worstErrorPct: -1,
        worstRoundTitle: '',
        speedBonusTotal: 0,
        roundsWon: 0
      };
    }

    let customListings = loadCustomListings();

    // 1. 6 fuentes reales en vivo sin API key (en paralelo):
    // Fotocasa + Pisos.com + Tecnocasa + Redpiso + Globaliza + ThinkSpain
    const queryOpts = {
      cityId: room.settings.cityId,
      municipalityId: room.settings.municipalityId,
      neighborhood: room.settings.neighborhood || 'all',
      operation: room.settings.operation
    };
    const perPortal = Math.max(3, Math.ceil((room.settings.roundsCount + 4) / 3));

    const results = await Promise.allSettled([
      fetchLiveFotocasaListings({ ...queryOpts, count: room.settings.roundsCount + 2 }),
      fetchLivePisosListings({ ...queryOpts, count: perPortal + 2 }),
      fetchTecnocasaListings({ ...queryOpts, count: perPortal }),
      fetchRedpisoListings({ ...queryOpts, count: perPortal }),
      fetchGlobalizaListings({ ...queryOpts, count: perPortal }),
      // ThinkSpain es provincial: lo incluimos cuando se juega en toda la provincia o en capital
      room.settings.municipalityId === 'all' || String(room.settings.municipalityId).includes('capital')
        ? fetchThinkSpainListings({ ...queryOpts, count: perPortal })
        : Promise.resolve([])
    ]);

    const pools = results
      .map((r) => (r.status === 'fulfilled' && Array.isArray(r.value) ? r.value : []))
      .filter((arr) => arr.length > 0);

    // Intercalar round-robin para que cada partida mezcle anuncios reales de todos los portales activos
    const interleaved = [];
    const maxLen = pools.reduce((m, arr) => Math.max(m, arr.length), 0);
    for (let i = 0; i < maxLen; i++) {
      for (const pool of pools) {
        if (i < pool.length) interleaved.push(pool[i]);
      }
    }

    if (interleaved.length > 0) {
      customListings = [...customListings, ...interleaved];
    }

    // Aplicar filtros de partida (excluir okupados/nuda propiedad y tipo de vivienda)
    if (room.settings.excludeSpecialAlerts) {
      const clean = customListings.filter((it) => !Array.isArray(it.alerts) || it.alerts.length === 0);
      if (clean.length > 0) customListings = clean;
    }
    if (room.settings.propertyFilter === 'flats') {
      const flats = customListings.filter((it) => !/casa|chalet|adosad|paread|finca|villa/i.test(`${it.propertyType} ${it.title}`));
      if (flats.length > 0) customListings = flats;
    } else if (room.settings.propertyFilter === 'houses') {
      const houses = customListings.filter((it) => /casa|chalet|adosad|paread|finca|villa/i.test(`${it.propertyType} ${it.title}`));
      if (houses.length > 0) customListings = houses;
    }

    // 2. Si además hay credenciales de la API oficial de Idealista, añadirlos también
    if (hasOfficialApiKeys()) {
      try {
        const apiListings = await fetchFromOfficialIdealistaApi({
          cityId: room.settings.cityId,
          municipalityId: room.settings.municipalityId,
          operation: room.settings.operation,
          maxItems: room.settings.roundsCount
        });
        if (apiListings.length > 0) {
          customListings = [...apiListings, ...customListings];
        }
      } catch (err) {
        console.warn('[Idealista API] Fallback a otras fuentes:', err.message);
      }
    }

    room.deck = generateRoundDeck({
      cityId: room.settings.cityId,
      municipalityId: room.settings.municipalityId,
      operation: room.settings.operation,
      count: room.settings.roundsCount,
      customListings
    });

    room.currentRoundIndex = -1;
    room.lastRoundResults = null;
    this.nextRound(code);
    return { ok: true };
  }

  playCustomListing(code, listing) {
    const room = this.getRoom(code);
    if (!room) return { error: 'Sala no encontrada.' };
    if (room.players.length === 0) {
      return { error: 'Espera a que se una al menos 1 jugador desde su móvil.' };
    }
    this.clearTimer(room);

    // Si estamos en lobby o finished, preparamos mazo de 1 ronda (o añadimos a la partida en curso)
    if (room.phase === 'lobby' || room.phase === 'finished') {
      room.deck = [listing];
      room.currentRoundIndex = -1;
    } else {
      room.deck.splice(room.currentRoundIndex + 1, 0, listing);
    }

    room.settings.operation = listing.operation === 'rent' ? 'rent' : 'sale';
    this.nextRound(code);
    return { ok: true };
  }

  nextRound(code) {
    const room = this.getRoom(code);
    if (!room) return;

    this.clearTimer(room);
    room.currentRoundIndex += 1;

    if (room.currentRoundIndex >= room.deck.length) {
      room.phase = 'finished';
      room.roundEndsAt = null;
      room.finalStats = this.computeFinalStats(room);
      recordCompletedGame(room.players);
      this.broadcastRoom(room);
      return;
    }

    room.phase = 'guessing';
    room.guesses = new Map();
    room.lastRoundResults = null;
    room.finalStats = null;
    room.activePhotoIndex = 0;
    room.roundStartedAt = Date.now();

    if (room.settings.timerSeconds > 0) {
      room.roundEndsAt = Date.now() + room.settings.timerSeconds * 1000;
      room.timerHandle = setTimeout(() => {
        this.revealRound(room.code);
      }, room.settings.timerSeconds * 1000);
    } else {
      room.roundEndsAt = null;
    }

    this.broadcastRoom(room);
  }

  setPhotoIndex(code, index) {
    const room = this.getRoom(code);
    if (!room) return;
    const current = room.deck[room.currentRoundIndex];
    if (!current || !current.photos.length) return;
    room.activePhotoIndex = ((Number(index) % current.photos.length) + current.photos.length) % current.photos.length;
    this.broadcastRoom(room);
  }

  submitGuess(code, playerId, rawAmount) {
    const room = this.getRoom(code);
    if (!room || room.phase !== 'guessing') return { error: 'No se aceptan apuestas en este momento.' };

    const player = room.players.find((p) => p.id === playerId);
    if (!player) return { error: 'Jugador no encontrado en la sala.' };

    const amount = Math.round(Number(rawAmount));
    if (!Number.isFinite(amount) || amount <= 0) {
      return { error: 'Introduce un precio válido mayor que 0 €.' };
    }

    const now = Date.now();
    room.guesses.set(player.id, {
      amount,
      submittedAt: now,
      elapsedMs: room.roundStartedAt ? Math.max(200, now - room.roundStartedAt) : 5000
    });

    const connectedPlayers = room.players.filter((p) => p.connected);
    const activeSet = connectedPlayers.length > 0 ? connectedPlayers : room.players;
    const allSubmitted = activeSet.every((p) => room.guesses.has(p.id));

    if (allSubmitted) {
      this.revealRound(room.code);
    } else {
      this.broadcastRoom(room);
    }

    return { ok: true };
  }

  revealRound(code) {
    const room = this.getRoom(code);
    if (!room || room.phase !== 'guessing') return;

    this.clearTimer(room);
    room.phase = 'reveal';
    room.roundEndsAt = null;

    const listing = room.deck[room.currentRoundIndex];
    const realPrice = listing.price;

    const entries = room.players.map((p) => {
      const g = room.guesses.get(p.id);
      if (!g) {
        return {
          playerId: p.id,
          name: p.name,
          color: p.color,
          guess: null,
          diff: null,
          errorPct: null,
          responseSec: null,
          basePoints: 0,
          bonusPoints: 0,
          speedPoints: 0,
          roundPoints: 0,
          badge: 'Sin apuesta'
        };
      }

      const diff = g.amount - realPrice;
      const absDiff = Math.abs(diff);
      const errorPct = (absDiff / realPrice) * 100;
      const signedPct = (diff / realPrice) * 100;
      const responseSec = Number((g.elapsedMs / 1000).toFixed(1));

      const isFinalDouble =
        room.settings.finalDouble &&
        room.deck.length >= 2 &&
        room.currentRoundIndex === room.deck.length - 1;
      const roundMultiplier = isFinalDouble ? 2 : 1;

      const overbidZero = room.settings.gameMode === 'no_overbid' && diff > 0;

      let basePoints = 0;
      let badge = '';
      if (overbidZero) {
        basePoints = 0;
        badge = '¡Te pasaste! (Sin pasarse = 0)';
      } else if (errorPct <= 1) {
        basePoints = 1000;
        badge = '¡CLAVADO! ¿Eres el dueño?';
      } else {
        basePoints = Math.round(1000 * Math.exp(-3.0 * (absDiff / realPrice)));
        if (errorPct <= 5) badge = 'Ojo de tasador';
        else if (errorPct <= 12) badge = 'Casi firmas las arras';
        else if (errorPct <= 25) badge = 'Ni tan mal';
        else if (diff > 0 && errorPct > 60) badge = '¡Te flipaste, fondo buitre!';
        else if (diff > 0) badge = 'Precio de inmobiliaria cara';
        else if (errorPct > 45) badge = 'Eso era en 2012, amigo';
        else badge = 'Regateo agresivo';
      }

      // Bonus de velocidad (solo si está activado, no se pasó en modo sin pasarse y <= 30% error)
      let speedPoints = 0;
      if (!overbidZero && room.settings.speedBonus && errorPct <= 30) {
        if (room.settings.timerSeconds > 0) {
          const remainingRatio = Math.max(0, 1 - g.elapsedMs / (room.settings.timerSeconds * 1000));
          speedPoints = Math.round(100 * Math.pow(remainingRatio, 1.2));
        } else {
          if (responseSec <= 10) speedPoints = 80;
          else if (responseSec <= 20) speedPoints = 50;
          else if (responseSec <= 35) speedPoints = 25;
        }
      }

      basePoints *= roundMultiplier;
      speedPoints *= roundMultiplier;

      p.stats.totalErrorPct += errorPct;
      p.stats.totalSignedPct += signedPct;
      p.stats.totalResponseMs += g.elapsedMs;
      p.stats.guessesCount += 1;
      p.stats.speedBonusTotal += speedPoints;
      if (errorPct < p.stats.bestErrorPct) {
        p.stats.bestErrorPct = errorPct;
        p.stats.bestRoundTitle = listing.title;
      }
      if (errorPct > p.stats.worstErrorPct) {
        p.stats.worstErrorPct = errorPct;
        p.stats.worstRoundTitle = listing.title;
      }

      return {
        playerId: p.id,
        name: p.name,
        color: p.color,
        guess: g.amount,
        diff,
        errorPct: Number(errorPct.toFixed(1)),
        responseSec,
        basePoints,
        bonusPoints: 0,
        speedPoints,
        roundPoints: basePoints + speedPoints,
        badge
      };
    });

    // Bonus +50 pts al ganador de la ronda cuando hay al menos 2 apuestas válidas
    const validEntries = entries
      .filter((e) => e.guess !== null && !(room.settings.gameMode === 'no_overbid' && e.diff > 0))
      .sort((a, b) => a.errorPct - b.errorPct);
    const isFinalDouble =
      room.settings.finalDouble &&
      room.deck.length >= 2 &&
      room.currentRoundIndex === room.deck.length - 1;
    if (validEntries.length >= 2) {
      const winner = validEntries[0];
      winner.bonusPoints = isFinalDouble ? 100 : 50;
      winner.roundPoints += winner.bonusPoints;
      const wp = room.players.find((pl) => pl.id === winner.playerId);
      if (wp) wp.stats.roundsWon += 1;
    } else if (validEntries.length === 1) {
      const wp = room.players.find((pl) => pl.id === validEntries[0].playerId);
      if (wp) wp.stats.roundsWon += 1;
    }

    for (const entry of entries) {
      const p = room.players.find((pl) => pl.id === entry.playerId);
      if (p) p.score += entry.roundPoints;
    }

    entries.sort((a, b) => b.roundPoints - a.roundPoints);

    room.lastRoundResults = {
      realPrice,
      pricePerM2: Math.round(realPrice / Math.max(listing.m2, 1)),
      isFinalDouble,
      entries
    };

    this.broadcastRoom(room);
  }

  computeFinalStats(room) {
    const active = room.players.filter((p) => p.stats.guessesCount > 0);
    const ranked = [...room.players].sort((a, b) => b.score - a.score);
    const awards = [];

    if (active.length > 0) {
      // 1. Mejor acierto individual
      const sniper = [...active].sort((a, b) => a.stats.bestErrorPct - b.stats.bestErrorPct)[0];
      awards.push({
        id: 'sniper',
        title: 'Tasador del Banco de España',
        player: sniper.name,
        color: sniper.color,
        detail: `${sniper.stats.bestErrorPct.toFixed(1)}% de error en "${sniper.stats.bestRoundTitle}"`
      });

      // 2. El más rápido
      const fastest = [...active].sort(
        (a, b) => a.stats.totalResponseMs / a.stats.guessesCount - b.stats.totalResponseMs / b.stats.guessesCount
      )[0];
      const avgSec = (fastest.stats.totalResponseMs / fastest.stats.guessesCount / 1000).toFixed(1);
      awards.push({
        id: 'fastest',
        title: 'Dedo de Arras',
        player: fastest.name,
        color: fastest.color,
        detail: `Señaliza en ${avgSec}s sin mirar humedades${fastest.stats.speedBonusTotal > 0 ? ` (+${fastest.stats.speedBonusTotal} pts)` : ''}`
      });

      // 3. El que más infla precios
      const highBias = [...active].sort(
        (a, b) => b.stats.totalSignedPct / b.stats.guessesCount - a.stats.totalSignedPct / a.stats.guessesCount
      )[0];
      const highAvg = highBias.stats.totalSignedPct / highBias.stats.guessesCount;
      if (highAvg > 2) {
        awards.push({
          id: 'optimist',
          title: 'Inflador de Burbujas',
          player: highBias.name,
          color: highBias.color,
          detail: `+${highAvg.toFixed(1)}% de media: le pondría "con encanto" a un zulo`
        });
      }

      // 4. El regateador
      const lowBias = [...active].sort(
        (a, b) => a.stats.totalSignedPct / a.stats.guessesCount - b.stats.totalSignedPct / b.stats.guessesCount
      )[0];
      const lowAvg = lowBias.stats.totalSignedPct / lowBias.stats.guessesCount;
      if (lowAvg < -2) {
        awards.push({
          id: 'bargain',
          title: 'El de "te doy 50k en mano"',
          player: lowBias.name,
          color: lowBias.color,
          detail: `${lowAvg.toFixed(1)}% por debajo: sigue creyendo que es 2013`
        });
      }

      // 5. Mayor patinazo de la noche
      const worst = [...active].sort((a, b) => b.stats.worstErrorPct - a.stats.worstErrorPct)[0];
      if (worst && worst.stats.worstErrorPct >= 25) {
        awards.push({
          id: 'miss',
          title: 'Ciego de Ladrillo',
          player: worst.name,
          color: worst.color,
          detail: `${worst.stats.worstErrorPct.toFixed(1)}% de desvío en "${worst.stats.worstRoundTitle}"`
        });
      }

      // 6. Farolillo rojo (si hay al menos 3 jugadores)
      if (ranked.length >= 3) {
        const last = ranked[ranked.length - 1];
        awards.push({
          id: 'last',
          title: 'Hipoteca a 99 años',
          player: last.name,
          color: last.color,
          detail: 'Al menos no tendrá que pagar plusvalía hoy'
        });
      }
    }

    const prices = room.deck.map((d) => d.price).filter((p) => Number.isFinite(p) && p > 0);
    const avgPrice = prices.length ? Math.round(prices.reduce((a, b) => a + b, 0) / prices.length) : 0;
    const sortedDeck = [...room.deck].filter((d) => d.price > 0).sort((a, b) => a.price - b.price);
    const cheapest = sortedDeck[0] ? { title: sortedDeck[0].title, price: sortedDeck[0].price } : null;
    const mostExpensive = sortedDeck.length
      ? { title: sortedDeck[sortedDeck.length - 1].title, price: sortedDeck[sortedDeck.length - 1].price }
      : null;

    return {
      awards,
      avgPrice,
      cheapest,
      mostExpensive,
      roundsPlayed: room.deck.length
    };
  }

  returnToLobby(code) {
    const room = this.getRoom(code);
    if (!room) return;
    this.clearTimer(room);
    room.phase = 'lobby';
    room.currentRoundIndex = -1;
    room.guesses = new Map();
    room.lastRoundResults = null;
    room.roundEndsAt = null;
    this.broadcastRoom(room);
  }

  clearTimer(room) {
    if (room.timerHandle) {
      clearTimeout(room.timerHandle);
      room.timerHandle = null;
    }
  }

  serializeRoom(room) {
    const currentListingRaw = room.deck[room.currentRoundIndex] || null;
    // Ocultar el precio real durante la fase de guessing
    const currentListing = currentListingRaw
      ? {
          ...currentListingRaw,
          price: room.phase === 'guessing' ? null : currentListingRaw.price
        }
      : null;

    const { city, municipality } = findLocation(room.settings.cityId, room.settings.municipalityId);

    return {
      code: room.code,
      phase: room.phase,
      maxPlayers: MAX_PLAYERS,
      settings: {
        ...room.settings,
        cityName: city.name,
        municipalityName: municipality ? municipality.name : 'Todos los municipios',
        neighborhoodLabel: room.settings.neighborhood && room.settings.neighborhood !== 'all' ? room.settings.neighborhood : 'Todos los barrios'
      },
      players: room.players
        .map((p) => ({
          id: p.id,
          name: p.name,
          avatar: p.avatar || 'none',
          color: p.color,
          score: p.score,
          connected: p.connected,
          isController: p.isController,
          hasGuessed: room.guesses.has(p.id),
          avgErrorPct: p.stats.guessesCount > 0 ? Number((p.stats.totalErrorPct / p.stats.guessesCount).toFixed(1)) : null,
          avgResponseSec: p.stats.guessesCount > 0 ? Number((p.stats.totalResponseMs / p.stats.guessesCount / 1000).toFixed(1)) : null,
          bestErrorPct: Number.isFinite(p.stats.bestErrorPct) ? Number(p.stats.bestErrorPct.toFixed(1)) : null,
          speedBonusTotal: p.stats.speedBonusTotal || 0
        }))
        .sort((a, b) => b.score - a.score),
      roundNumber: room.currentRoundIndex + 1,
      totalRounds: room.deck.length || room.settings.roundsCount,
      roundEndsAt: room.roundEndsAt,
      activePhotoIndex: room.activePhotoIndex,
      currentListing,
      lastRoundResults: room.lastRoundResults,
      finalStats: room.finalStats,
      serverNow: Date.now()
    };
  }

  broadcastRoom(room) {
    this.io.to(room.code).emit('room:state', this.serializeRoom(room));
  }
}

module.exports = { GameEngine, MAX_PLAYERS };
