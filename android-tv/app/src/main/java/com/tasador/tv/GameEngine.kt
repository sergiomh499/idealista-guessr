package com.tasador.tv

import kotlinx.coroutines.*
import java.util.concurrent.ConcurrentHashMap
import kotlin.math.*
import kotlin.random.Random

class GameEngine(
    private val fotocasa: FotocasaClient,
    private val leaderboard: LeaderboardStore,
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

    data class GuessRecord(val value: Any, val elapsedMs: Long)

    inner class Room(val code: String) {
        var phase: String = "lobby"
        val settings = RoomSettings()
        val players = mutableListOf<Player>()
        var deck = listOf<PropertyListing>()
        var currentRoundIndex: Int = -1
        val guesses = ConcurrentHashMap<String, GuessRecord>()
        var roundStartedAt: Long = System.currentTimeMillis()
        var roundEndsAt: Long? = null
        var timerJob: Job? = null
        var lastRoundResults: RoundResults? = null
        var finalStats: Map<String, Any?>? = null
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
    fun updateSettings(
        code: String,
        cityId: String?,
        municipalityId: String?,
        neighborhood: String?,
        operation: String?,
        rounds: Int?,
        timer: Int?,
        speedBonus: Boolean?,
        gameMode: String?,
        finalDouble: Boolean?,
        excludeSpecialAlerts: Boolean?,
        propertyFilter: String?
    ) {
        val room = getRoom(code) ?: return
        if (!cityId.isNullOrBlank()) {
            room.settings.cityId = cityId
            if (cityId == "spain_random") {
                room.settings.municipalityId = "all"
                room.settings.neighborhood = "all"
            } else {
                val (city, _) = fotocasa.findLocation(cityId, municipalityId ?: "all")
                val valid = municipalityId == "all" || city.municipalities.any { it.id == municipalityId }
                room.settings.municipalityId = if (valid && municipalityId != null) municipalityId else city.municipalities.first().id
                room.settings.neighborhood = "all"
            }
        } else if (!municipalityId.isNullOrBlank()) {
            room.settings.municipalityId = municipalityId
            room.settings.neighborhood = "all"
        }
        if (neighborhood != null) room.settings.neighborhood = neighborhood.trim().ifBlank { "all" }
        if (operation == "sale" || operation == "rent") room.settings.operation = operation
        if (rounds != null && rounds in 1..15) room.settings.roundsCount = rounds
        if (timer != null && timer in listOf(0, 20, 30, 45, 60)) room.settings.timerSeconds = timer
        if (speedBonus != null) room.settings.speedBonus = speedBonus
        if (gameMode in listOf("classic", "no_overbid", "duel")) room.settings.gameMode = gameMode!!
        if (finalDouble != null) room.settings.finalDouble = finalDouble
        if (excludeSpecialAlerts != null) room.settings.excludeSpecialAlerts = excludeSpecialAlerts
        if (propertyFilter in listOf("all", "flats", "houses")) room.settings.propertyFilter = propertyFilter!!
        broadcast(room)
    }

    @Synchronized
    fun joinPlayer(code: String, name: String, playerId: String?, avatar: String?): Pair<Player?, String?> {
        val room = getRoom(code) ?: return null to "Sala no encontrada. Comprueba el código de 4 letras."
        val cleanName = name.trim().take(18)
        if (cleanName.isBlank()) return null to "Escribe tu nombre para unirte."
        val cleanAvatar = if (avatar in listOf("none", "casco", "gafas", "chistera", "boina", "gorra")) avatar!! else "none"

        if (!playerId.isNullOrBlank()) {
            val existing = room.players.firstOrNull { it.id == playerId }
            if (existing != null) {
                existing.connected = true
                existing.name = cleanName
                existing.avatar = cleanAvatar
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
            avatar = cleanAvatar,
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
                it.stats.totalSignedPct = 0.0
                it.stats.totalResponseMs = 0L
                it.stats.guessesCount = 0
                it.stats.bestErrorPct = Double.POSITIVE_INFINITY
                it.stats.bestRoundTitle = ""
                it.stats.worstErrorPct = -1.0
                it.stats.worstRoundTitle = ""
                it.stats.speedBonusTotal = 0
                it.stats.roundsWon = 0
            }
        }
        val isDuel = room.settings.gameMode == "duel"
        val needed = if (isDuel) room.settings.roundsCount * 2 else room.settings.roundsCount
        val rawDeck = if (room.settings.cityId == "spain_random") {
            fotocasa.fetchRandomSpainDeck(room.settings.operation, needed, room.settings.excludeSpecialAlerts, room.settings.propertyFilter)
        } else {
            fotocasa.fetchDeck(
                cityId = room.settings.cityId,
                municipalityId = room.settings.municipalityId,
                neighborhood = room.settings.neighborhood,
                operation = room.settings.operation,
                count = needed,
                excludeSpecialAlerts = room.settings.excludeSpecialAlerts,
                propertyFilter = room.settings.propertyFilter
            )
        }
        val finalDeck = if (isDuel) {
            val pairs = mutableListOf<PropertyListing>()
            var i = 0
            while (i + 1 < rawDeck.size && pairs.size < room.settings.roundsCount) {
                pairs.add(rawDeck[i].copy(duelOptionB = rawDeck[i + 1]))
                i += 2
            }
            pairs
        } else {
            rawDeck
        }
        synchronized(this) {
            room.deck = finalDeck
            room.currentRoundIndex = -1
            room.lastRoundResults = null
            room.finalStats = null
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
            room.finalStats = computeFinalStats(room)
            leaderboard.recordGame(room.players)
            broadcast(room)
            return
        }
        room.phase = "guessing"
        room.guesses.clear()
        room.lastRoundResults = null
        room.finalStats = null
        room.activePhotoIndex = 0
        room.roundStartedAt = System.currentTimeMillis()
        if (room.settings.timerSeconds > 0) {
            val ms = room.settings.timerSeconds * 1000L
            room.roundEndsAt = room.roundStartedAt + ms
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
    fun submitGuess(code: String, playerId: String, rawValue: Any): String? {
        val room = getRoom(code) ?: return "Sala no encontrada."
        if (room.phase != "guessing") return "No se aceptan apuestas ahora."
        val isDuel = room.settings.gameMode == "duel"
        val valueToStore: Any = if (isDuel) {
            val ch = rawValue.toString().trim().uppercase()
            if (ch != "A" && ch != "B") return "Elige la opción A o B."
            ch
        } else {
            val amount = rawValue.toString().toDoubleOrNull()?.roundToInt() ?: 0
            if (amount <= 0) return "Introduce un precio mayor que 0 €."
            amount
        }
        val elapsed = max(200L, System.currentTimeMillis() - room.roundStartedAt)
        room.guesses[playerId] = GuessRecord(valueToStore, elapsed)

        if (room.players.all { room.guesses.containsKey(it.id) }) {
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
        val isFinalDouble = room.settings.finalDouble && room.deck.size >= 2 && room.currentRoundIndex == room.deck.size - 1
        val mult = if (isFinalDouble) 2 else 1

        if (room.settings.gameMode == "duel" && listing.duelOptionB != null) {
            val priceA = listing.price ?: 200000
            val priceB = listing.duelOptionB.price ?: 200000
            val winnerSide = if (priceA >= priceB) "A" else "B"
            val entries = room.players.map { p ->
                val g = room.guesses[p.id]
                if (g == null) {
                    GuessEntry(p.id, p.name, p.color, null, null, null, null, 0, 0, 0, 0, "Sin voto")
                } else {
                    val respSec = ((g.elapsedMs / 100.0).roundToInt()) / 10.0
                    val correct = g.value.toString() == winnerSide
                    val basePts = if (correct) 1000 * mult else 0
                    val speedPts = if (correct && room.settings.speedBonus) {
                        val secs = if (room.settings.timerSeconds > 0) room.settings.timerSeconds else 30
                        val ratio = max(0.0, 1.0 - g.elapsedMs.toDouble() / (secs * 1000.0))
                        (100.0 * ratio.pow(1.2)).roundToInt() * mult
                    } else 0
                    p.stats.totalResponseMs += g.elapsedMs
                    p.stats.guessesCount += 1
                    p.stats.speedBonusTotal += speedPts
                    GuessEntry(
                        p.id, p.name, p.color, g.value.toString(), 0,
                        if (correct) 0.0 else 100.0, respSec, basePts, 0, speedPts, basePts + speedPts,
                        if (correct) "¡Acertó! (Opción $winnerSide)" else "Falló (votó ${g.value})"
                    )
                }
            }
            for (e in entries) {
                room.players.firstOrNull { it.id == e.playerId }?.let { it.score += e.roundPoints }
            }
            room.lastRoundResults = RoundResults(
                realPrice = max(priceA, priceB),
                pricePerM2 = (priceA.toDouble() / max(1, listing.m2)).roundToInt(),
                isFinalDouble = isFinalDouble,
                isDuel = true,
                priceA = priceA,
                priceB = priceB,
                winnerSide = winnerSide,
                entries = entries.sortedByDescending { it.roundPoints }
            )
            broadcast(room)
            return
        }

        val realPrice = listing.price ?: 200000

        val entries = room.players.map { p ->
            val g = room.guesses[p.id]
            if (g == null) {
                GuessEntry(p.id, p.name, p.color, null, null, null, null, 0, 0, 0, 0, "Sin apuesta")
            } else {
                val gAmt = (g.value as? Int) ?: 0
                val diff = gAmt - realPrice
                val errPct = (abs(diff).toDouble() / realPrice.toDouble()) * 100.0
                val signedPct = (diff.toDouble() / realPrice.toDouble()) * 100.0
                val respSec = ((g.elapsedMs / 100.0).roundToInt()) / 10.0
                val overbidZero = room.settings.gameMode == "no_overbid" && diff > 0

                var basePts = when {
                    overbidZero -> 0
                    errPct <= 1.0 -> 1000
                    else -> (1000.0 * exp(-3.0 * (abs(diff).toDouble() / realPrice.toDouble()))).roundToInt()
                }
                val badge = when {
                    overbidZero -> "¡Te pasaste! (Sin pasarse = 0)"
                    errPct <= 1.0 -> "¡CLAVADO! ¿Eres el dueño?"
                    errPct <= 5.0 -> "Ojo de tasador"
                    errPct <= 12.0 -> "Casi firmas las arras"
                    errPct <= 25.0 -> "Ni tan mal"
                    diff > 0 && errPct > 60.0 -> "¡Te flipaste, fondo buitre!"
                    diff > 0 -> "Precio de inmobiliaria cara"
                    errPct > 45.0 -> "Eso era en 2012, amigo"
                    else -> "Regateo agresivo"
                }

                var speedPts = 0
                if (!overbidZero && room.settings.speedBonus && errPct <= 30.0) {
                    speedPts = if (room.settings.timerSeconds > 0) {
                        val ratio = max(0.0, 1.0 - g.elapsedMs.toDouble() / (room.settings.timerSeconds * 1000.0))
                        (100.0 * ratio.pow(1.2)).roundToInt()
                    } else {
                        when {
                            respSec <= 10.0 -> 80
                            respSec <= 20.0 -> 50
                            respSec <= 35.0 -> 25
                            else -> 0
                        }
                    }
                }
                basePts *= mult
                speedPts *= mult

                p.stats.totalErrorPct += errPct
                p.stats.totalSignedPct += signedPct
                p.stats.totalResponseMs += g.elapsedMs
                p.stats.guessesCount += 1
                p.stats.speedBonusTotal += speedPts
                if (errPct < p.stats.bestErrorPct) {
                    p.stats.bestErrorPct = errPct
                    p.stats.bestRoundTitle = listing.title
                }
                if (errPct > p.stats.worstErrorPct) {
                    p.stats.worstErrorPct = errPct
                    p.stats.worstRoundTitle = listing.title
                }

                GuessEntry(
                    p.id, p.name, p.color, gAmt, diff,
                    (errPct * 10.0).roundToInt() / 10.0, respSec,
                    basePts, 0, speedPts, basePts + speedPts, badge
                )
            }
        }

        val valid = entries
            .filter { it.guess != null && !(room.settings.gameMode == "no_overbid" && (it.diff ?: 0) > 0) }
            .sortedBy { it.errorPct }
        if (valid.size >= 2) {
            valid[0].bonusPoints = if (isFinalDouble) 100 else 50
            valid[0].roundPoints += valid[0].bonusPoints
        }

        for (e in entries) {
            room.players.firstOrNull { it.id == e.playerId }?.let { it.score += e.roundPoints }
        }

        room.lastRoundResults = RoundResults(
            realPrice = realPrice,
            pricePerM2 = (realPrice.toDouble() / max(1, listing.m2)).roundToInt(),
            isFinalDouble = isFinalDouble,
            entries = entries.sortedByDescending { it.roundPoints }
        )
        broadcast(room)
    }

    private fun computeFinalStats(room: Room): Map<String, Any?> {
        val active = room.players.filter { it.stats.guessesCount > 0 }
        val ranked = room.players.sortedByDescending { it.score }
        val awards = mutableListOf<Map<String, Any>>()

        if (active.isNotEmpty()) {
            val sniper = active.minBy { it.stats.bestErrorPct }
            awards.add(mapOf(
                "id" to "sniper", "title" to "Tasador del Banco de España",
                "player" to sniper.name, "color" to sniper.color,
                "detail" to "${((sniper.stats.bestErrorPct * 10).roundToInt() / 10.0)}% de error en \"${sniper.stats.bestRoundTitle}\""
            ))
            val fastest = active.minBy { it.stats.totalResponseMs.toDouble() / it.stats.guessesCount }
            val avgSec = ((fastest.stats.totalResponseMs.toDouble() / fastest.stats.guessesCount / 100.0).roundToInt()) / 10.0
            awards.add(mapOf(
                "id" to "fastest", "title" to "Dedo de Arras",
                "player" to fastest.name, "color" to fastest.color,
                "detail" to "Señaliza en ${avgSec}s sin mirar humedades"
            ))
            val high = active.maxBy { it.stats.totalSignedPct / it.stats.guessesCount }
            val highAvg = high.stats.totalSignedPct / high.stats.guessesCount
            if (highAvg > 2.0) {
                awards.add(mapOf(
                    "id" to "optimist", "title" to "Inflador de Burbujas",
                    "player" to high.name, "color" to high.color,
                    "detail" to "+${((highAvg * 10).roundToInt() / 10.0)}% de media: le pondría \"con encanto\" a un zulo"
                ))
            }
            val low = active.minBy { it.stats.totalSignedPct / it.stats.guessesCount }
            val lowAvg = low.stats.totalSignedPct / low.stats.guessesCount
            if (lowAvg < -2.0) {
                awards.add(mapOf(
                    "id" to "bargain", "title" to "El de \"te doy 50k en mano\"",
                    "player" to low.name, "color" to low.color,
                    "detail" to "${((lowAvg * 10).roundToInt() / 10.0)}% por debajo: sigue creyendo que es 2013"
                ))
            }
            if (ranked.size >= 3) {
                val last = ranked.last()
                awards.add(mapOf(
                    "id" to "last", "title" to "Hipoteca a 99 años",
                    "player" to last.name, "color" to last.color,
                    "detail" to "Al menos no tendrá que pagar plusvalía hoy"
                ))
            }
        }

        val prices = room.deck.mapNotNull { it.price }.filter { it > 0 }
        val avgPrice = if (prices.isNotEmpty()) prices.average().roundToInt() else 0
        val sortedDeck = room.deck.filter { (it.price ?: 0) > 0 }.sortedBy { it.price }
        return mapOf(
            "awards" to awards,
            "avgPrice" to avgPrice,
            "cheapest" to sortedDeck.firstOrNull()?.let { mapOf("title" to it.title, "price" to it.price) },
            "mostExpensive" to sortedDeck.lastOrNull()?.let { mapOf("title" to it.title, "price" to it.price) },
            "roundsPlayed" to room.deck.size
        )
    }

    @Synchronized
    fun returnToLobby(code: String) {
        val room = getRoom(code) ?: return
        room.timerJob?.cancel()
        room.phase = "lobby"
        room.currentRoundIndex = -1
        room.guesses.clear()
        room.lastRoundResults = null
        room.finalStats = null
        room.roundEndsAt = null
        broadcast(room)
    }

    fun serialize(room: Room): Map<String, Any?> {
        val rawListing = room.deck.getOrNull(room.currentRoundIndex)
        val listing = rawListing?.let {
            if (room.phase == "guessing") it.copy(price = null, duelOptionB = it.duelOptionB?.copy(price = null)) else it
        }
        val isSpainRandom = room.settings.cityId == "spain_random"
        val (cityNameStr, muniNameStr) = if (isSpainRandom) {
            "España Aleatoria" to "52 provincias"
        } else {
            val (city, muni) = fotocasa.findLocation(room.settings.cityId, room.settings.municipalityId)
            city.name to (muni?.name ?: "Todos los municipios")
        }
        val playersList = room.players.sortedByDescending { it.score }.map { p ->
            mapOf(
                "id" to p.id,
                "name" to p.name,
                "avatar" to p.avatar,
                "color" to p.color,
                "score" to p.score,
                "connected" to p.connected,
                "isController" to p.isController,
                "hasGuessed" to room.guesses.containsKey(p.id),
                "avgErrorPct" to if (p.stats.guessesCount > 0) ((p.stats.totalErrorPct / p.stats.guessesCount) * 10.0).roundToInt() / 10.0 else null,
                "avgResponseSec" to if (p.stats.guessesCount > 0) ((p.stats.totalResponseMs.toDouble() / p.stats.guessesCount / 100.0).roundToInt()) / 10.0 else null,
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
                "neighborhood" to room.settings.neighborhood,
                "cityName" to cityNameStr,
                "municipalityName" to muniNameStr,
                "operation" to room.settings.operation,
                "roundsCount" to room.settings.roundsCount,
                "timerSeconds" to room.settings.timerSeconds,
                "speedBonus" to room.settings.speedBonus,
                "gameMode" to room.settings.gameMode,
                "finalDouble" to room.settings.finalDouble,
                "excludeSpecialAlerts" to room.settings.excludeSpecialAlerts,
                "propertyFilter" to room.settings.propertyFilter
            ),
            "players" to playersList,
            "roundNumber" to (room.currentRoundIndex + 1),
            "totalRounds" to if (room.deck.isNotEmpty()) room.deck.size else room.settings.roundsCount,
            "roundEndsAt" to room.roundEndsAt,
            "activePhotoIndex" to room.activePhotoIndex,
            "currentListing" to listing,
            "lastRoundResults" to room.lastRoundResults,
            "finalStats" to room.finalStats,
            "serverNow" to System.currentTimeMillis()
        )
    }

    private fun broadcast(room: Room) {
        onBroadcast(room.code, serialize(room))
    }
}
