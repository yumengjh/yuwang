/** How shortcuts are written and pressed: ⌘ on a Mac, Ctrl elsewhere. */
export const MAC = /Mac|iPhone|iPad/.test(navigator.platform);
export const MOD = MAC ? "⌘" : "Ctrl";
export const ALT = MAC ? "⌥" : "Alt";
/** The key that starts a shortcut, and no other one of its kind. */
export const withMod = (e: KeyboardEvent) => (MAC ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey);
