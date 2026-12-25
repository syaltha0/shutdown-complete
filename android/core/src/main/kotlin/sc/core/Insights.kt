package sc.core

import kotlinx.serialization.json.JsonObject

/** A name of blocks that take longer than planned: how many times, and actual over planned. */
class Overrun(val key: String, val name: String, val count: Int, val ratio: Double)

/**
 * What the revisions say about how plans hold up. The first column is the plan; each later one starts where the plan
 * broke. A block the day broke inside, that went on under the same name, ran over by the difference.
 */
class Insights(val days: Int, val revised: Int, val breaks: Pair<Int, Int>?, val overruns: List<Overrun>, val morning: Pair<Int, Int>, val afternoon: Pair<Int, Int>, val deepPlanned: Int, val deepDone: Int)

private fun nameOf(b: JsonObject) = b.str("subject")?.trim()?.ifEmpty { null } ?: b.str("label").orEmpty().trim()
private fun keyOf(b: JsonObject) = nameOf(b).lowercase()

fun insights(docs: List<Doc>): Insights {
    class Run(val name: String) { var n = 0; var planned = 0; var actual = 0 }
    var days = 0
    var revised = 0
    val hours = IntArray(24)
    val runs = LinkedHashMap<String, Run>()
    val kept = IntArray(2)
    val total = IntArray(2)
    var planned = 0
    var done = 0
    for (d in docs) {
        val columns = d.rows("columns")
        val plan = columns.firstOrNull()?.rows("blocks").orEmpty()
        if (plan.isEmpty()) continue
        days++
        if (columns.size > 1) revised++
        for (c in columns) c.int("closedAt")?.let { hours[minOf(23, it / 60)]++ }
        val cut = columns[0].int("closedAt")
        for (b in plan) {
            val half = if (b.start < 720) 0 else 1
            total[half]++
            if (cut == null || b.end <= cut) { kept[half]++; continue }
            // redrawn before it began: a change of plan, not a block that ran long
            if (b.start >= cut || keyOf(b).isEmpty()) continue
            var end: Int? = null
            for (c in columns.drop(1)) {
                val next = c.rows("blocks").find { keyOf(it) == keyOf(b) && it.start <= (c.int("from") ?: 0) + 15 } ?: break
                end = c.int("closedAt").let { closed -> if (closed != null && next.end > closed) null else next.end }
                if (end != null) break
            }
            if (end == null) continue
            runs.getOrPut(keyOf(b)) { Run(nameOf(b)) }.apply { n++; this.planned += b.end - b.start; actual += end - b.start }
        }
        planned += plan.filter { it.str("kind") == "deep" }.sumOf { it.end - it.start }
        done += effectivePlan(d).filter { it.str("kind") == "deep" }.sumOf { it.end - it.start }
    }
    // the hour the day breaks in most often; two when the breaks spread over the next one too
    val peak = hours.indices.maxBy { hours[it] }
    val breaks = if (hours[peak] < 2) null else peak * 60 to (peak + if (peak < 23 && hours[peak + 1] * 2 >= hours[peak]) 2 else 1) * 60
    return Insights(days, revised, breaks, runs.map { (k, r) -> Overrun(k, r.name, r.n, r.actual / r.planned.toDouble()) }.filter { it.count >= 2 && it.ratio >= 1.15 }.sortedByDescending { it.ratio },
        kept[0] to total[0], kept[1] to total[1], planned, done)
}

/** For a block being planned: how long blocks like it really take, when they usually run long. */
fun Insights.estimateFor(b: JsonObject): Pair<Overrun, Int>? = overruns.find { it.key == keyOf(b) }?.let { it to Math.round((b.end - b.start) * it.ratio / 15).toInt() * 15 }

/** The tags whose tasks were timed at least five times in the last 90 days, with real time over estimate. */
fun calibratedTags(inbox: List<JsonObject>, days: List<Pair<String, Doc>>, today: String): List<Calibration> =
    (inbox + days.flatMap { it.second.rows("tasks") }).flatMap { it.strings("tags") }.filter { it.isNotEmpty() }.distinct()
        .mapNotNull { tag -> calibrate(obj("tags" to listOf(tag), "list" to "?"), inbox, days, today)?.takeIf { it.tag == tag } }.sortedBy { it.tag }
