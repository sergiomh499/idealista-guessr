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

data class RoomSettings(
    var cityId: String = "madrid",
    var municipalityId: String = "madrid-capital",
    var operation: String = "sale",
    var roundsCount: Int = 5,
    var timerSeconds: Int = 60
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
    val description: String,
    val photos: List<String>,
    val source: String,
    val sourceLabel: String,
    val url: String?
)

data class PlayerStats(
    var totalErrorPct: Double = 0.0,
    var guessesCount: Int = 0,
    var bestErrorPct: Double = Double.POSITIVE_INFINITY
)

data class Player(
    val id: String,
    var name: String,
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
    val guess: Int?,
    val diff: Int?,
    val errorPct: Double?,
    val basePoints: Int,
    var bonusPoints: Int,
    var roundPoints: Int,
    val badge: String
)

data class RoundResults(
    val realPrice: Int,
    val pricePerM2: Int,
    val entries: List<GuessEntry>
)
