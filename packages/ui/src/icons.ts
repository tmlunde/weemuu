// Weemuu's line icons, by name: the sidebar's and the header's, and the ones Weemuu's design
// library shows (packages/shared template-library.ts TEMPLATE_ICONS). 24 px grid, drawn with a
// 1.6 stroke in currentColor by lineIcon() (components.ts).
export const LINE_ICONS = {
  needs: ["M3 13h5l2 3h4l2-3h5", "M5 5h14l2 8v6H3v-6z"],
  chat: ["M4 5h16v11H9l-5 4z"],
  work: ["M9 7h11", "M9 12h11", "M9 17h7", "M5 6.2v.01", "M5 11.2v.01", "M5 16.2v.01"],
  team: ["M9 5.5a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7z", "M2.5 20a6.5 6.5 0 0 1 13 0", "M16 5.5a3.5 3.5 0 0 1 0 7", "M18 14.5a6.5 6.5 0 0 1 3.5 5.5"],
  // Company: a small building.
  company: ["M4 20V8l8-4 8 4v12", "M2 20h20", "M9 11h.01", "M15 11h.01", "M9 15h.01", "M15 15h.01", "M10.5 20v-3h3v3"],
  connections: ["M9 3v5", "M15 3v5", "M6 8h12v3a6 6 0 0 1-12 0z", "M12 17v4"],
  servers: ["M5 4h14a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z", "M5 13h14a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2z", "M7 7.5h.01", "M7 16.5h.01"],
  tools: ["M15 4a5 5 0 0 0-4.6 6.9L4 17.3V20h2.7l6.4-6.4A5 5 0 0 0 20 9l-3 1-2-2 1-3z"],
  budgets: ["M4 17a8 8 0 1 1 16 0", "M12 17l4-5"],
  lessons: ["M5 4h10a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z", "M5 17a3 3 0 0 1 3-3h10"],
  members: ["M10 5.5a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7z", "M3.5 20a6.5 6.5 0 0 1 11-4.7", "M18 14v6", "M15 17h6"],
  menu: ["M4 7h16", "M4 12h16", "M4 17h16"],
  find: ["M11 4.5a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13z", "m20 20-4-4"],
  tell: ["M12 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6", "M17.5 3.5l3 3L12 15H9v-3z"],
  chev: ["M6 9l6 6 6-6"],
  library: ["M4 4h6v6H4z", "M14 4h6v6h-6z", "M4 14h6v6H4z", "M14 14h6v6h-6z"],
  gear: ["M12 9a3 3 0 1 1 0 6 3 3 0 0 1 0-6z", "M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"],
  folder: ["M3 6h6l2 2h10v11H3z"],
  plus: ["M12 5v14", "M5 12h14"],
  more: ["M5 12h.01", "M12 12h.01", "M19 12h.01"],
  // Chat's pane toggle: a panel with its side column.
  pane: ["M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z", "M9 4v16"],
  pen: ["M16.5 3.5l4 4L8 20H4v-4z"],
  pin: ["M9 4h6", "M10 4v6l-3 4h10l-3-4V4", "M12 14v6"],
  x: ["M6 6l12 12", "M18 6 6 18"],
  // Chat's sound switch: a speaker with waves, or crossed out.
  sound: ["M4 9h4l5-4v14l-5-4H4z", "M16.5 9a4 4 0 0 1 0 6", "M19 6.5a7.5 7.5 0 0 1 0 11"],
  mute: ["M4 9h4l5-4v14l-5-4H4z", "M17 9.5l5 5", "M22 9.5l-5 5"],
} as const satisfies Record<string, readonly string[]>;

export type LineIconName = keyof typeof LINE_ICONS;
export const isLineIcon = (name: string): name is LineIconName => Object.hasOwn(LINE_ICONS, name);
