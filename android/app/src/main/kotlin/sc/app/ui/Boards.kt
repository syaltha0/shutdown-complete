package sc.app.ui

import android.content.Context
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.snapping.rememberSnapFlingBehavior
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.core.graphics.toColorInt
import kotlinx.coroutines.delay
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import sc.app.*
import sc.app.R
import sc.core.*

private val COLORS = listOf("grey", "blue", "green", "amber", "red")
private val TONES = linkedMapOf("ocean" to Color(0xFF2B5C8A), "forest" to Color(0xFF3A3A3A), "plum" to Color(0xFF6E6A64), "slate" to Color(0xFF4A5560), "rust" to Color(0xFF1D5FBF), "ink" to Color(0xFF141414))
private fun toneName(k: String?) = when (k) { "ocean" -> R.string.w_kbBgNames_ocean; "forest" -> R.string.w_kbBgNames_forest; "plum" -> R.string.w_kbBgNames_plum; "slate" -> R.string.w_kbBgNames_slate; "rust" -> R.string.w_kbBgNames_rust; "ink" -> R.string.w_kbBgNames_ink; else -> R.string.w_kbBgNames_none }
private fun tone(bg: String?): Color? = TONES[bg] ?: bg?.takeIf { it.startsWith("#") && it.length == 7 }?.let { runCatching { Color(it.toColorInt()) }.getOrNull() }?.luminance()?.let { l -> val v = (if (l <= .0031308f) 12.92f * l else 1.055f * Math.pow(l.toDouble(), 1 / 2.4).toFloat() - .055f).coerceIn(0f, 1f); Color(v, v, v) }

/** The account's own projects; the single list of boards kept before projects existed reads as one. */
private fun ownProjects(context: Context, doc: Doc): List<JsonObject> = if (doc["projects"] is JsonArray) doc.rows("projects") else doc.rows("boards").let { b -> if (b.isEmpty()) emptyList() else listOf(obj("id" to "first", "name" to context.getString(R.string.w_kbFirstProject), "boards" to b, "created" to b[0]["created"])) }
private fun changeProject(ui: Ui, context: Context, id: String, team: Boolean, change: (JsonObject) -> JsonObject) {
    if (team) ui.repo.edit("team:$id", change) else ui.repo.edit("boards") { d -> d.with("projects" to ownProjects(context, d).change(id, change), "boards" to null) }
}
private fun JsonObject.cards(): List<JsonObject> = rows("lists").flatMap { it.rows("cards") }
private fun JsonObject.closedCards(): Int = rows("lists").lastOrNull()?.rows("cards")?.size ?: 0

/** A task made from a card was ticked: the card goes to its board's last list. */
fun cardDone(repo: Repo, link: JsonObject) {
    val project = link.str("project").orEmpty()
    fun move(p: JsonObject) = p.with("boards" to p.rows("boards").change(link.str("board").orEmpty()) { b ->
        val lists = b.rows("lists")
        val card = b.cards().find { it.id == link.str("card") }
        if (card == null || lists.last().rows("cards").any { it.id == card.id }) b else b.with("lists" to lists.mapIndexed { i, l -> l.with("cards" to l.rows("cards").filter { it.id != card.id } + if (i == lists.lastIndex) listOf(card) else emptyList()) })
    })
    if (project.startsWith("t:")) repo.edit("team:${project.drop(2)}", ::move) else repo.edit("boards") { d -> d.with("projects" to d.rows("projects").change(project.drop(2), ::move)) }
}
/** A card that came into (or out of) the last list: the task made from it is ticked (or unticked), wherever it was carried since. */
private fun taskOfCard(ui: Ui, card: JsonObject, done: Boolean) {
    val planned = card.child("planned") ?: return
    val id = planned.str("task").orEmpty()
    val day = generateSequence(planned.str("day") ?: return) { addDays(it, 1) }.takeWhile { it <= maxOf(ui.today, planned.str("day")!!) }.find { d -> ui.planner.doc("day:$d")?.rows("tasks")?.any { it.id == id } == true } ?: return
    ui.repo.editDay(day) { d -> changeTask(d, "tasks", id) { it.with("done" to done, "doneAt" to if (done) ui.today else null) } }
}

/** The team projects, null until the server has answered. */
@Composable private fun rememberTeams(ui: Ui): Pair<List<JsonObject>?, () -> Unit> {
    var again by remember { mutableIntStateOf(0) }
    if (ui.planner.local) return emptyList<JsonObject>() to {}
    LaunchedEffect(Unit) { while (true) { delay(20_000); again++ } }
    return (rememberCall(ui, "api/teams", again = again) as? JsonArray)?.filterIsInstance<JsonObject>() to { again++ }
}

@Composable fun Boards(ui: Ui) {
    val context = LocalContext.current
    LaunchedEffect(Unit) { ui.repo.need("boards") }
    val doc = ui.doc("boards")
    val own = ownProjects(context, doc)
    val (answered, refresh) = rememberTeams(ui)
    val teams = answered.orEmpty()
    // without an answer (offline) it does not wait for long
    var waited by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) { delay(1200); waited = true }
    val bare = own.isEmpty() && teams.isEmpty()
    var template by remember { mutableStateOf<JsonObject?>(null) }
    var show by rememberSaveable { mutableStateOf("all") }
    var query by rememberSaveable { mutableStateOf("") }
    var starred by rememberSaveable { mutableStateOf(false) }
    var making by remember { mutableStateOf<Boolean?>(null) }
    val favorites = doc.strings("favorites")
    val sort = ui.settings.child("views")?.child("projects")?.str("sort") ?: "recent"
    fun order(l: List<JsonObject>) = when (sort) { "name" -> l.sortedBy { it.str("name").orEmpty().lowercase() }; "created" -> l.sortedByDescending { it.str("created").orEmpty() }; else -> l.sortedByDescending { Look.text("opened.${it.id}").toLongOrNull() ?: 0 } }
    fun match(p: JsonObject) = (query.isBlank() || (listOf(p.str("name")) + p.rows("boards").map { it.str("name") }).any { holds(it, query) }) && (!starred || p.id in favorites)
    val shared = teams.map { t -> (t.child("value") ?: obj()).with("id" to t.id, "members" to t["members"], "role" to t["role"]) }
    val soon = addDays(ui.today, 7)
    val due = (own.map { "project" to it } + shared.map { "team" to it }).flatMap { (k, p) -> p.rows("boards").flatMap { b -> b.rows("lists").dropLast(1).flatMap { it.rows("cards") }.filter { it.str("due") != null && it.str("due")!! <= soon }.map { Triple("$k/${p.id}/${b.id}/${it.id}", it, "${p.str("name")} · ${b.str("name")}") } } }.sortedBy { it.second.str("due") }

    @Composable fun tile(p: JsonObject, team: Boolean) {
        val color = tone(p.str("background") ?: p.rows("boards").firstOrNull()?.str("background"))
        val words = if (color != null) Color.White else ink.text
        val boards = p.rows("boards")
        val all = boards.sumOf { it.cards().size }
        Surface({ Look.keep("opened.${p.id}", System.currentTimeMillis().toString()); ui.go((if (team) "team/" else "project/") + p.id) }, Modifier.fillMaxWidth().padding(bottom = 10.dp), shape = MaterialTheme.shapes.medium, color = color ?: ink.surface) {
            Column(Modifier.padding(18.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(p.str("name").orEmpty().ifEmpty { stringResource(R.string.w_kbUntitled) }, Modifier.weight(1f), color = words, style = MaterialTheme.typography.titleLarge)
                    val on = p.id in favorites
                    IconButton({ ui.repo.edit("boards") { d -> d.with("favorites" to if (on) favorites - p.id else favorites + p.id) } }) { Icon(Icons.Star, stringResource(R.string.w_kbFavorite, p.str("name").orEmpty()), tint = if (on) words else words.copy(alpha = .4f)) }
                }
                p.str("description")?.ifBlank { null }?.let { Text(it, color = words.copy(alpha = .85f), style = MaterialTheme.typography.bodyMedium, maxLines = 2, overflow = TextOverflow.Ellipsis) }
                Text(listOfNotNull(pluralStringResource(R.plurals.w_kbBoardsN, boards.size, boards.size), if (all > 0) stringResource(R.string.w_kbProgress, boards.sumOf { it.closedCards() }, all) else null, p.rows("members").takeIf { it.isNotEmpty() }?.joinToString(", ") { it.str("name").orEmpty() }).joinToString(" · "), Modifier.padding(top = 10.dp), color = words.copy(alpha = .85f), style = MaterialTheme.typography.bodySmall)
            }
        }
    }
    Screen(ui, stringResource(R.string.w_nav_boards), if (bare) null else pluralStringResource(R.plurals.w_kbProjectsLine, shared.size, own.size, shared.size, due.size), bones = Bones.Rows, needs = "boards|boards", actions = {
        if (!bare) Menu(stringResource(R.string.w_kbSort), listOf("recent" to R.string.w_kbSorts_recent, "name" to R.string.w_kbSorts_name, "created" to R.string.w_kbSorts_created).map { (k, n) -> (if (sort == k) "✓ " else "") + stringResource(n) to { ui.saveView("projects", "sort" to k) } })
        Tool(Icons.Plus, stringResource(R.string.w_kbCreateProject), { making = false })
    }) {
        if (bare && answered == null && !waited) return@Screen
        if (bare) return@Screen FirstUse(stringResource(R.string.w_firstUse_boards_title), stringResource(R.string.w_firstUse_boards_text), listOfNotNull(
            Starter(stringResource(R.string.w_kbCreateProject), stringResource(R.string.w_kbPersonalAbout)) { making = false },
            if (ui.planner.local) null else Starter(stringResource(R.string.w_kbCreateTeamProject), stringResource(R.string.w_kbTeamAbout)) { making = true },
            Starter(stringResource(R.string.w_kbTplMake), stringResource(R.string.w_kbTemplatesAbout)) { template = newTemplate(context, ui.today) },
        )) { BoardSample() }
        if (own.size + shared.size > 3) SearchField(query, { query = it }, stringResource(R.string.w_kbSearchProjects))
        ChipRow(Modifier.padding(bottom = 12.dp)) { if (!ui.planner.local) listOf("all" to R.string.w_kbShow_all, "personal" to R.string.w_kbShow_personal, "team" to R.string.w_kbShow_team).forEach { (k, n) -> Choice(stringResource(n), show == k) { show = k } }; Choice(stringResource(R.string.w_kbFavOnly), starred) { starred = !starred } }
        if (due.isNotEmpty()) Card(title = stringResource(R.string.w_kbSoon)) { due.take(6).forEach { (route, c, where) -> Line(c.str("title").orEmpty(), where, dateText(context, c.str("due")!!, "dMMM"), onClick = { ui.go(route) }, end = {}) } }
        if (show != "team") { order(own.filter(::match)).forEach { tile(it, false) }; Secondary("+  " + stringResource(R.string.w_kbCreateProject), { making = false }, Modifier.fillMaxWidth().padding(bottom = 18.dp)) }
        if (!ui.planner.local && show != "personal") {
            Text(stringResource(R.string.w_kbTeam), Modifier.padding(start = 4.dp, bottom = 2.dp), style = MaterialTheme.typography.titleMedium)
            Small(stringResource(R.string.w_kbTeamAbout), Modifier.padding(start = 4.dp, bottom = 12.dp))
            order(shared.filter(::match)).forEach { tile(it, true) }
            Secondary("+  " + stringResource(R.string.w_kbCreateTeamProject), { making = true }, Modifier.fillMaxWidth().padding(bottom = 18.dp))
        }
    }
    template?.let { t -> TemplateSheet(t, false, { template = null }) { x -> template = null; ui.repo.edit("boards") { d -> d.with("templates" to d.rows("templates") + x) }; ui.say(context.getString(R.string.w_kbTplSaved, x.str("name").orEmpty())) } }
    making?.let { team ->
        var name by remember { mutableStateOf("") }
        var about by remember { mutableStateOf("") }
        Sheet({ making = null }, stringResource(if (team) R.string.w_kbCreateTeamProject else R.string.w_kbCreateProject)) {
            Muted(stringResource(if (team) R.string.w_kbTeamNote else R.string.w_kbPersonalNote))
            Field(name, { name = it }, stringResource(R.string.w_kbProjectTitle), placeholder = stringResource(R.string.w_kbProjectTitlePh))
            Field(about, { about = it }, stringResource(R.string.w_kbProjectDesc), lines = 2, placeholder = stringResource(R.string.w_kbProjectDescPh))
            Primary(stringResource(R.string.w_kbCreate), {
                making = null
                if (team) ui.attempt(context) { val t = ui.repo.call("api/teams", "POST", obj("name" to name.trim(), "description" to about.trim())).obj(); refresh(); ui.go("team/${t.id}") }
                else { val p = obj("id" to uid(), "name" to name.trim(), "description" to about.trim().ifEmpty { null }, "boards" to emptyList<Any>(), "created" to ui.today); ui.repo.edit("boards") { d -> d.with("projects" to ownProjects(context, d) + p, "boards" to null) }; ui.go("project/${p.id}") }
            }, Modifier.fillMaxWidth(), enabled = name.isNotBlank())
        }
    }
}

@Composable fun Project(ui: Ui, id: String, team: Boolean, board: String?, card: String?) {
    val context = LocalContext.current
    val key = if (team) "team:$id" else "boards"
    // others change a shared project: it is asked for again while it is open
    LaunchedEffect(key) { ui.repo.need(key); while (team) { delay(6000); ui.repo.refresh(key) } }
    val project = (if (team) ui.planner.doc(key) else ownProjects(context, ui.doc("boards")).find { it.id == id }) ?: return Screen(ui, stringResource(R.string.w_kbProject)) { Loading { Card { BoneRows(4) }; Card { BoneRows(3) } } }
    val boards = project.rows("boards")
    var chosen by rememberSaveable { mutableStateOf(board) }
    var open by rememberSaveable { mutableStateOf(card) }
    var sheet by remember { mutableStateOf<String?>(null) }
    var labels by remember { mutableStateOf(setOf<String>()) }
    var query by rememberSaveable { mutableStateOf("") }
    val b = boards.find { it.id == chosen } ?: boards.firstOrNull()
    fun change(f: (JsonObject) -> JsonObject) = changeProject(ui, context, id, team, f)
    fun changeBoard(f: (JsonObject) -> JsonObject) { val x = b?.id ?: return; change { p -> p.with("boards" to p.rows("boards").change(x, f)) } }
    fun place(c: JsonObject, list: String, at: Int) {
        val lists = b!!.rows("lists")
        val last = lists.last().id
        val from = lists.find { l -> l.rows("cards").any { it.id == c.id } }?.id
        if ((list == last) != (from == last)) taskOfCard(ui, c, list == last)
        changeBoard { x -> x.with("lists" to x.rows("lists").map { l -> val rest = l.rows("cards").filter { it.id != c.id }; l.with("cards" to if (l.id == list) rest.toMutableList().apply { add(at.coerceIn(0, size), c) } else rest) }) }
    }
    val filtering = labels.isNotEmpty() || query.isNotBlank()
    fun visible(c: JsonObject) = (labels.isEmpty() || c.strings("labels").any { it in labels }) && (query.isBlank() || holds("${c.str("title")} ${c.str("description").orEmpty()}", query))

    Screen(ui, project.str("name").orEmpty().ifEmpty { stringResource(R.string.w_kbUntitled) }, b?.let { stringResource(R.string.w_kbProgress, it.closedCards(), it.cards().size) }, scroll = null, actions = {
        if (b != null) Tool(Icons.Search, stringResource(R.string.w_kbFilterLabel), { sheet = "filter" }, tint = if (filtering) ink.hue else ink.text)
        Menu(stringResource(R.string.w_kbMenu), listOfNotNull(
            stringResource(R.string.w_kbNewBoard) to { sheet = "board" },
            if (b != null) stringResource(R.string.edit_board) to { sheet = "rename" } else null,
            if (b != null) stringResource(R.string.w_kbTplFromBoard) to { sheet = "template" } else null,
            null,
            stringResource(R.string.w_kbEditProject) to { sheet = "project" },
            if (team) stringResource(R.string.w_kbMembers) to { sheet = "members" } else null,
        ), tint = ink.text)
    }) {
        if (b == null) return@Screen Card { Text(stringResource(R.string.w_kbFirstBoardOf, project.str("name").orEmpty()), style = MaterialTheme.typography.titleMedium); Empty(stringResource(R.string.w_kbFirstBoardBody), stringResource(R.string.w_kbNewBoard)) { sheet = "board" } }
        if (boards.size > 1) ChipRow(Modifier.padding(bottom = 12.dp)) { boards.forEach { x -> Choice(x.str("name").orEmpty(), x.id == b.id) { chosen = x.id } } }
        val lists = b.rows("lists")
        val state = rememberLazyListState()
        LazyRow(Modifier.weight(1f).fillMaxWidth(), state, flingBehavior = rememberSnapFlingBehavior(state), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            itemsIndexed(lists, key = { _, l -> l.id }) { li, l ->
                val cards = l.rows("cards")
                fun list(f: (JsonObject) -> JsonObject) = changeBoard { x -> x.with("lists" to x.rows("lists").change(l.id, f)) }
                var renaming by remember { mutableStateOf(false) }
                Surface(Modifier.fillParentMaxWidth(if (lists.size == 1) 1f else .84f).padding(bottom = 12.dp), shape = MaterialTheme.shapes.medium, color = ink.surface) {
                    Column(Modifier.padding(12.dp)) {
                        Row(Modifier.padding(start = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                            Text(l.str("name").orEmpty(), Modifier.weight(1f), style = MaterialTheme.typography.titleMedium); Small(cards.size.toString())
                            Menu(stringResource(R.string.w_kbListMenu, l.str("name").orEmpty()), listOfNotNull(
                                stringResource(R.string.w_kbRename) to { renaming = true },
                                if (li > 0) stringResource(R.string.w_kbMoveL) to { changeBoard { x -> x.with("lists" to x.rows("lists").toMutableList().apply { add(li - 1, removeAt(li)) }) } } else null,
                                if (li < lists.lastIndex) stringResource(R.string.w_kbMoveR) to { changeBoard { x -> x.with("lists" to x.rows("lists").toMutableList().apply { add(li + 1, removeAt(li)) }) } } else null,
                                stringResource(R.string.w_kbDeleteList) to { changeBoard { x -> x.with("lists" to x.rows("lists").filter { it.id != l.id }) }; ui.undo(context.getString(R.string.deleted, l.str("name"))) { changeBoard { x -> x.with("lists" to x.rows("lists").toMutableList().apply { add(li.coerceAtMost(size), l) }) } } },
                            ))
                        }
                        Column(Modifier.weight(1f, fill = false).verticalScroll(rememberScrollState())) {
                            Sortable(cards.filter(::visible), { ids -> list { x -> x.with("cards" to x.rows("cards").let { all -> if (filtering) all else ids.mapNotNull { i -> all.find { it.id == i } } }) } }) { c -> CardTile(ui, b, c, li == lists.lastIndex) { open = c.id } }
                        }
                        Adder(stringResource(R.string.w_kbAddCard)) { t -> list { x -> x.with("cards" to x.rows("cards") + obj("id" to uid(), "title" to t, "description" to "", "labels" to emptyList<String>(), "checklist" to emptyList<Any>(), "created" to ui.today)) } }
                    }
                }
                if (renaming) NameSheet(stringResource(R.string.w_kbListName), l.str("name").orEmpty(), { renaming = false }) { n -> list { it.with("name" to n) } }
            }
            item { Surface(Modifier.fillParentMaxWidth(.7f), shape = MaterialTheme.shapes.medium, color = ink.raised) { Box(Modifier.padding(12.dp)) { Adder(stringResource(R.string.w_kbAddList)) { n -> changeBoard { x -> x.with("lists" to x.rows("lists") + obj("id" to uid(), "name" to n, "cards" to emptyList<Any>())) } } } } }
        }
    }
    val from = b?.rows("lists")?.find { l -> l.rows("cards").any { it.id == open } }
    val c = from?.rows("cards")?.find { it.id == open }
    if (b != null && c != null) CardSheet(ui, (if (team) "t:" else "p:") + id, b, from, c, ::changeBoard, ::place) { open = null }
    when (sheet) {
        "board" -> NewBoard(ui, { sheet = null }) { x -> change { p -> p.with("boards" to p.rows("boards") + x) }; chosen = x.id }
        "filter" -> Sheet({ sheet = null }, stringResource(R.string.w_kbFilterLabel)) {
            Field(query, { query = it }, stringResource(R.string.w_kbSearch))
            Choices { b!!.rows("labels").forEach { l -> Choice(l.str("name").orEmpty(), l.id in labels) { labels = if (l.id in labels) labels - l.id else labels + l.id } } }
            if (filtering) Quiet(stringResource(R.string.w_kbClear), { labels = emptySet(); query = "" })
        }
        "template" -> NameSheet(stringResource(R.string.w_kbTplName), b!!.str("name").orEmpty(), { sheet = null }) { n ->
            val names = b.rows("labels").associate { it.id to it.str("name").orEmpty() }
            val t = obj("id" to uid(), "name" to n, "created" to ui.today, "labels" to b.rows("labels").map { obj("name" to it["name"], "color" to it["color"]) }, "lists" to b.rows("lists").map { l -> obj("name" to l["name"], "cards" to l.rows("cards").map { x -> obj("title" to x["title"], "description" to x.str("description")?.ifEmpty { null }, "labels" to x.strings("labels").mapNotNull { names[it] }.ifEmpty { null }, "checklist" to x.rows("checklist").map { it.str("text").orEmpty() }.ifEmpty { null }) }.ifEmpty { null }) })
            ui.repo.edit("boards") { d -> d.with("templates" to d.rows("templates") + t) }
            ui.say(context.getString(R.string.w_kbTplSaved, n))
        }
        "rename" -> EditSheet(ui, b!!, stringResource(R.string.edit_board), stringResource(R.string.w_kbDeleteBoard), false, { sheet = null }, {
            val at = boards.indexOf(b)
            change { p -> p.with("boards" to p.rows("boards").filter { it.id != b.id }) }
            ui.undo(context.getString(R.string.deleted, b.str("name"))) { change { p -> p.with("boards" to p.rows("boards").toMutableList().apply { add(at.coerceIn(0, size), b) }) } }
        }) { x -> changeBoard { it.with("name" to x["name"]) } }
        "project" -> EditSheet(ui, project, stringResource(R.string.w_kbEditProject), stringResource(if (team) R.string.w_kbDeleteForAll else R.string.w_kbDeleteProject), true, { sheet = null }, {
            if (team) ui.attempt(context) { ui.repo.call("api/teams/$id", "DELETE"); ui.back() }
            else { ui.back(); ui.repo.edit("boards") { d -> d.with("projects" to d.rows("projects").filter { it.id != id }) }; ui.undo(context.getString(R.string.deleted, project.str("name"))) { ui.repo.edit("boards") { d -> d.with("projects" to d.rows("projects") + project) } } }
        }) { x -> change { it.with("name" to x["name"], "description" to x["description"], "background" to x["background"]) } }
        "members" -> Members(ui, id) { sheet = null }
    }
}

@Composable private fun CardTile(ui: Ui, b: JsonObject, c: JsonObject, last: Boolean, onOpen: () -> Unit) {
    val context = LocalContext.current
    Column(Modifier.fillMaxWidth().clickable(role = Role.Button, onClick = onOpen).padding(horizontal = 6.dp, vertical = 12.dp)) {
        val labels = c.strings("labels").mapNotNull { id -> b.rows("labels").find { it.id == id } }
        if (labels.isNotEmpty()) Row(Modifier.padding(bottom = 6.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) { labels.take(4).forEach { l -> Row(verticalAlignment = Alignment.CenterVertically) { Box(Modifier.size(8.dp).clip(CircleShape).background(labelColor(l.str("color")))); Small(l.str("name").orEmpty(), Modifier.padding(start = 4.dp)) } } }
        Text(c.str("title").orEmpty(), color = if (last) ink.muted else ink.text)
        val list = c.rows("checklist")
        val due = c.str("due")
        val bits = listOfNotNull(due?.let { dateText(context, it, "dMMM") }, c.int("estimate")?.let { duration(context, it) }, if (list.isEmpty()) null else "${list.count { it.flag("done") }}/${list.size}", if (c.str("description").isNullOrBlank()) null else "≡", c.child("stopwatch")?.let { watchText(it, System.currentTimeMillis()) })
        if (bits.isNotEmpty()) Small(bits.joinToString(" · "), Modifier.padding(top = 4.dp), color = if (due != null && due < ui.today && !last) ink.negative else ink.muted)
    }
}
private fun watchSeconds(w: JsonObject, now: Long) = (w.int("total") ?: 0) + (w.num("startedAt")?.let { maxOf(0, ((now - it.toLong()) / 1000).toInt()) } ?: 0)
private fun watchText(w: JsonObject, now: Long) = watchSeconds(w, now).let { "%d:%02d:%02d".format(java.util.Locale.ROOT, it / 3600, it / 60 % 60, it % 60) }

@Composable private fun CardSheet(ui: Ui, project: String, b: JsonObject, list: JsonObject, c: JsonObject, changeBoard: ((JsonObject) -> JsonObject) -> Unit, place: (JsonObject, String, Int) -> Unit, onClose: () -> Unit) {
    val context = LocalContext.current
    fun set(vararg f: Pair<String, Any?>) = changeBoard { x -> x.with("lists" to x.rows("lists").map { l -> l.with("cards" to l.rows("cards").change(c.id) { it.with(*f) }) }) }
    var title by remember(c.id) { mutableStateOf(c.str("title").orEmpty()) }
    var color by remember { mutableStateOf(COLORS[b.rows("labels").size % COLORS.size]) }
    val now by produceState(System.currentTimeMillis()) { while (true) { delay(1000); value = System.currentTimeMillis() } }
    Sheet(onClose, stringResource(R.string.w_kbCardTitle)) {
        Field(title, { title = it.replace("\n", " "); if (title.isNotBlank()) set("title" to title.trim()) }, stringResource(R.string.w_kbCardTitle))
        Picker(stringResource(R.string.w_kbMoveTo), b.rows("lists").map { it.id to it.str("name").orEmpty() }, list.id, { to -> if (to != list.id) place(c, to, b.rows("lists").first { it.id == to }.rows("cards").size) })
        Column {
            Small(stringResource(R.string.w_kbLabels), Modifier.padding(bottom = 4.dp))
            Choices { b.rows("labels").forEach { l -> val on = l.id in c.strings("labels"); Choice(l.str("name").orEmpty(), on) { set("labels" to if (on) c.strings("labels") - l.id else c.strings("labels") + l.id) } } }
            ColorDots(color) { color = it ?: "grey" }
            Adder(stringResource(R.string.w_kbCreateLabel)) { n -> val l = obj("id" to uid(), "name" to n, "color" to color); changeBoard { x -> x.with("labels" to x.rows("labels") + l) }; set("labels" to c.strings("labels") + l.id) }
        }
        DateField(stringResource(R.string.w_kbDueDate), c.str("due"), { set("due" to it) }, start = ui.today)
        Column { Small(stringResource(R.string.w_kbEstimate), Modifier.padding(bottom = 4.dp)); EstimateChips(c.int("estimate")) { set("estimate" to it) } }
        val watch = c.child("stopwatch")
        val runs = watch?.num("startedAt") != null
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) { Small(stringResource(R.string.w_kbStopwatch)); Text(watch?.let { watchText(it, now) } ?: "0:00:00", style = MaterialTheme.typography.titleLarge.copy(fontFeatureSettings = "tnum")) }
            if (watch != null && !runs) Tool(Icons.Close, stringResource(R.string.w_kbSwReset), { set("stopwatch" to null) }, tint = ink.muted)
            Secondary(stringResource(if (runs) R.string.w_kbSwStop else R.string.w_kbSwStart), { set("stopwatch" to if (runs) obj("total" to watchSeconds(watch!!, System.currentTimeMillis())) else obj("total" to (watch?.int("total") ?: 0), "startedAt" to System.currentTimeMillis())) })
        }
        Column { Small(stringResource(R.string.w_kbDescription), Modifier.padding(bottom = 4.dp)); key(c.id) { Notes(c.str("description").orEmpty(), { set("description" to it) }, stringResource(R.string.w_kbDescriptionPh), lines = 3) } }
        StepsEditor(c.rows("checklist"), stringResource(R.string.w_kbTasks)) { set("checklist" to it) }
        fun task() = obj("id" to uid(), "text" to c["title"], "done" to false, "due" to c["due"], "estimate" to c["estimate"], "card" to obj("project" to project, "board" to b.id, "card" to c.id))
        Column {
            Line(stringResource(R.string.w_kbToToday), c.child("planned")?.str("day")?.let { stringResource(R.string.w_kbPlannedOn, dateText(context, it, "dMMM")) }, icon = Icons.Day, onClick = { val t = task(); ui.repo.editDay(ui.today) { d -> d.with("tasks" to d.rows("tasks") + t) }; set("planned" to obj("day" to ui.today, "task" to t.id)); ui.say(R.string.w_kbSentToday) }, end = {})
            if (ui.on("inbox")) Line(stringResource(R.string.w_kbToInbox), icon = Icons.Tasks, onClick = { ui.repo.edit("inbox") { d -> d.with("items" to d.rows("items") + task().with("created" to iso(System.currentTimeMillis()))) }; ui.say(R.string.w_kbSentInbox) }, end = {})
            Line(stringResource(R.string.w_kbDuplicate), icon = Icons.Template, onClick = {
                val copy = c.with("id" to uid(), "title" to context.getString(R.string.w_kbCopyOf, c.str("title")), "checklist" to c.rows("checklist").map { it.with("id" to uid()) }, "created" to ui.today, "stopwatch" to null, "planned" to null)
                changeBoard { x -> x.with("lists" to x.rows("lists").change(list.id) { l -> l.with("cards" to l.rows("cards").toMutableList().apply { add(indexOfFirst { it.id == c.id } + 1, copy) }) }) }
                ui.say(R.string.w_kbDuplicated); onClose()
            }, end = {})
            Line(stringResource(R.string.w_kbDeleteCard), icon = Icons.Close, danger = true, onClick = {
                onClose()
                val at = list.rows("cards").indexOfFirst { it.id == c.id }
                changeBoard { x -> x.with("lists" to x.rows("lists").map { l -> l.with("cards" to l.rows("cards").filter { it.id != c.id }) }) }
                ui.undo(context.getString(R.string.deleted, c.str("title"))) { changeBoard { x -> x.with("lists" to x.rows("lists").change(list.id) { l -> l.with("cards" to l.rows("cards").toMutableList().apply { add(at.coerceIn(0, size), c) }) }) } }
            }, end = {})
        }
    }
}

@Composable private fun NameSheet(title: String, first: String, onClose: () -> Unit, onSave: (String) -> Unit) {
    var name by remember { mutableStateOf(first) }
    Sheet(onClose, title) { Field(name, { name = it }, title); Primary(stringResource(R.string.save), { onSave(name.trim()); onClose() }, Modifier.fillMaxWidth(), enabled = name.isNotBlank()) }
}

@Composable private fun EditSheet(ui: Ui, first: JsonObject, title: String, delete: String, project: Boolean, onClose: () -> Unit, onDelete: () -> Unit, onSave: (JsonObject) -> Unit) {
    var x by remember { mutableStateOf(first) }
    var sure by remember { mutableStateOf(false) }
    Sheet(onClose, title) {
        Field(x.str("name").orEmpty(), { x = x.with("name" to it) }, stringResource(if (project) R.string.w_kbProjectTitle else R.string.w_kbName))
        if (project) {
            Field(x.str("description").orEmpty(), { x = x.with("description" to it.ifBlank { null }) }, stringResource(R.string.w_kbProjectDesc), lines = 2)
            Column { Small(stringResource(R.string.w_kbBackground), Modifier.padding(bottom = 6.dp)); Choices { (listOf<String?>(null) + TONES.keys).forEach { k -> Choice(stringResource(toneName(k)), x.str("background") == k) { x = x.with("background" to k) } } } }
        }
        Row(verticalAlignment = Alignment.CenterVertically) { Quiet(delete, { sure = true }, color = ink.negative); Spacer(Modifier.weight(1f)); Primary(stringResource(R.string.save), { onSave(x.with("name" to x.str("name")!!.trim())); onClose() }, enabled = !x.str("name").isNullOrBlank()) }
    }
    if (sure) Confirm("$delete?", first.str("name"), delete, true, { sure = false }) { onClose(); onDelete() }
    check(ui.today.isNotEmpty())
}

private val STARTS = listOf(
    "flow" to (R.string.w_kbTemplates_flow_name to listOf(R.string.w_kbTemplates_flow_lists_0, R.string.w_kbTemplates_flow_lists_1, R.string.w_kbTemplates_flow_lists_2)),
    "study" to (R.string.w_kbTemplates_study_name to listOf(R.string.w_kbTemplates_study_lists_0, R.string.w_kbTemplates_study_lists_1, R.string.w_kbTemplates_study_lists_2, R.string.w_kbTemplates_study_lists_3)),
    "project" to (R.string.w_kbTemplates_project_name to listOf(R.string.w_kbTemplates_project_lists_0, R.string.w_kbTemplates_project_lists_1, R.string.w_kbTemplates_project_lists_2, R.string.w_kbTemplates_project_lists_3, R.string.w_kbTemplates_project_lists_4)),
    "week" to (R.string.w_kbTemplates_week_name to listOf(R.string.w_kbTemplates_week_lists_0, R.string.w_kbTemplates_week_lists_1, R.string.w_kbTemplates_week_lists_2, R.string.w_kbTemplates_week_lists_3)),
    "empty" to (R.string.w_kbTemplates_empty_name to emptyList()),
)

private fun newTemplate(context: Context, today: String) = obj("id" to uid(), "name" to "", "created" to today, "labels" to emptyList<Any>(), "lists" to STARTS[0].second.second.map { obj("name" to context.getString(it)) })

@Composable private fun NewBoard(ui: Ui, onClose: () -> Unit, onMake: (JsonObject) -> Unit) {
    val context = LocalContext.current
    val mine = ui.doc("boards").rows("templates")
    var name by remember { mutableStateOf("") }
    var kind by remember { mutableStateOf("flow") }
    var editing by remember { mutableStateOf<JsonObject?>(null) }
    fun make(): JsonObject {
        val own = mine.find { it.id == kind }
        if (own != null) {
            val labels = own.rows("labels").map { obj("id" to uid(), "name" to it["name"], "color" to it["color"]) }
            return obj("id" to uid(), "name" to name.trim(), "created" to ui.today, "labels" to labels, "lists" to own.rows("lists").map { l -> obj("id" to uid(), "name" to l["name"], "cards" to l.rows("cards").map { c ->
                obj("id" to uid(), "title" to c["title"], "description" to c.str("description").orEmpty(), "labels" to c.strings("labels").mapNotNull { n -> labels.find { it.str("name") == n }?.id }, "checklist" to c.strings("checklist").map { obj("id" to uid(), "text" to it, "done" to false) }, "created" to ui.today)
            }) })
        }
        return obj("id" to uid(), "name" to name.trim(), "created" to ui.today, "lists" to STARTS.first { it.first == kind }.second.second.map { obj("id" to uid(), "name" to context.getString(it), "cards" to emptyList<Any>()) },
            "labels" to listOf(R.string.w_kbLabelDefaults_0 to "red", R.string.w_kbLabelDefaults_1 to "blue", R.string.w_kbLabelDefaults_2 to "green").map { (n, c) -> obj("id" to uid(), "name" to context.getString(n), "color" to c) })
    }
    Sheet(onClose, stringResource(R.string.w_kbNewBoard)) {
        Field(name, { name = it }, stringResource(R.string.w_kbName), placeholder = stringResource(R.string.w_kbBoardPh))
        Small(stringResource(R.string.w_kbStart))
        Column {
            STARTS.forEach { (id, x) -> val (n, lists) = x; Line(stringResource(n), lists.map { stringResource(it) }.joinToString(" → ").ifEmpty { stringResource(R.string.w_kbEmptyLists) }, onClick = { kind = id }, end = { if (kind == id) Icon(Icons.Check, null) }) }
            mine.forEach { t -> Line(t.str("name").orEmpty(), t.rows("lists").joinToString(" → ") { it.str("name").orEmpty() }, onClick = { kind = t.id }, end = { if (kind == t.id) Icon(Icons.Check, null); Tool(Icons.Pencil, stringResource(R.string.w_kbTplEdit), { editing = t }, tint = ink.muted); Tool(Icons.Close, stringResource(R.string.w_kbTplDelete), { if (kind == t.id) kind = "flow"; ui.repo.edit("boards") { d -> d.with("templates" to d.rows("templates").filter { it.id != t.id }) }; ui.undo(context.getString(R.string.deleted, t.str("name"))) { ui.repo.edit("boards") { d -> d.with("templates" to d.rows("templates") + t) } } }, tint = ink.muted) }) }
            Line(stringResource(R.string.w_kbTplMake), icon = Icons.Plus, onClick = {
                editing = newTemplate(context, ui.today)
            }, end = {})
        }
        Primary(stringResource(R.string.w_kbNew), { onMake(make()); onClose() }, Modifier.fillMaxWidth(), enabled = name.isNotBlank())
    }
    editing?.let { t -> TemplateSheet(t, mine.any { it.id == t.id }, { editing = null }) { x ->
        editing = null
        kind = x.id
        ui.repo.edit("boards") { d -> d.rows("templates").let { l -> d.with("templates" to if (l.any { it.id == x.id }) l.change(x.id) { x } else l + x) } }
    } }
}

/** The lists and labels a new board can start with, put together or changed by hand. The cards a template holds stay in it. */
@Composable private fun TemplateSheet(first: JsonObject, known: Boolean, onClose: () -> Unit, onSave: (JsonObject) -> Unit) {
    var name by remember { mutableStateOf(first.str("name").orEmpty()) }
    // each row has a key of its own while it is edited; a label also remembers the name its cards know it by
    var lists by remember { mutableStateOf(first.rows("lists").map { it.with("id" to uid()) }) }
    var labels by remember { mutableStateOf(first.rows("labels").map { it.with("id" to uid(), "was" to it["name"]) }) }
    fun move(i: Int, by: Int) { lists = lists.toMutableList().apply { add(i + by, removeAt(i)) } }
    fun save() {
        val kept = labels.filter { !it.str("name").isNullOrBlank() }
        val now = kept.mapNotNull { l -> l.str("was")?.let { it to l.str("name")!!.trim() } }.toMap()
        onSave(first.with("name" to name.trim(), "labels" to kept.map { obj("name" to it.str("name")!!.trim(), "color" to it["color"]) }, "lists" to lists.filter { !it.str("name").isNullOrBlank() }.map { l ->
            obj("name" to l.str("name")!!.trim(), "cards" to l.rows("cards").map { c -> c.with("labels" to c.strings("labels").mapNotNull { now[it] }.ifEmpty { null }) }.ifEmpty { null })
        }))
    }
    Sheet(onClose, stringResource(if (known) R.string.w_kbTplEdit else R.string.w_kbTplNew)) {
        Field(name, { name = it.take(80) }, stringResource(R.string.w_kbTplName))
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Small(stringResource(R.string.w_kbTplLists))
            lists.forEachIndexed { i, l ->
                key(l.id) {
                    val of = l.str("name").orEmpty().ifBlank { (i + 1).toString() }
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Field(l.str("name").orEmpty(), { v -> lists = lists.change(l.id) { it.with("name" to v.take(60)) } }, stringResource(R.string.w_kbTplListN, i + 1), Modifier.weight(1f))
                        Tool(Icons.Up, stringResource(R.string.w_kbTplUp, of), { move(i, -1) }, enabled = i > 0, tint = ink.muted)
                        Tool(Icons.Down, stringResource(R.string.w_kbTplDown, of), { move(i, 1) }, enabled = i < lists.lastIndex, tint = ink.muted)
                        Tool(Icons.Close, stringResource(R.string.remove_of, of), { lists = lists.filter { it.id != l.id } }, tint = ink.muted)
                    }
                }
            }
            Quiet("+ " + stringResource(R.string.w_kbTplAddList), { lists = lists + obj("id" to uid(), "name" to "") }, color = ink.muted)
        }
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Small(stringResource(R.string.w_kbLabels))
            labels.forEach { l ->
                key(l.id) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Field(l.str("name").orEmpty(), { v -> labels = labels.change(l.id) { it.with("name" to v.take(30)) } }, stringResource(R.string.w_kbTplLabelPh), Modifier.weight(1f))
                        Tool(Icons.Close, stringResource(R.string.remove_of, l.str("name").orEmpty()), { labels = labels.filter { it.id != l.id } }, tint = ink.muted)
                    }
                    ColorDots(l.str("color")) { c -> labels = labels.change(l.id) { it.with("color" to (c ?: "grey")) } }
                }
            }
            Quiet("+ " + stringResource(R.string.w_kbTplAddLabel), { labels = labels + obj("id" to uid(), "name" to "", "color" to COLORS[labels.size % COLORS.size]) }, color = ink.muted)
        }
        val cards = lists.sumOf { it.rows("cards").size }
        if (cards > 0) Small(stringResource(R.string.w_kbTplHasCards, cards))
        Primary(stringResource(R.string.w_kbTplSave), ::save, Modifier.fillMaxWidth(), enabled = name.isNotBlank())
    }
}

@Composable private fun Members(ui: Ui, id: String, onClose: () -> Unit) {
    val context = LocalContext.current
    val (answered, refresh) = rememberTeams(ui)
    val teams = answered.orEmpty()
    val team = teams.find { it.id == id }
    val members = team?.rows("members").orEmpty()
    val friends = rememberCall(ui, "api/friends").obj().rows("friends").filter { f -> members.none { it.id == f.id } }
    val history = (rememberCall(ui, "api/teams/$id/history", again = members.size) as? JsonArray)?.filterIsInstance<JsonObject>().orEmpty()
    val owner = team?.str("role") == "owner"
    var leaving by remember { mutableStateOf(false) }
    Sheet(onClose, stringResource(R.string.w_kbMembers)) {
        Column { members.forEach { m -> Line(m.str("name").orEmpty() + if (m.flag("you")) " (${stringResource(R.string.w_kbYou)})" else "", if (m.str("role") == "owner") stringResource(R.string.w_kbOwner) else null, end = { if (owner && !m.flag("you")) Quiet(stringResource(R.string.w_kbRemove), { ui.attempt(context) { ui.repo.call("api/teams/$id/members/${m.id}", "DELETE"); refresh() } }, color = ink.negative) }) } }
        if (owner) Column {
            Small(stringResource(R.string.w_kbAddMember))
            if (friends.isEmpty()) Muted(stringResource(R.string.w_kbNoFriends))
            friends.forEach { f -> Line(f.str("name").orEmpty(), end = { Quiet(stringResource(R.string.w_kbAdd), { ui.attempt(context) { ui.repo.call("api/teams/$id/members", "POST", obj("id" to f.id)); refresh() } }) }) }
        }
        if (history.isNotEmpty()) Column {
            Small(stringResource(R.string.w_kbHistory_title))
            history.take(20).forEach { h ->
                val who = h.str("actorName").orEmpty()
                val whom = h.str("subjectName").orEmpty()
                Line(when (h.str("action")) { "project-created" -> stringResource(R.string.w_kbHistory_project_created, who); "member-added" -> stringResource(R.string.w_kbHistory_member_added, who, whom); "member-removed" -> stringResource(R.string.w_kbHistory_member_removed, who, whom); "member-left" -> stringResource(R.string.w_kbHistory_member_left, whom); else -> stringResource(R.string.w_kbHistory_ownership_transferred, who, whom) }, h.str("at")?.take(10)?.let { dateText(context, it, "dMMMy") })
            }
        }
        if (!owner && team != null) Quiet(stringResource(R.string.w_kbLeave), { leaving = true }, color = ink.negative)
    }
    if (leaving) Confirm(stringResource(R.string.w_kbLeave), null, stringResource(R.string.w_kbLeaveSure), true, { leaving = false }) { ui.attempt(context) { ui.repo.call("api/teams/$id/members/${ui.repo.account.userId}", "DELETE"); ui.back() } }
    check(JsonNull.isString.not())
}
