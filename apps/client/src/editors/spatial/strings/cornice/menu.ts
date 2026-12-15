// Stringhe della cornice del disegno: il menu ≡ a due piani (Piano 8 T12, `svzMenu`).

export const MENU_IT = {
  "draw.cornice.menu.label": "Menu del disegno",
  "draw.cornice.menu.back": "Menu",
  "draw.cornice.menu.group": "{name}, {count} comandi",
  "draw.cornice.menu.note.full": "Tutti i comandi del Motore del disegno, nei suoi menu. Per trovarne uno al volo:",
  "draw.cornice.menu.note.full_bare": "Tutti i comandi del Motore del disegno, nei suoi menu.",
  "draw.cornice.menu.note.simple": "Per trovare un comando al volo:",
} as const;

export const MENU_EN: Record<keyof typeof MENU_IT, string> = {
  "draw.cornice.menu.label": "Drawing menu",
  "draw.cornice.menu.back": "Menu",
  "draw.cornice.menu.group": "{name}, {count} commands",
  "draw.cornice.menu.note.full": "Every command of the Drawing Engine, in its menus. To find one quickly:",
  "draw.cornice.menu.note.full_bare": "Every command of the Drawing Engine, in its menus.",
  "draw.cornice.menu.note.simple": "To find a command quickly:",
};
