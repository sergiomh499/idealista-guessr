package com.tasador.tv

import android.content.Context
import com.google.gson.Gson
import com.google.gson.reflect.TypeToken
import java.io.File
import kotlin.math.roundToInt

class LeaderboardStore(context: Context) {
    private val gson = Gson()
    private val file = File(context.filesDir, "leaderboard.json")

    data class StoredPlayer(
        var name: String,
        var avatar: String = "none",
        var color: String = "#B62682",
        var gamesPlayed: Int = 0,
        var wins: Int = 0,
        var totalScore: Int = 0,
        var bestScore: Int = 0,
        var bestErrorPct: Double? = null
    )

    data class StoredDb(
        var gamesTotal: Int = 0,
        var players: MutableMap<String, StoredPlayer> = mutableMapOf()
    )

    @Synchronized
    private fun load(): StoredDb {
        return try {
            if (!file.exists()) return StoredDb()
            val type = object : TypeToken<StoredDb>() {}.type
            gson.fromJson(file.readText(), type) ?: StoredDb()
        } catch (_: Exception) {
            StoredDb()
        }
    }

    @Synchronized
    private fun save(db: StoredDb) {
        runCatching { file.writeText(gson.toJson(db)) }
    }

    @Synchronized
    fun recordGame(players: List<Player>) {
        if (players.isEmpty()) return
        val db = load()
        db.gamesTotal += 1
        val sorted = players.sortedByDescending { it.score }
        val topScore = sorted.firstOrNull()?.score ?: 0

        for (p in sorted) {
            val key = p.name.trim().lowercase()
            if (key.isBlank()) continue
            val prev = db.players[key] ?: StoredPlayer(name = p.name, avatar = p.avatar, color = p.color)
            prev.name = p.name
            prev.avatar = p.avatar
            prev.color = p.color
            prev.gamesPlayed += 1
            if (topScore > 0 && p.score == topScore) prev.wins += 1
            prev.totalScore += p.score
            if (p.score > prev.bestScore) prev.bestScore = p.score
            if (p.stats.bestErrorPct.isFinite()) {
                val rounded = (p.stats.bestErrorPct * 10.0).roundToInt() / 10.0
                if (prev.bestErrorPct == null || rounded < prev.bestErrorPct!!) {
                    prev.bestErrorPct = rounded
                }
            }
            db.players[key] = prev
        }
        save(db)
    }

    @Synchronized
    fun getSummary(): Map<String, Any> {
        val db = load()
        val list = db.players.values
            .map { p ->
                mapOf(
                    "name" to p.name,
                    "avatar" to p.avatar,
                    "color" to p.color,
                    "gamesPlayed" to p.gamesPlayed,
                    "wins" to p.wins,
                    "bestScore" to p.bestScore,
                    "avgScore" to if (p.gamesPlayed > 0) (p.totalScore.toDouble() / p.gamesPlayed).roundToInt() else 0,
                    "bestErrorPct" to p.bestErrorPct
                )
            }
            .sortedWith(compareByDescending<Map<String, Any?>> { (it["wins"] as Int) }.thenByDescending { (it["bestScore"] as Int) })
            .take(30)
        return mapOf("gamesTotal" to db.gamesTotal, "players" to list)
    }

    @Synchronized
    fun reset(): Map<String, Any> {
        save(StoredDb())
        return mapOf("gamesTotal" to 0, "players" to emptyList<Any>())
    }
}
