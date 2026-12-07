package com.tasador.tv

data class MunicipalityInfo(
    val id: String,
    val name: String,
    val ineCode: Int,
    val avgSaleM2: Double,
    val avgRentM2: Double
)

data class CityInfo(
    val id: String,
    val name: String,
    val provinceIne: Int,
    val municipalities: List<MunicipalityInfo>
)

data class AlertBadge(
    val type: String,
    val label: String
)

data class RoomSettings(
    var cityId: String = "madrid",
    var municipalityId: String = "madrid-capital-28079",
    var neighborhood: String = "all",
    var operation: String = "sale",
    var roundsCount: Int = 5,
    var timerSeconds: Int = 60,
    var speedBonus: Boolean = true,
    var gameMode: String = "classic",
    var finalDouble: Boolean = true,
    var excludeSpecialAlerts: Boolean = false,
    var propertyFilter: String = "all"
)

data class PropertyListing(
    val id: String,
    val title: String,
    val propertyType: String,
    val cityName: String,
    val municipalityName: String,
    val neighborhood: String,
    val ubication: String,
    val lat: Double,
    val lng: Double,
    val operation: String,
    val price: Int?,
    val m2: Int,
    val rooms: Int,
    val baths: Int,
    val floor: String,
    val features: List<String>,
    val alerts: List<AlertBadge> = emptyList(),
    val description: String,
    val photos: List<String>,
    val source: String,
    val sourceLabel: String,
    val url: String?,
    val duelOptionB: PropertyListing? = null
)

data class PlayerStats(
    var totalErrorPct: Double = 0.0,
    var totalSignedPct: Double = 0.0,
    var totalResponseMs: Long = 0L,
    var guessesCount: Int = 0,
    var bestErrorPct: Double = Double.POSITIVE_INFINITY,
    var bestRoundTitle: String = "",
    var worstErrorPct: Double = -1.0,
    var worstRoundTitle: String = "",
    var speedBonusTotal: Int = 0,
    var roundsWon: Int = 0
)

data class Player(
    val id: String,
    var name: String,
    var avatar: String = "none",
    val color: String,
    var score: Int = 0,
    var connected: Boolean = true,
    var isController: Boolean = false,
    val stats: PlayerStats = PlayerStats()
)

data class GuessEntry(
    val playerId: String,
    val name: String,
    val color: String,
    val guess: Any?,
    val diff: Int?,
    val errorPct: Double?,
    val responseSec: Double?,
    val basePoints: Int,
    var bonusPoints: Int,
    val speedPoints: Int,
    var roundPoints: Int,
    val badge: String
)

data class RoundResults(
    val realPrice: Int,
    val pricePerM2: Int,
    val isFinalDouble: Boolean = false,
    val isDuel: Boolean = false,
    val priceA: Int? = null,
    val priceB: Int? = null,
    val winnerSide: String? = null,
    val entries: List<GuessEntry>
)
