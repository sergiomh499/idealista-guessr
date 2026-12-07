package com.tasador.tv

import android.content.Context
import com.google.gson.Gson
import com.google.gson.JsonParser
import com.google.gson.reflect.TypeToken
import io.ktor.http.*
import io.ktor.server.application.*
import io.ktor.server.cio.*
import io.ktor.server.engine.*
import io.ktor.server.plugins.cors.routing.*
import io.ktor.server.response.*
import io.ktor.server.routing.*
import io.ktor.server.websocket.*
import io.ktor.websocket.*
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import java.net.Inet4Address
import java.net.NetworkInterface
import java.time.Duration
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArraySet

class EmbeddedServer(private val context: Context, val port: Int = 3000) {
    private val gson = Gson()
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val roomSockets = ConcurrentHashMap<String, CopyOnWriteArraySet<WebSocketSession>>()
    private var server: ApplicationEngine? = null

    private val cities: List<CityInfo> by lazy {
        val json = context.assets.open("web/locations.json").bufferedReader().use { it.readText() }
        val type = object : TypeToken<List<CityInfo>>() {}.type
        gson.fromJson(json, type)
    }

    private val fotocasa by lazy { FotocasaClient(cities) }
    private val leaderboard by lazy { LeaderboardStore(context) }
    private val updater by lazy { AppUpdater(context) }
    private val engine by lazy {
        GameEngine(fotocasa, leaderboard) { roomCode, state ->
            val payload = gson.toJson(mapOf("type" to "room:state", "state" to state))
            roomSockets[roomCode]?.forEach { session ->
                scope.launch {
                    runCatching { session.send(Frame.Text(payload)) }
                }
            }
        }
    }

    fun getLocalIpAddress(): String {
        return try {
            val ifaces = NetworkInterface.getNetworkInterfaces().toList()
            val candidates = ifaces
                .filter { it.isUp && !it.isLoopback }
                .flatMap { it.inetAddresses.toList() }
                .filterIsInstance<Inet4Address>()
                .map { it.hostAddress ?: "" }
                .filter { it.startsWith("192.168.") || it.startsWith("10.") || it.startsWith("172.") }
            candidates.firstOrNull() ?: "127.0.0.1"
        } catch (_: Exception) {
            "127.0.0.1"
        }
    }

    fun start() {
        if (server != null) return
        server = embeddedServer(CIO, host = "0.0.0.0", port = port) {
            install(CORS) { anyHost() }
            install(WebSockets) {
                pingPeriod = Duration.ofSeconds(15)
                timeout = Duration.ofSeconds(30)
            }

            routing {
                get("/api/locations") {
                    call.respondText(gson.toJson(mapOf("cities" to cities)), ContentType.Application.Json)
                }

                get("/api/neighborhoods") {
                    val cityId = call.request.queryParameters["cityId"] ?: "madrid"
                    val muniId = call.request.queryParameters["municipalityId"] ?: "all"
                    val op = call.request.queryParameters["operation"] ?: "sale"
                    val list = fotocasa.fetchNeighborhoods(cityId, muniId, op)
                    call.respondText(gson.toJson(mapOf("neighborhoods" to list)), ContentType.Application.Json)
                }

                get("/api/leaderboard") {
                    call.respondText(gson.toJson(leaderboard.getSummary()), ContentType.Application.Json)
                }

                delete("/api/leaderboard") {
                    call.respondText(gson.toJson(leaderboard.reset()), ContentType.Application.Json)
                }

                get("/api/daily-challenge") {
                    val dateKey = java.text.SimpleDateFormat("yyyy-MM-dd", java.util.Locale.US).format(java.util.Date())
                    val list = fotocasa.fetchRandomSpainDeck("sale", 5)
                    call.respondText(gson.toJson(mapOf("ok" to true, "dateKey" to dateKey, "listings" to list)), ContentType.Application.Json)
                }

                get("/api/app-update") {
                    val force = call.request.queryParameters["force"] == "1"
                    val st = if (force) updater.checkForUpdate() else updater.getStatus()
                    call.respondText(gson.toJson(st), ContentType.Application.Json)
                }

                post("/api/app-update/install") {
                    scope.launch { updater.downloadAndInstall() }
                    call.respondText(gson.toJson(mapOf("ok" to true, "state" to "downloading")), ContentType.Application.Json)
                }

                get("/api/network-info") {
                    val lanIp = getLocalIpAddress()
                    val lanUrl = "http://$lanIp:$port"
                    val payload = mapOf(
                        "currentUrl" to lanUrl,
                        "lanUrl" to lanUrl,
                        "mode" to "android-tv-standalone"
                    )
                    call.respondText(gson.toJson(payload), ContentType.Application.Json)
                }

                get("/api/qr") {
                    val target = call.request.queryParameters["url"] ?: "http://${getLocalIpAddress()}:$port"
                    val dataUrl = QrGenerator.toDataUrl(target)
                    call.respondText(gson.toJson(mapOf("dataUrl" to dataUrl, "url" to target)), ContentType.Application.Json)
                }

                webSocket("/ws") {
                    var subscribedRoom: String? = null
                    try {
                        for (frame in incoming) {
                            if (frame !is Frame.Text) continue
                            val msg = JsonParser.parseString(frame.readText()).asJsonObject
                            val type = msg.get("type")?.asString ?: continue
                            val reqId = msg.get("reqId")?.takeIf { !it.isJsonNull }?.asString

                            suspend fun reply(obj: Map<String, Any?>) {
                                if (reqId != null) {
                                    send(Frame.Text(gson.toJson(mapOf("type" to "ack", "reqId" to reqId, "data" to obj))))
                                }
                            }

                            when (type) {
                                "room:create" -> {
                                    val room = engine.createRoom()
                                    subscribedRoom = room.code
                                    roomSockets.computeIfAbsent(room.code) { CopyOnWriteArraySet() }.add(this)
                                    reply(mapOf("ok" to true, "state" to engine.serialize(room)))
                                }
                                "room:join" -> {
                                    val code = msg.get("code")?.asString ?: ""
                                    val name = msg.get("name")?.asString ?: ""
                                    val pid = msg.get("playerId")?.takeIf { !it.isJsonNull }?.asString
                                    val avatar = msg.get("avatar")?.takeIf { !it.isJsonNull }?.asString
                                    val (player, err) = engine.joinPlayer(code, name, pid, avatar)
                                    if (err != null || player == null) {
                                        reply(mapOf("error" to (err ?: "Error al unirse")))
                                    } else {
                                        val room = engine.getRoom(code)!!
                                        subscribedRoom = room.code
                                        roomSockets.computeIfAbsent(room.code) { CopyOnWriteArraySet() }.add(this)
                                        reply(mapOf("ok" to true, "playerId" to player.id, "state" to engine.serialize(room)))
                                    }
                                }
                                "room:settings" -> {
                                    val code = msg.get("code")?.asString ?: continue
                                    val s = msg.getAsJsonObject("settings") ?: continue
                                    engine.updateSettings(
                                        code = code,
                                        cityId = s.get("cityId")?.takeIf { !it.isJsonNull }?.asString,
                                        municipalityId = s.get("municipalityId")?.takeIf { !it.isJsonNull }?.asString,
                                        neighborhood = s.get("neighborhood")?.takeIf { !it.isJsonNull }?.asString,
                                        operation = s.get("operation")?.takeIf { !it.isJsonNull }?.asString,
                                        rounds = s.get("roundsCount")?.takeIf { !it.isJsonNull }?.asInt,
                                        timer = s.get("timerSeconds")?.takeIf { !it.isJsonNull }?.asInt,
                                        speedBonus = s.get("speedBonus")?.takeIf { !it.isJsonNull }?.asBoolean,
                                        gameMode = s.get("gameMode")?.takeIf { !it.isJsonNull }?.asString,
                                        finalDouble = s.get("finalDouble")?.takeIf { !it.isJsonNull }?.asBoolean,
                                        excludeSpecialAlerts = s.get("excludeSpecialAlerts")?.takeIf { !it.isJsonNull }?.asBoolean,
                                        propertyFilter = s.get("propertyFilter")?.takeIf { !it.isJsonNull }?.asString
                                    )
                                }
                                "room:kick" -> {
                                    val code = msg.get("code")?.asString ?: continue
                                    val pid = msg.get("playerId")?.asString ?: continue
                                    engine.kickPlayer(code, pid)
                                }
                                "game:start" -> {
                                    val code = msg.get("code")?.asString ?: continue
                                    val err = engine.startGame(code)
                                    reply(if (err != null) mapOf("error" to err) else mapOf("ok" to true))
                                }
                                "game:guess" -> {
                                    val code = msg.get("code")?.asString ?: continue
                                    val pid = msg.get("playerId")?.asString ?: continue
                                    val amtEl = msg.get("amount")
                                    val rawVal: Any = if (amtEl != null && amtEl.isJsonPrimitive && amtEl.asJsonPrimitive.isNumber) {
                                        amtEl.asInt
                                    } else {
                                        amtEl?.asString ?: ""
                                    }
                                    val err = engine.submitGuess(code, pid, rawVal)
                                    reply(if (err != null) mapOf("error" to err) else mapOf("ok" to true))
                                }
                                "game:reveal" -> engine.revealRound(msg.get("code")?.asString ?: "")
                                "game:next" -> engine.nextRound(msg.get("code")?.asString ?: "")
                                "game:lobby" -> engine.returnToLobby(msg.get("code")?.asString ?: "")
                                "game:photo" -> engine.setPhotoIndex(
                                    msg.get("code")?.asString ?: "",
                                    msg.get("index")?.asInt ?: 0
                                )
                                "game:react" -> {
                                    val code = msg.get("code")?.asString ?: continue
                                    val pid = msg.get("playerId")?.asString ?: continue
                                    val text = msg.get("text")?.asString?.trim()?.take(32) ?: continue
                                    val room = engine.getRoom(code) ?: continue
                                    val p = room.players.firstOrNull { it.id == pid } ?: continue
                                    val reactPayload = gson.toJson(mapOf(
                                        "type" to "room:reaction",
                                        "data" to mapOf("name" to p.name, "color" to p.color, "text" to text)
                                    ))
                                    roomSockets[room.code]?.forEach { s ->
                                        scope.launch { runCatching { s.send(Frame.Text(reactPayload)) } }
                                    }
                                }
                            }
                        }
                    } finally {
                        subscribedRoom?.let { roomSockets[it]?.remove(this) }
                    }
                }

                // Servir archivos web estáticos desde assets/web/
                get("/") { respondAsset(call, "web/index.html", ContentType.Text.Html) }
                get("/tv") { respondAsset(call, "web/index.html", ContentType.Text.Html) }
                get("/play") { respondAsset(call, "web/index.html", ContentType.Text.Html) }
                get("/join/{code}") { respondAsset(call, "web/index.html", ContentType.Text.Html) }
                get("/styles.css") { respondAsset(call, "web/styles.css", ContentType.Text.CSS) }
                get("/app.js") { respondAsset(call, "web/app.js", ContentType.Application.JavaScript) }
                get("/favicon.svg") { respondAsset(call, "web/favicon.svg", ContentType.Image.SVG) }
                get("/logo.svg") { respondAsset(call, "web/logo.svg", ContentType.Image.SVG) }
            }
        }.start(wait = false)
    }

    private suspend fun respondAsset(call: ApplicationCall, assetPath: String, contentType: ContentType) {
        try {
            val bytes = context.assets.open(assetPath).use { it.readBytes() }
            call.respondBytes(bytes, contentType)
        } catch (_: Exception) {
            call.respond(HttpStatusCode.NotFound)
        }
    }

    fun stop() {
        server?.stop(500, 1000)
        server = null
    }
}
