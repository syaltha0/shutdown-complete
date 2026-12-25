package sc.core

import kotlinx.serialization.json.*

/**
 * Three-way merge of a planner document by the web client's rules (client/src/lib/merge.ts): `base` is what both
 * sides started from. Null when the same thing was changed on both sides; then the person decides.
 */
fun mergeDocs(base: JsonElement?, mine: JsonElement, theirs: JsonElement): JsonElement? = try {
    merge(base, mine, theirs, "")?.takeIf { sound(it, mine, theirs) }
} catch (_: Conflict) {
    null
}

private class Conflict : Exception()

/** Things that only make sense whole: half of one device's timer and half of another's is neither. */
private val WHOLE = setOf("active", "repeat", "frequency", "plannedRepeat")

private fun isRows(v: JsonElement) = v is JsonArray && v.all { it is JsonObject && it.str("id") != null } && v.distinctBy { (it as JsonObject).id }.size == v.size
private fun isNames(v: JsonElement) = v is JsonArray && v.all { it is JsonPrimitive && it.isString } && v.toSet().size == v.size
private fun names(v: JsonElement) = (v as JsonArray).map { (it as JsonPrimitive).content }
private fun rowsOf(v: JsonElement) = (v as JsonArray).map { it as JsonObject }

private fun merge(base: JsonElement?, mine: JsonElement?, theirs: JsonElement?, field: String): JsonElement? {
    if (same(mine, theirs) || same(base, theirs)) return mine
    if (same(base, mine)) return theirs
    if (field in WHOLE) throw Conflict()
    if (mine is JsonObject && theirs is JsonObject) {
        val from = base as? JsonObject ?: JsonObject(emptyMap())
        val next = LinkedHashMap<String, JsonElement>()
        for (k in theirs.keys + mine.keys) merge(from[k], mine[k], theirs[k], k)?.let { next[k] = it }
        return JsonObject(next)
    }
    if (mine is JsonArray && theirs is JsonArray) {
        val from = base?.takeIf { it !is JsonNull } ?: JsonArray(emptyList())
        if (mine.isEmpty() && theirs.isEmpty()) return mine
        if (isNames(from) && isNames(mine) && isNames(theirs)) {
            val b = names(from)
            val m = names(mine)
            val t = names(theirs)
            return JsonArray(order(b, m, t, { JsonPrimitive(it) }) { x -> if ((x in m) == (x in b)) x in t else x in m })
        }
        if (isRows(from) && isRows(mine) && isRows(theirs)) return mergeRows(rowsOf(from), rowsOf(mine), rowsOf(theirs))
        // a day's plan versions have no id; they line up as long as nobody started a new one
        if (field == "columns" && from is JsonArray && from.size == mine.size && mine.size == theirs.size) {
            return JsonArray(mine.indices.map { merge(from[it], mine[it], theirs[it], "column")!! })
        }
    }
    throw Conflict()
}

private fun mergeRows(base: List<JsonObject>, mine: List<JsonObject>, theirs: List<JsonObject>): JsonArray {
    val b = base.associateBy { it.id }
    val m = mine.associateBy { it.id }
    val t = theirs.associateBy { it.id }
    val kept = HashMap<String, JsonElement>()
    for (id in b.keys + m.keys + t.keys) {
        val was = b[id]
        val my = m[id]
        val their = t[id]
        if (my != null && their != null) kept[id] = merge(was, my, their, "row")!!
        else if (was == null) kept[id] = (my ?: their)!! // added on one side
        else if ((my ?: their) != null && !same(was, my ?: their)) throw Conflict() // deleted on one side, edited on the other
    }
    return JsonArray(order(base.map { it.id }, mine.map { it.id }, theirs.map { it.id }, { kept[it]!! }) { it in kept })
}

/** Keep the order of the side that moved things, and put what only the other side has after the neighbour it had there. */
private fun order(base: List<String>, mine: List<String>, theirs: List<String>, pick: (String) -> JsonElement, keep: (String) -> Boolean): List<JsonElement> {
    fun shared(list: List<String>, other: List<String>) = list.filter { it in base && it in other }
    val was = base.filter { it in mine && it in theirs }
    val moved = shared(mine, theirs) != was
    val theyMoved = shared(theirs, mine) != was
    if (moved && theyMoved && shared(mine, theirs) != shared(theirs, mine)) throw Conflict()
    val (lead, rest) = if (moved) mine to theirs else theirs to mine
    val ids = lead.toMutableList()
    rest.forEachIndexed { i, id ->
        if (id in ids) return@forEachIndexed
        val before = rest.subList(0, i).lastOrNull { it in ids }
        var at = if (before == null) 0 else ids.indexOf(before) + 1
        // both sides added at the same place: the other device's first, then these
        while (at < ids.size && ids[at] !in base && ids[at] !in rest) at++
        ids.add(at, id)
    }
    return ids.filter(keep).map(pick)
}

private class Count(val ids: Map<String, Int>, val overlaps: Set<String>, val inverted: Boolean)

/** Edits that are fine apart can clash together: two blocks over the same hour, one card moved to two lists. */
private fun sound(value: JsonElement, mine: JsonElement, theirs: JsonElement): Boolean {
    val all = count(value)
    val a = count(mine)
    val b = count(theirs)
    if (all.ids.any { (id, n) -> n > maxOf(1, a.ids[id] ?: 0, b.ids[id] ?: 0) }) return false
    if (all.inverted) return false
    if (value is JsonObject) {
        val s = value.num("startHour")
        val e = value.num("endHour")
        if (s != null && e != null && s >= e) return false
    }
    return all.overlaps.all { it in a.overlaps || it in b.overlaps }
}

private fun count(value: JsonElement): Count {
    val ids = HashMap<String, Int>()
    val overlaps = HashSet<String>()
    var inverted = false
    fun walk(v: JsonElement, path: String) {
        if (v is JsonArray) {
            val blocks = v.filterIsInstance<JsonObject>()
                .filter { it.str("id") != null && it.num("start") != null && it.num("end") != null }.sortedBy { it.num("start") }
            inverted = inverted || blocks.any { it.num("end")!! <= it.num("start")!! }
            blocks.forEachIndexed { i, x ->
                var j = i + 1
                while (j < blocks.size && blocks[j].num("start")!! < x.num("end")!!) {
                    overlaps += listOf(x.id, blocks[j].id).sorted().joinToString(",")
                    j++
                }
            }
            // versions of a plan repeat the ids of the blocks they carry over, so ids are counted per version
            v.forEachIndexed { i, x ->
                if (x is JsonObject && x.str("id") != null) "$path#${x.id}".let { ids[it] = (ids[it] ?: 0) + 1 }
                walk(x, if (path.endsWith("columns")) "$path$i" else path)
            }
        } else if (v is JsonObject) {
            for ((k, x) in v) walk(x, if (k == "columns") "columns" else if (path.startsWith("columns")) path else "")
        }
    }
    walk(value, "")
    return Count(ids, overlaps, inverted)
}
