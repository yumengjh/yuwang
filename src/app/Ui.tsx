import { OverlayHost, type Overlays, ToastHost, UiProvider } from "@yumg/float-glass/react";
import type { ReactNode } from "react";
import { platform } from "../platform";
import { useLiquid } from "./glass";
import { closeOverlay, showOverlay, usePlace } from "./router";

const LABELS = { back: "返回", cancel: "取消" };

/** The package's parts, with the app's history: going back closes what is open. */
export function Ui({ children }: { children: ReactNode }) {
	const { overlay } = usePlace();
	const glass = useLiquid();
	const overlays: Overlays = {
		// What draws itself is not theirs.
		overlay: overlay?.leave ? null : overlay,
		show: showOverlay,
		close: closeOverlay,
	};
	return (
		<UiProvider overlays={overlays} labels={LABELS} edgeSwipeBack={platform.edgeSwipeBack} glass={glass} onStep={platform.tick}>
			{children}
			<OverlayHost />
			<ToastHost />
		</UiProvider>
	);
}
