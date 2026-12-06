package com.tasador.tv

import kotlinx.coroutines.*
import java.util.concurrent.ConcurrentHashMap
import kotlin.math.abs
import kotlin.math.exp
import kotlin.math.max
import kotlin.math.roundToInt
import kotlin.random.Random

class GameEngine(
    private val fotocasa: FotocasaClient,
    private val onBroadcast: (roomCode: String, state: Map<String, Any?>) -> Unit
) {
    companion object {
        const val MAX_PLAYERS = 20
        private val COLORS = listOf(
            "#B62682", "#1D4ED8", "#0F766E", "#C2410C", "#6D28D9",
            "#B45309", "#BE123C", "#0369A1", "#15803D", "#7E22CE",
            "#DC2626", "#0E7490", "#4D7C0F", "#A21CAF", "#EA580C",
            "#2563EB", "#047857", "#9333EA", "#CA8A04", "#E11D48"
        )
        private const val CODE_CHARS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"
    }

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    inner class Room(val code: String) {
        var phase: String = "lobby"
        val settings = RoomSettings()
        val players = mutableListOf<Player>()
        var deck = listOf<PropertyListing>()
        var currentRoundIndex: Int = -1
        val guesses = ConcurrentHashMap<String, Int>()
        var roundEndsAt: Long? = null
        var timerJob: Job? = null
        var lastRoundResults: RoundResults? = null
        var activePhotoIndex: Int = 0
    }

    private val rooms = ConcurrentHashMap<String, Room>()

    private fun generateCode(): String {
        var code: String
        do {
            code = (1..4).map { CODE_CHARS[Random.nextInt(CODE_CHARS.length)] }.joinToString("")
        } while (rooms.containsKey(code))
        return code
    }

    @Synchronized
    fun createRoom(): Room {
        val room = Room(generateCode())
        rooms[room.code] = room
        return room
    }

    fun getRoom(code: String?): Room? = code?.trim()?.uppercase()?.let { rooms[it] }

    @Synchronized
    fun updateSettings(code: String, cityId: String?, municipalityId: String?, operation: String?, rounds: Int?, timer: Int?) {
        val room = getRoom(code) ?: return
        if (!cityId.isNullOrBlank()) {
            room.settings.cityId = cityId
            val (city, _) = fotocasa.findLocation(cityId, municipalityId ?: "all")
            val valid = municipalityId == "all" || city.municipalities.any { it.id == municipalityId }
            room.settings.municipalityId = if (valid && municipalityId != null) municipalityId else city.municipalities.first().id
        } else if (!municipalityId.isNullOrBlank()) {
            room.settings.municipalityId = municipalityId
        }
        if (operation == "sale" || operation == "rent") room.settings.operation = operation
        if (rounds != null && rounds in 1..15) room.settings.roundsCount = rounds
        if (timer != null && timer in listOf(0, 20, 30, 45, 60)) room.settings.timerSeconds = timer
        broadcast(room)
    }

    @Synchronized
    fun joinPlayer(code: String, name: String, playerId: String?): Pair<Player?, String?> {
        val room = getRoom(code) ?: return null to "Sala no encontrada. Comprueba el código de 4 letras."
        val cleanName = name.trim().take(18)
        if (cleanName.isBlank()) return null to "Escribe tu nombre para unirte."

        if (!playerId.isNullOrBlank()) {
            val existing = room.players.firstOrNull { it.id == playerId }
            if (existing != null) {
                existing.connected = true
                existing.name = cleanName
                broadcast(room)
                return existing to null
            }
        }

        if (room.players.size >= MAX_PLAYERS) {
            return null to "La sala está llena (máximo $MAX_PLAYERS jugadores)."
        }

        val taken = room.players.any { it.name.equals(cleanName, ignoreCase = true) }
        val finalName = if (taken) "$cleanName ${room.players.size + 1}" else cleanName
        val player = Player(
            id = "p-${System.currentTimeMillis()}-${Random.nextInt(1000, 9999)}",
            name = finalName,
            color = COLORS[room.players.size % COLORS.size],
            isController = room.players.isEmpty()
        )
        room.players.add(player)
        broadcast(room)
        return player to null
    }

    @Synchronized
    fun kickPlayer(code: String, playerId: String) {
        val room = getRoom(code) ?: return
        room.players.removeAll { it.id == playerId }
        room.guesses.remove(playerId)
        if (room.players.isNotEmpty() && room.players.none { it.isController }) {
            room.players[0].isController = true
        }
        broadcast(room)
    }

    fun startGame(code: String): String? {
        val room = getRoom(code) ?: return "Sala no encontrada."
        synchronized(this) {
            if (room.players.isEmpty()) return "Espera a que se una al menos 1 jugador desde su móvil."
            room.timerJob?.cancel()
            room.players.forEach {
                it.score = 0
                it.stats.totalErrorPct = 0.0
                it.stats.guessesCount = 0
                it.stats.bestErrorPct = Double.POSITIVE_INFINITY
            }
        }
        val deck = fotocasa.fetchDeck(
            room.settings.cityId,
            room.settings.municipalityId,
            room.settings.operation,
            room.settings.roundsCount
        )
        synchronized(this) {
            room.deck = deck
            room.currentRoundIndex = -1
            room.lastRoundResults = null
            nextRoundLocked(room)
        }
        return null
    }

    @Synchronized
    fun nextRound(code: String) {
        val room = getRoom(code) ?: return
        nextRoundLocked(room)
    }

    private fun nextRoundLocked(room: Room) {
        room.timerJob?.cancel()
        room.currentRoundIndex += 1
        if (room.currentRoundIndex >= room.deck.size) {
            room.phase = "finished"
            room.roundEndsAt = null
            broadcast(room)
            return
        }
        room.phase = "guessing"
        room.guesses.clear()
        room.lastRoundResults = null
        room.activePhotoIndex = 0
        if (room.settings.timerSeconds > 0) {
            val ms = room.settings.timerSeconds * 1000L
            room.roundEndsAt = System.currentTimeMillis() + ms
            room.timerJob = scope.launch {
                delay(ms)
                revealRound(room.code)
            }
        } else {
            room.roundEndsAt = null
        }
        broadcast(room)
    }

    @Synchronized
    fun setPhotoIndex(code: String, index: Int) {
        val room = getRoom(code) ?: return
        val item = room.deck.getOrNull(room.currentRoundIndex) ?: return
        if (item.photos.isEmpty()) return
        room.activePhotoIndex = ((index % item.photos.size) + item.photos.size) % item.photos.size
        broadcast(room)
    }

    @Synchronized
    fun submitGuess(code: String, playerId: String, amount: Int): String? {
        val room = getRoom(code) ?: return "Sala no encontrada."
        if (room.phase != "guessing") return "No se aceptan apuestas ahora."
        if (amount <= 0) return "Introduce un precio mayor que 0 €."
        room.guesses[playerId] = amount

        val allDone = room.players.all { room.guesses.containsKey(it.id) }
        if (allDone) {
            revealRoundLocked(room)
        } else {
            broadcast(room)
        }
        return null
    }

    @Synchronized
    fun revealRound(code: String) {
        val room = getRoom(code) ?: return
        revealRoundLocked(room)
    }

    private fun revealRoundLocked(room: Room) {
        if (room.phase != "guessing") return
        room.timerJob?.cancel()
        room.phase = "reveal"
        room.roundEndsAt = null

        val listing = room.deck.getOrNull(room.currentRoundIndex) ?: return
        val realPrice = listing.price ?: 200000

        val entries = room.players.map { p ->
            val g = room.guesses[p.id]
            if (g == null) {
                GuessEntry(p.id, p.name, p.color, null, null, null, 0, 0, 0, "Sin apuesta")
            } else {
                val diff = g - realPrice
                val errPct = (abs(diff).toDouble() / realPrice.toDouble()) * 100.0
                val basePts = if (errPct <= 1.0) 1000 else (1000.0 * exp(-3.0 * (abs(diff).toDouble() / realPrice.toDouble()))).roundToInt()
                val badge = when {
                    errPct <= 1.0 -> "¡Clavado!"
                    errPct <= 5.0 -> "Casi exacto"
                    errPct <= 12.0 -> "Muy cerca"
                    errPct <= 25.0 -> "Buen ojo"
                    diff > 0 -> "Te pasaste"
                    else -> "Te quedaste corto"
                }
                p.stats.totalErrorPct += errPct
                p.stats.guessesCount += 1
                if (errPct < p.stats.bestErrorPct) p.stats.bestErrorPct = errPct
                GuessEntry(p.id, p.name, p.color, g, diff, (errPct * 10.0).roundToInt() / 10.0, basePts, 0, basePts, badge)
            }
        }

        val valid = entries.filter { it.guess != null }.sortedBy { it.errorPct }
        if (valid.size >= 2) {
            valid[0].bonusPoints = 50
            valid[0].roundPoints += 50
        }

        for (e in entries) {
            room.players.firstOrNull { it.id == e.playerId }?.let { it.score += e.roundPoints }
        }

        room.lastRoundResults = RoundResults(
            realPrice = realPrice,
            pricePerM2 = (realPrice.toDouble() / max(1, listing.m2)).roundToInt(),
            entries = entries.sortedByDescending { it.roundPoints }
        )
        broadcast(room)
    }

    @Synchronized
    fun returnToLobby(code: String) {
        val room = getRoom(code) ?: return
        room.timerJob?.cancel()
        room.phase = "lobby"
        room.currentRoundIndex = -1
        room.guesses.clear()
        room.lastRoundResults = null
        room.roundEndsAt = null
        broadcast(room)
    }

    fun serialize(room: Room): Map<String, Any?> {
        val rawListing = room.deck.getOrNull(room.currentRoundIndex)
        val listing = rawListing?.let {
            if (room.phase == "guessing") it.copy(price = null) else it
        }
        val (city, muni) = fotocasa.findLocation(room.settings.cityId, room.settings.municipalityId)
        val playersList = room.players.sortedByDescending { it.score }.map { p ->
            mapOf(
                "id" to p.id,
                "name" to p.name,
                "color" to p.color,
                "score" to p.score,
                "connected" to p.connected,
                "isController" to p.isController,
                "hasGuessed" to room.guesses.containsKey(p.id),
                "avgErrorPct" to if (p.stats.guessesCount > 0) ((p.stats.totalErrorPct / p.stats.guessesCount) * 10.0).roundToInt() / 10.0 else null,
                "bestErrorPct" to if (p.stats.bestErrorPct.isFinite()) (p.stats.bestErrorPct * 10.0).roundToInt() / 10.0 else null
            )
        }
        return mapOf(
            "code" to room.code,
            "phase" to room.phase,
            "maxPlayers" to MAX_PLAYERS,
            "settings" to mapOf(
                "cityId" to room.settings.cityId,
                "municipalityId" to room.settings.municipalityId,
                "cityName" to city.name,
                "municipalityName" to (muni?.name ?: "Todos los municipios"),
                "operation" to room.settings.operation,
                "roundsCount" to room.settings.roundsCount,
                "timerSeconds" to room.settings.timerSeconds
            ),
            "players" to playersList,
            "roundNumber" to (room.currentRoundIndex + 1),
            "totalRounds" to if (room.deck.isNotEmpty()) room.deck.size else room.settings.roundsCount,
            "roundEndsAt" to room.roundEndsAt,
            "activePhotoIndex" to room.activePhotoIndex,
            "currentListing" to listing,
            "lastRoundResults" to room.lastRoundResults,
            "serverNow" to System.currentTimeMillis()
        )
    }

    private fun broadcast(room: Room) {
        onBroadcast(room.code, serialize(room))
    }
}
