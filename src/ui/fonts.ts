/**
 * Self-hosted fonts of the Twilight Stack scheme (T-alt1), from the pinned @fontsource packages; Vite
 * bundles the WOFF2 files, so nothing is fetched from the network. Latin subset only, and only the
 * weights and styles the scheme uses (design/open-questions.md section 1):
 *   Big Shoulders Display 800 / 900: rank letter, titles, labels, headings, buttons, slot and enemy names
 *   (its italic is synthesized).
 *   Sofia Sans Condensed 500-800 and italic 700 / 800: UI text, key chips and every number.
 */
import "@fontsource/big-shoulders-display/latin-800";
import "@fontsource/big-shoulders-display/latin-900";
import "@fontsource/sofia-sans-condensed/latin-500";
import "@fontsource/sofia-sans-condensed/latin-600";
import "@fontsource/sofia-sans-condensed/latin-700";
import "@fontsource/sofia-sans-condensed/latin-800";
import "@fontsource/sofia-sans-condensed/latin-700-italic";
import "@fontsource/sofia-sans-condensed/latin-800-italic";
