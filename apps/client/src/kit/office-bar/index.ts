// Punto d'ingresso pubblico del vassoio comune d'ufficio (`kit/office-bar/`, Piano 7 T9).
export { OF_FILL, OF_INK, OF_MARK, ofNight, type OfficeSwatch } from "./palettes";
export { OFFICE_ICONS, ensureOfficeIcons } from "./icons";
export { officeText } from "./strings";
export {
  createOfficeFindRow,
  type OfficeFindOptions,
  type OfficeFindRowHandle,
  type OfficeFindStatus,
} from "./find-row";
export {
  createOfficeZoomBox,
  officeZoom,
  type OfficeZoomBoxHandle,
  type OfficeZoomBoxOptions,
  type OfficeZoomFitChoice,
} from "./zoom-box";
export {
  OF_SLIM,
  OF_TIGHT,
  createOfficeBar,
  type OfficeBarController,
  type OfficeBarSpec,
  type OfficeControlSpec,
  type OfficeItemSpec,
  type OfficeSectionSpec,
} from "./bar";
export { officePop, officePopNow, officePopOff, type OfficePopOptions } from "./popover";
export { officeIcon, officeList, officeListbox, type OfficeListEntry, type OfficeListItem, type OfficeListOptions } from "./list";
export { officeColors, type OfficeColorsOptions } from "./colors";
