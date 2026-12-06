const fs = require('fs');
const path = require('path');

const HISTORY_FILE = path.join(__dirname, '..', 'data', 'leaderboard.json');

function loadLeaderboard() {
  try {
    if (!fs.existsSync(HISTORY_FILE)) return { gamesTotal: 0, players: {} };
    const parsed = JSON.parse(fs.readFileSync(HISTORY_FILE, 'utf8'));
    return {
      gamesTotal: Number(parsed.gamesTotal) || 0,
      players: parsed.players && typeof parsed.players === 'object' ? parsed.players : {}
    };
  } catch {
    return { gamesTotal: 0, players: {} };
  }
}

function saveLeaderboard(data) {
  fs.mkdirSync(path.dirname(HISTORY_FILE), { recursive: true });
  fs.writeFileSync(HISTORY_FILE, JSON.stringify(data, null, 2), 'utf8');
}

function recordCompletedGame(players) {
  if (!Array.isArray(players) || players.length === 0) return;
  const db = loadLeaderboard();
  db.gamesTotal += 1;

  const sorted = [...players].sort((a, b) => b.score - a.score);
  const topScore = sorted[0]?.score || 0;

  for (const p of sorted) {
    const key = String(p.name || '').trim().toLowerCase();
    if (!key) continue;
    const prev = db.players[key] || {
      name: p.name,
      avatar: p.avatar || 'none',
      color: p.color || '#B62682',
      gamesPlayed: 0,
      wins: 0,
      totalScore: 0,
      bestScore: 0,
      bestErrorPct: null
    };

    prev.name = p.name;
    if (p.avatar) prev.avatar = p.avatar;
    if (p.color) prev.color = p.color;
    prev.gamesPlayed += 1;
    if (topScore > 0 && p.score === topScore) prev.wins += 1;
    prev.totalScore += p.score;
    if (p.score > prev.bestScore) prev.bestScore = p.score;
    if (
      p.stats &&
      Number.isFinite(p.stats.bestErrorPct) &&
      (prev.bestErrorPct === null || p.stats.bestErrorPct < prev.bestErrorPct)
    ) {
      prev.bestErrorPct = Number(p.stats.bestErrorPct.toFixed(1));
    }

    db.players[key] = prev;
  }

  saveLeaderboard(db);
}

function getLeaderboardSummary() {
  const db = loadLeaderboard();
  const list = Object.values(db.players)
    .map((p) => ({
      ...p,
      avgScore: p.gamesPlayed > 0 ? Math.round(p.totalScore / p.gamesPlayed) : 0
    }))
    .sort((a, b) => b.wins - a.wins || b.bestScore - a.bestScore || b.avgScore - a.avgScore)
    .slice(0, 30);
  return { gamesTotal: db.gamesTotal, players: list };
}

function resetLeaderboard() {
  saveLeaderboard({ gamesTotal: 0, players: {} });
  return { gamesTotal: 0, players: [] };
}

module.exports = {
  recordCompletedGame,
  getLeaderboardSummary,
  resetLeaderboard
};
