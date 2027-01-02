package sc.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay
import kotlinx.serialization.json.JsonObject
import sc.app.*
import sc.app.R
import sc.core.*
import java.time.LocalDate
import java.time.LocalDateTime

// ---- bills ----

private fun cycleName(id: String?) = when (id) { "weekly" -> R.string.w_bills_cycles_weekly; "quarterly" -> R.string.w_bills_cycles_quarterly; "yearly" -> R.string.w_bills_cycles_yearly; else -> R.string.w_bills_cycles_monthly }

fun payBill(ui: Ui, context: android.content.Context, due: Due, paid: Boolean) {
    val today = LocalDate.now().toString()
    ui.repo.edit("bills") { setPaid(it, due.bill.id, due.date, paid, today) }
    if (paid) ui.undo(context.getString(R.string.w_bills_paymentChanged, due.bill.str("name"), dateText(context, due.date, "dMMM"))) { ui.repo.edit("bills") { setPaid(it, due.bill.id, due.date, false, today) } }
}

@Composable fun Bills(ui: Ui) {
    val context = LocalContext.current
    LaunchedEffect(Unit) { ui.repo.need("bills") }
    val doc = ui.doc("bills")
    val items = doc.rows("items")
    // a bill falls due by the calendar, whenever the planning day begins
    val today = LocalDate.now().toString()
    val month = monthOf(today)
    val currency = doc.str("currency") ?: "EUR"
    fun m(v: Double) = money(context, v, currency)
    fun sum(l: List<Due>) = l.sumOf { it.bill.num("amount") ?: 0.0 }
    var view by rememberSaveable { mutableStateOf("month") }
    var shown by rememberSaveable { mutableStateOf(month) }
    var unpaid by rememberSaveable { mutableStateOf(false) }
    var scope by rememberSaveable { mutableStateOf("all") }
    var query by rememberSaveable { mutableStateOf("") }
    var editing by remember { mutableStateOf<JsonObject?>(null) }
    var choosing by remember { mutableStateOf(false) }
    val now = dueIn(items, "$month-01", monthDays(month).last())
    val soon = dueIn(items, today, addDays(today, 29))
    val cutoff = paymentCutoff(today)
    val late = dueIn(items, cutoff, addDays(today, -1)).filter { it.overdue(today) }
    val live = liveBills(items, today)
    val next = soon.find { !it.paid(today) }
    fun add(name: String = "", kind: String = "bill") { editing = obj("id" to uid(), "name" to name, "cycle" to "monthly", "anchor" to today, "kind" to kind, "paid" to emptyList<String>()) }
    Screen(ui, stringResource(R.string.w_bills_title), next?.let { stringResource(R.string.w_bills_nextPayment, dateText(context, it.date, "dMMM"), it.bill.str("name").orEmpty(), m(it.bill.num("amount") ?: 0.0)) }, bones = Bones.Rows, needs = "bills|bills", actions = {
        Quiet(currency, { choosing = true })
        Tool(Icons.Plus, stringResource(R.string.w_bills_addBill), { add() })
    }) {
        if (items.isEmpty()) return@Screen FirstUse(stringResource(R.string.w_firstUse_bills_title), stringResource(R.string.w_bills_empty),
            listOf(R.string.w_firstUse_bills_starters_0_name, R.string.w_firstUse_bills_starters_1_name, R.string.w_firstUse_bills_starters_2_name, R.string.w_firstUse_bills_starters_3_name).map { n -> Starter(stringResource(n)) { add(context.getString(n)) } }
                + Starter(stringResource(R.string.w_firstUse_bills_starters_4_name)) { add(context.getString(R.string.w_firstUse_bills_starters_4_name), "subscription") },
            stringResource(R.string.w_bills_addFirst) to { add() }) { BillsSample(today, currency) }
        Card {
            Facts(m(sum(now.filter { !it.paid(today) })) to stringResource(R.string.w_bills_remaining), m(sum(now.filter { it.paid(today) })) to stringResource(R.string.w_bills_paidMonth), hue = true)
            Spacer(Modifier.height(16.dp))
            Facts(m(live.filter { it.str("kind") == "subscription" }.sumOf(::monthlyAmount)) to stringResource(R.string.w_bills_monthlySubscriptions), m(live.sumOf(::monthlyAmount) * 12) to stringResource(R.string.w_bills_yearly))
        }
        Card {
            Segments(listOf("month" to stringResource(R.string.w_bills_monthView), "soon" to stringResource(R.string.w_bills_next30), "late" to stringResource(R.string.w_bills_late) + if (late.isEmpty()) "" else " (${late.size})"), view, { view = it })
            if (view == "month") Row(Modifier.fillMaxWidth().padding(top = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                Tool(Icons.Left, stringResource(R.string.w_bills_previousMonth), { shown = addMonths(shown, -1) })
                Text(dateText(context, "$shown-01", "LLLLy"), Modifier.weight(1f), textAlign = TextAlign.Center, style = MaterialTheme.typography.titleSmall)
                Tool(Icons.Right, stringResource(R.string.w_bills_nextMonth), { shown = addMonths(shown, 1) })
            }
            val list = when (view) { "late" -> late; "soon" -> soon; else -> dueIn(items, "$shown-01", monthDays(shown).last()) }
            val paid = list.count { it.paid(today) }
            if (list.isNotEmpty() && view != "late") {
                Small(stringResource(R.string.w_bills_monthSummary, m(sum(list)), paid, list.size), Modifier.padding(top = 10.dp, bottom = 8.dp))
                Bar(paid / list.size.toFloat())
                SwitchRow(stringResource(R.string.w_bills_unpaidOnly), unpaid, { unpaid = it })
            } else if (view == "late" && late.isNotEmpty()) Small(stringResource(R.string.w_bills_lateTotal, m(sum(late))), Modifier.padding(vertical = 10.dp), color = ink.negative)
            val rows = if (unpaid && view != "late") list.filter { !it.paid(today) } else list
            if (rows.isEmpty()) Muted(stringResource(if (view == "late") R.string.w_bills_noLate else if (list.isNotEmpty()) R.string.w_bills_allPaid else if (view == "soon") R.string.w_bills_noUpcoming else R.string.w_bills_noMonth), Modifier.padding(vertical = 14.dp))
            rows.forEachIndexed { i, due ->
                key(due.bill.id + due.date) {
                    if (i > 0) Rule()
                    val n = daysBetween(today, due.date)
                    val whenText = dateText(context, due.date, "EEEdMMM") + if (due.paid(today)) "" else " · " + (if (n > 0) pluralStringResource(R.plurals.w_bills_dueInDays, n, n) else if (n == 0) stringResource(R.string.today) else pluralStringResource(R.plurals.w_cdAgo, -n, -n))
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Box(Modifier.weight(1f)) { TickRow(due.bill.str("name").orEmpty(), due.paid(today), { if (!due.autopaid(today) && due.date >= cutoff) payBill(ui, context, due, !due.paid(today)) }, meta = if (due.autopaid(today)) "$whenText · ${stringResource(R.string.w_bills_autopaid)}" else whenText, late = due.overdue(today), onOpen = { editing = due.bill }) }
                        Text(m(due.bill.num("amount") ?: 0.0), style = MaterialTheme.typography.titleSmall)
                    }
                }
            }
        }
        val managed = items.filter { b -> when (scope) { "archive" -> b.flag("archived"); "all" -> !b.flag("archived"); else -> !b.flag("archived") && b.str("kind") == scope } && (query.isBlank() || holds("${b.str("name")} ${b.str("note").orEmpty()}", query)) }
        Card(title = stringResource(R.string.w_bills_all), trailing = managed.size.toString()) {
            ChipRow(Modifier.padding(bottom = 6.dp)) { listOf("all" to R.string.w_bills_scopes_all, "bill" to R.string.w_bills_scopes_bill, "subscription" to R.string.w_bills_scopes_subscription, "archive" to R.string.w_bills_scopes_archive).forEach { (id, n) -> Choice(stringResource(n), scope == id) { scope = id } } }
            if (items.size > 6) Field(query, { query = it }, stringResource(R.string.w_bills_searchBills))
            if (managed.isEmpty()) Muted(stringResource(R.string.w_bills_noMatches), Modifier.padding(vertical = 10.dp))
            managed.forEach { b -> Line(b.str("name").orEmpty(), stringResource(cycleName(b.str("cycle"))) + if (b.flag("autopay")) " · " + stringResource(R.string.w_bills_autopay) else "", m(b.num("amount") ?: 0.0), onClick = { editing = b }) }
        }
    }
    if (choosing) CurrencySheet(currency, { choosing = false }) { c -> ui.repo.edit("bills") { it.with("currency" to c) } }
    editing?.let { BillSheet(ui, it, currency, items.any { b -> b.id == it.id }) { editing = null } }
}

@Composable private fun CurrencySheet(now: String, onClose: () -> Unit, onPick: (String) -> Unit) {
    var query by remember { mutableStateOf("") }
    val loc = locale(LocalContext.current)
    val all = remember { (listOf(now, "TRY", "EUR", "USD", "GBP") + java.util.Currency.getAvailableCurrencies().map { it.currencyCode }.sorted()).distinct().mapNotNull { c -> runCatching { c to java.util.Currency.getInstance(c).getDisplayName(loc) }.getOrNull() } }
    Sheet(onClose, stringResource(R.string.w_bills_currency)) {
        Small(stringResource(R.string.w_bills_currencyHelp))
        Field(query, { query = it }, stringResource(R.string.w_bills_searchCurrency))
        Column { all.filter { (c, n) -> holds("$c $n", query) }.take(30).forEach { (c, n) -> Line(n, trailing = c, onClick = { onPick(c); onClose() }, end = { if (c == now) Icon(Icons.Check, null) }) } }
    }
}

@Composable private fun BillSheet(ui: Ui, first: JsonObject, currency: String, known: Boolean, onClose: () -> Unit) {
    val context = LocalContext.current
    val today = LocalDate.now().toString()
    var b by remember { mutableStateOf(first) }
    val shownFirst = remember { if (known) billDates(first.with("archived" to null), today, addDays(today, 366)).firstOrNull() ?: first.str("anchor")!! else first.str("anchor")!! }
    var next by remember { mutableStateOf(shownFirst) }
    var amount by remember { mutableStateOf(first.num("amount")?.let { if (it % 1 == 0.0) it.toLong().toString() else it.toString() }.orEmpty()) }
    var tried by remember { mutableStateOf(false) }
    var sure by remember { mutableStateOf(false) }
    val value = parseAmount(amount)
    // begun from a suggestion: its name is there, only the amount is left to type
    val amountField = remember { FocusRequester() }
    if (!known && !first.str("name").isNullOrEmpty()) LaunchedEffect(Unit) { amountField.requestFocus() }
    // changing an amount must not turn a short month's date into the day all others follow
    val anchor = if (known && b.str("cycle") == first.str("cycle") && next == shownFirst) first.str("anchor")!! else next
    Sheet(onClose, stringResource(if (known) R.string.w_bills_editBill else R.string.w_bills_addBill)) {
        Segments(listOf("bill" to stringResource(R.string.w_bills_kinds_bill), "subscription" to stringResource(R.string.w_bills_kinds_subscription)), b.str("kind") ?: "bill", { b = b.with("kind" to it) })
        Field(b.str("name").orEmpty(), { b = b.with("name" to it) }, stringResource(R.string.w_bills_name), error = tried && b.str("name").isNullOrBlank())
        Field(amount, { amount = it }, stringResource(R.string.w_bills_amount, currency), Modifier.focusRequester(amountField), type = KeyboardType.Decimal, error = tried && value == null)
        if (tried && value == null) Small(stringResource(R.string.w_bills_invalidAmount), color = ink.negative)
        Picker(stringResource(R.string.w_bills_cycle), CYCLES.map { it to stringResource(cycleName(it)) }, b.str("cycle") ?: "monthly", { b = b.with("cycle" to it) })
        DateField(stringResource(R.string.w_bills_nextDue), next, { if (it != null) next = it }, clear = false)
        SwitchRow(stringResource(R.string.w_bills_autopay), b.flag("autopay"), { b = b.with("autopay" to it) })
        DateField(stringResource(R.string.w_bills_endsOn), b.str("endsOn"), { b = b.with("endsOn" to it) }, none = stringResource(R.string.w_bills_noEnd), start = next)
        Field(b.str("note").orEmpty(), { b = b.with("note" to it.ifBlank { null }) }, stringResource(R.string.w_bills_note), lines = 2)
        val dates = billPreview(b.with("anchor" to anchor, "archived" to null), today)
        Small(stringResource(R.string.w_bills_preview) + ": " + if (dates.isEmpty()) stringResource(R.string.w_bills_noDates) else dates.joinToString(", ") { dateText(context, it, "dMMMy") })
        Row(verticalAlignment = Alignment.CenterVertically) {
            if (known) {
                Quiet(stringResource(if (first.flag("archived")) R.string.w_bills_restore else R.string.w_bills_archive), { ui.repo.edit("bills") { d -> d.with("items" to d.rows("items").change(first.id) { it.with("archived" to !first.flag("archived")) }) }; onClose() })
                Quiet(stringResource(R.string.w_bills_delete), { sure = true }, color = ink.negative)
            }
            Spacer(Modifier.weight(1f))
            Primary(stringResource(R.string.save), {
                tried = true
                if (value != null && !b.str("name").isNullOrBlank()) {
                    val x = b.with("name" to b.str("name")!!.trim(), "amount" to value, "anchor" to anchor)
                    ui.repo.edit("bills") { d -> d.with("items" to if (known) d.rows("items").change(x.id) { x.with("paid" to it["paid"]) } else d.rows("items") + x) }
                    onClose()
                }
            })
        }
    }
    if (sure) Confirm(stringResource(R.string.w_bills_deleteQuestion), stringResource(R.string.w_bills_deleteMessage, first.str("name").orEmpty()), stringResource(R.string.w_bills_delete), true, { sure = false }) { ui.repo.edit("bills") { d -> d.with("items" to d.rows("items").filter { it.id != first.id }) }; onClose() }
}

// ---- routines ----

@Composable fun Routines(ui: Ui, run: String?) {
    val context = LocalContext.current
    LaunchedEffect(Unit) { ui.repo.need("routines") }
    val doc = ui.doc("routines")
    val all = doc.rows("routines")
    var running by rememberSaveable { mutableStateOf(run) }
    var editing by remember { mutableStateOf<JsonObject?>(null) }
    val today = ui.today
    val due = routinesOf(doc, today)
    val now = minuteOf(LocalDateTime.now(), today)
    fun late(r: JsonObject) = r.str("time")?.let(::minuteOfTime)?.let { it + 60 <= now } == true
    fun blank() = obj("id" to uid(), "name" to "", "steps" to listOf(obj("id" to uid(), "text" to "")))
    all.find { it.id == running && it.rows("steps").isNotEmpty() }?.let { r -> return RoutineRun(ui, r, { running = null }) { ui.repo.edit("routines") { completeRoutine(it, r.id, today) } } }
    Screen(ui, stringResource(R.string.w_routines_title), if (due.isEmpty()) null else stringResource(R.string.w_routines_todayProgress, due.count { routineDone(doc, it.id, today) }, due.size), bones = Bones.Rows, needs = "routines|routines", actions = { Tool(Icons.Plus, stringResource(R.string.w_routines_newRoutine), { editing = blank() }) }) {
        if (all.isEmpty()) {
            val starters = listOf(
                R.string.w_routines_templates_0_name to listOf(R.string.w_routines_templates_0_steps_0_text to 2, R.string.w_routines_templates_0_steps_1_text to 5, R.string.w_routines_templates_0_steps_2_text to 3),
                R.string.w_routines_templates_1_name to listOf(R.string.w_routines_templates_1_steps_0_text to 2, R.string.w_routines_templates_1_steps_1_text to 3, R.string.w_routines_templates_1_steps_2_text to null),
                R.string.w_routines_templates_2_name to listOf(R.string.w_routines_templates_2_steps_0_text to 10, R.string.w_routines_templates_2_steps_1_text to 10, R.string.w_routines_templates_2_steps_2_text to 10),
            )
            return@Screen FirstUse(stringResource(R.string.w_firstUse_routines_title), stringResource(R.string.w_routines_empty),
                starters.map { (n, steps) -> Starter(stringResource(n), steps.map { context.getString(it.first) }.joinToString(" · ")) { editing = obj("id" to uid(), "name" to context.getString(n), "steps" to steps.map { (t, m) -> obj("id" to uid(), "text" to context.getString(t), "minutes" to m) }) } },
                stringResource(R.string.w_routines_scratch) to { editing = blank() }) { RoutineSample() }
        }
        if (due.isNotEmpty()) Card(title = stringResource(R.string.w_routines_todayTitle)) {
            val next = due.find { !routineDone(doc, it.id, today) && !late(it) }?.id
            due.forEachIndexed { i, r ->
                if (i > 0) Rule()
                val done = routineDone(doc, r.id, today)
                val state = stringResource(if (done) R.string.w_routines_todayStates_done else if (r.id == next) R.string.w_routines_todayStates_next else if (late(r)) R.string.w_routines_todayStates_late else R.string.w_routines_todayStates_later)
                Row(Modifier.padding(vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                    Muted(r.str("time")?.let(::minuteOfTime)?.let { clock(context, it) } ?: "–", Modifier.width(66.dp))
                    Column(Modifier.weight(1f)) { Text(r.str("name").orEmpty(), style = MaterialTheme.typography.titleSmall); Small("$state · ${stringResource(R.string.w_routines_totalMinutes, routineMinutes(r))}") }
                    if (done) Icon(Icons.Check, null, tint = ink.hue) else Secondary(stringResource(R.string.w_routines_start), { running = r.id })
                }
            }
        }
        all.forEach { r ->
            key(r.id) {
                Card {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text(r.str("name").orEmpty(), style = MaterialTheme.typography.titleMedium)
                            val days = r.ints("days").sorted().joinToString(", ") { dateText(context, addDays("2024-01-01", it), "EEE") }
                            Small(listOf(pluralStringResource(R.plurals.w_routines_stepCount, r.rows("steps").size, r.rows("steps").size), stringResource(R.string.w_routines_totalMinutes, routineMinutes(r)), days, r.str("time")?.let(::minuteOfTime)?.let { clock(context, it) }.orEmpty()).filter { it.isNotEmpty() }.joinToString(" · "))
                        }
                        Menu(stringResource(R.string.more_for, r.str("name").orEmpty()), listOf(stringResource(R.string.w_routines_edit) to { editing = r }, stringResource(R.string.w_routines_addToToday) to {
                            var overlaps = false
                            ui.repo.editDay(today) { d -> addRoutineBlock(d, r, now, ui.settings).let { overlaps = it.second; it.first } }
                            ui.say(if (overlaps) R.string.w_routines_addedOverlap else R.string.w_routines_addedToToday)
                        }))
                    }
                    Text(r.rows("steps").joinToString("  →  ") { it.str("text").orEmpty() }, Modifier.padding(vertical = 10.dp), style = MaterialTheme.typography.bodyMedium)
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Row(Modifier.weight(1f), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            (-6..0).map { addDays(today, it) }.forEach { d ->
                                val done = routineDone(doc, r.id, d)
                                val planned = r.ints("days").isEmpty() || weekdayOf(d) in r.ints("days")
                                Column(Modifier.semantics(mergeDescendants = true) { contentDescription = dateText(context, d, "EEEEdMMMM") + if (done) " ✓" else "" }, horizontalAlignment = Alignment.CenterHorizontally) {
                                    Text(dateText(context, d, "EEEEE"), style = MaterialTheme.typography.labelSmall, color = ink.muted)
                                    Box(Modifier.padding(top = 3.dp).size(14.dp).clip(CircleShape).background(if (done) ink.primary else Color.Transparent).border(1.5.dp, if (done) Color.Transparent else if (planned) ink.control else ink.rule, CircleShape))
                                }
                            }
                        }
                        if (routineDone(doc, r.id, today)) Small(stringResource(R.string.w_routines_doneToday)) else Primary(stringResource(R.string.w_routines_start), { running = r.id })
                    }
                }
            }
        }
    }
    editing?.let { first ->
        val known = all.any { it.id == first.id }
        var r by remember(first.id) { mutableStateOf(first) }
        var sure by remember { mutableStateOf(false) }
        val steps = r.rows("steps")
        Sheet({ editing = null }, if (known) stringResource(R.string.w_routines_editRoutine, first.str("name").orEmpty()) else stringResource(R.string.w_routines_newRoutine)) {
            Field(r.str("name").orEmpty(), { r = r.with("name" to it) }, stringResource(R.string.w_routines_name))
            steps.forEachIndexed { i, st ->
                key(st.id) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        Field(st.str("text").orEmpty(), { v -> r = r.with("steps" to steps.change(st.id) { it.with("text" to v) }) }, stringResource(R.string.w_routines_stepText, i + 1), Modifier.weight(1f))
                        Field(st.int("minutes")?.toString().orEmpty(), { v -> r = r.with("steps" to steps.change(st.id) { it.with("minutes" to v.toIntOrNull()?.takeIf { m -> m > 0 }) }) }, stringResource(R.string.unit_m), Modifier.width(76.dp), type = KeyboardType.Number)
                        Menu(stringResource(R.string.more_for, st.str("text").orEmpty()), listOfNotNull(
                            if (i > 0) stringResource(R.string.w_habitUp) to { r = r.with("steps" to steps.toMutableList().apply { add(i - 1, removeAt(i)) }) } else null,
                            if (i < steps.lastIndex) stringResource(R.string.w_habitDown) to { r = r.with("steps" to steps.toMutableList().apply { add(i + 1, removeAt(i)) }) } else null,
                            stringResource(R.string.delete) to { r = r.with("steps" to steps.filter { it.id != st.id }) },
                        ))
                    }
                }
            }
            Secondary(stringResource(R.string.w_routines_addStep), { r = r.with("steps" to steps + obj("id" to uid(), "text" to "")) }, Modifier.fillMaxWidth())
            Column { Small(stringResource(R.string.w_routines_suggestedDays), Modifier.padding(bottom = 6.dp)); DayChips(ui, r.ints("days")) { r = r.with("days" to it.ifEmpty { null }) } }
            TimeField(stringResource(R.string.w_routines_suggestedTime), r.str("time")?.let(::minuteOfTime), { r = r.with("time" to it?.let(::timeOf)) }, clear = true)
            Row(verticalAlignment = Alignment.CenterVertically) {
                if (known) Quiet(stringResource(R.string.w_routines_deleteRoutine), { sure = true }, color = ink.negative)
                Spacer(Modifier.weight(1f))
                Primary(stringResource(R.string.save), {
                    val x = r.with("name" to r.str("name")!!.trim())
                    ui.repo.edit("routines") { d -> d.with("routines" to if (known) d.rows("routines").change(x.id) { x } else d.rows("routines") + x) }
                    editing = null
                }, enabled = !r.str("name").isNullOrBlank() && steps.isNotEmpty() && steps.all { !it.str("text").isNullOrBlank() })
            }
        }
        if (sure) Confirm(stringResource(R.string.w_routines_deleteRoutine), stringResource(R.string.w_routines_deletePrompt, first.str("name").orEmpty()), stringResource(R.string.delete), true, { sure = false }) { ui.repo.edit("routines") { removeRoutine(it, first.id, today) }; editing = null }
    }
}

/** One step at a time, large, with its minutes counting down. */
@Composable private fun RoutineRun(ui: Ui, r: JsonObject, onClose: () -> Unit, onDone: () -> Unit) {
    val steps = r.rows("steps")
    var at by rememberSaveable { mutableIntStateOf(0) }
    val began = rememberSaveable { System.currentTimeMillis() }
    var since by rememberSaveable { mutableLongStateOf(began) }
    var total by rememberSaveable { mutableIntStateOf(-1) }
    val haptics = LocalHapticFeedback.current
    val gone by produceState(0, since, total) { while (true) { value = ((System.currentTimeMillis() - since) / 1000).toInt(); delay(250) } }
    val complete = total >= 0
    androidx.activity.compose.BackHandler(onBack = onClose)
    Screen(ui, r.str("name").orEmpty(), if (complete) null else stringResource(R.string.w_routines_progress, at + 1, steps.size), actions = { Tool(Icons.Close, stringResource(R.string.w_close), onClose) }) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(5.dp)) { steps.indices.forEach { Bar(if (complete || it < at) 1f else if (it == at) .5f else 0f, Modifier.weight(1f), ink.primary, 4.dp) } }
        Column(Modifier.fillMaxWidth().padding(vertical = 40.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(28.dp)) {
            val limit = (steps[at].int("minutes") ?: 0) * 60
            if (complete) {
                Ring(1f, 220.dp, 8.dp) { Icon(Icons.Check, null, Modifier.size(72.dp), tint = ink.hue) }
                Text(stringResource(R.string.w_routines_complete), style = MaterialTheme.typography.headlineSmall)
                Muted("${stringResource(R.string.w_routines_totalTime)}: ${clockOf(total)}")
            } else {
                Text(steps[at].str("text").orEmpty(), style = MaterialTheme.typography.headlineSmall, textAlign = TextAlign.Center)
                Ring(if (limit > 0) (1 - gone / limit.toFloat()).coerceAtLeast(0f) else 0f, 220.dp, 8.dp) {
                    Column(horizontalAlignment = Alignment.CenterHorizontally) { Text(clockOf(if (limit > 0) maxOf(0, limit - gone) else gone), style = MaterialTheme.typography.displayMedium.copy(fontFeatureSettings = "tnum")); Small(stringResource(if (limit > 0) R.string.w_routines_remaining else R.string.w_routines_elapsed)) }
                }
            }
        }
        if (complete) Primary(stringResource(R.string.w_close), onClose, Modifier.fillMaxWidth()) else {
            fun next() {
                haptics.performHapticFeedback(HapticFeedbackType.Confirm)
                if (at == steps.lastIndex) { total = ((System.currentTimeMillis() - began) / 1000).toInt(); onDone() } else { at++; since = System.currentTimeMillis() }
            }
            Primary(stringResource(if (at == steps.lastIndex) R.string.w_routines_finish else R.string.w_routines_next), ::next, Modifier.fillMaxWidth())
            Row { if (at > 0) Quiet(stringResource(R.string.w_routines_back), { at--; since = System.currentTimeMillis() }); Spacer(Modifier.weight(1f)); Quiet(stringResource(R.string.w_routines_skip), ::next, color = ink.muted) }
        }
    }
}

// ---- values ----

private val STARTERS = listOf(R.string.w_values_starters_0, R.string.w_values_starters_1, R.string.w_values_starters_2, R.string.w_values_starters_3)
private val FRANKLIN = listOf(R.string.w_values_franklin_0, R.string.w_values_franklin_1, R.string.w_values_franklin_2, R.string.w_values_franklin_3, R.string.w_values_franklin_4, R.string.w_values_franklin_5, R.string.w_values_franklin_6,
    R.string.w_values_franklin_7, R.string.w_values_franklin_8, R.string.w_values_franklin_9, R.string.w_values_franklin_10, R.string.w_values_franklin_11, R.string.w_values_franklin_12)
private val PRECEPTS = listOf(R.string.w_values_precepts_0, R.string.w_values_precepts_1, R.string.w_values_precepts_2, R.string.w_values_precepts_3, R.string.w_values_precepts_4, R.string.w_values_precepts_5, R.string.w_values_precepts_6,
    R.string.w_values_precepts_7, R.string.w_values_precepts_8, R.string.w_values_precepts_9, R.string.w_values_precepts_10, R.string.w_values_precepts_11, R.string.w_values_precepts_12)

/** What a value means: its owner's own words, or for one of Franklin's virtues the precept he gave it (client/src/lib/values.ts). */
internal fun noteOf(context: android.content.Context, v: JsonObject): String =
    v.str("note") ?: FRANKLIN.indexOfFirst { context.getString(it) == v.str("name")?.trim() }.takeIf { it >= 0 }?.let { context.getString(PRECEPTS[it]) }.orEmpty()

@Composable fun Values(ui: Ui, week: String) {
    val context = LocalContext.current
    val values = activeValues(ui.settings)
    val archived = ui.settings.rows("values").filter { it.flag("archived") }
    val days = weekDays(week, ui.weekStart)
    val weeks = (-11..0).map { weekDays(addWeeks(week, it), ui.weekStart) }
    NeedDays(ui, weeks[0][0], days[6])
    fun change(f: (List<JsonObject>) -> List<JsonObject>) = ui.repo.edit("settings") { changeValues(it, ui.weekStart, ui.thisWeek, f) }
    fun add(names: List<String>) = change { l -> l + names.take((30 - l.count { !it.flag("archived") }).coerceAtLeast(0)).map { obj("id" to uid(), "name" to it) } }
    // undo also gives the week its value back
    fun leave(said: String, go: (List<JsonObject>) -> List<JsonObject>, back: (List<JsonObject>) -> List<JsonObject>) {
        val was = ui.settings["valueWeeks"]
        change(go)
        ui.undo(said) { ui.repo.edit("settings") { it.with("values" to back(it.rows("values")), "valueWeeks" to was) } }
    }
    fun remove(v: JsonObject) {
        val at = ui.settings.rows("values").indexOfFirst { it.id == v.id }.coerceAtLeast(0)
        leave(context.getString(R.string.w_values_removed, v.str("name")), { l -> l.filter { it.id != v.id } }) { l -> if (l.any { it.id == v.id }) l else l.toMutableList().apply { add(at.coerceAtMost(size), v) } }
    }
    fun archive(id: String, on: Boolean): (List<JsonObject>) -> List<JsonObject> = { l -> l.change(id) { it.with("archived" to if (on) true else null) } }
    fun to(n: Int) = ui.swap("values/${addWeeks(week, n)}")
    var renaming by remember { mutableStateOf<JsonObject?>(null) }
    // a new order waits here until it is agreed to; `shown` puts the rows back when it is not
    var asked by remember { mutableStateOf<Pair<String, List<String>>?>(null) }
    var shown by remember { mutableIntStateOf(0) }
    var picking by remember { mutableStateOf(false) }
    fun order(id: String, ids: List<String>) { if (ids != values.map { it.id }) asked = id to ids }
    fun choose(v: JsonObject) {
        val was = ui.settings["valueWeeks"]
        ui.repo.edit("settings") { setWeekValue(it, week, v.id, ui.weekStart, ui.thisWeek) }
        ui.undo(context.getString(R.string.w_values_focusNow, v.str("name"))) { ui.repo.edit("settings") { it.with("valueWeeks" to was) } }
    }
    val haptics = LocalHapticFeedback.current
    Screen(ui, stringResource(R.string.w_values_title), if (values.isEmpty()) null else rangeText(context, days[0], days[6]), bones = Bones.Rows, needs = "day:${weeks[0][0]}|day:${days[6]}", actions = { if (values.isNotEmpty()) Stepper2(stringResource(R.string.w_prevWeek), stringResource(R.string.w_nextWeek), { to(-1) }, { to(1) }) }, swipe = { to(-1) } to { to(1) }) {
        if (values.isEmpty()) FirstUse(stringResource(R.string.w_firstUse_values_title), stringResource(R.string.w_values_empty),
            listOf(R.string.w_values_useStarters to STARTERS, R.string.w_values_useFranklin to FRANKLIN).map { (n, names) -> names.map { context.getString(it) }.let { l -> Starter(stringResource(n), l.joinToString(" · ")) { add(l) } } },
            more = { Rule(); Adder(stringResource(R.string.w_values_placeholder)) { add(listOf(it)) } }) { ValuesSample(ui) }
        val focus = valueOfWeek(ui.settings, week, ui.weekStart, ui.thisWeek)
        if (focus != null) Card {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Small(stringResource(R.string.w_values_weekFocus), Modifier.weight(1f))
                if (week >= ui.thisWeek) Quiet(stringResource(R.string.w_values_changeFocus), { picking = true })
            }
            Text(focus.str("name").orEmpty(), style = MaterialTheme.typography.titleLarge)
            noteOf(context, focus).takeIf { it.isNotEmpty() }?.let { Text(it, Modifier.padding(top = 2.dp)) }
        }
        if (values.isNotEmpty()) Card {
            key(shown) { Sortable(values, ::order, grip = true) { v, hold ->
                val i = values.indexOfFirst { it.id == v.id }
                Column {
                    Row(Modifier.padding(top = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                        if (values.size > 1) Box(hold.padding(end = 4.dp).size(width = 36.dp, height = 48.dp), contentAlignment = Alignment.CenterStart) { Icon(Icons.Grip, null, Modifier.size(22.dp), tint = ink.muted) }
                        Text(v.str("name").orEmpty(), Modifier.weight(1f).clip(MaterialTheme.shapes.small).clickable(role = Role.Button) { renaming = v }.padding(vertical = 12.dp), style = MaterialTheme.typography.titleSmall, color = if (v.id == focus?.id) ink.hue else ink.text)
                        Menu(stringResource(R.string.more_for, v.str("name").orEmpty()), listOfNotNull(
                            stringResource(R.string.w_bills_edit) to { renaming = v },
                            if (i > 0) stringResource(R.string.w_habitUp) to { order(v.id, values.map { it.id }.toMutableList().apply { add(i - 1, removeAt(i)) }) } else null,
                            if (i < values.lastIndex) stringResource(R.string.w_habitDown) to { order(v.id, values.map { it.id }.toMutableList().apply { add(i + 1, removeAt(i)) }) } else null,
                            stringResource(R.string.w_values_archive) to { leave(context.getString(R.string.w_values_archivedNow, v.str("name")), archive(v.id, true), archive(v.id, false)) },
                            stringResource(R.string.w_values_remove) to { remove(v) },
                        ))
                    }
                    noteOf(context, v).takeIf { it.isNotEmpty() }?.let { Small(it, Modifier.padding(bottom = 4.dp)) }
                    Row(Modifier.fillMaxWidth().padding(bottom = 10.dp)) {
                        days.forEach { d ->
                            val on = v.id in ui.planner.doc("day:$d")?.strings("values").orEmpty()
                            val open = d <= ui.today
                            val words = "${v.str("name")}, ${dateText(context, d, "EEEEdMMMM")}"
                            Column(Modifier.weight(1f).clip(MaterialTheme.shapes.small).toggleable(on, open, Role.Checkbox) { haptics.performHapticFeedback(HapticFeedbackType.ToggleOn); ui.repo.editDay(d) { toggleValue(it, v.id) } }.semantics { contentDescription = words }.padding(vertical = 5.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                                Text(dateText(context, d, "EEEEE"), style = MaterialTheme.typography.labelSmall, color = if (d == ui.today) ink.hue else ink.muted)
                                Box(Modifier.padding(top = 4.dp).size(22.dp).clip(CircleShape).background(if (on) ink.primary else Color.Transparent).border(1.5.dp, if (on) Color.Transparent else if (open) ink.control else ink.rule, CircleShape))
                            }
                        }
                    }
                }
            } }
            if (values.size < 30) Adder(stringResource(R.string.w_values_placeholder)) { add(listOf(it)) }
        }
        if (archived.isNotEmpty()) Card(title = stringResource(R.string.w_values_archived, archived.size)) {
            archived.forEachIndexed { i, v ->
                key(v.id) {
                    if (i > 0) Rule()
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(v.str("name").orEmpty(), Modifier.weight(1f).clip(MaterialTheme.shapes.small).clickable(role = Role.Button) { renaming = v }.padding(vertical = 12.dp))
                        Menu(stringResource(R.string.more_for, v.str("name").orEmpty()), listOfNotNull(
                            if (values.size < 30) stringResource(R.string.w_values_restore) to { change(archive(v.id, false)) } else null,
                            stringResource(R.string.w_values_remove) to { remove(v) },
                        ))
                    }
                }
            }
        }
        Small(stringResource(R.string.w_values_about), Modifier.padding(horizontal = 4.dp))
    }
    asked?.let { (id, ids) ->
        val after = changeValues(ui.settings, ui.weekStart, ui.thisWeek) { orderValues(it, ids) }
        val names = listOf(ui.thisWeek, addWeeks(ui.thisWeek, 1)).map { valueOfWeek(after, it, ui.weekStart, ui.thisWeek)?.str("name").orEmpty() }
        Confirm(stringResource(R.string.w_values_ask, values.find { it.id == id }?.str("name").orEmpty(), ids.indexOf(id) + 1), stringResource(R.string.w_values_askText, names[0], names[1]), stringResource(R.string.w_values_move), onClose = { asked = null; shown++ }) { change { orderValues(it, ids) } }
    }
    val now = valueOfWeek(ui.settings, week, ui.weekStart, ui.thisWeek)
    if (picking) Sheet({ picking = false }, stringResource(R.string.w_values_pickFocus)) {
        Muted(stringResource(R.string.w_values_pickFocusText), Modifier.padding(bottom = 8.dp))
        values.forEach { v -> Line(v.str("name").orEmpty(), noteOf(context, v).ifEmpty { null }, onClick = { picking = false; if (v.id != now?.id) choose(v) }, end = { if (v.id == now?.id) Icon(Icons.Check, null, tint = ink.text) }) }
    }
    renaming?.let { v ->
        var name by remember(v.id) { mutableStateOf(v.str("name").orEmpty()) }
        val given = noteOf(context, v)
        var note by remember(v.id) { mutableStateOf(given) }
        var make by remember(v.id) { mutableStateOf(false) }
        Sheet({ renaming = null }, v.str("name").orEmpty()) {
            ValueHistory(ui, v.id, weeks)
            Field(name, { name = it }, stringResource(R.string.w_values_name))
            Field(note, { note = it }, stringResource(R.string.w_values_note), lines = 2)
            if (week == ui.thisWeek && now != null && !v.flag("archived")) {
                if (now.id == v.id) Small(stringResource(R.string.w_values_isFocus), Modifier.padding(vertical = 12.dp)) else SwitchRow(stringResource(R.string.w_values_makeFocus), make, { make = it })
            }
            Primary(stringResource(R.string.save), {
                change { l -> l.change(v.id) { x -> x.with("name" to name.trim()).let { if (note.trim() == given) it else it.with("note" to note.trim()) } } }
                if (make) choose(v)
                renaming = null
            }, Modifier.fillMaxWidth(), enabled = name.isNotBlank())
        }
    }
}

/** The last weeks of one value, a column a week. */
@Composable private fun ValueHistory(ui: Ui, id: String, weeks: List<List<String>>) {
    val context = LocalContext.current
    fun on(d: String) = id in ui.planner.doc("day:$d")?.strings("values").orEmpty()
    val total = weeks.flatten().count(::on)
    // the days only once there is one to see
    if (total == 0) return Small(stringResource(R.string.w_values_noMarks, weeks.size), Modifier.padding(bottom = 12.dp))
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Text(pluralStringResource(R.plurals.w_values_keptDays, total, total), Modifier.weight(1f), style = MaterialTheme.typography.titleMedium)
        Column(horizontalAlignment = Alignment.End) { Small(stringResource(R.string.w_values_lastWeeks, weeks.size)); Small(stringResource(R.string.w_values_lastMarked, dateText(context, weeks.flatten().last(::on), "dMMMM"))) }
    }
    Row(Modifier.fillMaxWidth().padding(top = 8.dp), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
        weeks.forEach { w ->
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                w.forEach { d -> Box(Modifier.fillMaxWidth().height(12.dp).clip(RoundedCornerShape(3.dp)).background(if (on(d)) ink.hue else if (d > ui.today) Color.Transparent else ink.rule)) }
            }
        }
    }
    Row(Modifier.fillMaxWidth().padding(top = 6.dp, bottom = 12.dp)) { Small(dateText(context, weeks.first().first(), "dMMM"), Modifier.weight(1f)); Small(dateText(context, weeks.last().last(), "dMMM")) }
}

// ---- the time report ----

@Composable fun TimeReport(ui: Ui) {
    val context = LocalContext.current
    val today = ui.today
    val start = weekStart(ui.thisWeek, ui.weekStart)
    var period by rememberSaveable { mutableStateOf("thisWeek") }
    var from by rememberSaveable { mutableStateOf(start) }
    var to by rememberSaveable { mutableStateOf(today) }
    val (a, z) = when (period) {
        "thisWeek" -> start to addDays(start, 6)
        "lastWeek" -> addDays(start, -7) to addDays(start, -1)
        "thisMonth" -> monthDays(monthOf(today)).let { it.first() to it.last() }
        "lastMonth" -> monthDays(addMonths(monthOf(today), -1)).let { it.first() to it.last() }
        else -> from to maxOf(from, to)
    }
    NeedDays(ui, a, z)
    val now = rememberMinute(today)
    val days = generateSequence(a) { addDays(it, 1) }.takeWhile { it <= z }.toList()
    val r = remember(ui.planner.docs, a, z, now) { report(days.mapNotNull { d -> ui.planner.doc("day:$d")?.let { d to it } }, today, now) }
    var project by rememberSaveable(a, z) { mutableStateOf<String?>(null) }
    val none = stringResource(R.string.w_timeReport_noProject)
    // a period without blocks is one line for someone who plans; the first-use page is for someone who has not begun
    val first = r.total == 0 && r.focus == 0 && ui.planner.docs.none { (key, e) -> key.startsWith("day:") && e.value?.rows("columns").orEmpty().any { it.rows("blocks").isNotEmpty() } }
    Screen(ui, stringResource(R.string.w_timeReport_title), if (first) null else rangeText(context, a, z), bones = Bones.Chart, needs = "day:$a|day:$z", actions = {
        if (r.rows.isNotEmpty()) Share(ui, stringResource(R.string.w_timeReport_export), "time-report-$a-$z.csv", "text/csv") {
            csv(listOf(listOf(R.string.w_timeReport_csvColumns_0, R.string.w_timeReport_csvColumns_1, R.string.w_timeReport_csvColumns_2, R.string.w_timeReport_csvColumns_3, R.string.w_timeReport_csvColumns_4, R.string.w_timeReport_csvColumns_5, R.string.w_timeReport_csvColumns_6, R.string.w_timeReport_csvColumns_7, R.string.w_timeReport_csvColumns_8).map { context.getString(it) }) +
                r.rows.map { x -> listOf(x.date, timeOf(x.block.start), timeOf(x.block.start + x.minutes), x.minutes, "%.2f".format(java.util.Locale.ROOT, x.minutes / 60.0), context.getString(kindName(x.block.str("kind"))), x.block.str("subject").orEmpty().ifBlank { none }, x.block.str("label"), x.focus) })
        }
    }) {
        if (first) return@Screen FirstUse(stringResource(R.string.w_firstUse_time_title), stringResource(R.string.w_firstUse_time_text), action = stringResource(R.string.w_firstUse_time_plan) to { ui.go("day/$today") }) { TimeSample(ui) }
        ChipRow(Modifier.padding(bottom = 12.dp)) { listOf("thisWeek" to R.string.w_timeReport_thisWeek, "lastWeek" to R.string.w_timeReport_lastWeek, "thisMonth" to R.string.w_timeReport_thisMonth, "lastMonth" to R.string.w_timeReport_lastMonth, "custom" to R.string.w_timeReport_custom).forEach { (id, n) -> Choice(stringResource(n), period == id) { period = id } } }
        if (period == "custom") Row(Modifier.padding(bottom = 12.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            DateField(stringResource(R.string.w_timeReport_from), from, { if (it != null) from = it }, Modifier.weight(1f), clear = false)
            DateField(stringResource(R.string.w_timeReport_to), to, { if (it != null) to = it }, Modifier.weight(1f), clear = false)
        }
        if (r.total == 0 && r.focus == 0) return@Screen Card { Empty(stringResource(R.string.w_timeReport_empty), stringResource(R.string.today)) { ui.go("day/$today") } }
        Card {
            Facts(duration(context, r.total) to stringResource(R.string.w_timeReport_total), duration(context, r.focus) to stringResource(R.string.w_timeReport_focus), hue = true)
            r.planned?.let { p ->
                val d = r.total - p
                Text((if (d > 0) "+" else if (d < 0) "−" else "") + duration(context, kotlin.math.abs(d)), Modifier.padding(top = 16.dp), style = MaterialTheme.typography.titleLarge)
                Small("${stringResource(R.string.w_timeReport_plan)} · ${stringResource(R.string.w_timeReport_planDetail, duration(context, p), duration(context, r.total))}")
            }
        }
        if (days.size <= 31) Card(title = stringResource(R.string.w_timeReport_byDay)) {
            Bars(days.mapIndexed { i, d -> if (days.size <= 7) dateText(context, d, "EEE") else if (i % 7 == 0) d.takeLast(2).toInt().toString() else "" }, listOf(days.map { (r.byDay[it] ?: 0) / 60f } to ink.primary), stringResource(R.string.unit_h)) { ui.go("day/${days[it]}") }
        }
        Card(title = stringResource(R.string.w_timeReport_byProject)) { r.byProject.forEach { (n, m) -> Meter(n.ifEmpty { none }, duration(context, m), m / r.byProject[0].second.toFloat(), if (project == n) ink.primary else ink.hue) { project = if (project == n) null else n } } }
        Card(title = stringResource(R.string.w_timeReport_byKind)) { KINDS.forEach { k -> (r.byKind[k] ?: 0).takeIf { it > 0 }?.let { Meter(stringResource(kindName(k)), duration(context, it), it / r.total.toFloat(), ink.primary) } } }
        Card(title = stringResource(R.string.w_timeReport_byLabel), action = project?.let { stringResource(R.string.w_timeReport_clearProject, it.ifEmpty { none }) to { project = null } }) {
            val labels = r.rows.filter { project == null || it.block.str("subject").orEmpty().trim() == project }.groupBy { it.block.str("label").orEmpty().trim() }.mapValues { (_, l) -> l.sumOf { it.minutes } }.toList().sortedByDescending { it.second }
            labels.take(10).forEach { (n, m) -> Meter(n.ifEmpty { stringResource(R.string.w_timeReport_noLabel) }, duration(context, m), m / labels[0].second.toFloat(), ink.primary) }
            if (labels.size > 10) Line(stringResource(R.string.w_timeReport_other), trailing = duration(context, labels.drop(10).sumOf { it.second }))
        }
    }
}
