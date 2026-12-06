const { generateRoundDeck } = require('./catalog');
const { loadCustomListings, fetchFromOfficialIdealistaApi, hasOfficialApiKeys } = require('./idealistaService');
const { fetchLiveFotocasaListings } = require('./fotocasaService');
const { findLocation } = require('./spainLocations');

const MAX_PLAYERS = 6;
const PLAYER_COLORS = ['#B62682', '#1D4ED8', '#0F766E', '#C2410C', '#6D28D9', '#B45309'];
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
        timerSeconds: initialSettings.timerSeconds !== undefined ? Number(initialSettings.timerSeconds) : 60
      },
      players: [], // { id, socketId, name, color, score, connected, isController, stats: { totalErrorPct, guessesCount, bestErrorPct, bestRoundTitle } }
      deck: [],
      currentRoundIndex: -1,
      guesses: new Map(), // playerId -> { amount, submittedAt }
      roundEndsAt: null,
      timerHandle: null,
      lastRoundResults: null,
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

    this.broadcastRoom(room);
    return room;
  }

  joinPlayer(code, { socketId, name, playerId }) {
    const room = this.getRoom(code);
    if (!room) return { error: 'Sala no encontrada. Comprueba el código de 4 letras.' };

    const cleanName = String(name || '').trim().slice(0, 18);
    if (!cleanName) return { error: 'Escribe tu nombre para unirte.' };

    // Intentar reconexión por playerId
    if (playerId) {
      const existing = room.players.find((p) => p.id === playerId);
      if (existing) {
        existing.socketId = socketId;
        existing.connected = true;
        if (cleanName) existing.name = cleanName;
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
      color: PLAYER_COLORS[room.players.length % PLAYER_COLORS.length],
      score: 0,
      connected: true,
      isController: room.players.length === 0, // El primer móvil tiene control remoto de la sala
      stats: {
        totalErrorPct: 0,
        guessesCount: 0,
        bestErrorPct: Infinity,
        bestRoundTitle: ''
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
        guessesCount: 0,
        bestErrorPct: Infinity,
        bestRoundTitle: ''
      };
    }

    let customListings = loadCustomListings();

    // 1. Fuente principal en vivo sin API key: anuncios reales con fotos de Fotocasa
    try {
      const liveFotocasa = await fetchLiveFotocasaListings({
        cityId: room.settings.cityId,
        municipalityId: room.settings.municipalityId,
        neighborhood: room.settings.neighborhood || 'all',
        operation: room.settings.operation,
        count: room.settings.roundsCount + 4
      });
      if (liveFotocasa.length > 0) {
        // Priorizar anuncios importados manualmente de Idealista y rellenar con Fotocasa real en vivo
        customListings = [...customListings, ...liveFotocasa];
      }
    } catch (err) {
      console.warn('[Fotocasa Live] Fallback a otras fuentes:', err.message);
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
      this.broadcastRoom(room);
      return;
    }

    room.phase = 'guessing';
    room.guesses = new Map();
    room.lastRoundResults = null;
    room.activePhotoIndex = 0;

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

    room.guesses.set(player.id, {
      amount,
      submittedAt: Date.now()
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
          basePoints: 0,
          bonusPoints: 0,
          roundPoints: 0,
          badge: 'Sin apuesta'
        };
      }

      const diff = g.amount - realPrice;
      const absDiff = Math.abs(diff);
      const errorPct = (absDiff / realPrice) * 100;

      let basePoints = 0;
      let badge = '';
      if (errorPct <= 1) {
        basePoints = 1000;
        badge = '¡Clavado!';
      } else {
        basePoints = Math.round(1000 * Math.exp(-3.0 * (absDiff / realPrice)));
        if (errorPct <= 5) badge = 'Casi exacto';
        else if (errorPct <= 12) badge = 'Muy cerca';
        else if (errorPct <= 25) badge = 'Buen ojo';
        else badge = diff > 0 ? 'Te pasaste' : 'Te quedaste corto';
      }

      p.stats.totalErrorPct += errorPct;
      p.stats.guessesCount += 1;
      if (errorPct < p.stats.bestErrorPct) {
        p.stats.bestErrorPct = errorPct;
        p.stats.bestRoundTitle = listing.title;
      }

      return {
        playerId: p.id,
        name: p.name,
        color: p.color,
        guess: g.amount,
        diff,
        errorPct: Number(errorPct.toFixed(1)),
        basePoints,
        bonusPoints: 0,
        roundPoints: basePoints,
        badge
      };
    });

    // Bonus +50 pts al ganador de la ronda cuando hay al menos 2 apuestas
    const validEntries = entries.filter((e) => e.guess !== null).sort((a, b) => a.errorPct - b.errorPct);
    if (validEntries.length >= 2) {
      const winner = validEntries[0];
      winner.bonusPoints = 50;
      winner.roundPoints += 50;
    }

    for (const entry of entries) {
      const p = room.players.find((pl) => pl.id === entry.playerId);
      if (p) p.score += entry.roundPoints;
    }

    entries.sort((a, b) => b.roundPoints - a.roundPoints);

    room.lastRoundResults = {
      realPrice,
      pricePerM2: Math.round(realPrice / Math.max(listing.m2, 1)),
      entries
    };

    this.broadcastRoom(room);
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
          color: p.color,
          score: p.score,
          connected: p.connected,
          isController: p.isController,
          hasGuessed: room.guesses.has(p.id),
          avgErrorPct: p.stats.guessesCount > 0 ? Number((p.stats.totalErrorPct / p.stats.guessesCount).toFixed(1)) : null,
          bestErrorPct: Number.isFinite(p.stats.bestErrorPct) ? Number(p.stats.bestErrorPct.toFixed(1)) : null
        }))
        .sort((a, b) => b.score - a.score),
      roundNumber: room.currentRoundIndex + 1,
      totalRounds: room.deck.length || room.settings.roundsCount,
      roundEndsAt: room.roundEndsAt,
      activePhotoIndex: room.activePhotoIndex,
      currentListing,
      lastRoundResults: room.lastRoundResults,
      serverNow: Date.now()
    };
  }

  broadcastRoom(room) {
    this.io.to(room.code).emit('room:state', this.serializeRoom(room));
  }
}

module.exports = { GameEngine, MAX_PLAYERS };
