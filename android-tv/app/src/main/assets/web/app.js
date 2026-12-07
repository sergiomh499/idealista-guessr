
function io() {
  const handlers = {};
  const pending = new Map();
  let reqSeq = 0;
  let ws = null;
  const queue = [];
  function connect() {
    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    ws = new WebSocket(proto + "//" + location.host + "/ws");
    ws.onopen = () => {
      while (queue.length) ws.send(queue.shift());
      (handlers["connect"] || []).forEach((fn) => fn());
    };
    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type === "ack" && msg.reqId && pending.has(msg.reqId)) {
          const cb = pending.get(msg.reqId);
          pending.delete(msg.reqId);
          cb(msg.data);
        } else if (msg.type === "room:state") {
          (handlers["room:state"] || []).forEach((fn) => fn(msg.state));
        } else if (msg.type === "room:reaction") {
          (handlers["room:reaction"] || []).forEach((fn) => fn(msg.data));
        }
      } catch {}
    };
    ws.onclose = () => setTimeout(connect, 1500);
  }
  connect();
  return {
    on(event, fn) {
      if (!handlers[event]) handlers[event] = [];
      handlers[event].push(fn);
    },
    emit(event, payload, ack) {
      const msg = Object.assign({ type: event }, typeof payload === "object" && payload !== null ? payload : {});
      if (typeof ack === "function") {
        const id = "r" + (++reqSeq);
        msg.reqId = id;
        pending.set(id, ack);
      }
      const raw = JSON.stringify(msg);
      if (ws && ws.readyState === WebSocket.OPEN) ws.send(raw);
      else queue.push(raw);
    }
  };
}

(() => {
  const socket = io();

  const state = {
    role: null, // 'tv' | 'mobile'
    roomCode: null,
    playerId: null,
    room: null,
    cities: [],
    networkInfo: null,
    selectedQrBaseUrl: null,
    timerInterval: null,
    lastRoundKey: null,
    currentGuessValue: 250000,
    mobLocalPhotoIdx: 0,
    tvMap: null,
    tvMapLayer: null,
    tvMapKey: null,
    mobMap: null,
    mobMapLayer: null,
    mobMapKey: null,
    lastCatastroData: null,
    neighborhoodCache: {},
    lastLoadedBarrioKey: null,
    confettiPlayedFor: null,
    soundEnabled: true,
    audioCtx: null,
    lastTickSec: null,
    lastGuessedCount: 0,
    lastPhase: null,
    selectedAvatar: 'none'
  };

  function playTone(freq, duration = 0.12, type = 'sine', gainVal = 0.08, delay = 0) {
    if (!state.soundEnabled || state.role !== 'tv') return;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (!state.audioCtx) state.audioCtx = new Ctx();
      if (state.audioCtx.state === 'suspended') state.audioCtx.resume().catch(() => {});
      const now = state.audioCtx.currentTime + delay;
      const osc = state.audioCtx.createOscillator();
      const gain = state.audioCtx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(gainVal, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
      osc.connect(gain);
      gain.connect(state.audioCtx.destination);
      osc.start(now);
      osc.stop(now + duration + 0.02);
    } catch {
      // Audio opcional
    }
  }

  function playSoundCue(kind) {
    if (kind === 'tick') playTone(880, 0.07, 'triangle', 0.06);
    else if (kind === 'guess') playTone(660, 0.1, 'sine', 0.07);
    else if (kind === 'reveal') {
      playTone(523.25, 0.14, 'triangle', 0.08, 0);
      playTone(659.25, 0.16, 'triangle', 0.08, 0.1);
      playTone(783.99, 0.24, 'triangle', 0.09, 0.2);
    } else if (kind === 'podium') {
      playTone(523.25, 0.14, 'triangle', 0.09, 0);
      playTone(659.25, 0.14, 'triangle', 0.09, 0.12);
      playTone(783.99, 0.14, 'triangle', 0.09, 0.24);
      playTone(1046.5, 0.36, 'triangle', 0.1, 0.36);
    }
  }

  const $ = (id) => document.getElementById(id);

  function showToast(msg, duration = 3500) {
    const el = $('toastBanner');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.add('hidden'), duration);
  }

  function formatEuro(amount, operation = 'sale') {
    if (amount === null || amount === undefined || Number.isNaN(Number(amount))) return '—';
    const formatted = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 0 }).format(Math.round(amount));
    return operation === 'rent' ? `${formatted} €/mes` : `${formatted} €`;
  }

  function fallbackPhotoSvg(title = 'Vivienda') {
    const safe = String(title).replace(/[<>&"]/g, '');
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 500"><rect width="800" height="500" fill="#EAEAE2"/><text x="400" y="250" text-anchor="middle" font-family="sans-serif" font-size="28" fill="#555B63">${safe}</text></svg>`
    )}`;
  }

  function setImgWithFallback(imgEl, url, title) {
    imgEl.onerror = () => {
      imgEl.onerror = null;
      imgEl.src = fallbackPhotoSvg(title);
    };
    imgEl.src = url || fallbackPhotoSvg(title);
  }

  // --- CARGA INICIAL DE UBICACIONES Y RED ---
  async function loadInitialData() {
    try {
      const [locRes, netRes] = await Promise.all([
        fetch('/api/locations').then((r) => r.json()),
        fetch('/api/network-info').then((r) => r.json())
      ]);
      state.cities = locRes.cities || [];
      state.networkInfo = netRes;

      populateCitySelect($('tvSelectCity'));
      populateCitySelect($('mobSelectCity'));
      populateCitySelect($('manCity'));
      populateMunicipalitySelect($('tvSelectMunicipality'), state.cities[0]?.id, true);
      populateMunicipalitySelect($('mobSelectMunicipality'), state.cities[0]?.id, true);
      populateMunicipalitySelect($('manMuni'), state.cities[0]?.id, false);

      setupNetworkSelectors(netRes);
      updateCustomListingsBadge(netRes.customListingsCount || 0);

      // Enlace bookmarklet
      if (netRes.bookmarklet) {
        $('bookmarkletLink').setAttribute('href', netRes.bookmarklet);
      }
      $('officialApiNote').textContent = netRes.hasOfficialIdealistaApi
        ? 'API oficial de Idealista detectada y activa en este servidor.'
        : 'Opcional: si dispones de claves de developers.idealista.com, añádelas en .env (IDEALISTA_API_KEY e IDEALISTA_API_SECRET).';
    } catch (err) {
      showToast('Error conectando con el servidor: ' + err.message);
    }
  }

  function populateCitySelect(selectEl) {
    const includeRandom = selectEl.id === 'tvSelectCity' || selectEl.id === 'mobSelectCity';
    const sorted = [...state.cities].sort((a, b) => a.name.localeCompare(b.name, 'es', { sensitivity: 'base' }));
    const randomOpt = includeRandom ? '<option value="spain_random">España Aleatoria (52 provincias)</option>' : '';
    selectEl.innerHTML =
      randomOpt +
      sorted
        .map((c) => `<option value="${c.id}">${c.name}</option>`)
        .join('');
    if (includeRandom) selectEl.value = sorted.find((c) => c.id === 'madrid')?.id || sorted[0]?.id || 'madrid';
  }

  async function loadNeighborhoodsFor(cityId, municipalityId, operation, selectedValue = 'all') {
    const key = `${cityId}|${municipalityId}|${operation}`;
    const tvSel = $('tvSelectNeighborhood');
    const mobSel = $('mobSelectNeighborhood');

    const renderOpts = (list) => {
      const sorted = [...list].sort((a, b) => a.name.localeCompare(b.name, 'es', { sensitivity: 'base' }));
      const opts =
        '<option value="all">Todos los barrios</option>' +
        sorted
          .map((b) => `<option value="${escapeHtml(b.name)}">${escapeHtml(b.name)}${b.count > 0 ? ` (${b.count})` : ''}</option>`)
          .join('');
      tvSel.innerHTML = opts;
      mobSel.innerHTML = opts;
      const exists = selectedValue === 'all' || sorted.some((b) => b.name === selectedValue);
      const val = exists ? selectedValue : 'all';
      tvSel.value = val;
      mobSel.value = val;
    };

    if (!municipalityId || municipalityId === 'all') {
      renderOpts([]);
      return;
    }

    if (state.neighborhoodCache[key]) {
      renderOpts(state.neighborhoodCache[key]);
      return;
    }

    tvSel.innerHTML = '<option value="all">Cargando barrios...</option>';
    mobSel.innerHTML = '<option value="all">Cargando barrios...</option>';
    try {
      const res = await fetch(
        `/api/neighborhoods?cityId=${encodeURIComponent(cityId)}&municipalityId=${encodeURIComponent(municipalityId)}&operation=${encodeURIComponent(operation)}`
      ).then((r) => r.json());
      const list = Array.isArray(res.neighborhoods) ? res.neighborhoods : [];
      state.neighborhoodCache[key] = list;
      renderOpts(list);
    } catch {
      renderOpts([]);
    }
  }

  function populateMunicipalitySelect(selectEl, cityId, includeAll = true, filterText = '') {
    if (cityId === 'spain_random') {
      selectEl.innerHTML = '<option value="all">Todas las provincias (aleatorio)</option>';
      return;
    }
    const city = state.cities.find((c) => c.id === cityId) || state.cities[0];
    if (!city) return;
    const normFilter = String(filterText || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const list = normFilter
      ? city.municipalities.filter((m) =>
          m.name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').includes(normFilter)
        )
      : city.municipalities;
    const allOpt = includeAll && !normFilter ? `<option value="all">Todos los municipios de ${city.name}</option>` : '';
    selectEl.innerHTML =
      allOpt +
      (list.length
        ? list.map((m) => `<option value="${m.id}">${m.name}</option>`).join('')
        : '<option value="all">Sin coincidencias</option>');
  }

  function setupNetworkSelectors(net) {
    const options = [];
    const seen = new Set();
    const addOpt = (url, label) => {
      if (!url || seen.has(url)) return;
      seen.add(url);
      options.push({ url, label });
    };

    addOpt(net.currentUrl, `URL actual (${net.currentUrl})`);
    addOpt(net.tailscaleFunnelUrl, `Tailscale Funnel público (${net.tailscaleFunnelUrl})`);
    addOpt(net.tailscaleUrl, `Tailscale IP (${net.tailscaleUrl})`);
    addOpt(net.tailscaleDnsUrl, `Tailscale MagicDNS (${net.tailscaleDnsUrl})`);
    addOpt(net.lanUrl, `Wi-Fi local (${net.lanUrl})`);

    const sel = $('selectQrBaseUrl');
    sel.innerHTML = options.map((o) => `<option value="${o.url}">${o.label}</option>`).join('');
    state.selectedQrBaseUrl = options[0]?.url || window.location.origin;

    $('helpTailscaleUrl').textContent = net.tailscaleUrl || net.currentUrl;
    $('helpFunnelUrl').textContent = net.tailscaleFunnelUrl || 'https://<tu-equipo>.ts.net';
  }

  function updateCustomListingsBadge(count) {
    $('tvCustomCountBadge').textContent =
      count > 0
        ? `6 portales en vivo + ${count} propios`
        : '6 fuentes reales en vivo';
    $('savedCountTab').textContent = String(count);
  }

  async function refreshQrCode() {
    if (!state.roomCode) return;
    const base = (state.selectedQrBaseUrl || window.location.origin).replace(/\/$/, '');
    const joinUrl = `${base}/join/${state.roomCode}`;
    $('tvJoinUrlText').textContent = joinUrl;
    try {
      const res = await fetch(`/api/qr?url=${encodeURIComponent(joinUrl)}`).then((r) => r.json());
      if (res.dataUrl) $('tvQrImage').src = res.dataUrl;
    } catch {
      // Silencioso
    }
  }

  let wakeLockSentinel = null;
  async function requestMobileWakeLock() {
    try {
      if ('wakeLock' in navigator && !wakeLockSentinel) {
        wakeLockSentinel = await navigator.wakeLock.request('screen');
        wakeLockSentinel.addEventListener('release', () => { wakeLockSentinel = null; });
      }
    } catch {
      // Opcional
    }
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && state.role === 'mobile') {
      requestMobileWakeLock();
    }
  });

  // --- NAVEGACIÓN DE VISTAS ---
  function switchView(role) {
    state.role = role;
    $('viewLanding').classList.toggle('hidden', role !== null);
    $('viewTV').classList.toggle('hidden', role !== 'tv');
    $('viewMobile').classList.toggle('hidden', role !== 'mobile');
    $('btnFullscreen').classList.toggle('hidden', role !== 'tv');
    $('btnToggleSound').classList.toggle('hidden', role !== 'tv');
    $('topRoomBadge').classList.toggle('hidden', !state.roomCode);
    if (state.roomCode) $('topRoomCode').textContent = state.roomCode;
    if (role === 'mobile') requestMobileWakeLock();
  }

  // --- CREAR SALA TV ---
  $('btnCreateRoom').addEventListener('click', () => {
    const initialSettings = {
      cityId: $('tvSelectCity').value || 'madrid',
      municipalityId: $('tvSelectMunicipality').value || 'madrid-capital',
      operation: 'sale',
      roundsCount: 5,
      timerSeconds: 60
    };
    socket.emit('room:create', initialSettings, (res) => {
      if (!res || !res.ok) {
        showToast('No se pudo crear la sala.');
        return;
      }
      state.roomCode = res.state.code;
      state.room = res.state;
      switchView('tv');
      refreshQrCode();
      renderRoom();
    });
  });

  // --- UNIRSE DESDE MÓVIL ---
  $('formJoinLanding').addEventListener('submit', (e) => {
    e.preventDefault();
    const code = $('inputJoinCode').value.trim().toUpperCase();
    const name = $('inputJoinName').value.trim();
    if (code.length !== 4) {
      showToast('El código de sala debe tener 4 letras o números.');
      return;
    }
    const savedPlayerId = localStorage.getItem(`pj_player_${code}`) || null;
    socket.emit('room:join', { code, name, playerId: savedPlayerId, avatar: state.selectedAvatar }, (res) => {
      if (!res || res.error) {
        showToast(res?.error || 'No se pudo unir a la sala.');
        return;
      }
      state.roomCode = res.state.code;
      state.playerId = res.playerId;
      state.room = res.state;
      localStorage.setItem(`pj_player_${state.roomCode}`, state.playerId);
      localStorage.setItem('pj_last_name', name);
      localStorage.setItem('pj_last_avatar', state.selectedAvatar);
      switchView('mobile');
      renderRoom();
    });
  });

  // --- CONTROLES DE CONFIGURACIÓN TV ---
  $('tvSelectCity').addEventListener('change', (e) => {
    const cityId = e.target.value;
    populateMunicipalitySelect($('tvSelectMunicipality'), cityId, true);
    const city = state.cities.find((c) => c.id === cityId);
    const firstMuni = city?.municipalities[0]?.id || 'all';
    $('tvSelectMunicipality').value = firstMuni;
    emitSettings({ cityId, municipalityId: firstMuni, neighborhood: 'all' });
    loadNeighborhoodsFor(cityId, firstMuni, state.room?.settings.operation || 'sale', 'all');
  });

  $('tvSelectMunicipality').addEventListener('change', (e) => {
    const muniId = e.target.value;
    emitSettings({ municipalityId: muniId, neighborhood: 'all' });
    loadNeighborhoodsFor($('tvSelectCity').value, muniId, state.room?.settings.operation || 'sale', 'all');
  });

  $('tvSelectNeighborhood').addEventListener('change', (e) => {
    emitSettings({ neighborhood: e.target.value });
  });

  $('tvOpGroup').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-op]');
    if (!btn) return;
    emitSettings({ operation: btn.dataset.op });
  });

  $('tvSelectRounds').addEventListener('change', (e) => {
    emitSettings({ roundsCount: Number(e.target.value) });
  });

  $('tvSelectTimer').addEventListener('change', (e) => {
    emitSettings({ timerSeconds: Number(e.target.value) });
  });

  $('btnToggleSound').addEventListener('click', () => {
    state.soundEnabled = !state.soundEnabled;
    $('btnToggleSound').textContent = state.soundEnabled ? 'Sonido: ON' : 'Sonido: OFF';
    if (state.soundEnabled) playSoundCue('guess');
  });

  $('tvMuniFilter').addEventListener('input', (e) => {
    const cityId = $('tvSelectCity').value;
    populateMunicipalitySelect($('tvSelectMunicipality'), cityId, true, e.target.value);
    const firstVal = $('tvSelectMunicipality').value;
    if (firstVal && firstVal !== 'all') {
      emitSettings({ municipalityId: firstVal, neighborhood: 'all' });
      loadNeighborhoodsFor(cityId, firstVal, state.room?.settings.operation || 'sale', 'all');
    }
  });

  $('mobMuniFilter').addEventListener('input', (e) => {
    const cityId = $('mobSelectCity').value;
    populateMunicipalitySelect($('mobSelectMunicipality'), cityId, true, e.target.value);
    const firstVal = $('mobSelectMunicipality').value;
    if (firstVal && firstVal !== 'all') {
      emitSettings({ municipalityId: firstVal, neighborhood: 'all' });
      loadNeighborhoodsFor(cityId, firstVal, state.room?.settings.operation || 'sale', 'all');
    }
  });

  $('tvSelectGameMode').addEventListener('change', (e) => emitSettings({ gameMode: e.target.value }));
  $('mobSelectGameMode').addEventListener('change', (e) => emitSettings({ gameMode: e.target.value }));
  $('tvSelectPropFilter').addEventListener('change', (e) => emitSettings({ propertyFilter: e.target.value }));
  $('mobSelectPropFilter').addEventListener('change', (e) => emitSettings({ propertyFilter: e.target.value }));
  $('tvFinalDouble').addEventListener('change', (e) => emitSettings({ finalDouble: e.target.checked }));
  $('mobFinalDouble').addEventListener('change', (e) => emitSettings({ finalDouble: e.target.checked }));
  $('tvExcludeAlerts').addEventListener('change', (e) => emitSettings({ excludeSpecialAlerts: e.target.checked }));
  $('mobExcludeAlerts').addEventListener('change', (e) => emitSettings({ excludeSpecialAlerts: e.target.checked }));

  $('avatarPicker').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-avatar]');
    if (!btn) return;
    state.selectedAvatar = btn.dataset.avatar;
    [...$('avatarPicker').querySelectorAll('[data-avatar]')].forEach((b) =>
      b.classList.toggle('active', b.dataset.avatar === state.selectedAvatar)
    );
  });

  $('btnOpenLeaderboard').addEventListener('click', async () => {
    $('modalLeaderboard').showModal();
    await loadLeaderboardModal();
  });

  async function loadLeaderboardModal() {
    try {
      const data = await fetch('/api/leaderboard').then((r) => r.json());
      $('leaderboardSubtitle').textContent = `Total de partidas jugadas: ${data.gamesTotal || 0}`;
      const list = data.players || [];
      if (!list.length) {
        $('leaderboardList').innerHTML =
          '<p class="helper-note">Todavía no hay partidas terminadas. Completa una partida para estrenar el palmarés.</p>';
        return;
      }
      $('leaderboardList').innerHTML = list
        .map(
          (p, idx) => `
          <div class="saved-item">
            <div class="slot-identity">
              <strong>#${idx + 1}</strong>
              <span class="player-dot" style="background:${p.color}"></span>
              <div>
                <strong>${escapeHtml(p.name)}</strong>
                <div class="helper-note">${p.wins} victorias · ${p.gamesPlayed} partidas · Media ${p.avgScore} pts${p.bestErrorPct !== null ? ` · Récord ${p.bestErrorPct}% error` : ''}</div>
              </div>
            </div>
            <strong>Máx ${p.bestScore} pts</strong>
          </div>`
        )
        .join('');
    } catch {
      $('leaderboardSubtitle').textContent = 'Historial no disponible en este modo.';
    }
  }

  $('btnResetLeaderboard').addEventListener('click', async () => {
    await fetch('/api/leaderboard', { method: 'DELETE' });
    loadLeaderboardModal();
    showToast('Palmarés reiniciado.');
  });

  $('mobReactionsBar').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-react]');
    if (!btn || !state.roomCode || !state.playerId) return;
    socket.emit('game:react', { code: state.roomCode, playerId: state.playerId, text: btn.dataset.react });
    btn.disabled = true;
    setTimeout(() => { btn.disabled = false; }, 1400);
  });

  $('tvSpeedBonus').addEventListener('change', (e) => {
    emitSettings({ speedBonus: e.target.checked });
  });

  $('mobSpeedBonus').addEventListener('change', (e) => {
    emitSettings({ speedBonus: e.target.checked });
  });

  function setupDescToggle(descId, btnId, text) {
    const descEl = $(descId);
    const btnEl = $(btnId);
    descEl.textContent = text || '';
    descEl.classList.remove('expanded');
    descEl.classList.add('desc-clamped');
    const isLong = String(text || '').length > 180;
    btnEl.classList.toggle('hidden', !isLong);
    btnEl.textContent = 'Leer descripción completa';
  }

  $('btnTvToggleDesc').addEventListener('click', () => {
    const d = $('tvListingDesc');
    const expanded = d.classList.toggle('expanded');
    d.classList.toggle('desc-clamped', !expanded);
    $('btnTvToggleDesc').textContent = expanded ? 'Ocultar descripción' : 'Leer descripción completa';
  });

  $('btnMobToggleDesc').addEventListener('click', () => {
    const d = $('mobListingDesc');
    const expanded = d.classList.toggle('expanded');
    d.classList.toggle('desc-clamped', !expanded);
    $('btnMobToggleDesc').textContent = expanded ? 'Ocultar descripción' : 'Leer descripción completa';
  });

  function renderAlerts(containerId, alerts) {
    const el = $(containerId);
    if (!Array.isArray(alerts) || !alerts.length) {
      el.classList.add('hidden');
      el.innerHTML = '';
      return;
    }
    el.classList.remove('hidden');
    el.innerHTML = alerts
      .map((a) => `<span class="alert-pill ${escapeHtml(a.type)}">Aviso: ${escapeHtml(a.label)}</span>`)
      .join('');
  }

  function buildMiniCharacterSvg(color, rank, avatar = 'none') {
    const safeColor = color || '#B62682';
    let hat = '';
    if (rank === 1) {
      hat = `<path d="M26 22 L32 10 L40 18 L48 10 L54 22 Z" fill="#F59E0B" stroke="#1B1E23" stroke-width="2.2" stroke-linejoin="round"/>`;
    } else if (avatar === 'casco') {
      hat = `<path d="M22 28 C22 14 58 14 58 28 Z" fill="#FACC15" stroke="#1B1E23" stroke-width="2.2"/><rect x="18" y="25" width="44" height="5" rx="2.5" fill="#EAB308" stroke="#1B1E23" stroke-width="2"/>`;
    } else if (avatar === 'chistera') {
      hat = `<rect x="28" y="6" width="24" height="17" rx="3" fill="#1B1E23"/><rect x="20" y="21" width="40" height="5" rx="2.5" fill="#1B1E23"/><rect x="28" y="17" width="24" height="3.5" fill="#B62682"/>`;
    } else if (avatar === 'boina') {
      hat = `<ellipse cx="40" cy="21" rx="19" ry="7" fill="#1B1E23"/><line x1="40" y1="14" x2="43" y2="10" stroke="#1B1E23" stroke-width="2.5" stroke-linecap="round"/>`;
    } else if (avatar === 'gorra') {
      hat = `<path d="M23 26 C23 15 57 15 57 26 Z" fill="${safeColor}" stroke="#1B1E23" stroke-width="2.2"/><path d="M40 25 H64" stroke="#1B1E23" stroke-width="4" stroke-linecap="round"/>`;
    }
    const eyes =
      rank === 1 || avatar === 'gafas'
        ? `<rect x="27" y="34" width="11" height="7" rx="3" fill="#1B1E23"/><rect x="42" y="34" width="11" height="7" rx="3" fill="#1B1E23"/><line x1="38" y1="37" x2="42" y2="37" stroke="#1B1E23" stroke-width="2"/>`
        : rank === 3
          ? `<circle cx="33" cy="37" r="2.8" fill="#1B1E23"/><path d="M44 37 Q47 34 50 37" fill="none" stroke="#1B1E23" stroke-width="2.4" stroke-linecap="round"/>`
          : `<circle cx="33" cy="37" r="2.8" fill="#1B1E23"/><circle cx="47" cy="37" r="2.8" fill="#1B1E23"/>`;
    const medal =
      rank === 2
        ? `<circle cx="40" cy="64" r="6" fill="#CBD5E1" stroke="#1B1E23" stroke-width="2"/>`
        : rank === 3
          ? `<circle cx="40" cy="64" r="6" fill="#D97706" stroke="#1B1E23" stroke-width="2"/>`
          : '';
    const arms =
      rank === 1
        ? `<path d="M22 56 L11 42 M58 56 L69 42" stroke="#1B1E23" stroke-width="4" stroke-linecap="round"/>`
        : `<path d="M22 58 L14 66 M58 58 L66 66" stroke="#1B1E23" stroke-width="4" stroke-linecap="round"/>`;

    return `
      <svg viewBox="0 0 80 80" width="100%" height="100%" aria-hidden="true">
        ${arms}
        <rect x="22" y="48" width="36" height="26" rx="12" fill="${safeColor}" stroke="#1B1E23" stroke-width="2.5"/>
        <circle cx="40" cy="36" r="18" fill="#FFF7ED" stroke="#1B1E23" stroke-width="2.5"/>
        ${hat}
        ${eyes}
        <path d="M34 44 Q40 49 46 44" fill="none" stroke="#1B1E23" stroke-width="2.4" stroke-linecap="round"/>
        ${medal}
      </svg>`;
  }

  function launchConfettiOnce(key) {
    if (state.confettiPlayedFor === key) return;
    state.confettiPlayedFor = key;
    const canvas = $('confettiCanvas');
    if (!canvas) return;
    canvas.classList.remove('hidden');
    const ctx = canvas.getContext('2d');
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
    const colors = ['#DFF74D', '#B62682', '#1B1E23', '#F59E0B', '#0F766E', '#1D4ED8'];
    const pieces = Array.from({ length: 110 }, () => ({
      x: Math.random() * canvas.width,
      y: -20 - Math.random() * 240,
      w: 8 + Math.random() * 7,
      h: 6 + Math.random() * 6,
      vx: (Math.random() - 0.5) * 4,
      vy: 3 + Math.random() * 4.5,
      rot: Math.random() * Math.PI * 2,
      vrot: (Math.random() - 0.5) * 0.2,
      color: colors[Math.floor(Math.random() * colors.length)]
    }));

    const started = performance.now();
    function frame(now) {
      const elapsed = now - started;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      for (const p of pieces) {
        p.x += p.vx;
        p.y += p.vy;
        p.rot += p.vrot;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        ctx.restore();
      }
      if (elapsed < 4200) {
        requestAnimationFrame(frame);
      } else {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        canvas.classList.add('hidden');
      }
    }
    requestAnimationFrame(frame);
  }

  $('selectQrBaseUrl').addEventListener('change', (e) => {
    state.selectedQrBaseUrl = e.target.value;
    refreshQrCode();
  });

  $('btnCopyJoinUrl').addEventListener('click', async () => {
    const text = $('tvJoinUrlText').textContent;
    try {
      await navigator.clipboard.writeText(text);
      showToast('Enlace de la sala copiado.');
    } catch {
      showToast(text);
    }
  });

  // --- CONTROLES REMOTOS DESDE MÓVIL HOST ---
  $('mobSelectCity').addEventListener('change', (e) => {
    const cityId = e.target.value;
    populateMunicipalitySelect($('mobSelectMunicipality'), cityId, true);
    const city = state.cities.find((c) => c.id === cityId);
    const firstMuni = city?.municipalities[0]?.id || 'all';
    $('mobSelectMunicipality').value = firstMuni;
    emitSettings({ cityId, municipalityId: firstMuni, neighborhood: 'all' });
    loadNeighborhoodsFor(cityId, firstMuni, state.room?.settings.operation || 'sale', 'all');
  });

  $('mobSelectMunicipality').addEventListener('change', (e) => {
    const muniId = e.target.value;
    emitSettings({ municipalityId: muniId, neighborhood: 'all' });
    loadNeighborhoodsFor($('mobSelectCity').value, muniId, state.room?.settings.operation || 'sale', 'all');
  });

  $('mobSelectNeighborhood').addEventListener('change', (e) => {
    emitSettings({ neighborhood: e.target.value });
  });

  $('mobSelectOp').addEventListener('change', (e) => {
    emitSettings({ operation: e.target.value });
  });

  $('mobSelectRounds').addEventListener('change', (e) => {
    emitSettings({ roundsCount: Number(e.target.value) });
  });

  function emitSettings(settings) {
    if (!state.roomCode) return;
    socket.emit('room:settings', { code: state.roomCode, settings });
  }

  // --- ACCIONES DE PARTIDA ---
  function startGame() {
    const tvBtn = $('btnTvStartGame');
    const mobBtn = $('btnMobStartGame');
    tvBtn.disabled = true;
    mobBtn.disabled = true;
    tvBtn.textContent = 'Cargando pisos reales...';
    mobBtn.textContent = 'Cargando pisos reales...';
    socket.emit('game:start', { code: state.roomCode }, (res) => {
      tvBtn.textContent = 'Empezar partida';
      mobBtn.textContent = 'Empezar partida en TV';
      mobBtn.disabled = false;
      if (res && res.error) {
        tvBtn.disabled = false;
        showToast(res.error);
      }
    });
  }

  $('btnTvStartGame').addEventListener('click', startGame);
  $('btnMobStartGame').addEventListener('click', startGame);
  $('btnTvRevealNow').addEventListener('click', () => socket.emit('game:reveal', { code: state.roomCode }));
  $('btnMobRevealNow').addEventListener('click', () => socket.emit('game:reveal', { code: state.roomCode }));
  $('btnTvNextRound').addEventListener('click', () => socket.emit('game:next', { code: state.roomCode }));
  $('btnMobNextRound').addEventListener('click', () => socket.emit('game:next', { code: state.roomCode }));
  $('btnTvPlayAgain').addEventListener('click', () => socket.emit('game:lobby', { code: state.roomCode }));
  $('btnMobPlayAgain').addEventListener('click', () => socket.emit('game:lobby', { code: state.roomCode }));

  function stepPhoto(delta) {
    if (!state.room || !state.room.currentListing) return;
    socket.emit('game:photo', {
      code: state.roomCode,
      index: (state.room.activePhotoIndex || 0) + delta
    });
  }

  $('btnTvPrevPhoto').addEventListener('click', () => stepPhoto(-1));
  $('btnTvNextPhoto').addEventListener('click', () => stepPhoto(1));
  $('btnMobPrevPhoto').addEventListener('click', () => stepPhoto(-1));
  $('btnMobNextPhoto').addEventListener('click', () => stepPhoto(1));

  // --- CONTROLES DE APUESTA MÓVIL ---
  function configureMobileBetControls(room) {
    const isRent = room.settings.operation === 'rent';
    const slider = $('mobPriceSlider');
    const input = $('mobPriceInput');
    const stepsWrap = $('mobQuickSteps');

    if (isRent) {
      slider.min = 400;
      slider.max = 6000;
      slider.step = 25;
      input.step = 25;
      state.currentGuessValue = 1300;
      $('mobBetLabel').textContent = '¿Cuánto cuesta al mes este alquiler?';
      stepsWrap.innerHTML = `
        <button type="button" class="step-btn" data-delta="-250">-250 €</button>
        <button type="button" class="step-btn" data-delta="-50">-50 €</button>
        <button type="button" class="step-btn" data-delta="50">+50 €</button>
        <button type="button" class="step-btn" data-delta="250">+250 €</button>
      `;
    } else {
      slider.min = 60000;
      slider.max = 1800000;
      slider.step = 5000;
      input.step = 1000;
      state.currentGuessValue = 300000;
      $('mobBetLabel').textContent = '¿Cuál es el precio de venta?';
      stepsWrap.innerHTML = `
        <button type="button" class="step-btn" data-delta="-50000">-50k</button>
        <button type="button" class="step-btn" data-delta="-10000">-10k</button>
        <button type="button" class="step-btn" data-delta="10000">+10k</button>
        <button type="button" class="step-btn" data-delta="50000">+50k</button>
      `;
    }
    syncBetInputs(state.currentGuessValue, room.settings.operation);
  }

  function updateLeafletMap(prefix, lat, lng, label) {
    if (typeof window.L === 'undefined') return;
    const mapKey = `${lat.toFixed(4)},${lng.toFixed(4)}`;
    const mapProp = `${prefix}Map`;
    const layerProp = `${prefix}MapLayer`;
    const keyProp = `${prefix}MapKey`;
    const elId = prefix === 'tv' ? 'tvMap' : 'mobMap';
    const el = $(elId);
    if (!el) return;

    if (!state[mapProp]) {
      const m = window.L.map(el, { zoomControl: true, attributionControl: false }).setView([lat, lng], 14);
      window.L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 18
      }).addTo(m);
      state[mapProp] = m;
      state[layerProp] = window.L.layerGroup().addTo(m);
    }

    if (state[keyProp] !== mapKey) {
      state[keyProp] = mapKey;
      state[layerProp].clearLayers();
      window.L.circle([lat, lng], {
        radius: 260,
        color: '#B62682',
        weight: 2,
        fillColor: '#B62682',
        fillOpacity: 0.18
      }).addTo(state[layerProp]);
      window.L.circleMarker([lat, lng], {
        radius: 7,
        color: '#FFFFFF',
        weight: 2,
        fillColor: '#B62682',
        fillOpacity: 1
      })
        .bindPopup(escapeHtml(label || 'Zona del inmueble'))
        .addTo(state[layerProp]);
      state[mapProp].setView([lat, lng], 14);
    }

    setTimeout(() => state[mapProp]?.invalidateSize(), 120);
  }

  function updateCalculatorFromTotal(totalPrice) {
    const item = state.room?.currentListing;
    const op = state.room?.settings.operation || 'sale';
    const m2 = Math.max(1, Number(item?.m2) || 80);
    const perM2 = op === 'rent' ? Number((totalPrice / m2).toFixed(1)) : Math.round(totalPrice / m2);

    $('mobCalcSurface').textContent = `${m2} m²`;
    $('mobCalcUnit').textContent = op === 'rent' ? '€/m²·m' : '€/m²';
    $('btnCalcMinus').textContent = op === 'rent' ? '-2' : '-200';
    $('btnCalcPlus').textContent = op === 'rent' ? '+2' : '+200';

    const perM2Input = $('mobPricePerM2Input');
    if (document.activeElement !== perM2Input) {
      perM2Input.value = perM2;
    }

    const perM2Fmt = new Intl.NumberFormat('es-ES', { maximumFractionDigits: op === 'rent' ? 1 : 0 }).format(perM2);
    $('mobCalcFormula').textContent = `${m2} m² × ${perM2Fmt} ${op === 'rent' ? '€/m²' : '€/m²'} = ${formatEuro(totalPrice, op)}`;
  }

  function syncBetInputs(val, operation) {
    const clean = Math.max(operation === 'rent' ? 200 : 20000, Math.round(Number(val) || 0));
    state.currentGuessValue = clean;
    $('mobPriceInput').value = clean;
    const slider = $('mobPriceSlider');
    slider.value = Math.min(Number(slider.max), Math.max(Number(slider.min), clean));
    $('mobBetFormatted').textContent = formatEuro(clean, operation);
    updateCalculatorFromTotal(clean);
  }

  $('mobPriceSlider').addEventListener('input', (e) => {
    syncBetInputs(e.target.value, state.room?.settings.operation || 'sale');
  });

  $('mobPriceInput').addEventListener('input', (e) => {
    const v = Number(e.target.value);
    if (Number.isFinite(v) && v >= 0) {
      state.currentGuessValue = v;
      $('mobBetFormatted').textContent = formatEuro(v, state.room?.settings.operation || 'sale');
      updateCalculatorFromTotal(v);
    }
  });

  $('mobPricePerM2Input').addEventListener('input', (e) => {
    const perM2 = Number(e.target.value);
    const item = state.room?.currentListing;
    const op = state.room?.settings.operation || 'sale';
    const m2 = Math.max(1, Number(item?.m2) || 80);
    if (Number.isFinite(perM2) && perM2 > 0) {
      const total = Math.round(perM2 * m2);
      state.currentGuessValue = total;
      $('mobPriceInput').value = total;
      const slider = $('mobPriceSlider');
      slider.value = Math.min(Number(slider.max), Math.max(Number(slider.min), total));
      $('mobBetFormatted').textContent = formatEuro(total, op);
      const perM2Fmt = new Intl.NumberFormat('es-ES', { maximumFractionDigits: op === 'rent' ? 1 : 0 }).format(perM2);
      $('mobCalcFormula').textContent = `${m2} m² × ${perM2Fmt} €/m² = ${formatEuro(total, op)}`;
    }
  });

  function stepPricePerM2(sign) {
    const item = state.room?.currentListing;
    const op = state.room?.settings.operation || 'sale';
    const m2 = Math.max(1, Number(item?.m2) || 80);
    const delta = op === 'rent' ? 2 * sign : 200 * sign;
    const currentPerM2 = Number($('mobPricePerM2Input').value) || state.currentGuessValue / m2;
    const nextPerM2 = Math.max(op === 'rent' ? 2 : 200, currentPerM2 + delta);
    syncBetInputs(Math.round(nextPerM2 * m2), op);
  }

  $('btnCalcMinus').addEventListener('click', () => stepPricePerM2(-1));
  $('btnCalcPlus').addEventListener('click', () => stepPricePerM2(1));

  // Pestañas Fotos y detalles / Mapa en móvil
  $('mobPropTabs').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-mob-tab]');
    if (!btn) return;
    const tab = btn.dataset.mobTab;
    [...$('mobPropTabs').querySelectorAll('[data-mob-tab]')].forEach((b) =>
      b.classList.toggle('active', b.dataset.mobTab === tab)
    );
    $('mobTabDetails').classList.toggle('hidden', tab !== 'details');
    $('mobTabMap').classList.toggle('hidden', tab !== 'map');
    if (tab === 'map' && state.room?.currentListing) {
      const it = state.room.currentListing;
      updateLeafletMap('mob', Number(it.lat) || 40.4168, Number(it.lng) || -3.7038, it.ubication || it.title);
    }
  });

  // Galería local independiente en el móvil del jugador
  function stepMobLocalPhoto(delta) {
    const photos = state.room?.currentListing?.photos || [];
    if (!photos.length) return;
    state.mobLocalPhotoIdx = ((state.mobLocalPhotoIdx + delta) % photos.length + photos.length) % photos.length;
    setImgWithFallback($('mobMainPhoto'), photos[state.mobLocalPhotoIdx], state.room.currentListing.title);
    $('mobPhotoCounter').textContent = `${state.mobLocalPhotoIdx + 1} / ${photos.length}`;
  }

  $('btnMobLocalPrevPhoto').addEventListener('click', () => stepMobLocalPhoto(-1));
  $('btnMobLocalNextPhoto').addEventListener('click', () => stepMobLocalPhoto(1));

  $('mobQuickSteps').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-delta]');
    if (!btn) return;
    const delta = Number(btn.dataset.delta);
    syncBetInputs(state.currentGuessValue + delta, state.room?.settings.operation || 'sale');
  });

  function submitDuelVote(side) {
    socket.emit('game:guess', { code: state.roomCode, playerId: state.playerId, amount: side }, (res) => {
      if (res && res.error) {
        showToast(res.error);
        return;
      }
      $('mobLockedAmount').textContent = `Opción ${side}`;
    });
  }

  $('btnMobVoteA').addEventListener('click', () => submitDuelVote('A'));
  $('btnMobVoteB').addEventListener('click', () => submitDuelVote('B'));

  $('btnMobSubmitGuess').addEventListener('click', () => {
    const amount = Number($('mobPriceInput').value || state.currentGuessValue);
    socket.emit('game:guess', { code: state.roomCode, playerId: state.playerId, amount }, (res) => {
      if (res && res.error) {
        showToast(res.error);
        return;
      }
      $('mobLockedAmount').textContent = formatEuro(amount, state.room?.settings.operation || 'sale');
    });
  });

  // --- TEMPORIZADOR SINCRONIZADO ---
  function updateTimerDisplay() {
    clearInterval(state.timerInterval);
    const room = state.room;
    const tvPill = $('tvTimerPill');
    const mobPill = $('mobTimerPill');

    if (!room || room.phase !== 'guessing' || !room.roundEndsAt) {
      tvPill.textContent = 'Sin límite';
      mobPill.textContent = '∞';
      tvPill.classList.remove('urgent');
      mobPill.classList.remove('urgent');
      return;
    }

    const offset = (room.serverNow || Date.now()) - Date.now();
    const tick = () => {
      const remainingMs = room.roundEndsAt - (Date.now() + offset);
      const secs = Math.max(0, Math.ceil(remainingMs / 1000));
      tvPill.textContent = `${secs}s`;
      mobPill.textContent = `${secs}s`;
      tvPill.classList.toggle('urgent', secs <= 7);
      mobPill.classList.toggle('urgent', secs <= 7);
      if (secs > 0 && secs <= 5 && state.lastTickSec !== secs) {
        state.lastTickSec = secs;
        playSoundCue('tick');
      }
    };
    tick();
    state.timerInterval = setInterval(tick, 250);
  }

  // --- RENDER PRINCIPAL ---
  function renderRoom() {
    const room = state.room;
    if (!room) return;

    $('topRoomCode').textContent = room.code;
    $('topRoomBadge').classList.remove('hidden');

    updateTimerDisplay();

    if (state.role === 'tv') {
      renderTV(room);
    } else if (state.role === 'mobile') {
      renderMobile(room);
    }
  }

  function renderTV(room) {
    $('tvLobby').classList.toggle('hidden', room.phase !== 'lobby');
    $('tvGuessing').classList.toggle('hidden', room.phase !== 'guessing');
    $('tvReveal').classList.toggle('hidden', room.phase !== 'reveal');
    $('tvFinished').classList.toggle('hidden', room.phase !== 'finished');

    if (room.phase === 'lobby') {
      $('tvBigRoomCode').textContent = room.code;
      $('tvSelectCity').value = room.settings.cityId;
      populateMunicipalitySelect($('tvSelectMunicipality'), room.settings.cityId, true, $('tvMuniFilter').value);
      $('tvSelectMunicipality').value = room.settings.municipalityId;
      $('tvSelectRounds').value = String(room.settings.roundsCount);
      $('tvSelectTimer').value = String(room.settings.timerSeconds);
      $('tvSpeedBonus').checked = Boolean(room.settings.speedBonus);
      $('tvSelectGameMode').value = room.settings.gameMode || 'classic';
      $('tvSelectPropFilter').value = room.settings.propertyFilter || 'all';
      $('tvFinalDouble').checked = Boolean(room.settings.finalDouble);
      $('tvExcludeAlerts').checked = Boolean(room.settings.excludeSpecialAlerts);

      [...$('tvOpGroup').querySelectorAll('[data-op]')].forEach((b) => {
        b.classList.toggle('active', b.dataset.op === room.settings.operation);
      });

      const opText = room.settings.operation === 'rent' ? 'Alquiler (€/mes)' : 'Compra';
      const barrioText = room.settings.neighborhood && room.settings.neighborhood !== 'all' ? ` · ${room.settings.neighborhood}` : '';
      $('tvZoneSummary').innerHTML = `Jugando en <strong>${room.settings.cityName} · ${room.settings.municipalityName}${barrioText}</strong> (${opText})`;

      const bKey = `${room.settings.cityId}|${room.settings.municipalityId}|${room.settings.operation}`;
      if (state.lastLoadedBarrioKey !== bKey) {
        state.lastLoadedBarrioKey = bKey;
        loadNeighborhoodsFor(room.settings.cityId, room.settings.municipalityId, room.settings.operation, room.settings.neighborhood || 'all');
      } else {
        $('tvSelectNeighborhood').value = room.settings.neighborhood || 'all';
      }

      $('tvPlayersCounter').textContent = `${room.players.length} / ${room.maxPlayers} jugadores`;
      $('btnTvStartGame').disabled = room.players.length === 0;
      $('tvStartHint').textContent =
        room.players.length === 0
          ? `Se necesita al menos 1 jugador conectado desde su móvil (hasta ${room.maxPlayers} jugadores).`
          : 'Todo listo. Pulsa para lanzar el primer piso.';

      // Mostrar jugadores conectados + hasta 2 huecos libres visibles (soporta hasta 20 sin saturar)
      const slotsHtml = [];
      const visibleSlots = Math.min(room.maxPlayers, Math.max(4, room.players.length + 2));
      for (let i = 0; i < visibleSlots; i++) {
        const p = room.players[i];
        if (p) {
          slotsHtml.push(`
            <div class="player-slot">
              <div class="slot-identity">
                <span class="player-dot" style="background:${p.color}"></span>
                <span class="slot-name">${escapeHtml(p.name)}</span>
                ${p.isController ? '<span class="controller-tag">Control</span>' : ''}
              </div>
              <button type="button" class="slot-kick" data-kick="${p.id}" title="Expulsar">&times;</button>
            </div>
          `);
        } else {
          slotsHtml.push(`<div class="player-slot empty">Hueco ${i + 1} disponible</div>`);
        }
      }
      $('tvPlayerSlots').innerHTML = slotsHtml.join('');
    }

    if (room.phase === 'guessing' && room.currentListing) {
      const item = room.currentListing;
      const opText = item.operation === 'rent' ? 'Alquiler' : 'Compra';
      const isFinalDouble =
        room.settings.finalDouble &&
        room.totalRounds >= 2 &&
        room.roundNumber === room.totalRounds;
      $('tvRoundBadge').textContent = `Ronda ${room.roundNumber} / ${room.totalRounds}${isFinalDouble ? ' · FINAL x2' : ''}`;
      $('tvRoundZone').textContent = `${item.cityName || room.settings.cityName} · ${item.municipalityName}`;
      $('tvSourceBadge').textContent = item.sourceLabel || 'Mercado España';
      $('tvSourceBadge').classList.toggle('real', item.source !== 'mercado-es');

      const isDuelRound = room.settings.gameMode === 'duel' && Boolean(item.duelOptionB);
      $('tvDuelStage').classList.toggle('hidden', !isDuelRound);
      $('tvSingleStage').classList.toggle('hidden', isDuelRound);

      if (isDuelRound) {
        const b = item.duelOptionB;
        setImgWithFallback($('tvDuelPhotoA'), item.photos?.[0], item.title);
        $('tvDuelTitleA').textContent = item.title;
        $('tvDuelSubA').textContent = `${item.municipalityName} · ${item.cityName}`;
        $('tvDuelSpecsA').innerHTML = `
          <div class="spec-cell"><strong>${item.m2} m²</strong><span>m²</span></div>
          <div class="spec-cell"><strong>${item.rooms}</strong><span>Hab.</span></div>
          <div class="spec-cell"><strong>${item.baths}</strong><span>Baños</span></div>
          <div class="spec-cell"><strong>${escapeHtml(item.floor || 'Ext.')}</strong><span>Planta</span></div>
        `;
        setImgWithFallback($('tvDuelPhotoB'), b.photos?.[0], b.title);
        $('tvDuelTitleB').textContent = b.title;
        $('tvDuelSubB').textContent = `${b.municipalityName} · ${b.cityName}`;
        $('tvDuelSpecsB').innerHTML = `
          <div class="spec-cell"><strong>${b.m2} m²</strong><span>m²</span></div>
          <div class="spec-cell"><strong>${b.rooms}</strong><span>Hab.</span></div>
          <div class="spec-cell"><strong>${b.baths}</strong><span>Baños</span></div>
          <div class="spec-cell"><strong>${escapeHtml(b.floor || 'Ext.')}</strong><span>Planta</span></div>
        `;
      }

      const photos = item.photos && item.photos.length ? item.photos : [fallbackPhotoSvg(item.title)];
      const idx = Math.min(room.activePhotoIndex || 0, photos.length - 1);
      setImgWithFallback($('tvMainPhoto'), photos[idx], item.title);
      $('tvPhotoCounter').textContent = `${idx + 1} / ${photos.length}`;

      $('tvPhotoThumbs').innerHTML = photos
        .map(
          (src, i) => `
          <button type="button" class="gallery-thumb ${i === idx ? 'active' : ''}" data-photo-idx="${i}">
            <img src="${src}" alt="Miniatura ${i + 1}" />
          </button>`
        )
        .join('');

      $('tvListingTitle').textContent = item.title;
      $('tvListingSubtitle').textContent = `${item.ubication || item.neighborhood || item.municipalityName} · ${item.municipalityName} · ${opText}`;
      renderAlerts('tvAlertsBar', item.alerts);
      $('tvMapAddress').textContent = item.ubication || item.municipalityName;
      updateLeafletMap('tv', Number(item.lat) || 40.4168, Number(item.lng) || -3.7038, item.ubication || item.title);
      $('tvSpecsBar').innerHTML = `
        <div class="spec-cell"><strong>${item.m2} m²</strong><span>Superficie</span></div>
        <div class="spec-cell"><strong>${item.rooms === 0 ? 'Estudio' : item.rooms}</strong><span>Hab.</span></div>
        <div class="spec-cell"><strong>${item.baths}</strong><span>Baños</span></div>
        <div class="spec-cell"><strong>${escapeHtml(item.floor || 'Exterior')}</strong><span>Planta</span></div>
      `;
      $('tvFeaturesList').innerHTML = (item.features || [])
        .map((f) => `<span class="feature-chip">${escapeHtml(f)}</span>`)
        .join('');
      const tvRoundKey = `tv-${room.code}-${room.roundNumber}-${item.id}`;
      if (state.lastTvDescKey !== tvRoundKey) {
        state.lastTvDescKey = tvRoundKey;
        setupDescToggle('tvListingDesc', 'btnTvToggleDesc', item.description || '');
      }

      $('tvLivePlayers').innerHTML = room.players
        .map(
          (p) => `
          <div class="live-player-item ${p.hasGuessed ? 'done' : ''}">
            <div class="slot-identity">
              <span class="player-dot" style="background:${p.color}"></span>
              <span class="slot-name">${escapeHtml(p.name)}</span>
            </div>
            <span class="live-status">${p.hasGuessed ? 'Listo' : 'Pensando...'}</span>
          </div>`
        )
        .join('');
    }

    if (room.phase === 'reveal' && room.currentListing && room.lastRoundResults) {
      const item = room.currentListing;
      const res = room.lastRoundResults;
      const op = item.operation;

      setImgWithFallback($('tvRevealPhoto'), item.photos?.[0], item.title);
      if (res.isDuel) {
        $('tvRevealLabel').textContent = `DUELO · ¡MÁS CARA LA OPCIÓN ${res.winnerSide}!` + (res.isFinalDouble ? ' · FINAL x2' : '');
        $('tvRevealPrice').textContent = `A: ${formatEuro(res.priceA, op)} · B: ${formatEuro(res.priceB, op)}`;
        $('tvRevealPerM2').textContent = `Diferencia: ${formatEuro(Math.abs(res.priceA - res.priceB), op)}`;
        $('tvPriceScale').innerHTML = '';
      } else {
        $('tvRevealLabel').textContent =
          (op === 'rent' ? 'Precio real de alquiler' : 'Precio real de venta') +
          (res.isFinalDouble ? ' · RONDA FINAL x2' : '');
        $('tvRevealPrice').textContent = formatEuro(res.realPrice, op);
        $('tvRevealPerM2').textContent = op === 'rent' ? `${res.pricePerM2} €/m²·mes` : `${res.pricePerM2.toLocaleString('es-ES')} €/m²`;
        renderPriceScale($('tvPriceScale'), res.realPrice, res.entries, op);
      }
      $('tvRevealTitle').textContent = `${item.title} (${item.m2} m²)`;

      const extLink = $('tvRevealExternalLink');
      if (item.url) {
        extLink.href = item.url;
        const u = item.url;
        extLink.textContent = u.includes('fotocasa.es')
          ? 'Ver anuncio real en Fotocasa'
          : u.includes('pisos.com')
            ? 'Ver anuncio real en Pisos.com'
            : u.includes('tecnocasa.es')
              ? 'Ver anuncio real en Tecnocasa'
              : u.includes('redpiso.es')
                ? 'Ver anuncio real en Redpiso'
                : u.includes('globaliza.com')
                  ? 'Ver anuncio real en Globaliza'
                  : u.includes('thinkspain.com')
                    ? 'Ver anuncio real en ThinkSpain'
                    : u.includes('sedecatastro.gob.es')
                      ? 'Ver ficha en el Catastro Oficial'
                      : 'Ver anuncio real en Idealista';
        extLink.classList.remove('hidden');
      } else {
        extLink.classList.add('hidden');
      }

      $('btnTvNextRound').textContent =
        room.roundNumber >= room.totalRounds ? 'Ver podio final' : 'Siguiente piso';

      $('tvRoundResultsList').innerHTML = res.entries
        .map((e) => {
          const diffSign = e.diff > 0 ? '+' : '';
          const extras = [];
          if (e.bonusPoints) extras.push(`+${e.bonusPoints} mejor`);
          if (e.speedPoints) extras.push(`+${e.speedPoints} rápido`);
          const timeTag = e.responseSec !== null && e.responseSec !== undefined ? ` · ${e.responseSec}s` : '';
          const diffText =
            e.guess === null
              ? 'No envió apuesta'
              : res.isDuel
                ? `${e.badge}${timeTag}${extras.length ? ` (${extras.join(', ')})` : ''}`
                : `${diffSign}${e.errorPct}% · ${e.badge}${timeTag}${extras.length ? ` (${extras.join(', ')})` : ''}`;
          const guessDisplay =
            e.guess === null ? '—' : res.isDuel ? `Opción ${e.guess}` : formatEuro(e.guess, op);
          return `
            <div class="result-row">
              <div class="slot-identity">
                <span class="player-dot" style="background:${e.color}"></span>
                <div>
                  <strong>${escapeHtml(e.name)}</strong>
                  <span class="result-diff">${diffText}</span>
                </div>
              </div>
              <div class="result-guess">${guessDisplay}</div>
              <div class="result-pts">+${e.roundPoints}</div>
            </div>`;
        })
        .join('');

      $('tvStandingsList').innerHTML = room.players
        .map(
          (p, i) => `
          <li class="standing-row ${i === 0 ? 'top1' : ''}">
            <div class="standing-left">
              <span class="standing-rank">${i + 1}</span>
              <span class="player-dot" style="background:${p.color}"></span>
              <span>${escapeHtml(p.name)}</span>
            </div>
            <strong>${p.score} pts</strong>
          </li>`
        )
        .join('');
    }

    if (room.phase === 'finished') {
      const winner = room.players[0];
      const winnerTitles = [
        'Especulador Supremo',
        'Fondo Buitre Honorífico',
        'El Warren Buffett del Ladrillo',
        'CEO de la Burbuja Inmobiliaria',
        'Dueño de medio municipio',
        'Te compra el piso sin verlo'
      ];
      const secondTitles = [
        'Se quedó a unas arras',
        'El de la contraoferta',
        'Agente inmobiliario en prácticas'
      ];
      const thirdTitles = [
        'Le da para una plaza de garaje',
        'Al menos paga el IBI',
        'Vive de alquiler pero con criterio'
      ];
      const seed = (winner?.score || 0) + room.players.length;
      const winnerTitle = winnerTitles[seed % winnerTitles.length];
      $('tvWinnerTagline').textContent = winner
        ? `${winner.name} — ${winnerTitle}`
        : 'Fin de partida';
      const barrioText = room.settings.neighborhood && room.settings.neighborhood !== 'all' ? ` · ${room.settings.neighborhood}` : '';
      $('tvFinishedZone').textContent = `${room.settings.cityName} · ${room.settings.municipalityName}${barrioText}`;

      launchConfettiOnce(`${room.code}-${room.roundNumber}-${winner?.score || 0}`);

      const top3 = room.players.slice(0, 3);
      const order = top3.length === 3 ? [top3[1], top3[0], top3[2]] : top3;
      $('tvPodiumGrid').innerHTML = order
        .map((p) => {
          const realPos = room.players.findIndex((x) => x.id === p.id) + 1;
          const posClass = realPos === 1 ? 'first' : realPos === 2 ? 'second' : 'third';
          const roleJoke =
            realPos === 1
              ? winnerTitle
              : realPos === 2
                ? secondTitles[seed % secondTitles.length]
                : thirdTitles[seed % thirdTitles.length];
          return `
            <div class="podium-place ${posClass}">
              <div class="mini-char-wrap">${buildMiniCharacterSvg(p.color, realPos, p.avatar)}</div>
              <span class="podium-rank-pill">#${realPos}</span>
              <strong>${escapeHtml(p.name)}</strong>
              <span class="podium-joke">${escapeHtml(roleJoke)}</span>
              <div class="podium-score">${p.score} pts</div>
              <small>${p.avgErrorPct !== null ? `Error medio ${p.avgErrorPct}%` : ''}${p.avgResponseSec !== null ? ` · ${p.avgResponseSec}s` : ''}</small>
            </div>`;
        })
        .join('');

      const fs = room.finalStats;
      if (fs && Array.isArray(fs.awards) && fs.awards.length) {
        $('tvAwardsSection').classList.remove('hidden');
        $('tvAwardsGrid').innerHTML = fs.awards
          .map(
            (a) => `
            <div class="award-card">
              <span class="award-title">${escapeHtml(a.title)}</span>
              <div class="award-player">
                <span class="player-dot" style="background:${a.color}"></span>
                <span>${escapeHtml(a.player)}</span>
              </div>
              <span class="award-detail">${escapeHtml(a.detail)}</span>
            </div>`
          )
          .join('');
      } else {
        $('tvAwardsSection').classList.add('hidden');
      }

      if (fs && fs.avgPrice > 0) {
        const op = room.settings.operation;
        $('tvMarketStatsBar').classList.remove('hidden');
        $('tvMarketStatsBar').innerHTML = `
          <div class="market-stat-cell">
            <span>Precio medio jugado</span>
            <strong>${formatEuro(fs.avgPrice, op)}</strong>
            <small>${fs.roundsPlayed} viviendas</small>
          </div>
          <div class="market-stat-cell">
            <span>Vivienda más cara</span>
            <strong>${fs.mostExpensive ? formatEuro(fs.mostExpensive.price, op) : '—'}</strong>
            <small>${escapeHtml(fs.mostExpensive?.title || '')}</small>
          </div>
          <div class="market-stat-cell">
            <span>Vivienda más barata</span>
            <strong>${fs.cheapest ? formatEuro(fs.cheapest.price, op) : '—'}</strong>
            <small>${escapeHtml(fs.cheapest?.title || '')}</small>
          </div>`;
      } else {
        $('tvMarketStatsBar').classList.add('hidden');
      }

      $('tvFinalList').innerHTML = room.players
        .map(
          (p, i) => `
          <li class="standing-row ${i === 0 ? 'top1' : ''}">
            <div class="standing-left">
              <span class="standing-rank">${i + 1}</span>
              <span class="player-dot" style="background:${p.color}"></span>
              <span>${escapeHtml(p.name)}</span>
            </div>
            <span>${p.avgErrorPct !== null ? `${p.avgErrorPct}% err · ` : ''}${p.avgResponseSec !== null ? `${p.avgResponseSec}s · ` : ''}<strong>${p.score} pts</strong></span>
          </li>`
        )
        .join('');
    }
  }

  function renderPriceScale(container, realPrice, entries, operation) {
    const validGuesses = entries.filter((e) => e.guess !== null).map((e) => e.guess);
    const allVals = [realPrice, ...validGuesses];
    const min = Math.min(...allVals) * 0.9;
    const max = Math.max(...allVals) * 1.1;
    const span = Math.max(max - min, 1);
    const pct = (v) => Math.max(2, Math.min(98, ((v - min) / span) * 100));

    const pins = entries
      .filter((e) => e.guess !== null)
      .map(
        (e) =>
          `<div class="scale-player-pin" style="left:${pct(e.guess)}%;background:${e.color}" title="${escapeHtml(e.name)}: ${formatEuro(e.guess, operation)}"></div>`
      )
      .join('');

    container.innerHTML = `
      <div class="scale-track">
        <div class="scale-real-pin" style="left:${pct(realPrice)}%">
          <span>Real ${formatEuro(realPrice, operation)}</span>
        </div>
        ${pins}
      </div>`;
  }

  function renderMobile(room) {
    const me = room.players.find((p) => p.id === state.playerId);
    if (!me) {
      showToast('Has sido desconectado de la sala.');
      switchView(null);
      return;
    }

    $('mobPlayerDot').style.background = me.color;
    $('mobPlayerName').textContent = me.name;
    $('mobPlayerScore').textContent = String(me.score);
    $('mobControllerTag').classList.toggle('hidden', !me.isController);

    $('mobLobby').classList.toggle('hidden', room.phase !== 'lobby');
    $('mobGuessing').classList.toggle('hidden', room.phase !== 'guessing');
    $('mobReveal').classList.toggle('hidden', room.phase !== 'reveal');
    $('mobFinished').classList.toggle('hidden', room.phase !== 'finished');

    if (room.phase === 'lobby') {
      const opText = room.settings.operation === 'rent' ? 'Alquiler' : 'Compra';
      const barrioText = room.settings.neighborhood && room.settings.neighborhood !== 'all' ? ` · ${room.settings.neighborhood}` : '';
      $('mobLobbyZone').textContent = `${room.settings.cityName} · ${room.settings.municipalityName}${barrioText} (${opText}, ${room.settings.roundsCount} rondas)`;
      $('mobLobbyPlayers').innerHTML = room.players
        .map(
          (p) => `
          <span class="mob-player-pill">
            <span class="player-dot" style="background:${p.color}"></span>
            ${escapeHtml(p.name)}
          </span>`
        )
        .join('');

      $('mobRemoteControls').classList.toggle('hidden', !me.isController);
      $('mobWaitingHostMsg').classList.toggle('hidden', me.isController);
      if (me.isController) {
        $('mobSelectCity').value = room.settings.cityId;
        populateMunicipalitySelect($('mobSelectMunicipality'), room.settings.cityId, true, $('mobMuniFilter').value);
        $('mobSelectMunicipality').value = room.settings.municipalityId;
        $('mobSelectOp').value = room.settings.operation;
        $('mobSelectRounds').value = String(room.settings.roundsCount);
        $('mobSpeedBonus').checked = Boolean(room.settings.speedBonus);
        $('mobSelectGameMode').value = room.settings.gameMode || 'classic';
        $('mobSelectPropFilter').value = room.settings.propertyFilter || 'all';
        $('mobFinalDouble').checked = Boolean(room.settings.finalDouble);
        $('mobExcludeAlerts').checked = Boolean(room.settings.excludeSpecialAlerts);
        const bKey = `${room.settings.cityId}|${room.settings.municipalityId}|${room.settings.operation}`;
        if (state.lastLoadedBarrioKey !== bKey) {
          state.lastLoadedBarrioKey = bKey;
          loadNeighborhoodsFor(room.settings.cityId, room.settings.municipalityId, room.settings.operation, room.settings.neighborhood || 'all');
        } else {
          $('mobSelectNeighborhood').value = room.settings.neighborhood || 'all';
        }
      }
    }

    if (room.phase === 'guessing' && room.currentListing) {
      const item = room.currentListing;
      const roundKey = `${room.code}-${room.roundNumber}-${item.id}`;
      if (state.lastRoundKey !== roundKey) {
        state.lastRoundKey = roundKey;
        state.mobLocalPhotoIdx = 0;
        configureMobileBetControls(room);
        // Volver a la pestaña de fotos al empezar ronda nueva
        [...$('mobPropTabs').querySelectorAll('[data-mob-tab]')].forEach((b) =>
          b.classList.toggle('active', b.dataset.mobTab === 'details')
        );
        $('mobTabDetails').classList.remove('hidden');
        $('mobTabMap').classList.add('hidden');
      }

      const photos = item.photos && item.photos.length ? item.photos : [fallbackPhotoSvg(item.title)];
      const safeIdx = Math.min(state.mobLocalPhotoIdx, photos.length - 1);
      setImgWithFallback($('mobMainPhoto'), photos[safeIdx], item.title);
      $('mobPhotoCounter').textContent = `${safeIdx + 1} / ${photos.length}`;

      $('mobRoundBadge').textContent = `Ronda ${room.roundNumber}/${room.totalRounds}`;
      $('mobPropTitle').textContent = item.title;
      $('mobPropUbication').textContent = `${item.ubication || item.neighborhood || item.municipalityName} · ${item.municipalityName}`;
      renderAlerts('mobAlertsBar', item.alerts);

      $('mobSpecsBar').innerHTML = `
        <div class="spec-cell"><strong>${item.m2} m²</strong><span>Superficie</span></div>
        <div class="spec-cell"><strong>${item.rooms === 0 ? 'Estudio' : item.rooms}</strong><span>Hab.</span></div>
        <div class="spec-cell"><strong>${item.baths}</strong><span>Baños</span></div>
        <div class="spec-cell"><strong>${escapeHtml(item.floor || 'Exterior')}</strong><span>Planta</span></div>
      `;
      $('mobFeaturesList').innerHTML = (item.features || [])
        .map((f) => `<span class="feature-chip">${escapeHtml(f)}</span>`)
        .join('');
      if (state.lastMobDescKey !== roundKey) {
        state.lastMobDescKey = roundKey;
        setupDescToggle('mobListingDesc', 'btnMobToggleDesc', item.description || '');
      }
      $('mobMapCaption').textContent = `Zona aproximada: ${item.ubication || item.neighborhood || item.municipalityName}, ${item.municipalityName}`;
      $('mobTvPhotoControls').classList.toggle('hidden', !me.isController);

      if (!$('mobTabMap').classList.contains('hidden')) {
        updateLeafletMap('mob', Number(item.lat) || 40.4168, Number(item.lng) || -3.7038, item.ubication || item.title);
      }

      const isDuelRound = room.settings.gameMode === 'duel' && Boolean(item.duelOptionB);
      if (isDuelRound) {
        $('mobDuelBtnSubA').textContent = `${item.municipalityName} · ${item.m2} m²`;
        $('mobDuelBtnSubB').textContent = `${item.duelOptionB.municipalityName} · ${item.duelOptionB.m2} m²`;
      }
      $('mobDuelFormWrap').classList.toggle('hidden', !isDuelRound || me.hasGuessed);
      $('mobGuessFormWrap').classList.toggle('hidden', isDuelRound || me.hasGuessed);
      $('mobGuessLockedWrap').classList.toggle('hidden', !me.hasGuessed);
      $('btnMobRevealNow').classList.toggle('hidden', !me.isController);

      const pending = room.players.filter((p) => !p.hasGuessed).length;
      $('mobLockedStatus').textContent =
        pending > 0 ? `Faltan ${pending} jugador(es) por enviar su apuesta...` : 'Revelando precio...';
    }

    if (room.phase === 'reveal' && room.lastRoundResults && room.currentListing) {
      const op = room.currentListing.operation;
      $('mobRevealRealPrice').textContent = formatEuro(room.lastRoundResults.realPrice, op);
      const myEntry = room.lastRoundResults.entries.find((e) => e.playerId === me.id);
      const myRank = room.players.findIndex((p) => p.id === me.id) + 1;

      if (myEntry && myEntry.guess !== null) {
        $('mobMyResultBox').innerHTML = `
          <div>Tu apuesta: <strong>${formatEuro(myEntry.guess, op)}</strong> (${myEntry.responseSec ?? '—'}s)</div>
          <div>Desviación: <strong>${myEntry.errorPct}%</strong> (${myEntry.badge})</div>
          <div>Puntos ganados: <strong>+${myEntry.roundPoints} pts</strong>${myEntry.speedPoints ? ` (+${myEntry.speedPoints} velocidad)` : ''} · Vas <strong>#${myRank}</strong></div>
        `;
      } else {
        $('mobMyResultBox').innerHTML = `<div>No llegaste a enviar apuesta en esta ronda. Vas <strong>#${myRank}</strong>.</div>`;
      }

      $('btnMobNextRound').classList.toggle('hidden', !me.isController);
      $('btnMobNextRound').textContent =
        room.roundNumber >= room.totalRounds ? 'Ver podio final en TV' : 'Siguiente piso en TV';
      $('mobRevealWaitMsg').classList.toggle('hidden', me.isController);
    }

    if (room.phase === 'finished') {
      const myRank = room.players.findIndex((p) => p.id === me.id) + 1;
      const myAwards = (room.finalStats?.awards || []).filter((a) => a.player === me.name);
      $('mobFinalSummary').innerHTML = `
        <div style="width:76px;height:76px;margin:0 auto 8px">${buildMiniCharacterSvg(me.color, myRank, me.avatar)}</div>
        <p>Has terminado en la posición <strong>#${myRank}</strong> con <strong>${me.score} puntos</strong>.</p>
        ${me.avgErrorPct !== null ? `<p>Error medio: <strong>${me.avgErrorPct}%</strong> · Tiempo medio: <strong>${me.avgResponseSec ?? '—'}s</strong></p>` : ''}
        ${myAwards.length ? `<p>Premios: <strong>${myAwards.map((a) => escapeHtml(a.title)).join(', ')}</strong></p>` : ''}
      `;
      $('btnMobPlayAgain').classList.toggle('hidden', !me.isController);
    }
  }

  // Delegación de eventos para expulsar y miniaturas TV
  $('tvPlayerSlots').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-kick]');
    if (!btn) return;
    socket.emit('room:kick', { code: state.roomCode, playerId: btn.dataset.kick });
  });

  $('tvPhotoThumbs').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-photo-idx]');
    if (!btn) return;
    socket.emit('game:photo', { code: state.roomCode, index: Number(btn.dataset.photoIdx) });
  });

  // --- MODAL DIRECCIÓN / CATASTRO + TASACIÓN AVM ---
  $('btnOpenCatastro').addEventListener('click', () => {
    $('modalCatastro').showModal();
    $('btnCatPlayNow').disabled = !state.roomCode;
    $('btnCatPlayNow').textContent = state.roomCode
      ? 'Jugar esta vivienda ahora en la sala'
      : 'Crea o únete a una sala para lanzarla ya';
  });

  function collectCatastroExtras() {
    return {
      condition: $('catCondition').value,
      elevator: $('catExtElevator').checked ? true : undefined,
      garage: $('catExtGarage').checked,
      terrace: $('catExtTerrace').checked,
      pool: $('catExtPool').checked
    };
  }

  function renderCatastroResult(data) {
    state.lastCatastroData = data;
    $('catResultPanel').classList.remove('hidden');
    $('catResAddress').textContent = data.address || data.municipalityName;
    $('catResRC').textContent = data.refCat ? `RC: ${data.refCat}` : 'Sin RC';
    $('catResSpecs').textContent = `${data.m2} m² · ${data.floor || 'Exterior'} · ${data.yearBuilt ? 'Año ' + data.yearBuilt : 'Año N/D'} · ${data.use || 'Residencial'}`;
    $('catOverrideM2').value = data.m2 || 90;

    // Selector de puertas/plantas si el edificio tiene división horizontal
    if (Array.isArray(data.units) && data.units.length > 1) {
      $('catUnitSelectWrap').classList.remove('hidden');
      $('catUnitSelect').innerHTML = data.units
        .map((u) => `<option value="${u.refCat}" ${u.refCat === data.refCat ? 'selected' : ''}>${escapeHtml(u.label)}</option>`)
        .join('');
    } else {
      $('catUnitSelectWrap').classList.add('hidden');
    }

    const op = data.operation || 'sale';
    $('catAvmPrice').textContent = formatEuro(data.estimatedPrice, op);
    $('catAvmConfidence').textContent = `Fiabilidad ${data.confidenceScore || 75}%`;
    $('catAvmRange').textContent = `Rango: ${formatEuro(data.minPrice, op)} - ${formatEuro(data.maxPrice, op)}`;
    $('catAvmBreakdown').innerHTML = (data.breakdown || [])
      .map((line) => `<li>${escapeHtml(line)}</li>`)
      .join('');
    $('catSecretComps').textContent = `${data.usedCompsCount || 0} testigos reales (${data.nearbyCount1km || 0} a <1 km) · Fiabilidad ${data.confidenceScore || 75}%`;

    updateCatastroPriceVisibility();
  }

  function updateCatastroPriceVisibility() {
    const hidden = $('catHidePrice').checked;
    $('catValuationBox').classList.toggle('hidden', hidden);
    $('catSecretNotice').classList.toggle('hidden', !hidden);
  }

  $('catHidePrice').addEventListener('change', updateCatastroPriceVisibility);

  async function runCatastroLookup({ query, refCat, m2Override } = {}) {
    const btn = $('btnCatLookup');
    const origText = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Consultando Catastro...';
    try {
      const res = await fetch('/api/catastro/lookup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: query !== undefined ? query : $('catQueryInput').value.trim(),
          refCat,
          operation: $('catOperation').value,
          m2Override,
          extras: collectCatastroExtras()
        })
      }).then((r) => r.json());

      if (!res.ok) {
        showToast(res.error || 'No se pudo consultar el Catastro.');
        return;
      }
      renderCatastroResult(res.data);
    } catch (err) {
      showToast('Error consultando Catastro: ' + err.message);
    } finally {
      btn.disabled = false;
      btn.textContent = origText;
    }
  }

  $('formCatastroLookup').addEventListener('submit', (e) => {
    e.preventDefault();
    runCatastroLookup({});
  });

  $('catUnitSelect').addEventListener('change', (e) => {
    runCatastroLookup({ query: '', refCat: e.target.value });
  });

  $('btnCatRecalc').addEventListener('click', () => {
    if (!state.lastCatastroData) return;
    runCatastroLookup({
      query: state.lastCatastroData.refCat ? '' : $('catQueryInput').value.trim(),
      refCat: state.lastCatastroData.refCat || undefined,
      m2Override: Number($('catOverrideM2').value) || undefined
    });
  });

  function buildCatastroOverrides() {
    return {
      operation: $('catOperation').value,
      m2: Number($('catOverrideM2').value) || undefined,
      customPrice: Number($('catCustomPrice').value) || undefined,
      photoUrl: $('catPhotoUrl').value.trim() || undefined,
      extras: collectCatastroExtras()
    };
  }

  $('btnCatPlayNow').addEventListener('click', () => {
    if (!state.roomCode || !state.lastCatastroData) {
      showToast('Crea una sala primero y consulta una vivienda.');
      return;
    }
    socket.emit(
      'game:playCustom',
      {
        code: state.roomCode,
        catastroData: state.lastCatastroData,
        overrides: buildCatastroOverrides()
      },
      (res) => {
        if (res && res.error) {
          showToast(res.error);
          return;
        }
        $('modalCatastro').close();
        showToast('Vivienda lanzada en directo en la sala.');
      }
    );
  });

  $('btnCatSaveDeck').addEventListener('click', async () => {
    if (!state.lastCatastroData) return;
    const res = await fetch('/api/catastro/save', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        catastroData: state.lastCatastroData,
        overrides: buildCatastroOverrides()
      })
    }).then((r) => r.json());
    if (res.ok) {
      updateCustomListingsBadge(res.totalCount);
      showToast('Vivienda guardada en el mazo.');
    } else {
      showToast(res.error || 'No se pudo guardar.');
    }
  });

  // --- MODALES (IMPORTAR IDEALISTA & CHROMECAST/TAILSCALE) ---
  $('btnOpenImport').addEventListener('click', () => {
    $('modalImport').showModal();
    loadSavedListings();
  });

  $('btnOpenCastHelp').addEventListener('click', () => {
    $('modalCastHelp').showModal();
  });

  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => $(btn.dataset.closeModal).close());
  });

  $('btnFullscreen').addEventListener('click', () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  });

  $('btnHome').addEventListener('click', () => {
    state.roomCode = null;
    state.room = null;
    switchView(null);
  });

  // Tabs del modal de importación
  document.querySelectorAll('[data-import-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('[data-import-tab]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      const tab = btn.dataset.importTab;
      $('tabBookmarklet').classList.toggle('hidden', tab !== 'bookmarklet');
      $('tabManual').classList.toggle('hidden', tab !== 'manual');
      $('tabJson').classList.toggle('hidden', tab !== 'json');
      $('tabSaved').classList.toggle('hidden', tab !== 'saved');
      if (tab === 'saved') loadSavedListings();
    });
  });

  $('btnCopyBookmarklet').addEventListener('click', async () => {
    const code = $('bookmarkletLink').getAttribute('href');
    try {
      await navigator.clipboard.writeText(code);
      showToast('Código del bookmarklet copiado.');
    } catch {
      showToast('Copia manualmente el enlace del botón.');
    }
  });

  $('manCity').addEventListener('change', (e) => {
    populateMunicipalitySelect($('manMuni'), e.target.value, false);
  });

  $('tabManual').addEventListener('submit', async (e) => {
    e.preventDefault();
    const cityId = $('manCity').value;
    const muniId = $('manMuni').value;
    const city = state.cities.find((c) => c.id === cityId);
    const muni = city?.municipalities.find((m) => m.id === muniId);
    const payload = {
      title: $('manTitle').value.trim(),
      price: Number($('manPrice').value),
      cityId,
      cityName: city?.name || '',
      municipalityId: muniId,
      municipalityName: muni?.name || '',
      m2: Number($('manM2').value) || 85,
      rooms: Number($('manRooms').value) || 2,
      operation: $('manOp').value,
      photos: $('manPhoto').value.trim() ? [$('manPhoto').value.trim()] : [],
      url: $('manUrl').value.trim() || null
    };
    const res = await fetch('/api/import/idealista', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }).then((r) => r.json());
    updateCustomListingsBadge(res.totalCount);
    showToast(`Anuncio guardado (${res.totalCount} en total).`);
    $('tabManual').reset();
  });

  $('btnSubmitJson').addEventListener('click', async () => {
    try {
      const parsed = JSON.parse($('jsonImportArea').value);
      const res = await fetch('/api/import/idealista', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: Array.isArray(parsed) ? parsed : [parsed] })
      }).then((r) => r.json());
      updateCustomListingsBadge(res.totalCount);
      $('jsonImportArea').value = '';
      showToast(`Importados ${res.addedCount} anuncios reales.`);
    } catch {
      showToast('El JSON no es válido. Revísalo e inténtalo de nuevo.');
    }
  });

  async function loadSavedListings() {
    const res = await fetch('/api/custom-listings').then((r) => r.json());
    const items = res.items || [];
    updateCustomListingsBadge(items.length);
    if (!items.length) {
      $('savedListingsList').innerHTML =
        '<p class="helper-note">Todavía no has importado anuncios propios. Usa el Bookmarklet o añade uno manualmente.</p>';
      return;
    }
    $('savedListingsList').innerHTML = items
      .map(
        (it) => `
        <div class="saved-item">
          <div>
            <strong>${escapeHtml(it.title)}</strong>
            <div class="helper-note">${escapeHtml(it.municipalityName)} · ${it.m2} m² · ${formatEuro(it.price, it.operation)}</div>
          </div>
          <button type="button" class="btn btn-ghost btn-sm" data-del-listing="${it.id}">Borrar</button>
        </div>`
      )
      .join('');
  }

  $('savedListingsList').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-del-listing]');
    if (!btn) return;
    await fetch(`/api/custom-listings/${btn.dataset.delListing}`, { method: 'DELETE' });
    loadSavedListings();
  });

  // --- EVENTOS SOCKET.IO ---
  socket.on('room:state', (roomState) => {
    const prevPhase = state.lastPhase;
    const prevGuessed = state.lastGuessedCount;
    const nextGuessed = (roomState.players || []).filter((p) => p.hasGuessed).length;

    state.room = roomState;
    state.lastPhase = roomState.phase;
    state.lastGuessedCount = nextGuessed;

    if (state.role === 'tv') {
      if (roomState.phase === 'guessing' && prevPhase === 'guessing' && nextGuessed > prevGuessed) {
        playSoundCue('guess');
      } else if (roomState.phase === 'reveal' && prevPhase !== 'reveal') {
        playSoundCue('reveal');
      } else if (roomState.phase === 'finished' && prevPhase !== 'finished') {
        playSoundCue('podium');
      }
    }
    renderRoom();
  });

  socket.on('room:reaction', ({ name, color, text }) => {
    if (state.role !== 'tv') return;
    const feed = $('tvReactionsFeed');
    const el = document.createElement('div');
    el.className = 'reaction-bubble';
    el.innerHTML = `<span class="player-dot" style="background:${color}"></span><span><strong>${escapeHtml(name)}:</strong> ${escapeHtml(text)}</span>`;
    feed.appendChild(el);
    setTimeout(() => el.remove(), 3200);
  });

  socket.on('connect', () => {
    // Reconexión automática si el móvil se bloqueó o cambió de red
    if (state.role === 'mobile' && state.roomCode && state.playerId) {
      const lastName = localStorage.getItem('pj_last_name') || 'Jugador';
      socket.emit('room:join', { code: state.roomCode, name: lastName, playerId: state.playerId }, (res) => {
        if (res && res.ok) {
          state.room = res.state;
          renderRoom();
        }
      });
    } else if (state.role === 'tv' && state.roomCode) {
      socket.emit('room:watch', { code: state.roomCode }, (res) => {
        if (res && res.ok) {
          state.room = res.state;
          renderRoom();
        }
      });
    }
  });

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // --- DETECCIÓN DE URL DIRECTA (/join/XXXX) ---
  function handleDeepLink() {
    const match = window.location.pathname.match(/^\/join\/([A-Za-z0-9]{4})$/);
    const savedName = localStorage.getItem('pj_last_name');
    if (savedName) $('inputJoinName').value = savedName;
    const savedAvatar = localStorage.getItem('pj_last_avatar');
    if (savedAvatar) {
      state.selectedAvatar = savedAvatar;
      [...$('avatarPicker').querySelectorAll('[data-avatar]')].forEach((b) =>
        b.classList.toggle('active', b.dataset.avatar === savedAvatar)
      );
    }
    if (match) {
      $('inputJoinCode').value = match[1].toUpperCase();
      $('inputJoinName').focus();
    }
  }

  // --- RETO DIARIO (1 JUGADOR · ESTILO WORDLE) ---
  const dailyState = { dateKey: '', listings: [], idx: 0, totalScore: 0, squares: [] };

  $('btnOpenDailyChallenge').addEventListener('click', async () => {
    $('modalDaily').showModal();
    $('dailyLoading').classList.remove('hidden');
    $('dailyPlayArea').classList.add('hidden');
    $('dailyFinishedArea').classList.add('hidden');
    try {
      const data = await fetch('/api/daily-challenge').then((r) => r.json());
      if (!data.ok || !data.listings?.length) throw new Error('Sin pisos diarios');
      dailyState.dateKey = data.dateKey;
      dailyState.listings = data.listings;
      dailyState.idx = 0;
      dailyState.totalScore = 0;
      dailyState.squares = [];
      $('dailyDateLabel').textContent = data.dateKey;
      $('dailyLoading').classList.add('hidden');

      const saved = localStorage.getItem(`tasador_daily_${data.dateKey}`);
      if (saved) {
        const prev = JSON.parse(saved);
        dailyState.totalScore = prev.totalScore;
        dailyState.squares = prev.squares;
        showDailyFinished();
        return;
      }
      $('dailyPlayArea').classList.remove('hidden');
      renderDailyRound();
    } catch {
      $('dailyLoading').textContent = 'No se pudo cargar el Reto Diario. Inténtalo de nuevo.';
    }
  });

  function renderDailyRound() {
    const it = dailyState.listings[dailyState.idx];
    $('dailyRoundBadge').textContent = `Piso ${dailyState.idx + 1} / ${dailyState.listings.length}`;
    $('dailyZone').textContent = `${it.cityName} · ${it.municipalityName}`;
    $('dailyScoreChip').textContent = `${dailyState.totalScore} pts`;
    setImgWithFallback($('dailyPhoto'), it.photos?.[0], it.title);
    $('dailyTitle').textContent = it.title;
    $('dailySpecs').innerHTML = `
      <div class="spec-cell"><strong>${it.m2} m²</strong><span>m²</span></div>
      <div class="spec-cell"><strong>${it.rooms}</strong><span>Hab.</span></div>
      <div class="spec-cell"><strong>${it.baths}</strong><span>Baños</span></div>
      <div class="spec-cell"><strong>${escapeHtml(it.floor || 'Ext.')}</strong><span>Planta</span></div>
    `;
    $('dailyGuessInput').value = '';
    $('dailyGuessInput').disabled = false;
    $('btnDailySubmit').disabled = false;
    $('dailyFeedback').classList.add('hidden');
    $('btnDailyNext').classList.add('hidden');
  }

  $('btnDailySubmit').addEventListener('click', () => {
    const it = dailyState.listings[dailyState.idx];
    const guess = Number($('dailyGuessInput').value);
    if (!Number.isFinite(guess) || guess <= 0) {
      showToast('Introduce un precio válido.');
      return;
    }
    const errPct = (Math.abs(guess - it.price) / it.price) * 100;
    const pts = errPct <= 1 ? 1000 : Math.round(1000 * Math.exp(-3.0 * (Math.abs(guess - it.price) / it.price)));
    dailyState.totalScore += pts;
    const sq = errPct <= 8 ? '🟩' : errPct <= 22 ? '🟨' : '🟥';
    dailyState.squares.push(sq);

    $('dailyGuessInput').disabled = true;
    $('btnDailySubmit').disabled = true;
    $('dailyScoreChip').textContent = `${dailyState.totalScore} pts`;
    $('dailyFeedback').classList.remove('hidden');
    $('dailyFeedback').innerHTML = `Precio real: <strong>${formatEuro(it.price, 'sale')}</strong> · Error: <strong>${errPct.toFixed(1)}%</strong> · <strong>+${pts} pts</strong> ${sq}`;
    $('btnDailyNext').classList.remove('hidden');
    $('btnDailyNext').textContent = dailyState.idx + 1 >= dailyState.listings.length ? 'Ver resultado final' : 'Siguiente piso';
  });

  $('btnDailyNext').addEventListener('click', () => {
    dailyState.idx += 1;
    if (dailyState.idx >= dailyState.listings.length) {
      localStorage.setItem(`tasador_daily_${dailyState.dateKey}`, JSON.stringify({
        totalScore: dailyState.totalScore,
        squares: dailyState.squares
      }));
      showDailyFinished();
    } else {
      renderDailyRound();
    }
  });

  function showDailyFinished() {
    $('dailyPlayArea').classList.add('hidden');
    $('dailyFinishedArea').classList.remove('hidden');
    $('dailyFinalScore').textContent = `${dailyState.totalScore} / 5.000 pts`;
    $('dailyEmojiRow').textContent = dailyState.squares.join('');
    $('dailyFinalSummary').textContent = 'Mañana tendrás 5 pisos nuevos en toda España.';
  }

  $('btnDailyShare').addEventListener('click', async () => {
    const txt = `🏠 Tasador Diario (${dailyState.dateKey})\n${dailyState.squares.join('')} — ${dailyState.totalScore}/5.000 pts`;
    try {
      await navigator.clipboard.writeText(txt);
      showToast('Resultado copiado. ¡Pégalo en WhatsApp!');
    } catch {
      showToast(txt);
    }
  });

  // --- COMPROBACIÓN DE ACTUALIZACIONES (ANDROID TV) ---
  let updatePollHandle = null;

  async function checkAppUpdate(force = true, notifyIfUpToDate = false) {
    try {
      const data = await fetch(`/api/app-update${force ? '?force=1' : ''}`).then((r) => r.json());
      if (!data || !data.supported) return;
      $('btnCheckUpdateManual').classList.remove('hidden');
      renderUpdateBanner(data);
      if (notifyIfUpToDate && !data.updateAvailable) {
        showToast(`Tasador v${data.currentVersion} ya está actualizado.`);
      }
    } catch {
      // Silencioso fuera de Android TV
    }
  }

  $('btnCheckUpdateManual').addEventListener('click', () => checkAppUpdate(true, true));

  function renderUpdateBanner(data) {
    const banner = $('updateBanner');
    const titleEl = $('updateBannerTitle');
    const subEl = $('updateBannerSub');
    const btn = $('btnInstallUpdate');

    if (!data.updateAvailable && data.state !== 'downloading' && data.state !== 'installing') {
      banner.classList.add('hidden');
      return;
    }

    banner.classList.remove('hidden');
    titleEl.textContent = `Nueva versión de Tasador disponible: v${data.latestVersion} (actual: v${data.currentVersion})`;

    if (data.state === 'downloading') {
      subEl.textContent = `Descargando actualización... ${data.progress || 0}%`;
      btn.disabled = true;
      btn.textContent = `Descargando ${data.progress || 0}%`;
    } else if (data.state === 'installing') {
      subEl.textContent = 'Descarga completa. Confirma la instalación en la pantalla de tu TV.';
      btn.disabled = false;
      btn.textContent = 'Abrir instalador de nuevo';
      clearInterval(updatePollHandle);
    } else if (data.state === 'error' && data.error) {
      subEl.textContent = data.error;
      btn.disabled = false;
      btn.textContent = 'Reintentar actualización';
      clearInterval(updatePollHandle);
    } else {
      subEl.textContent = 'Pulsa para descargar e instalar la nueva versión directamente en tu Android TV.';
      btn.disabled = false;
      btn.textContent = `Actualizar a v${data.latestVersion}`;
    }
  }

  $('btnInstallUpdate').addEventListener('click', async () => {
    $('btnInstallUpdate').disabled = true;
    $('btnInstallUpdate').textContent = 'Iniciando descarga...';
    try {
      await fetch('/api/app-update/install', { method: 'POST' });
      clearInterval(updatePollHandle);
      updatePollHandle = setInterval(() => checkAppUpdate(false), 700);
    } catch {
      showToast('No se pudo iniciar la actualización.');
      $('btnInstallUpdate').disabled = false;
    }
  });

  $('btnDismissUpdate').addEventListener('click', () => {
    $('updateBanner').classList.add('hidden');
    clearInterval(updatePollHandle);
  });

  // --- MOTOR DE NAVEGACIÓN POR MANDO D-PAD PARA ANDROID TV ---
  const isAndroidTv = new URLSearchParams(window.location.search).get('autotv') === '1';
  if (isAndroidTv) {
    document.body.classList.add('android-tv');
  }

  let tvFocusedEl = null;
  let tvPickerOverlay = null;
  let tvPickerSelect = null;
  let tvPickerIndex = 0;

  function isElementVisible(el) {
    if (!el || el.disabled) return false;
    if (el.closest('.hidden')) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function getTvFocusables() {
    const openDialog = document.querySelector('dialog[open]');
    const root = openDialog || document.body;
    const selector = 'button:not(:disabled), select:not(:disabled), input[type="checkbox"]:not(:disabled), a[href]';
    return [...root.querySelectorAll(selector)]
      .filter((el) => !(isAndroidTv && el.id === 'btnHome'))
      .filter(isElementVisible);
  }

  function setTvFocus(el) {
    if (tvFocusedEl) tvFocusedEl.classList.remove('tv-focused');
    tvFocusedEl = el || null;
    if (tvFocusedEl) {
      tvFocusedEl.classList.add('tv-focused');
      tvFocusedEl.focus({ preventScroll: true });
      tvFocusedEl.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
    }
  }

  function openTvSelectPicker(selectEl) {
    closeTvSelectPicker();
    tvPickerSelect = selectEl;
    const opts = [...selectEl.options];
    tvPickerIndex = Math.max(0, selectEl.selectedIndex);

    const backdrop = document.createElement('div');
    backdrop.className = 'tv-picker-backdrop';
    const labelText = document.querySelector(`label[for="${selectEl.id}"]`)?.textContent || 'Seleccionar';
    backdrop.innerHTML = `
      <div class="tv-picker-panel">
        <div class="tv-picker-head">
          <h3>${escapeHtml(labelText)} (${opts.length})</h3>
          <span class="tv-picker-hint">▲▼ Mover · ◀▶ Saltar letra · OK Elegir · Atrás Cerrar</span>
        </div>
        <div class="tv-picker-list" id="tvPickerList">
          ${opts
            .map(
              (o, i) =>
                `<button type="button" class="tv-picker-item ${i === tvPickerIndex ? 'selected tv-focused' : ''}" data-pidx="${i}">${escapeHtml(o.textContent)}</button>`
            )
            .join('')}
        </div>
      </div>`;
    document.body.appendChild(backdrop);
    tvPickerOverlay = backdrop;
    updateTvPickerHighlight();
  }

  function updateTvPickerHighlight() {
    if (!tvPickerOverlay) return;
    const items = [...tvPickerOverlay.querySelectorAll('.tv-picker-item')];
    items.forEach((it, idx) => it.classList.toggle('tv-focused', idx === tvPickerIndex));
    items[tvPickerIndex]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function closeTvSelectPicker() {
    if (tvPickerOverlay) {
      tvPickerOverlay.remove();
      tvPickerOverlay = null;
      tvPickerSelect = null;
    }
  }

  function moveTvSpatialFocus(dir) {
    const candidates = getTvFocusables();
    if (!candidates.length) return;
    if (!tvFocusedEl || !candidates.includes(tvFocusedEl)) {
      const preferred =
        candidates.find((c) => c.id === 'btnInstallUpdate') ||
        candidates.find((c) => c.id === 'btnTvStartGame') ||
        candidates.find((c) => c.id === 'btnTvNextRound') ||
        candidates.find((c) => c.id === 'btnTvPlayAgain') ||
        candidates[0];
      setTvFocus(preferred);
      return;
    }

    const r0 = tvFocusedEl.getBoundingClientRect();
    const cx0 = r0.left + r0.width / 2;
    const cy0 = r0.top + r0.height / 2;

    let best = null;
    let bestScore = Infinity;

    for (const el of candidates) {
      if (el === tvFocusedEl) continue;
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const dx = cx - cx0;
      const dy = cy - cy0;

      if (dir === 'up' && dy >= -8) continue;
      if (dir === 'down' && dy <= 8) continue;
      if (dir === 'left' && dx >= -8) continue;
      if (dir === 'right' && dx <= 8) continue;

      const primary = dir === 'up' || dir === 'down' ? Math.abs(dy) : Math.abs(dx);
      const secondary = dir === 'up' || dir === 'down' ? Math.abs(dx) : Math.abs(dy);
      const score = primary + secondary * 2.4;
      if (score < bestScore) {
        bestScore = score;
        best = el;
      }
    }

    if (best) setTvFocus(best);
  }

  window.__tvKey = (key) => {
    // 1. Si el selector grande de Android TV está abierto (2 columnas + salto rápido por letra con Izq/Der)
    if (tvPickerOverlay && tvPickerSelect) {
      const opts = [...tvPickerSelect.options];
      const count = opts.length;
      if (key === 'up') {
        tvPickerIndex = tvPickerIndex >= 2 ? tvPickerIndex - 2 : Math.max(0, tvPickerIndex - 1);
        updateTvPickerHighlight();
      } else if (key === 'down') {
        tvPickerIndex = tvPickerIndex + 2 < count ? tvPickerIndex + 2 : Math.min(count - 1, tvPickerIndex + 1);
        updateTvPickerHighlight();
      } else if (key === 'left') {
        // Si estamos en columna derecha (impar) y hay pocas opciones, pasar a izquierda; si hay muchas, saltar a la letra anterior
        if (count > 20) {
          const curLetter = (opts[tvPickerIndex]?.textContent || '').trim().charAt(0).toUpperCase();
          let target = Math.max(0, tvPickerIndex - 1);
          while (target > 0 && (opts[target]?.textContent || '').trim().charAt(0).toUpperCase() === curLetter) target--;
          tvPickerIndex = target;
        } else {
          tvPickerIndex = (tvPickerIndex - 1 + count) % count;
        }
        updateTvPickerHighlight();
      } else if (key === 'right') {
        if (count > 20) {
          const curLetter = (opts[tvPickerIndex]?.textContent || '').trim().charAt(0).toUpperCase();
          let target = Math.min(count - 1, tvPickerIndex + 1);
          while (target < count - 1 && (opts[target]?.textContent || '').trim().charAt(0).toUpperCase() === curLetter) target++;
          tvPickerIndex = target;
        } else {
          tvPickerIndex = (tvPickerIndex + 1) % count;
        }
        updateTvPickerHighlight();
      } else if (key === 'ok') {
        const sel = tvPickerSelect;
        sel.selectedIndex = tvPickerIndex;
        sel.dispatchEvent(new Event('change', { bubbles: true }));
        closeTvSelectPicker();
        setTvFocus(sel);
      } else if (key === 'back') {
        const sel = tvPickerSelect;
        closeTvSelectPicker();
        setTvFocus(sel);
      }
      return;
    }

    // 2. Botón BACK cierra modales abiertos
    if (key === 'back') {
      const openDialog = document.querySelector('dialog[open]');
      if (openDialog) openDialog.close();
      return;
    }

    // 3. En ronda de apuesta, si el foco no está en un botón de la barra superior, Left/Right pasa fotos rápido
    if (
      (key === 'left' || key === 'right') &&
      state.room?.phase === 'guessing' &&
      !document.querySelector('dialog[open]') &&
      (!tvFocusedEl || tvFocusedEl.id === 'btnTvPrevPhoto' || tvFocusedEl.id === 'btnTvNextPhoto')
    ) {
      stepPhoto(key === 'right' ? 1 : -1);
      return;
    }

    if (key === 'up' || key === 'down' || key === 'left' || key === 'right') {
      moveTvSpatialFocus(key);
      return;
    }

    if (key === 'ok') {
      if (!tvFocusedEl || !isElementVisible(tvFocusedEl)) {
        moveTvSpatialFocus('down');
        return;
      }
      if (tvFocusedEl.tagName === 'SELECT') {
        openTvSelectPicker(tvFocusedEl);
      } else {
        tvFocusedEl.click();
      }
    }
  };

  loadInitialData();
  handleDeepLink();
  if (isAndroidTv) {
    const waitAndAutoCreate = () => {
      if (state.cities.length > 0 && state.networkInfo) {
        $('btnCreateRoom')?.click();
        setTimeout(() => {
          const startTarget = $('tvSelectCity') || $('btnTvStartGame');
          if (startTarget) setTvFocus(startTarget);
        }, 700);
      } else {
        setTimeout(waitAndAutoCreate, 200);
      }
    };
    waitAndAutoCreate();
  }
  setTimeout(() => {
    checkAppUpdate(true);
    if (isAndroidTv && (!tvFocusedEl || !isElementVisible(tvFocusedEl))) {
      moveTvSpatialFocus('down');
    }
  }, 2200);
})();
