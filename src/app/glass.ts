import { bendGlass, canBend } from "@yumg/float-glass/bend";
import { liquidGlass } from "@yumg/float-glass/glass";
import { lightGlass } from "@yumg/float-glass/light";
import { slidingPanels } from "@yumg/float-glass/panels";
import { useEffect } from "react";
import { useSettings } from "../data/settings";
import { platform } from "../platform";

/* One for the whole app: its menus, and the panels of the editor's toolbar. */

const LIQUID = platform.picture && liquidGlass(platform.picture);
const onStep = platform.tick;
const FROSTED_PANELS = slidingPanels({ onStep });
const LIQUID_PANELS = slidingPanels({ onStep, glass: LIQUID });

/** Clearer glass with a lit edge: everywhere, from the styles alone. */
export function useClear() {
	const { glass, liquidGlass: wanted } = useSettings();
	return glass && wanted;
}

/** Glass that bends the page too, where the system can show it. */
export const useLiquid = () => (useClear() ? LIQUID : undefined);

/** How much is seen through it. Once, in the app. */
export function useClearness() {
	const { clear } = useSettings();
	useEffect(() => {
		document.documentElement.style.setProperty("--ui-clear-level", String(clear / 100));
	}, [clear]);
}

/** On a computer whose browser can, the toolbar too: it bends the page itself, no picture is needed. */
export const BENDS = canBend() && matchMedia("(pointer: fine)").matches;
/* The panel that waits for the text looks as the one it waits for, which is not bent. */
const GLASS = ".ui-glass:not(.panel-waits), .fo-format-toolbar, .fo-topbar-group, .fo-corner, .fo-inline-toolbar, .fo-menu";

/** Once, in the app. */
export function useBending() {
	const clear = useClear();
	useEffect(() => {
		if (BENDS && clear) return bendGlass(GLASS) ?? undefined;
	}, [clear]);
}

const TOUCHED =
	".ui-layer .ui-glass, .fo-format-toolbar, .fo-topbar-group, .fo-corner, .fo-inline-toolbar, .fo-dock-bar, .fo-rest";

/** The light on toolbars and buttons, and how strong it is there and in menus. Once, in the app. */
export function useLight() {
	const clear = useClear();
	const { light } = useSettings();
	useEffect(() => {
		if (clear) return lightGlass(TOUCHED, { together: ".fo-split-btn" });
	}, [clear]);
	useEffect(() => {
		document.documentElement.style.setProperty("--ui-light-level", String(clear ? light / 100 : 1));
	}, [clear, light]);
}

/** For the editor's `onKeyboardPanel`. */
export const usePanels = () => (useLiquid() ? LIQUID_PANELS : FROSTED_PANELS);
