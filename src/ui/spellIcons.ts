/**
 * Spell glyphs for the magic deck (HUD slots and the pause menu's Abilities tab). Constant markup;
 * colours come from CSS: every glyph draws in currentColor, Gravity in its own dark violet
 * (color.gravity rim around an ink core, like its dome in the arena).
 */
const GLYPHS: Record<string, string> = {
  fire: '<path d="M12 3c1 3 5 5 5 10a5 5 0 0 1-10 0c0-2.5 1.5-4 2.5-5 .3 2 1.3 3 2.5 3 0-3-1-5 0-8z"/>',
  ice: '<path d="M12 3v18M4.5 7.5l15 9M19.5 7.5l-15 9M9.5 4.5 12 7l2.5-2.5M9.5 19.5 12 17l2.5 2.5"/>',
  thunder: '<path d="M13 2 5 13h6l-1 9 8-11h-6z"/>',
  heal: '<path d="M10 4h4v6h6v4h-6v6h-4v-6H4v-4h6z"/>',
  gravity: '<circle class="core" cx="12" cy="13" r="5.5"/><path d="M3.5 13a8.5 3.5 0 0 0 17 0M12 2.5v3M9 4l3 2.5L15 4"/>',
  /** A wind barrier: three curved gusts round the hero. */
  aero: '<path d="M4 8c3-3 8-3 10 0s2 6-1 6-2-3 0-4M4 13c3-2 7-2 9 .5M3 18c2.5-1.5 6-1.5 8 0"/>',
  /** KH2 Magnet: an orb with field arcs pulling in from three sides. */
  magnet: '<circle class="core" cx="12" cy="12" r="3.4"/><path d="M12 2.5v3.4M12 18.1v3.4M2.5 12h3.4M18.1 12h3.4M5.5 5.5l2.4 2.4M16.1 16.1l2.4 2.4M18.5 5.5l-2.4 2.4M7.9 16.1l-2.4 2.4"/>',
};

/** An inline SVG for a spell id ("" for an unknown id). */
export function spellIcon(id: string, cls = "spell-ico"): string {
  const g = GLYPHS[id];
  return g ? `<svg class="${cls} ${id}" viewBox="0 0 24 24" aria-hidden="true">${g}</svg>` : "";
}
