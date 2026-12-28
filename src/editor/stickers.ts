import { type FolioOptions, prepareStickers } from "@yumg/yueditor/react";
import { coverScreen, push } from "../app/router";
import { settings } from "../data/settings";
import { addStickers, renameSticker, stickerPacks } from "../data/stickers";
import { platform } from "../platform";

type StickerOptions = NonNullable<FolioOptions["stickers"]>;

let uncover: (() => unknown) | null = null;
/** Android's back button reaches the app, not the screen that makes stickers. */
function cover(close: () => Promise<boolean>) {
	uncover = coverScreen(async () => {
		uncover = null;
		// Changes were kept: the screen is still there, for the next time.
		if (!(await close())) cover(close);
	});
}
const making: Pick<StickerOptions, "cutout" | "onOpen" | "onClose"> = {
	cutout: platform.cutout,
	onOpen: cover,
	onClose() {
		uncover?.();
		uncover = null;
	},
};

/** The stickers in the emoji panel of a note. */
export const noteStickers: StickerOptions = {
	...making,
	packs: async () => (await stickerPacks()).map(({ id, name, stickers }) => ({ id, label: name, stickers })),
	add: async (files, packId) => {
		await addStickers(files, packId);
	},
	// The assistant names those that have none, once it has looked at them.
	rename: async (id, name) => renameSticker(id, name),
	manage: () => push({ screen: "stickers" }),
};

/** Crop, cut out and shrink pictures, and add what comes out. */
export async function makeStickers(files: File[], packId?: string) {
	const made = await prepareStickers(files, { ...making, locale: "zh", theme: settings.get().theme });
	if (made?.length) await addStickers(made, packId);
}
