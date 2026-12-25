package sc.core

import kotlinx.serialization.json.*

// Documents stay JSON all the way: a field this app does not know yet must survive an edit made here.

typealias Doc = JsonObject

/** An object of these fields; a Kotlin null leaves the field out, JsonNull writes null. */
fun obj(vararg fields: Pair<String, Any?>): JsonObject = JsonObject(fields.filter { it.second != null }.associate { it.first to json(it.second) })

fun json(v: Any?): JsonElement = when (v) {
    null -> JsonNull
    is JsonElement -> v
    is Boolean -> JsonPrimitive(v)
    is Int -> JsonPrimitive(v)
    is Long -> JsonPrimitive(v)
    // the web writes 3, never 3.0
    is Double -> if (v % 1.0 == 0.0 && kotlin.math.abs(v) < 1e15) JsonPrimitive(v.toLong()) else JsonPrimitive(v)
    is String -> JsonPrimitive(v)
    is Iterable<*> -> JsonArray(v.map(::json))
    else -> error("Not a JSON value: ${v::class}")
}

/** A copy with these fields changed; a Kotlin null removes the field, JsonNull writes null. */
fun JsonObject.with(vararg fields: Pair<String, Any?>): JsonObject = patch(fields.toMap())

fun JsonObject.patch(fields: Map<String, Any?>): JsonObject = JsonObject(LinkedHashMap(this).apply {
    for ((k, v) in fields) if (v == null) remove(k) else put(k, json(v))
})

private fun JsonObject.prim(k: String) = (this[k] as? JsonPrimitive)?.takeIf { it !is JsonNull }
fun JsonObject.str(k: String): String? = prim(k)?.takeIf { it.isString }?.content
fun JsonObject.num(k: String): Double? = prim(k)?.takeIf { !it.isString }?.doubleOrNull
fun JsonObject.int(k: String): Int? = num(k)?.takeIf { it.isFinite() }?.toInt()
fun JsonObject.bool(k: String): Boolean? = prim(k)?.takeIf { !it.isString }?.booleanOrNull
fun JsonObject.flag(k: String): Boolean = bool(k) == true
fun JsonObject.child(k: String): JsonObject? = this[k] as? JsonObject
fun JsonObject.rows(k: String): List<JsonObject> = (this[k] as? JsonArray)?.filterIsInstance<JsonObject>().orEmpty()
fun JsonObject.strings(k: String): List<String> = (this[k] as? JsonArray)?.mapNotNull { x -> (x as? JsonPrimitive)?.takeIf { it.isString }?.content }.orEmpty()
fun JsonObject.ints(k: String): List<Int> = (this[k] as? JsonArray)?.mapNotNull { x -> (x as? JsonPrimitive)?.takeIf { !it.isString }?.doubleOrNull?.toInt() }.orEmpty()
val JsonObject.id: String get() = str("id").orEmpty()

/** Rows with one of them changed. */
fun List<JsonObject>.change(id: String, change: (JsonObject) -> JsonObject): List<JsonObject> = map { if (it.id == id) change(it) else it }

private val random = java.security.SecureRandom()
fun uid(): String = (1..8).map { "0123456789abcdefghijklmnopqrstuvwxyz"[random.nextInt(36)] }.joinToString("")

/** Equal as documents: 3 is 3.0, and the order of fields does not matter. */
fun same(a: JsonElement?, b: JsonElement?): Boolean = when {
    a === b -> true
    a == null || b == null -> false
    a is JsonArray -> b is JsonArray && a.size == b.size && a.indices.all { same(a[it], b[it]) }
    a is JsonObject -> b is JsonObject && (a.keys + b.keys).all { same(a[it], b[it]) }
    a is JsonNull || b is JsonNull -> a is JsonNull && b is JsonNull
    a is JsonPrimitive && b is JsonPrimitive -> a.isString == b.isString &&
        (a.content == b.content || !a.isString && a.doubleOrNull != null && a.doubleOrNull == b.doubleOrNull)
    else -> false
}
