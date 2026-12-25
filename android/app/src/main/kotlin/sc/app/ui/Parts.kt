package sc.app.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch
import sc.app.Planner
import sc.app.R
import sc.app.Repo
import sc.app.clock

/** What every screen needs: the documents as they are now, where edits go, and a way to say "done" with an undo. */
class Ui(val repo: Repo, val planner: Planner, private val snackbar: SnackbarHostState, private val scope: CoroutineScope, private val undoLabel: String, val openAccount: () -> Unit) {
    fun undo(message: String, action: () -> Unit) {
        scope.launch {
            snackbar.currentSnackbarData?.dismiss()
            if (snackbar.showSnackbar(message, undoLabel, duration = SnackbarDuration.Short) == SnackbarResult.ActionPerformed) action()
        }
    }
}

/** A screen's title row, its actions, then its content in one scroll. */
@Composable fun Screen(ui: Ui, title: String, sub: String? = null, actions: @Composable RowScope.() -> Unit = {}, scroll: Boolean = true, content: @Composable ColumnScope.() -> Unit) {
    Column(Modifier.fillMaxSize().then(if (scroll) Modifier.verticalScroll(rememberScrollState()) else Modifier).padding(horizontal = 16.dp)) {
        Row(Modifier.fillMaxWidth().padding(top = 12.dp, bottom = 12.dp), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(title, style = MaterialTheme.typography.headlineSmall, modifier = Modifier.semantics { heading() }, maxLines = 2, overflow = TextOverflow.Ellipsis)
                if (sub != null) Text(sub, style = MaterialTheme.typography.bodyMedium, color = ink.muted)
            }
            actions()
            Tool(Icons.Person, stringResource(R.string.account), ui.openAccount)
        }
        content()
        if (scroll) Spacer(Modifier.height(96.dp))
    }
}

@Composable fun Tool(icon: ImageVector, label: String, onClick: () -> Unit, enabled: Boolean = true, tint: Color = ink.text) =
    IconButton(onClick, enabled = enabled) { Icon(icon, label, tint = if (enabled) tint else ink.control) }

@Composable fun Card(modifier: Modifier = Modifier, title: String? = null, trailing: String? = null, padding: Dp = 16.dp, content: @Composable ColumnScope.() -> Unit) {
    Surface(modifier.fillMaxWidth().padding(bottom = 12.dp), shape = MaterialTheme.shapes.medium, color = ink.surface, border = BorderStroke(1.dp, ink.border)) {
        Column(Modifier.padding(padding)) {
            if (title != null) Row(Modifier.fillMaxWidth().padding(bottom = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(title, style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f).semantics { heading() })
                if (trailing != null) Text(trailing, style = MaterialTheme.typography.bodySmall, color = ink.muted)
            }
            content()
        }
    }
}

@Composable fun Rule() = HorizontalDivider(color = ink.rule)
@Composable fun Muted(text: String, modifier: Modifier = Modifier) = Text(text, modifier, color = ink.muted, style = MaterialTheme.typography.bodyMedium)

@Composable fun Primary(text: String, onClick: () -> Unit, modifier: Modifier = Modifier, enabled: Boolean = true) =
    Button(onClick, modifier.heightIn(min = 48.dp), enabled, shape = MaterialTheme.shapes.small) { Text(text) }

@Composable fun Secondary(text: String, onClick: () -> Unit, modifier: Modifier = Modifier, enabled: Boolean = true) =
    OutlinedButton(onClick, modifier.heightIn(min = 48.dp), enabled, shape = MaterialTheme.shapes.small, border = BorderStroke(1.dp, ink.control),
        colors = ButtonDefaults.outlinedButtonColors(contentColor = ink.text), contentPadding = PaddingValues(horizontal = 14.dp)) { Text(text) }

@Composable fun Quiet(text: String, onClick: () -> Unit, modifier: Modifier = Modifier, color: Color = ink.text) =
    TextButton(onClick, modifier.heightIn(min = 48.dp), colors = ButtonDefaults.textButtonColors(contentColor = color), contentPadding = PaddingValues(horizontal = 8.dp)) { Text(text) }

/** One choice of a few, side by side. */
@Composable fun <T> Segments(options: List<Pair<T, String>>, selected: T, onSelect: (T) -> Unit, modifier: Modifier = Modifier) {
    Row(modifier.fillMaxWidth().clip(MaterialTheme.shapes.small).background(ink.raised).padding(2.dp).selectableGroup()) {
        for ((value, label) in options) {
            val on = value == selected
            Box(
                Modifier.weight(1f).heightIn(min = 44.dp).clip(MaterialTheme.shapes.small).background(if (on) ink.chosen else Color.Transparent)
                    .selectable(on, role = Role.Tab) { onSelect(value) }.padding(horizontal = 8.dp, vertical = 10.dp),
                contentAlignment = Alignment.Center,
            ) { Text(label, color = if (on) ink.text else ink.muted, style = MaterialTheme.typography.labelLarge, maxLines = 1, overflow = TextOverflow.Ellipsis) }
        }
    }
}

@Composable fun Choice(label: String, selected: Boolean, onClick: () -> Unit) = FilterChip(
    selected, onClick, { Text(label, maxLines = 1, overflow = TextOverflow.Ellipsis) }, Modifier.heightIn(min = 40.dp).widthIn(max = 260.dp), shape = RoundedCornerShape(20.dp),
    colors = FilterChipDefaults.filterChipColors(containerColor = Color.Transparent, labelColor = ink.text, selectedContainerColor = ink.primary, selectedLabelColor = ink.onPrimary),
    border = FilterChipDefaults.filterChipBorder(true, selected, borderColor = ink.control, selectedBorderColor = ink.primary),
)

@OptIn(ExperimentalLayoutApi::class)
@Composable fun Choices(modifier: Modifier = Modifier, content: @Composable FlowRowScope.() -> Unit) =
    FlowRow(modifier, horizontalArrangement = Arrangement.spacedBy(8.dp), content = content)

/** The square tick of the web client; the whole row around it is the target. */
@Composable fun Tick(on: Boolean, modifier: Modifier = Modifier) = Box(
    modifier.size(22.dp).clip(MaterialTheme.shapes.extraSmall).background(if (on) ink.primary else ink.surface).border(1.5.dp, if (on) ink.primary else ink.muted, MaterialTheme.shapes.extraSmall),
    contentAlignment = Alignment.Center,
) { if (on) Icon(Icons.Check, null, Modifier.size(18.dp), tint = ink.onPrimary) }

/** A ticked line: the box toggles, the words open it when there is something to open. */
@Composable fun TickRow(text: String, done: Boolean, onToggle: () -> Unit, meta: String? = null, late: Boolean = false, onOpen: (() -> Unit)? = null, trailing: @Composable () -> Unit = {}) {
    Row(Modifier.fillMaxWidth().heightIn(min = 52.dp), verticalAlignment = Alignment.CenterVertically) {
        val label = text.ifEmpty { stringResource(R.string.untitled) }
        val words: @Composable (Modifier) -> Unit = { m ->
            Column(m.padding(vertical = 8.dp)) {
                Text(label, color = if (done) ink.muted else ink.text, textDecoration = if (done) TextDecoration.LineThrough else null, style = MaterialTheme.typography.bodyLarge)
                if (!meta.isNullOrEmpty()) Text(meta, color = if (late) ink.negative else ink.muted, style = MaterialTheme.typography.bodySmall)
            }
        }
        if (onOpen == null) Row(Modifier.weight(1f).toggleable(done, role = Role.Checkbox) { onToggle() }, verticalAlignment = Alignment.CenterVertically) {
            Tick(done, Modifier.padding(end = 14.dp))
            words(Modifier.weight(1f))
        } else {
            Box(Modifier.size(48.dp).offset(x = (-13).dp).toggleable(done, role = Role.Checkbox) { onToggle() }.semantics { contentDescription = label }, contentAlignment = Alignment.Center) { Tick(done) }
            words(Modifier.weight(1f).offset(x = (-12).dp).clickable(onClick = onOpen))
        }
        trailing()
    }
}

@Composable fun Field(value: String, onChange: (String) -> Unit, label: String, modifier: Modifier = Modifier, lines: Int = 1, onDone: (() -> Unit)? = null, placeholder: String? = null) {
    // the field owns the cursor; the text is the caller's
    var own by remember { mutableStateOf(TextFieldValue(value, TextRange(value.length))) }
    val shown = if (own.text == value) own else TextFieldValue(value, TextRange(value.length))
    Field(shown, { own = it; if (it.text != value) onChange(it.text) }, label, modifier, lines, onDone, placeholder)
}

@Composable fun Field(value: TextFieldValue, onChange: (TextFieldValue) -> Unit, label: String, modifier: Modifier = Modifier, lines: Int = 1, onDone: (() -> Unit)? = null, placeholder: String? = null) =
    OutlinedTextField(
        value, onChange, modifier.fillMaxWidth(), label = { Text(label) }, placeholder = placeholder?.let { { Text(it, color = ink.muted) } }, minLines = lines, maxLines = if (onDone != null) 4 else lines + 4,
        singleLine = false, shape = MaterialTheme.shapes.small, textStyle = MaterialTheme.typography.bodyLarge,
        keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences, imeAction = if (onDone != null) ImeAction.Done else ImeAction.Default), keyboardActions = KeyboardActions(onDone = { onDone?.invoke() }),
        colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = ink.text, unfocusedBorderColor = ink.control, focusedLabelColor = ink.text, unfocusedLabelColor = ink.muted),
    )

/** A time moved by quarter hours. */
@Composable fun TimeStepper(label: String, minute: Int, onChange: (Int) -> Unit, modifier: Modifier = Modifier, step: Int = 15, range: IntRange = 0..(30 * 60)) {
    val time = clock(LocalContext.current, minute)
    Stepper(label, time, { onChange((minute - step).coerceIn(range)) }, { onChange((minute + step).coerceIn(range)) }, modifier)
}

@Composable fun Stepper(label: String, value: String, onLess: () -> Unit, onMore: () -> Unit, modifier: Modifier = Modifier, style: TextStyle = MaterialTheme.typography.titleMedium) = Column(modifier) {
    if (label.isNotEmpty()) Text(label, color = ink.muted, style = MaterialTheme.typography.bodySmall)
    Row(Modifier.border(1.dp, ink.control, MaterialTheme.shapes.small), verticalAlignment = Alignment.CenterVertically) {
        Tool(Icons.Minus, stringResource(R.string.less_of, label), onLess)
        Text(value, Modifier.weight(1f, fill = false).widthIn(min = 52.dp), style = style, textAlign = androidx.compose.ui.text.style.TextAlign.Center, maxLines = 1)
        Tool(Icons.Plus, stringResource(R.string.more_of, label), onMore)
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable fun Sheet(onClose: () -> Unit, title: String, content: @Composable ColumnScope.() -> Unit) {
    ModalBottomSheet(onClose, sheetState = rememberBottomSheetState(SheetValue.Hidden, setOf(SheetValue.Hidden, SheetValue.Expanded)), containerColor = ink.surface, shape = RoundedCornerShape(topStart = 12.dp, topEnd = 12.dp)) {
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 20.dp).padding(bottom = 20.dp).imePadding(), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            Text(title, style = MaterialTheme.typography.titleLarge, modifier = Modifier.semantics { heading() })
            content()
        }
    }
}
