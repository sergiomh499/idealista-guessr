package com.tasador.tv

import com.google.gson.JsonArray
import com.google.gson.JsonObject
import com.google.gson.JsonParser
import okhttp3.OkHttpClient
import okhttp3.Request
import java.net.URLEncoder
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.random.Random

class FotocasaClient(private val cities: List<CityInfo>) {
    private val client = OkHttpClient.Builder()
        .connectTimeout(8, TimeUnit.SECONDS)
        .readTimeout(10, TimeUnit.SECONDS)
        .build()

    private data class CacheEntry(val ts: Long, val data: JsonObject)
    private val cache = ConcurrentHashMap<String, CacheEntry>()
    private val ttlMs = 5 * 60 * 1000L

    private val subtypeLabels = mapOf(
        1 to "Piso", 2 to "Apartamento", 3 to "Casa o chalet", 4 to "Casa adosada",
        5 to "Loft", 6 to "Ático", 7 to "Dúplex", 8 to "Planta baja",
        9 to "Finca rústica", 52 to "Estudio", 54 to "Chalet pareado"
    )

    private val floorLabels = mapOf(
        1 to "Sótano", 2 to "Subsótano", 3 to "Bajo", 4 to "Entresuelo",
        5 to "1ª planta", 6 to "2ª planta", 7 to "3ª planta", 8 to "4ª planta",
        9 to "5ª planta", 10 to "6ª planta", 11 to "7ª planta", 12 to "8ª planta+", 22 to "Última planta"
    )

    private val featureLabels = linkedMapOf(
        "elevator" to "Ascensor", "heater" to "Calefacción", "airConditioner" to "Aire acondicionado",
        "terrace" to "Terraza", "balcony" to "Balcón", "parking" to "Garaje",
        "swimmingPool" to "Piscina", "garden" to "Jardín", "boxRoom" to "Trastero",
        "furnished" to "Amueblado", "wardrobes" to "Armarios empotrados"
    )

    fun detectSpecialAlerts(text: String): List<AlertBadge> {
        val s = text.lowercase()
        val alerts = mutableListOf<AlertBadge>()
        if (Regex("(nuda\\s+propiedad|usufructo\\s+vitalicio|usufructuari[oa])").containsMatchIn(s)) {
            alerts.add(AlertBadge("nuda", "Nuda propiedad"))
        }
        if (Regex("(okupad[oa]|ocupad[oa]\\s+ilegal|inmueble\\s+ocupad|vivienda\\s+ocupad|sin\\s+posesi[oó]n|no\\s+se\\s+puede\\s+visitar|no\\s+visitable)").containsMatchIn(s)) {
            alerts.add(AlertBadge("ocupado", "Okupado / Sin posesión"))
        }
        if (Regex("(cesi[oó]n\\s+de\\s+remate|subasta\\s+judicial|compra\\s+de\\s+cr[eé]dito)").containsMatchIn(s)) {
            alerts.add(AlertBadge("subasta", "Cesión de remate / Subasta"))
        }
        if (alerts.none { it.type == "ocupado" } &&
            Regex("(actualmente\\s+alquilad|vivienda\\s+(est[aá]\\s+)?alquilad|con\\s+inquilino|solo\\s+para\\s+inversores)").containsMatchIn(s)
        ) {
            alerts.add(AlertBadge("alquilado", "Con inquilino / Alquilado"))
        }
        return alerts
    }

    private val knownBarrios = mapOf(
        28079 to listOf(
            "Acacias", "Almagro", "Aluche", "Aravaca", "Arganzuela", "Argüelles", "Barajas", "Barrio de Salamanca",
            "Batán", "Bellas Vistas", "Berruguete", "Butarque", "Campamento", "Canillas", "Carabanchel", "Castellana",
            "Castillejos", "Centro", "Chamartín", "Chamberí", "Chueca", "Ciudad Lineal", "Comillas", "Concepción",
            "Cortes", "Cuatro Caminos", "Delicias", "El Cañaveral", "El Pardo", "El Viso", "Embajadores", "Ensanche de Vallecas",
            "Estrella", "Fuencarral", "Fuente del Berro", "Gaztambide", "Goya", "Guindalera", "Hispanoamérica", "Hortaleza",
            "Ibiza", "Imperial", "Jerónimos", "Justicia", "La Latina", "Las Tablas", "Lavapiés", "Legazpi", "Lista",
            "Malasaña", "Mirasierra", "Moncloa", "Montecarmelo", "Moratalaz", "Nueva España", "Numancia", "Opañel",
            "Pacífico", "Palacio", "Palos de la Frontera", "Pau de Carabanchel", "Peñagrande", "Pilar", "Pinar del Rey",
            "Prosperidad", "Puente de Vallecas", "Puerta del Ángel", "Quintana", "Recoletos", "Retiro", "Ríos Rosas",
            "San Blas", "San Diego", "Sanchinarro", "Santa Eugenia", "Sol", "Tetuán", "Trafalgar", "Universidad",
            "Usera", "Valdebebas", "Valdebernardo", "Valdemarín", "Valdezarza", "Vallehermoso", "Ventas", "Vicálvaro",
            "Villa de Vallecas", "Villaverde", "Vista Alegre"
        ),
        28106 to listOf(
            "Calle Pinto - San Roque", "Centro", "El Nido - Las Fuentes", "Fuentebella - San Félix - El Leguario",
            "La Ermita", "La Laguna", "Las Américas", "Parla Este", "Parque Inlasa", "Pintores - Ferial",
            "Pryconsa", "Reyes", "Villayuventus - Renfe"
        ),
        8019 to listOf(
            "Barceloneta", "Ciutat Vella", "Clot", "Diagonal Mar", "Eixample", "El Born", "El Gòtic", "El Raval",
            "Fort Pienc", "Gràcia", "Guinardó", "Horta", "Hostafrancs", "La Sagrera", "Les Corts", "Navas",
            "Nou Barris", "Pedralbes", "Poble Sec", "Poblenou", "Sagrada Família", "Sant Andreu", "Sant Antoni",
            "Sant Gervasi", "Sant Martí", "Sants", "Sarrià", "Vila Olímpica"
        ),
        46250 to listOf(
            "Algirós", "Arrancapins", "Benicalap", "Benimaclet", "Cabanyal", "Camins al Grau", "Campanar",
            "Ciutat Vella", "El Carmen", "Extramurs", "Jesús", "La Saidia", "Malvarrosa", "Mestalla",
            "Monteolivete", "Patraix", "Penya-Roja", "Pla del Remei", "Quatre Carreres", "Ruzafa", "Torrefiel"
        )
    )

    fun fetchNeighborhoods(cityId: String, municipalityId: String, operation: String): List<Map<String, Any>> {
        val (_, muni) = findLocation(cityId, municipalityId)
        if (muni == null) return emptyList()
        val combinedIds = "724,0,0,0,0,${muni.ineCode},0,0,0"
        val counts = HashMap<String, Int>()
        val display = HashMap<String, String>()

        knownBarrios[muni.ineCode]?.forEach { name ->
            val key = name.lowercase()
            counts[key] = 0
            display[key] = name
        }

        for (page in 1..6) {
            val data = fetchPage(combinedIds, operation, page) ?: break
            val estates = data.getAsJsonArray("realEstates") ?: break
            for (el in estates) {
                val loc = el.asJsonObject.getAsJsonObject("address")?.getAsJsonObject("location") ?: continue
                val l8 = loc.get("level8")?.takeIf { !it.isJsonNull }?.asString?.trim() ?: ""
                val l7 = loc.get("level7")?.takeIf { !it.isJsonNull }?.asString?.trim() ?: ""
                for (name in listOf(l8, l7)) {
                    if (name.isBlank() || name.equals(muni.name, ignoreCase = true)) continue
                    val key = name.lowercase()
                    counts[key] = (counts[key] ?: 0) + 1
                    display[key] = name
                }
            }
            if (estates.size() < 25) break
        }
        val collator = java.text.Collator.getInstance(java.util.Locale("es", "ES")).apply {
            strength = java.text.Collator.PRIMARY
        }
        return counts.keys
            .map { k -> mapOf<String, Any>("name" to (display[k] ?: k), "count" to (counts[k] ?: 0)) }
            .sortedWith { a, b -> collator.compare(a["name"] as String, b["name"] as String) }
    }

    fun findLocation(cityId: String, municipalityId: String): Pair<CityInfo, MunicipalityInfo?> {
        val city = cities.firstOrNull { it.id == cityId } ?: cities.first()
        val muni = if (municipalityId == "all") null
        else city.municipalities.firstOrNull { it.id == municipalityId || it.id.startsWith("$municipalityId-") }
            ?: city.municipalities.first()
        return city to muni
    }

    private fun fetchPage(combinedIds: String, operation: String, page: Int): JsonObject? {
        val tx = if (operation == "rent") 3 else 1
        val key = "$combinedIds|$tx|$page"
        cache[key]?.let { if (System.currentTimeMillis() - it.ts < ttlMs) return it.data }

        val encIds = URLEncoder.encode(combinedIds, "UTF-8")
        val url = "https://web.gw.fotocasa.es/v2/propertysearch/search" +
            "?combinedLocationIds=$encIds&culture=es-ES&isMap=false&isNewConstruction=false" +
            "&pageNumber=$page&platformId=1&propertyTypeId=2&sortOrderDesc=true&sortType=scoring&transactionTypeId=$tx"

        val req = Request.Builder()
            .url(url)
            .header("User-Agent", "Mozilla/5.0 (Linux; Android 12; Android TV) AppleWebKit/537.36")
            .header("Accept", "application/json")
            .header("Accept-Language", "es-ES,es;q=0.9")
            .build()

        return try {
            client.newCall(req).execute().use { res ->
                if (!res.isSuccessful) return null
                val body = res.body?.string() ?: return null
                val json = JsonParser.parseString(body).asJsonObject
                cache[key] = CacheEntry(System.currentTimeMillis(), json)
                json
            }
        } catch (_: Exception) {
            null
        }
    }

    private fun getFeatureVal(features: JsonArray?, key: String): Double? {
        if (features == null) return null
        for (el in features) {
            val obj = el.asJsonObject
            if (obj.get("key")?.asString == key) {
                val arr = obj.getAsJsonArray("value")
                if (arr != null && arr.size() > 0 && !arr[0].isJsonNull) {
                    return runCatching { arr[0].asDouble }.getOrNull()
                }
            }
        }
        return null
    }

    private fun mapEstate(raw: JsonObject, city: CityInfo, muni: MunicipalityInfo?, operation: String): PropertyListing? {
        val txs = raw.getAsJsonArray("transactions") ?: return null
        if (txs.size() == 0) return null
        val valArr = txs[0].asJsonObject.getAsJsonArray("value") ?: return null
        if (valArr.size() == 0) return null
        val price = runCatching { valArr[0].asDouble.roundToInt() }.getOrNull() ?: return null
        val minPrice = if (operation == "rent") 250 else 25000
        if (price < minPrice) return null

        val photos = mutableListOf<String>()
        raw.getAsJsonArray("multimedias")?.forEach { mEl ->
            val m = mEl.asJsonObject
            val typeId = m.get("typeId")?.asInt ?: 0
            val url = m.get("url")?.asString ?: ""
            if (typeId == 2 && url.startsWith("http") && photos.size < 8) {
                photos.add(url.replace("?rule=original", "?rule=web_948x542"))
            }
        }
        if (photos.isEmpty()) return null

        val features = raw.getAsJsonArray("features")
        val surface = (getFeatureVal(features, "surface") ?: 80.0).roundToInt().coerceAtLeast(18)
        val rooms = (getFeatureVal(features, "rooms") ?: 2.0).roundToInt().coerceAtLeast(0)
        val baths = (getFeatureVal(features, "bathrooms") ?: 1.0).roundToInt().coerceAtLeast(1)
        val floorCode = getFeatureVal(features, "floor")?.roundToInt()

        val addressObj = raw.getAsJsonObject("address")
        val locObj = addressObj?.getAsJsonObject("location")
        val coordsObj = addressObj?.getAsJsonObject("coordinates")

        val subtypeId = raw.get("subtypeId")?.asInt ?: 1
        val propType = subtypeLabels[subtypeId] ?: "Vivienda"
        val neighborhood = (locObj?.get("level8")?.asString?.takeIf { it.isNotBlank() }
            ?: locObj?.get("level7")?.asString?.takeIf { it.isNotBlank() }
            ?: muni?.name ?: city.name).trim()
        val muniName = (locObj?.get("level5")?.asString?.takeIf { it.isNotBlank() } ?: muni?.name ?: city.name).trim()
        val cityName = (locObj?.get("level2")?.asString?.takeIf { it.isNotBlank() } ?: city.name).trim()
        val ubication = (addressObj?.get("ubication")?.asString?.takeIf { it.isNotBlank() } ?: neighborhood).trim()

        val lat = coordsObj?.get("latitude")?.takeIf { !it.isJsonNull }?.asDouble ?: 40.4168
        val lng = coordsObj?.get("longitude")?.takeIf { !it.isJsonNull }?.asDouble ?: -3.7038

        val tags = mutableListOf<String>()
        for ((k, label) in featureLabels) {
            if ((getFeatureVal(features, k) ?: 0.0) > 0.0) tags.add(label)
        }

        val detailEs = raw.getAsJsonObject("detail")?.get("es")?.takeIf { !it.isJsonNull }?.asString
        val fullUrl = if (!detailEs.isNullOrBlank()) "https://www.fotocasa.es$detailEs" else null
        val desc = (raw.get("description")?.takeIf { !it.isJsonNull }?.asString ?: "")
            .replace("\r\n", "\n").trim().take(4000)
        val fullTitle = "$propType en $neighborhood"
        val alerts = detectSpecialAlerts("$fullTitle $desc")

        return PropertyListing(
            id = "fc-${raw.get("id")?.asString ?: Random.nextInt(100000)}",
            title = fullTitle,
            propertyType = propType,
            cityName = cityName,
            municipalityName = muniName,
            neighborhood = neighborhood,
            ubication = ubication,
            lat = lat,
            lng = lng,
            operation = operation,
            price = price,
            m2 = surface,
            rooms = rooms,
            baths = baths,
            floor = floorLabels[floorCode] ?: "Exterior",
            features = tags.take(6),
            alerts = alerts,
            description = desc.ifBlank { "$propType real publicado en Fotocasa en $muniName." },
            photos = photos,
            source = "fotocasa-live",
            sourceLabel = "Fotocasa (anuncio real)",
            url = fullUrl
        )
    }

    fun fetchRandomSpainDeck(
        operation: String,
        count: Int,
        excludeSpecialAlerts: Boolean = false,
        propertyFilter: String = "all"
    ): List<PropertyListing> {
        val chosen = cities.shuffled().take(min(8, max(3, count)))
        val all = mutableListOf<PropertyListing>()
        for (c in chosen) {
            all.addAll(fetchDeck(c.id, "all", "all", operation, 2, excludeSpecialAlerts, propertyFilter))
        }
        return all.shuffled().take(count)
    }

    fun fetchDeck(
        cityId: String,
        municipalityId: String,
        neighborhood: String = "all",
        operation: String,
        count: Int,
        excludeSpecialAlerts: Boolean = false,
        propertyFilter: String = "all"
    ): List<PropertyListing> {
        val (city, muni) = findLocation(cityId, municipalityId)
        val combinedIds = if (muni != null) {
            "724,0,0,0,0,${muni.ineCode},0,0,0"
        } else {
            "724,0,${city.provinceIne},0,0,0,0,0,0"
        }

        val rawList = mutableListOf<JsonObject>()
        val page1 = fetchPage(combinedIds, operation, 1)
        if (page1 != null) {
            val totalCount = page1.get("count")?.asInt ?: 0
            page1.getAsJsonArray("realEstates")?.forEach { rawList.add(it.asJsonObject) }
            val maxPage = min(10, max(1, totalCount / 30))
            if (maxPage >= 2) {
                val extraPage = Random.nextInt(2, maxPage + 1)
                fetchPage(combinedIds, operation, extraPage)
                    ?.getAsJsonArray("realEstates")
                    ?.forEach { rawList.add(it.asJsonObject) }
            }
        }

        val seen = HashSet<String>()
        var mapped = rawList.mapNotNull { raw ->
            val id = raw.get("id")?.asString ?: return@mapNotNull null
            if (!seen.add(id)) return@mapNotNull null
            mapEstate(raw, city, muni, operation)
        }.shuffled()

        if (excludeSpecialAlerts) {
            val clean = mapped.filter { it.alerts.isEmpty() }
            if (clean.isNotEmpty()) mapped = clean
        }
        if (propertyFilter == "flats") {
            val flats = mapped.filter { !Regex("casa|chalet|adosad|paread|finca|villa", RegexOption.IGNORE_CASE).containsMatchIn("${it.propertyType} ${it.title}") }
            if (flats.isNotEmpty()) mapped = flats
        } else if (propertyFilter == "houses") {
            val houses = mapped.filter { Regex("casa|chalet|adosad|paread|finca|villa", RegexOption.IGNORE_CASE).containsMatchIn("${it.propertyType} ${it.title}") }
            if (houses.isNotEmpty()) mapped = houses
        }
        if (neighborhood != "all" && neighborhood.isNotBlank()) {
            val norm = neighborhood.trim().lowercase()
            val exact = mapped.filter { it.neighborhood.lowercase().contains(norm) || it.ubication.lowercase().contains(norm) }
            val rest = mapped.filterNot { exact.contains(it) }
            mapped = exact + rest
        }

        val result = mapped.take(count)
        if (result.isNotEmpty()) return result

        // Respaldo offline si no hay internet en la TV
        val targetMuni = muni ?: city.municipalities.first()
        val baseM2 = if (operation == "rent") targetMuni.avgRentM2 else targetMuni.avgSaleM2
        return (1..count).map { i ->
            val m2 = Random.nextInt(55, 135)
            val rawPrice = (m2 * baseM2 * Random.nextDouble(0.85, 1.2)).roundToInt()
            val step = if (operation == "rent") 50 else 5000
            val rounded = max(if (operation == "rent") 550 else 80000, (rawPrice / step) * step)
            PropertyListing(
                id = "off-$i-${System.currentTimeMillis()}",
                title = "Piso en ${targetMuni.name}",
                propertyType = "Piso",
                cityName = city.name,
                municipalityName = targetMuni.name,
                neighborhood = "Centro",
                ubication = "Centro, ${targetMuni.name}",
                lat = 40.4168,
                lng = -3.7038,
                operation = operation,
                price = rounded,
                m2 = m2,
                rooms = Random.nextInt(2, 4),
                baths = Random.nextInt(1, 3),
                floor = "${Random.nextInt(1, 5)}ª planta",
                features = listOf("Ascensor", "Calefacción", "Exterior"),
                description = "Vivienda de referencia local (modo sin conexión).",
                photos = emptyList(),
                source = "mercado-es",
                sourceLabel = "Referencia mercado (offline)",
                url = null
            )
        }
    }
}
