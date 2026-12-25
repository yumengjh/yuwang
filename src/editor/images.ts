import type { FolioOptions } from "@yumg/yueditor/react";
import { coverScreen } from "../app/router";
import { platform } from "../platform";

type ImageOptions = NonNullable<FolioOptions["images"]>;

let uncover: (() => unknown) | null = null;
/** Android's back button reaches the app, not an image that is looked at or edited. */
function cover(close: () => Promise<boolean>) {
	uncover = coverScreen(async () => {
		uncover = null;
		// The one under it is still there, or changes were kept: for the next time.
		if (!(await close())) cover(close);
	});
}

/** Images of a note, over the whole screen. */
export const noteImages: ImageOptions = {
	saveFile: platform.shareFile,
	onOpen: cover,
	onClose() {
		uncover?.();
		uncover = null;
	},
};
