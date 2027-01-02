package sc.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import sc.app.*
import sc.app.R
import sc.core.*
import java.time.LocalDateTime
import java.time.ZoneId

// ---- exams and the study before them ----

fun newExam(ui: Ui, name: String = "", date: String = addDays(ui.today, 14)): JsonObject {
    val s = ui.settings
    val whole = s.flag("wholeDay")
    return obj("id" to uid(), "name" to name, "date" to date, "subject" to "", "topics" to emptyList<String>(), "daily" to 120, "session" to 60, "days" to (0..6).toList(),
        "from" to if (whole) 540 else (s.int("startHour") ?: 9) * 60, "to" to if (whole) 1320 else maxOf((s.int("endHour") ?: 17) * 60, 1260), "review" to 1)
}

@Composable fun Exams(ui: Ui, onOpen: (JsonObject) -> Unit) {
    val context = LocalContext.current
    val exams = ui.settings.rows("exams").filter { (it.str("date") ?: "") >= ui.today }.sortedBy { it.str("date") }
    if (exams.isEmpty()) return
    Card(title = stringResource(R.string.w_exams)) {
        exams.forEach { e ->
            Line(e.str("name").orEmpty(), "${dateText(context, e.str("date")!!, "EEEdMMM")} · ${pluralStringResource(R.plurals.w_examLeft, daysBetween(ui.today, e.str("date")!!), daysBetween(ui.today, e.str("date")!!))}", onClick = { onOpen(e) }, end = {
                Tool(Icons.Close, stringResource(R.string.w_examRemove, e.str("name").orEmpty()), {
                    ui.repo.edit("settings") { s -> s.with("exams" to s.rows("exams").filter { it.id != e.id }) }
                    fun mark(on: Boolean) = ui.repo.edit("month:${monthOf(e.str("date")!!)}") { markExam(it, e.str("name").orEmpty(), e.str("date")!!, on) }
                    mark(false)
                    ui.undo(context.getString(R.string.deleted, e.str("name"))) { ui.repo.edit("settings") { s -> s.with("exams" to s.rows("exams") + e) }; mark(true) }
                }, tint = ink.muted)
            })
        }
    }
}

@Composable fun ExamSheet(ui: Ui, exam: JsonObject, onClose: () -> Unit) {
    val context = LocalContext.current
    val known = ui.settings.rows("exams").any { it.id == exam.id }
    var e by remember { mutableStateOf(exam) }
    var topics by remember { mutableStateOf(exam.strings("topics").joinToString("\n")) }
    val date = e.str("date") ?: ui.today
    val list = topics.lines().map { it.trim() }.filter { it.isNotEmpty() }
    val valid = !e.str("name").isNullOrBlank() && date > ui.today
    val now = minuteOf(LocalDateTime.now(), ui.today)
    // an exam brought forward leaves sittings after its new date, which go too; what was studied before today counts as done
    val last = exam.str("date")?.takeIf { known && it > date } ?: date
    NeedDays(ui, if (known) addDays(ui.today, -60) else ui.today, last)
    val events by ui.repo.events.collectAsStateWithLifecycle()
    LaunchedEffect(date) { if (date > ui.today) ui.repo.needEvents(ui.today, minOf(date, addDays(ui.today, 60))) }
    fun clean(d: String, day: Doc) = changeBlocks(day) { l -> l.filter { !(it.str("examId") == e.id && sittingAhead(d, it, ui.today, now)) } }
    val review = stringResource(R.string.w_examReviewLabel)
    val again = stringResource(R.string.w_examAgain)
    val plan = if (!valid) null else remember(e, topics, ui.planner.docs, events) {
        val left = if (known) topicsLeft(e.with("topics" to list), ui.today, now, (0 until daysBetween(ui.today, date)).map { addDays(ui.today, it) }.map { it to ui.planner.day(it) } + ui.planner.docs.filterKeys { it.startsWith("day:") && it.drop(4) < ui.today }.map { (k, v) -> k.drop(4) to (v.value ?: emptyDay()) }) else list
        planExam(e, left, ui.today, now, { clean(it, ui.planner.day(it)) }, review, again, events)
    }
    fun set(vararg f: Pair<String, Any?>) { e = e.with(*f) }
    fun save() {
        val p = plan ?: return
        val x = e.with("name" to e.str("name")!!.trim(), "subject" to e.str("subject").orEmpty().trim().ifEmpty { e.str("name")!!.trim() }, "topics" to list)
        val by = p.sittings.groupBy { it.date }
        for (d in (0 until daysBetween(ui.today, last)).map { addDays(ui.today, it) }) {
            val add = by[d].orEmpty().map { sittingBlock(x, it) }
            if (add.isNotEmpty() || ui.planner.doc("day:$d")?.rows("columns").orEmpty().any { c -> c.rows("blocks").any { it.str("examId") == x.id } }) ui.repo.editDay(d) { day -> changeBlocks(clean(d, day)) { it + add } }
        }
        ui.repo.edit("settings") { s -> s.with("exams" to s.rows("exams").filter { it.id != x.id } + x) }
        val was = exam.str("name").orEmpty() to exam.str("date").orEmpty()
        val goes = x.str("name").orEmpty() to date
        if (!known || was != goes) {
            if (known) ui.repo.edit("month:${monthOf(was.second)}") { markExam(it, was.first, was.second, false) }
            ui.repo.edit("month:${monthOf(date)}") { markExam(it, goes.first, goes.second, true) }
        }
        ui.say(context.resources.getQuantityString(R.plurals.w_examDone, p.sittings.size, p.sittings.size))
        onClose()
    }
    Sheet(onClose, if (known) stringResource(R.string.w_examReplanTitle, exam.str("name").orEmpty()) else stringResource(R.string.w_examTitle)) {
        Muted(stringResource(R.string.w_examAbout))
        if (known && ui.on("grades")) ui.doc("courses").let { doc -> doc.rows("courses").firstNotNullOfOrNull { c -> c.rows("parts").find { it.str("examId") == exam.id && it.num("score") != null } }?.let { Muted(stringResource(R.string.w_grades_examScore, amount(context, it.num("score")!!))) } }
        Field(e.str("name").orEmpty(), { set("name" to it) }, stringResource(R.string.w_examName), placeholder = stringResource(R.string.w_examNamePh))
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            DateField(stringResource(R.string.w_examDate), date, { if (it != null) set("date" to it) }, Modifier.weight(1f), clear = false)
            Picker(stringResource(R.string.w_examReview), (0..3).map { it to it.toString() }, e.int("review") ?: 1, { set("review" to it) }, Modifier.weight(1f))
        }
        Field(e.str("subject").orEmpty(), { set("subject" to it) }, stringResource(R.string.w_subject), placeholder = stringResource(R.string.w_subjectPh))
        Field(topics, { topics = it }, stringResource(R.string.w_examTopics), lines = 3)
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Picker(stringResource(R.string.w_examDaily), listOf(30, 45, 60, 90, 120, 150, 180, 240, 300).map { it to duration(context, it) }, e.int("daily") ?: 120, { set("daily" to it) }, Modifier.weight(1f))
            Picker(stringResource(R.string.w_examSession), listOf(30, 45, 60, 90, 120).map { it to duration(context, it) }, e.int("session") ?: 60, { set("session" to it) }, Modifier.weight(1f))
        }
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Picker(stringResource(R.string.w_examFrom), (0..23).map { it * 60 to clock(context, it * 60) }, e.int("from") ?: 540, { set("from" to it, "to" to maxOf(e.int("to") ?: 0, it + 60)) }, Modifier.weight(1f))
            Picker(stringResource(R.string.w_examTo), (1..24).map { it * 60 }.filter { it > (e.int("from") ?: 0) }.map { it to clock(context, it) }, e.int("to") ?: 1260, { set("to" to it) }, Modifier.weight(1f))
        }
        Column { Small(stringResource(R.string.w_examDays), Modifier.padding(bottom = 6.dp)); DayChips(ui, e.ints("days")) { set("days" to it) } }
        when {
            plan == null -> Muted(stringResource(R.string.w_examFill))
            plan.sittings.isEmpty() -> Muted(stringResource(R.string.w_examNone))
            else -> Column {
                Text(pluralStringResource(R.plurals.w_examPreview, plan.sittings.size, plan.sittings.size, plan.days), style = MaterialTheme.typography.titleSmall)
                if (plan.crowded) Small(stringResource(R.string.w_examTight))
                plan.sittings.take(12).forEach { Row(Modifier.padding(vertical = 5.dp)) { Muted("${dateText(context, it.date, "EEEdMMM")} ${clock(context, it.start)}", Modifier.width(150.dp)); Text(it.label) } }
                if (plan.sittings.size > 12) Small(stringResource(R.string.w_andMore, plan.sittings.size - 12))
            }
        }
        Primary(stringResource(if (known) R.string.w_examReplan else R.string.w_examCreate), ::save, Modifier.fillMaxWidth(), enabled = plan != null && plan.sittings.isNotEmpty())
    }
}

// ---- countdowns ----

private val KIND = listOf("exam" to R.string.w_cdKinds_exam, "due" to R.string.w_cdKinds_due, "event" to R.string.w_cdKinds_event, "birthday" to R.string.w_cdKinds_birthday, "trip" to R.string.w_cdKinds_trip)

@Composable fun Countdowns(ui: Ui) {
    val context = LocalContext.current
    val today = ui.today
    val own = ui.settings.rows("countdowns")
    val exams = if (ui.on("exams")) ui.settings.rows("exams").filter { x -> own.none { it.str("date") == x.str("date") && it.str("name") == x.str("name") } }.map { obj("id" to "exam-${it.id}", "name" to it["name"], "date" to it["date"], "kind" to "exam", "exam" to true) } else emptyList()
    val rows = (own + exams).map { it to nextCountdown(it, today) }
    val ahead = rows.filter { it.second >= today }.sortedWith(compareBy({ it.second }, { it.first.int("time") ?: 0 }))
    val passed = rows.filter { it.second < today && !it.first.flag("exam") }.sortedByDescending { it.second }
    var editing by remember { mutableStateOf<JsonObject?>(null) }
    var exam by remember { mutableStateOf<JsonObject?>(null) }
    fun remove(c: JsonObject) {
        ui.repo.edit("settings") { s -> s.with("countdowns" to s.rows("countdowns").filter { it.id != c.id }) }
        ui.undo(context.getString(R.string.deleted, c.str("name"))) { ui.repo.edit("settings") { s -> s.with("countdowns" to s.rows("countdowns") + c) } }
    }
    fun add(kind: String? = null) { editing = obj("id" to uid(), "name" to "", "created" to today, "kind" to kind, "yearly" to if (kind == "birthday") true else null) }
    Screen(ui, stringResource(R.string.w_cdTitle), ahead.firstOrNull()?.let { (c, d) -> pluralStringResource(R.plurals.w_cdNext, daysBetween(today, d), c.str("name").orEmpty(), daysBetween(today, d)) }, actions = { Tool(Icons.Plus, stringResource(R.string.w_cdNew), { add() }) }) {
        if (rows.isEmpty()) FirstUse(stringResource(R.string.w_cdFirst), stringResource(R.string.w_cdFirstBody), KIND.map { (k, n) -> Starter(stringResource(n)) { add(k) } }, stringResource(R.string.w_cdNew) to { add() }) {
            Row(verticalAlignment = Alignment.CenterVertically) { Text(stringResource(R.string.w_firstUse_countdown_sample), Modifier.weight(1f), style = MaterialTheme.typography.titleLarge); Chip(stringResource(R.string.w_cdKinds_exam)) }
            Row(Modifier.padding(vertical = 6.dp), verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("23", style = MaterialTheme.typography.displayLarge, color = ink.hue)
                Muted(stringResource(R.string.w_cdDays), Modifier.padding(bottom = 10.dp))
            }
            Muted(dateText(context, addDays(today, 23), "EEEEdMMMM") + " · " + clock(context, 600))
            Dots(ui, 23)
        }
        ahead.forEachIndexed { i, (c, d) ->
            val lead = i == 0
            val n = daysBetween(today, d)
            val time = c.int("time")
            val hours = maxOf(0, java.time.Duration.between(LocalDateTime.now().atZone(ZoneId.systemDefault()), d.date().atStartOfDay(ZoneId.systemDefault()).plusMinutes((time ?: 0).toLong())).toMinutes().let { Math.round(it / 60.0).toInt() })
            val soon = time != null && n <= 1
            val since = c.str("created")?.let { made -> if (c.flag("yearly")) maxOf(made, addMonthsTo(d, -12)) else made }
            Card(onClick = if (c.flag("exam")) null else ({ editing = c })) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(c.str("name").orEmpty(), Modifier.weight(1f), style = if (lead) MaterialTheme.typography.titleLarge else MaterialTheme.typography.titleMedium)
                    KIND.find { it.first == c.str("kind") }?.let { Chip(stringResource(it.second)) }
                }
                Row(Modifier.padding(vertical = 6.dp), verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(if (n == 0 && !soon) stringResource(R.string.w_cdToday) else if (soon) hours.toString() else n.toString(), style = if (lead) MaterialTheme.typography.displayLarge else MaterialTheme.typography.displaySmall, color = if (lead) ink.hue else ink.text)
                    if (n > 0 || soon) Muted(stringResource(if (soon) R.string.w_cdHours else R.string.w_cdDays), Modifier.padding(bottom = if (lead) 10.dp else 6.dp))
                }
                Muted(listOfNotNull(dateText(context, d, "EEEEdMMMM"), time?.let { clock(context, it) }, if (n >= 14) stringResource(R.string.w_cdWeeks, n / 7, n % 7) else null, if (c.flag("yearly")) stringResource(R.string.w_cdEveryYear) else null).joinToString(" · "))
                if (since != null && daysBetween(since, d) > 0) Bar(daysBetween(since, today) / daysBetween(since, d).toFloat(), Modifier.padding(top = 12.dp), ink.primary, 4.dp)
                if (ui.on("exams") && c.str("kind") == "exam" && !c.flag("exam") && ui.settings.rows("exams").none { it.str("date") == d && it.str("name") == c.str("name") }) Secondary(stringResource(R.string.w_cdPrepare), { exam = newExam(ui, c.str("name").orEmpty(), d) }, Modifier.padding(top = 12.dp))
                if (lead && n in 1..70) Dots(ui, n)
            }
        }
        if (passed.isNotEmpty()) Card(title = stringResource(R.string.w_cdPassed)) {
            Small(stringResource(R.string.w_cdPassedMeta))
            passed.forEach { (c, d) -> Line(c.str("name").orEmpty(), pluralStringResource(R.plurals.w_cdAgo, daysBetween(d, today), daysBetween(d, today)), end = { Tool(Icons.Close, stringResource(R.string.remove_of, c.str("name").orEmpty()), { remove(c) }, tint = ink.muted) }) }
        }
    }
    exam?.let { ExamSheet(ui, it) { exam = null } }
    editing?.let { first ->
        val known = own.any { it.id == first.id }
        var c by remember(first.id) { mutableStateOf(first) }
        Sheet({ editing = null }, stringResource(if (known) R.string.w_cdEditTitle else R.string.w_cdNew)) {
            Field(c.str("name").orEmpty(), { c = c.with("name" to it) }, stringResource(R.string.w_cdName), placeholder = stringResource(R.string.w_cdNamePh))
            Choices { KIND.forEach { (k, n) -> Choice(stringResource(n), c.str("kind") == k) { c = if (c.str("kind") == k) c.with("kind" to null) else c.with("kind" to k, "yearly" to if (k == "birthday" && !known) true else c["yearly"]) } } }
            DateField(stringResource(R.string.w_examDate), c.str("date"), { c = c.with("date" to it) }, clear = false, none = stringResource(R.string.pick_date))
            TimeField(stringResource(R.string.w_cdTime), c.int("time"), { c = c.with("time" to (it ?: JsonNull)) }, clear = true)
            SwitchRow(stringResource(R.string.w_cdYearly), c.flag("yearly"), { c = c.with("yearly" to if (it) true else null) })
            Row(verticalAlignment = Alignment.CenterVertically) {
                if (known) Quiet(stringResource(R.string.w_cdDelete), { editing = null; remove(first) }, color = ink.negative)
                Spacer(Modifier.weight(1f))
                Primary(stringResource(R.string.save), {
                    val x = c.with("name" to c.str("name")!!.trim(), "time" to (c["time"] ?: JsonNull))
                    ui.repo.edit("settings") { s -> s.with("countdowns" to if (known) s.rows("countdowns").change(x.id) { x } else s.rows("countdowns") + x) }
                    editing = null
                }, enabled = !c.str("name").isNullOrBlank() && c.str("date") != null)
            }
        }
    }
}

/** The days left, one dot each, a row to a week; the day itself is the ring at the end. */
@Composable private fun Dots(ui: Ui, n: Int) {
    val context = LocalContext.current
    val lead = Math.floorMod(weekdayOf(ui.today) + 1 - ui.weekStart, 7)
    Column(Modifier.padding(top = 16.dp).clearAndSetSemantics {}, verticalArrangement = Arrangement.spacedBy(5.dp)) {
        Row { weekDays(ui.thisWeek, ui.weekStart).forEach { Text(dateText(context, it, "EEEEE"), Modifier.width(24.dp), textAlign = TextAlign.Center, style = MaterialTheme.typography.labelSmall, color = ink.muted) } }
        (List(lead) { -1 } + (0..n)).chunked(7).forEach { w ->
            Row { w.forEach { i ->
                Box(Modifier.width(24.dp), contentAlignment = Alignment.Center) {
                    val weekend = i >= 0 && weekdayOf(addDays(ui.today, i)) > 4
                    if (i >= 0) Box(Modifier.size(12.dp).clip(CircleShape).background(if (i == n || weekend) Color.Transparent else ink.primary).then(if (i == n) Modifier.border(2.dp, ink.hue, CircleShape) else if (weekend) Modifier.border(1.5.dp, ink.control, CircleShape) else Modifier))
                }
            } }
        }
    }
}

// ---- grades ----

@Composable private fun Number(value: Double?, label: String, modifier: Modifier = Modifier, max: Double = Double.MAX_VALUE, onChange: (Double?) -> Unit) {
    var text by remember { mutableStateOf(value?.let { if (it % 1 == 0.0) it.toLong().toString() else it.toString() }.orEmpty()) }
    Field(text, { text = it; val v = it.trim().replace(',', '.'); if (v.isEmpty()) onChange(null) else v.toDoubleOrNull()?.let { x -> onChange(x.coerceIn(0.0, max)) } }, label, modifier, type = KeyboardType.Decimal)
}

private val GRADE_STARTERS = listOf(
    R.string.w_firstUse_grades_starters_0_name to listOf(R.string.w_firstUse_grades_starters_0_parts_0_0 to 40, R.string.w_firstUse_grades_starters_0_parts_1_0 to 60),
    R.string.w_firstUse_grades_starters_1_name to listOf(R.string.w_firstUse_grades_starters_1_parts_0_0 to 30, R.string.w_firstUse_grades_starters_1_parts_1_0 to 20, R.string.w_firstUse_grades_starters_1_parts_2_0 to 50),
    R.string.w_firstUse_grades_starters_2_name to listOf(R.string.w_firstUse_grades_starters_2_parts_0_0 to 40, R.string.w_firstUse_grades_starters_2_parts_1_0 to 60),
)

@Composable fun Grades(ui: Ui, course: String?) {
    val context = LocalContext.current
    LaunchedEffect(Unit) { ui.repo.need("courses") }
    val doc = ui.doc("courses")
    val scale = doc.child("scale") ?: obj("kind" to "percent", "max" to 100)
    val max = scale.num("max") ?: 100.0
    val format = java.text.NumberFormat.getInstance(locale(context)).apply { roundingMode = java.math.RoundingMode.HALF_UP; maximumFractionDigits = if (scale.str("kind") == "gpa4") 2 else 1 }
    fun f(v: Double?) = v?.let { format.format(it) } ?: context.getString(R.string.w_grades_noGrade)
    val (archived, active) = doc.rows("courses").partition { it.flag("archived") }
    var open by rememberSaveable { mutableStateOf(course) }
    fun edit(change: (List<JsonObject>) -> List<JsonObject>) = ui.repo.edit("courses") { it.with("courses" to change(it.rows("courses"))) }
    fun add(c: JsonObject = obj("id" to uid(), "name" to "", "parts" to emptyList<Any>())) { edit { it + c }; open = c.id }
    val next = active.flatMap { it.rows("parts") }.filter { it.num("score") == null && (it.str("date") ?: "") >= ui.today }.minOfOrNull { it.str("date")!! }
    var importing by remember { mutableStateOf(false) }
    val exams = if (ui.on("exams")) ui.settings.rows("exams").filter { e -> doc.rows("courses").none { c -> c.rows("parts").any { it.str("examId") == e.id } } } else emptyList()

    @Composable fun row(c: JsonObject) {
        val t = GradeTotals(c.rows("parts"))
        Card(onClick = { open = c.id }) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(c.str("name").orEmpty().ifBlank { stringResource(R.string.w_grades_untitled) }, Modifier.weight(1f), style = MaterialTheme.typography.titleMedium)
                Text(f(t.average), style = MaterialTheme.typography.titleLarge)
            }
            Bar((t.scored / 100).toFloat(), Modifier.padding(vertical = 10.dp), ink.primary, 4.dp)
            Small(stringResource(R.string.w_grades_completed, f(t.scored)))
            Need(c, t, max, ::f)
        }
    }
    Screen(ui, stringResource(R.string.w_grades_title), bones = Bones.Rows, needs = "courses|courses", actions = {
        if (exams.isNotEmpty()) Tool(Icons.Day, stringResource(R.string.w_grades_addFromExams), { importing = true })
        Tool(Icons.Plus, stringResource(R.string.w_grades_addCourse), { add() })
    }) {
        if (doc.rows("courses").isNotEmpty()) Card { Facts(f(overallGrade(active)) to stringResource(R.string.w_grades_overall), active.size.toString() to stringResource(R.string.w_grades_courses), (next?.let { dateText(context, it, "dMMM") } ?: "—") to stringResource(R.string.w_grades_next), hue = true) }
        // the scale is chosen once there is a course to grade
        if (doc.rows("courses").isNotEmpty()) Segments(listOf("percent" to stringResource(R.string.w_grades_percent), "gpa4" to stringResource(R.string.w_grades_gpa4), "custom" to stringResource(R.string.w_grades_custom)), scale.str("kind") ?: "percent", { k -> ui.repo.edit("courses") { changeScale(it, k, if (k == "percent") 100.0 else if (k == "gpa4") 4.0 else max) } }, Modifier.padding(bottom = 12.dp))
        if (doc.rows("courses").isNotEmpty() && scale.str("kind") == "custom") Number(max, stringResource(R.string.w_grades_scaleMax), Modifier.padding(bottom = 12.dp)) { v -> if (v != null && v > 0) ui.repo.edit("courses") { changeScale(it, "custom", v) } }
        if (active.isEmpty() && archived.isNotEmpty()) Card { Empty(stringResource(R.string.w_grades_empty), stringResource(R.string.w_grades_addCourse)) { add() } }
        else if (active.isEmpty()) {
            val subjects = (ui.settings.rows("exams").mapNotNull { it.str("subject") } + ui.settings.strings("subjects")).map { it.trim() }.filter { it.isNotEmpty() }.distinct()
            FirstUse(stringResource(R.string.w_firstUse_grades_title), stringResource(R.string.w_grades_empty),
                GRADE_STARTERS.map { (n, parts) -> Starter(stringResource(n), parts.joinToString(" · ") { (p, w) -> "${context.getString(p)} ${percent(context, w)}" }) {
                    add(obj("id" to uid(), "name" to "", "parts" to parts.map { (p, w) -> obj("id" to uid(), "name" to context.getString(p), "weight" to w) }))
                } },
                stringResource(R.string.w_grades_addFirst) to { add() },
                more = { if (subjects.isNotEmpty()) { Rule(); Quiet(stringResource(R.string.w_grades_useSubjects), { edit { l -> l + subjects.map { obj("id" to uid(), "name" to it, "parts" to emptyList<Any>()) } } }) } }) { GradesSample() }
        }
        active.forEach { key(it.id) { row(it) } }
        if (archived.isNotEmpty()) { Text(stringResource(R.string.w_grades_archived), Modifier.padding(vertical = 10.dp, horizontal = 4.dp), style = MaterialTheme.typography.titleMedium); archived.forEach { key(it.id) { row(it) } } }
    }
    if (importing) Sheet({ importing = false }, stringResource(R.string.w_grades_addFromExams)) { Column { exams.forEach { e -> Line(e.str("name").orEmpty(), dateText(context, e.str("date") ?: ui.today, "dMMMy"), onClick = { importing = false; add(courseFromExam(e)) }) } } }
    doc.rows("courses").find { it.id == open }?.let { c -> CourseSheet(ui, c, max, ::f, { change -> edit { l -> l.change(c.id, change) } }, { edit { l -> l.filter { it.id != c.id } } }) { open = null } }
}

@Composable private fun Need(c: JsonObject, t: GradeTotals, max: Double, f: (Double?) -> String) {
    val target = c.num("target") ?: return
    val (state, score) = t.needed(target, max)
    val note = when (state) {
        "secured" -> stringResource(R.string.w_grades_secured)
        "impossible" -> stringResource(R.string.w_grades_impossible)
        "noWeights" -> stringResource(R.string.w_grades_noWeights)
        else -> stringResource(R.string.w_grades_needed, f(minOf(max, kotlin.math.ceil((score - 1e-10) * 100) / 100)))
    }
    Text(stringResource(R.string.w_grades_targetValue, f(target)), Modifier.padding(top = 8.dp), style = MaterialTheme.typography.titleSmall)
    Small(note)
}

@Composable private fun CourseSheet(ui: Ui, c: JsonObject, max: Double, f: (Double?) -> String, edit: ((JsonObject) -> JsonObject) -> Unit, delete: () -> Unit, onClose: () -> Unit) {
    val context = LocalContext.current
    val parts = c.rows("parts")
    val t = GradeTotals(parts)
    var assumed by remember { mutableStateOf<Double?>(null) }
    var sure by remember { mutableStateOf(false) }
    fun part(id: String, vararg x: Pair<String, Any?>) = edit { it.with("parts" to it.rows("parts").change(id) { p -> p.with(*x) }) }
    Sheet(onClose, c.str("name").orEmpty().ifBlank { stringResource(R.string.w_grades_untitled) }) {
        Facts(f(t.average) to stringResource(R.string.w_grades_current), percent(LocalContext.current, Math.round(t.scored).toInt()) to stringResource(R.string.w_grades_completedWeight), hue = true)
        Column { Need(c, t, max, f) }
        if (parts.isNotEmpty() && kotlin.math.abs(t.total - 100) > 1e-7) Small(stringResource(R.string.w_grades_weightWarning, f(t.total)), color = ink.negative)
        Field(c.str("name").orEmpty(), { v -> edit { it.with("name" to v) } }, stringResource(R.string.w_grades_courseName))
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Number(c.num("target"), stringResource(R.string.w_grades_target), Modifier.weight(1f), max) { v -> edit { it.with("target" to v) } }
            Number(c.num("credits"), stringResource(R.string.w_grades_credits), Modifier.weight(1f)) { v -> edit { it.with("credits" to v) } }
        }
        parts.forEach { p ->
            key(p.id) {
                Rule()
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Field(p.str("name").orEmpty(), { part(p.id, "name" to it) }, stringResource(R.string.w_grades_partName), Modifier.weight(1f))
                    Tool(Icons.Close, stringResource(R.string.w_grades_removePart), {
                        edit { it.with("parts" to it.rows("parts").filter { x -> x.id != p.id }) }
                        ui.undo(context.getString(R.string.deleted, p.str("name").orEmpty())) { edit { it.with("parts" to it.rows("parts") + p) } }
                    }, tint = ink.muted)
                }
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Number(p.num("weight"), stringResource(R.string.w_grades_weight), Modifier.weight(1f), 100.0) { part(p.id, "weight" to (it ?: 0)) }
                    Number(p.num("score"), stringResource(R.string.w_grades_score), Modifier.weight(1f), max) { part(p.id, "score" to it) }
                }
                DateField(stringResource(R.string.w_grades_date), p.str("date"), { part(p.id, "date" to it) })
            }
        }
        Secondary(stringResource(R.string.w_grades_addPart), { edit { it.with("parts" to it.rows("parts") + obj("id" to uid(), "name" to "", "weight" to 0)) } }, Modifier.fillMaxWidth())
        if (t.remaining > 0) {
            Number(null, stringResource(R.string.w_grades_assumedScore), max = max) { assumed = it }
            assumed?.let { Text(stringResource(R.string.w_grades_projected, f(t.projected(it))), style = MaterialTheme.typography.titleSmall) }
        }
        Row {
            Quiet(stringResource(if (c.flag("archived")) R.string.w_grades_unarchive else R.string.w_grades_archive), { edit { it.with("archived" to if (c.flag("archived")) null else true) }; onClose() })
            Quiet(stringResource(R.string.w_grades_delete), { sure = true }, color = ink.negative)
        }
    }
    if (sure) Confirm(stringResource(R.string.w_grades_deleteQuestion), stringResource(R.string.w_grades_deleteMessage, c.str("name").orEmpty()), stringResource(R.string.w_grades_deleteConfirm), true, { sure = false }) { onClose(); delete() }
}
