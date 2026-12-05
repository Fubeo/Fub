// Il kit: le primitive con cui la shell costruisce le sue superfici.
//
// Ognuna riceve elementi e una vita, e non conosce la shell: niente stato
// globale dell'applicazione, niente host, niente testo suo. Le etichette
// arrivano da chi chiama; ciò che si registra si scioglie con la vita.
//
// La geometria che una pelle non decide sta in `kit.css`, qui accanto; il
// resto lo veste `theme/scrittoio/skin/kit.css`.
import "./kit.css";

export { iconButton, labelButton, setPressed, textButton } from "./button";
export type { ButtonChord, ButtonKind, IconButtonOptions, TextButtonOptions } from "./button";

export { openDialog } from "./dialog";
export type { DialogAction, DialogActionKind, DialogHandle, DialogOptions } from "./dialog";

export { textField } from "./field";

export { composingKey, type ComposingFields } from "./ime";
export type { TextField, TextFieldOptions } from "./field";

export { numberField, numberText, roundTo, SCRUB_PX, stepFactor } from "./number-field";
export type { NumberField, NumberFieldOptions } from "./number-field";

export { referencePoint, referencePointStep } from "./reference-point";
export type { ReferencePoint, ReferencePointOptions } from "./reference-point";

export { evaluate } from "./quantity";
export type { Measure, Quantity, QuantityProblem } from "./quantity";

export { colorWell } from "./color/well";
export type { ColorWell, ColorWellOptions } from "./color/well";
export { createColorPicker } from "./color/picker";
export type { ColorChoice, ColorPicker, ColorPickerOptions, ColorPickerText } from "./color/picker";
export { contrastRatio, formatColor, parseColor, parseHex, toHexText } from "./color/model";
export type { ColorFormat, Rgba } from "./color/model";

export { createFontPicker, fontButton, FONT_SOURCES } from "./font-picker";
export type { FontButton, FontButtonOptions, FontChoice, FontPicker, FontPickerOptions, FontPickerText, FontSource } from "./font-picker";

export { HOVER_CLOSE_DELAY_MS, HOVER_OPEN_DELAY_MS, attachHoverCard } from "./hover-card";
export type { HoverCardHandle, HoverCardOptions } from "./hover-card";

export { TYPEAHEAD_MS, createList } from "./list";
export type { ListFocus, ListHandle, ListOptions, ListRole } from "./list";

export { POPOVER_MARGIN_PX, openPopover, placePopover } from "./popover";
export type {
  AnchorBox,
  PlaceOptions,
  Placed,
  PopoverAlign,
  PopoverAnchor,
  PopoverCloseReason,
  PopoverHandle,
  PopoverMotion,
  PopoverOptions,
  PopoverPlacement,
  VirtualAnchor,
} from "./popover";

export { pressable } from "./press";

export { keepFocusOnPress } from "./keep-focus";
export type { KeepFocusOptions } from "./keep-focus";

// La lingua dei menu: tessera, riga ed etichetta, comuni al menu, allo spazio
// comandi e al «/».
export { createTile } from "./tile";
export type { TileOptions, TileParts } from "./tile";
export { createRow, markGlideHost, markLit, markPressed } from "./row";
export type { RowHandle, RowOptions, RowParts } from "./row";
export { createGroupLabel } from "./group-label";
export type { GroupLabelOptions } from "./group-label";

export { RESIST_LIMIT_PX, mountSplitter, resist } from "./splitter";
export type { SplitterHandle, SplitterOptions } from "./splitter";

export { createOptionsBar, overflowing } from "./options-bar";
export type { OptionItem, OptionsBar, OptionsBarOptions } from "./options-bar";

export { createTabs } from "./tabs";
export type { TabSpec, TabsHandle, TabsOptions } from "./tabs";

export { rovingToolbar } from "./toolbar-keys";
export type { RovingToolbar, RovingToolbarOptions } from "./toolbar-keys";

export { FLYOUT_HOLD_MS, createToolRail, toolTip } from "./tool-rail";
export type { RailGroup, RailSlot, RailTool, ToolRail, ToolRailOptions, ToolRailText } from "./tool-rail";

export { createSegm } from "./segm";
export type { SegmChoice, SegmHandle, SegmOptions } from "./segm";
