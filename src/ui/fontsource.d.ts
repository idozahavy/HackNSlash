/**
 * @fontsource packages export their CSS as "./*" -> "./*.css" (Big Shoulders Display exports no
 * "./*.css" entry, so the specifier must omit ".css"); vite/client only types "*.css" specifiers.
 */
declare module "@fontsource/*";
