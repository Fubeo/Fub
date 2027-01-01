// FILE GENERATO — non modificare a mano.
//
// Le union di stringhe del contratto, emesse dagli `enum` senza payload di
// `fub-abi` (crates/fub-abi/tests/ts_enums.rs, decisione 0053). I casi e il
// loro ORDINE vengono dalla dichiarazione Rust; la forma delle stringhe è
// quella di serde (`rename_all = "snake_case"`), cioè quella che attraversa
// davvero l'IPC — non quella del WIT, che è un altro confine.
//
// La prosa di ognuna sta accanto alla sua ri-esportazione in `contract.ts`: qui
// non ci sono commenti perché qui non c'è niente che qualcuno abbia deciso.
//
// Rigenera con: UPDATE_MIRROR=1 cargo test -p fub-abi --test ts_enums

export type Align = "start" | "center" | "end";

export type Axis = "row" | "column";

export type ColumnAlign = "none" | "left" | "center" | "right";

export type CommandReach = "session" | "document" | "documents" | "vault" | "settings";

export type CommandSurface = "slash" | "slash_selection" | "toolbar";

export type ComponentKind = "mode" | "engine" | "service" | "data";

export type ConflictPolicy = "skip" | "replace" | "rename";

export type ContextKind = "document" | "selection" | "mode";

export type DateOrder = "dmy" | "mdy" | "ymd";

export type DocChange = "body" | "frontmatter" | "tags" | "links" | "outline" | "anchors";

export type DrawingLossKind = "unmapped" | "approximated" | "unsupported";

export type DrawingOverlayRole = "selection" | "guide" | "preview" | "measure" | "perspective";

export type DrawingPhase = "preview" | "commit" | "cancel";

export type DrawingPointerKind = "down" | "drag" | "up" | "move" | "double_click";

export type DrawingRefusal =
  | "stale"
  | "unmapped"
  | "empty"
  | "unsupported"
  | "too_large"
  | "closed"
  | "not_ready"
  | "locked"
  | "hidden"
  | "no_memory"
  | "no_preview"
  | "unknown_tool"
  | "loses_link"
;

export type EntryKind = "document" | "asset" | "unknown";

export type EventKind =
  | "vault_opened"
  | "document_changed"
  | "document_removed"
  | "document_renamed"
  | "index_updated"
  | "job_done"
  | "overflow"
  | "custom"
  | "batch_ended"
  | "view_invalidated"
  | "vault_closed"
  | "job_started"
  | "job_progress"
  | "setting_changed"
  | "entry_changed"
  | "entry_removed"
  | "entry_renamed"
  | "trouble"
  | "timer_fired"
;

export type Excerpts = "attach" | "omit";

export type Gate =
  | "command"
  | "view_render"
  | "view_action"
  | "service"
  | "event"
  | "index_feed"
  | "index_forget"
  | "index_up_to_date"
  | "index_reconcile"
  | "format_parse"
  | "syntax_rule"
  | "custom_render"
  | "job"
  | "index_query"
;

export type GridBorderStyle =
  | "thin"
  | "medium"
  | "thick"
  | "dashed"
  | "dotted"
  | "double"
  | "hair"
  | "medium_dashed"
  | "dash_dot"
  | "medium_dash_dot"
  | "dash_dot_dot"
  | "medium_dash_dot_dot"
  | "slant_dash_dot"
;

export type GridCalculation = "automatic" | "automatic_except_tables" | "manual";

export type GridHorizontalAlign =
  | "start"
  | "center"
  | "end"
  | "fill"
  | "justify"
  | "distributed"
;

export type GridJournalMatch = "pending" | "applied" | "conflict";

export type GridObjectKind = "chart" | "sparkline" | "image" | "cell_picture" | "shape";

export type GridObjectMissing = "too_large" | "unsupported";

export type GridScript = "superscript" | "subscript";

export type GridShapeAlign = "left" | "center" | "right";

export type GridShapeAnchor = "top" | "middle" | "bottom";

export type GridShapeKind =
  | "rectangle"
  | "rounded_rectangle"
  | "ellipse"
  | "triangle"
  | "line"
  | "arrow"
  | "text_box"
  | "icon"
  | "ink"
;

export type GridUnderline = "single" | "double" | "single_accounting" | "double_accounting";

export type GridVerticalAlign = "top" | "center" | "bottom" | "justify" | "distributed";

export type GridViewMode = "normal" | "page_layout" | "page_break_preview";

export type HealthCheck =
  | "broken_links"
  | "orphan_documents"
  | "colliding_paths"
  | "unrecognized_dates"
  | "dead_ends"
  | "unused_attachments"
;

export type HourCycle = "h23" | "h12";

export type HttpMethod = "get" | "head" | "post" | "put" | "patch" | "delete";

export type ImportMode = "preview" | "apply";

export type IndexingState = "running" | "ready" | "stopped";

export type Intent = "neutral" | "primary" | "danger";

export type InvokeMode = "apply" | "dry_run";

export type LinkDirection = "outbound" | "inbound" | "both";

export type NoteLevel = "info" | "warning" | "error";

export type PaneMode = "source" | "live_preview" | "reading";

export type PropertyColor =
  | "gray"
  | "brown"
  | "orange"
  | "yellow"
  | "green"
  | "blue"
  | "purple"
  | "pink"
  | "red"
;

export type PropertyType =
  | "text"
  | "list"
  | "number"
  | "checkbox"
  | "date"
  | "date_time"
  | "tags"
  | "select"
  | "status"
  | "url"
  | "relation"
  | "people"
;

export type RenderTarget = "screen" | "print" | "pdf" | "static_site";

export type SettingScope = "vault" | "machine";

export type SettingSource = "default" | "machine" | "vault";

export type Severity = "warning" | "failure";

export type SourceKind = "text" | "bytes";

export type StatusGroup = "todo" | "doing" | "done";

export type TaskStatus = "open" | "done";

export type TextField = "name" | "body" | "tags" | "heading";

export type TextMode = "terms" | "phrase";

export type TextScope = "line" | "block" | "section";

export type TextTolerance = "exact" | "typos";

export type ThemeEngine = "theme-1" | "theme-2";

export type ThemeFontStyle = "normal" | "italic";

export type ThemeLight = "dark" | "light";

export type ThemeMotion = "opacity" | "transform";

export type ViewSurface =
  | "left_sidebar"
  | "right_sidebar"
  | "bottom"
  | "main"
  | "modal"
  | "status_bar"
  | "ribbon"
  | "menu"
  | "context_menu"
  | "settings_tab"
;

export type Weekday =
  | "monday"
  | "tuesday"
  | "wednesday"
  | "thursday"
  | "friday"
  | "saturday"
  | "sunday"
;
