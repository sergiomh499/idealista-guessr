require('dotenv').config();
const http = require('http');
const os = require('os');
const path = require('path');
const { execSync } = require('child_process');
const express = require('express');
const { Server } = require('socket.io');
const QRCode = require('qrcode');

const { getCities } = require('./spainLocations');
const {
  loadCustomListings,
  addImportedListings,
  deleteCustomListing,
  getBookmarkletCode,
  hasOfficialApiKeys
} = require('./idealistaService');
const { lookupAddressOrCatastro, buildListingFromCatastro } = require('./catastroService');
const { fetchNeighborhoodsForMunicipality } = require('./fotocasaService');
const { getLeaderboardSummary, resetLeaderboard } = require('./leaderboardService');
const { getDailyChallenge } = require('./dailyChallenge');
const { GameEngine } = require('./gameEngine');

const PORT = Number(process.env.PORT) || 3000;
const app = express();

// Importante para Tailscale Serve / Tailscale Funnel / reverse proxies
app.set('trust proxy', true);
app.use(express.json({ limit: '2mb' }));

// CORS abierto para permitir que el bookmarklet desde idealista.com envíe anuncios a tu servidor local/Tailscale
app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

app.use(express.static(path.join(__dirname, '..', 'public')));

function getNetworkEndpoints(req) {
  const proto = (req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
  const host = (req.headers['x-forwarded-host'] || req.get('host') || `localhost:${PORT}`).split(',')[0].trim();
  const currentUrl = `${proto}://${host}`;

  let lanIp = null;
  let tailscaleIp = null;
  let tailscaleDns = null;

  const ifaces = os.networkInterfaces();
  for (const [name, entries] of Object.entries(ifaces)) {
    for (const entry of entries || []) {
      if (entry.family !== 'IPv4' || entry.internal) continue;
      if (name.startsWith('tailscale') || entry.address.startsWith('100.')) {
        tailscaleIp = tailscaleIp || entry.address;
      } else if (!lanIp && (entry.address.startsWith('192.168.') || entry.address.startsWith('10.') || entry.address.startsWith('172.'))) {
        lanIp = entry.address;
      }
    }
  }

  try {
    if (!tailscaleIp) {
      const tsOut = execSync('tailscale ip -4', { timeout: 1500, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
      if (tsOut) tailscaleIp = tsOut.split('\n')[0].trim();
    }
    const statusJson = execSync('tailscale status --json', { timeout: 1500, stdio: ['ignore', 'pipe', 'ignore'] }).toString();
    const parsed = JSON.parse(statusJson);
    if (parsed.Self && parsed.Self.DNSName) {
      tailscaleDns = parsed.Self.DNSName.replace(/\.$/, '');
    }
  } catch {
    // Tailscale CLI opcional
  }

  return {
    currentUrl,
    lanUrl: lanIp ? `http://${lanIp}:${PORT}` : null,
    tailscaleUrl: tailscaleIp ? `http://${tailscaleIp}:${PORT}` : null,
    tailscaleDnsUrl: tailscaleDns ? `http://${tailscaleDns}:${PORT}` : null,
    tailscaleFunnelUrl: tailscaleDns ? `https://${tailscaleDns}` : null,
    port: PORT
  };
}

// REST API
app.get('/api/locations', (_req, res) => {
  res.json({ cities: getCities() });
});

app.get('/api/neighborhoods', async (req, res) => {
  try {
    const cityId = String(req.query.cityId || 'madrid');
    const municipalityId = String(req.query.municipalityId || 'all');
    const operation = req.query.operation === 'rent' ? 'rent' : 'sale';
    const items = await fetchNeighborhoodsForMunicipality({ cityId, municipalityId, operation });
    res.json({ neighborhoods: items });
  } catch {
    res.json({ neighborhoods: [] });
  }
});

app.get('/api/network-info', (req, res) => {
  const info = getNetworkEndpoints(req);
  res.json({
    ...info,
    hasOfficialIdealistaApi: hasOfficialApiKeys(),
    customListingsCount: loadCustomListings().length,
    bookmarklet: getBookmarkletCode(info.currentUrl)
  });
});

app.get('/api/qr', async (req, res) => {
  try {
    const targetUrl = String(req.query.url || '').trim();
    if (!targetUrl) return res.status(400).json({ error: 'Falta el parámetro url' });
    const dataUrl = await QRCode.toDataURL(targetUrl, {
      width: 320,
      margin: 1,
      color: { dark: '#1F2328', light: '#FFFFFF' }
    });
    res.json({ dataUrl, url: targetUrl });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/custom-listings', (_req, res) => {
  res.json({ items: loadCustomListings() });
});

app.post('/api/import/idealista', (req, res) => {
  const payload = req.body.items || req.body;
  const result = addImportedListings(payload);
  res.json(result);
});

app.delete('/api/custom-listings/:id', (req, res) => {
  const result = deleteCustomListing(req.params.id);
  res.json(result);
});

app.get('/api/leaderboard', (_req, res) => {
  res.json(getLeaderboardSummary());
});

app.delete('/api/leaderboard', (_req, res) => {
  res.json(resetLeaderboard());
});

app.get('/api/app-update', (_req, res) => {
  res.json({ supported: false, updateAvailable: false });
});

app.get('/api/daily-challenge', async (_req, res) => {
  try {
    const data = await getDailyChallenge();
    res.json({ ok: true, ...data });
  } catch (err) {
    res.status(500).json({ error: err.message || 'No se pudo cargar el Reto Diario.' });
  }
});

app.post('/api/catastro/lookup', async (req, res) => {
  try {
    const { query, refCat, operation, m2Override, extras } = req.body || {};
    const result = await lookupAddressOrCatastro({
      query,
      refCat,
      operation: operation === 'rent' ? 'rent' : 'sale',
      m2Override,
      extras: extras || {}
    });
    res.json({ ok: true, data: result });
  } catch (err) {
    res.status(400).json({ error: err.message || 'No se pudo consultar el Catastro.' });
  }
});

app.post('/api/catastro/save', (req, res) => {
  try {
    const { catastroData, overrides } = req.body || {};
    if (!catastroData) return res.status(400).json({ error: 'Faltan datos del inmueble.' });
    const listing = buildListingFromCatastro(catastroData, overrides || {});
    const saved = addImportedListings([listing]);
    res.json({ ok: true, listing, ...saved });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Rutas amigables para móvil y TV
app.get(['/tv', '/play', '/join/:code'], (_req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
});

const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' },
  pingInterval: 15000,
  pingTimeout: 30000
});

const engine = new GameEngine(io);

io.on('connection', (socket) => {
  socket.on('room:create', (settings, ack) => {
    const room = engine.createRoom(socket.id, settings || {});
    socket.join(room.code);
    const state = engine.serializeRoom(room);
    if (typeof ack === 'function') ack({ ok: true, state });
  });

  socket.on('room:watch', ({ code }, ack) => {
    const room = engine.getRoom(code);
    if (!room) {
      if (typeof ack === 'function') ack({ error: 'Sala no encontrada.' });
      return;
    }
    socket.join(room.code);
    const state = engine.serializeRoom(room);
    if (typeof ack === 'function') ack({ ok: true, state });
  });

  socket.on('room:join', ({ code, name, playerId, avatar }, ack) => {
    const res = engine.joinPlayer(code, { socketId: socket.id, name, playerId, avatar });
    if (res.error) {
      if (typeof ack === 'function') ack({ error: res.error });
      return;
    }
    socket.join(res.room.code);
    if (typeof ack === 'function') {
      ack({
        ok: true,
        playerId: res.player.id,
        state: engine.serializeRoom(res.room)
      });
    }
  });

  socket.on('room:settings', ({ code, settings }) => {
    engine.updateSettings(code, settings || {});
  });

  socket.on('room:kick', ({ code, playerId }) => {
    engine.kickPlayer(code, playerId);
  });

  socket.on('game:start', async ({ code }, ack) => {
    const res = await engine.startGame(code);
    if (typeof ack === 'function') ack(res);
  });

  socket.on('game:playCustom', ({ code, catastroData, overrides }, ack) => {
    try {
      const listing = buildListingFromCatastro(catastroData, overrides || {});
      const res = engine.playCustomListing(code, listing);
      if (typeof ack === 'function') ack(res);
    } catch (err) {
      if (typeof ack === 'function') ack({ error: err.message });
    }
  });

  socket.on('game:guess', ({ code, playerId, amount }, ack) => {
    const res = engine.submitGuess(code, playerId, amount);
    if (typeof ack === 'function') ack(res);
  });

  socket.on('game:reveal', ({ code }) => {
    engine.revealRound(code);
  });

  socket.on('game:next', ({ code }) => {
    engine.nextRound(code);
  });

  socket.on('game:lobby', ({ code }) => {
    engine.returnToLobby(code);
  });

  socket.on('game:photo', ({ code, index }) => {
    engine.setPhotoIndex(code, index);
  });

  socket.on('game:react', ({ code, playerId, text }) => {
    const room = engine.getRoom(code);
    if (!room) return;
    const p = room.players.find((pl) => pl.id === playerId);
    const cleanText = String(text || '').trim().slice(0, 32);
    if (!p || !cleanText) return;
    io.to(room.code).emit('room:reaction', {
      id: `${Date.now()}-${Math.random()}`,
      name: p.name,
      color: p.color,
      text: cleanText
    });
  });

  socket.on('disconnect', () => {
    engine.handleDisconnect(socket.id);
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`\n🏠 Tasador escuchando en http://0.0.0.0:${PORT}`);
  const fakeReq = { headers: {}, protocol: 'http', get: () => `localhost:${PORT}` };
  const net = getNetworkEndpoints(fakeReq);
  if (net.lanUrl) console.log(`   Red local Wi-Fi : ${net.lanUrl}`);
  if (net.tailscaleUrl) console.log(`   Tailscale IP    : ${net.tailscaleUrl}`);
  if (net.tailscaleDnsUrl) console.log(`   Tailscale DNS   : ${net.tailscaleDnsUrl}`);
  console.log(`   Para jugar con amigos sin Tailscale en otra casa:`);
  console.log(`   tailscale funnel ${PORT}\n`);
});
