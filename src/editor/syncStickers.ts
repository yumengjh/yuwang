import { createLibrarySync, type LibraryHost, type LibrarySyncOptions } from "@yumg/yueditor/sync";
import { everySticker, receivePack, receiveSticker, removeStickersHere } from "../data/stickers";
import type { Sticker, StickerPack } from "../data/types";
import { sure } from "./syncNotes";

/** The file of a sticker as the one block of a document: it is sealed, and sent once, like a picture of a note. */
async function blockOf({ bytes, type }: Sticker) {
	const reader = new FileReader();
	await new Promise((resolve, reject) => {
		reader.onload = resolve;
		reader.onerror = () => reject(reader.error);
		reader.readAsDataURL(new Blob([bytes], { type }));
	});
	return { id: "file", type: "sticker", props: { src: reader.result as string } };
}
function bytesOf(src: string) {
	const binary = atob(src.slice(src.indexOf(",") + 1));
	const bytes = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
	return bytes.buffer;
}

const host: LibraryHost = {
	items() {
		const { packs, stickers } = everySticker();
		return [
			...packs.map(({ id, ...props }) => ({ id, type: "pack", props })),
			...stickers.map(({ id, name, type, createdAt }) => ({
				id,
				type: "sticker",
				props: { name, type, createdAt },
				// Its file never changes.
				version: createdAt,
			})),
		];
	},
	put({ id, type, props }, blocks) {
		if (type === "pack") return sure(receivePack({ ...(props as Omit<StickerPack, "id">), id }));
		const src = blocks?.[0]?.props?.src as string | undefined;
		return sure(receiveSticker({ ...(props as Omit<Sticker, "id" | "bytes">), id }, src === undefined ? undefined : bytesOf(src)));
	},
	remove: (ids) => sure(removeStickersHere(ids)),
	async read(id) {
		const sticker = everySticker().stickers.find((each) => each.id === id);
		return sticker ? [await blockOf(sticker)] : null;
	},
};

/** Each device added to a pack, or took from it: both hold. */
function combine(name: string, base: unknown, mine: unknown, theirs: unknown) {
	if (name !== "stickers") return undefined;
	const [old, my, their] = [base ?? [], mine ?? [], theirs ?? []] as string[][];
	const out = their.filter((id) => my.includes(id) || !old.includes(id));
	my.forEach((id, i) => {
		if (out.includes(id) || old.includes(id)) return;
		// After the nearest one before it that is still there.
		const before = my.slice(0, i).reverse().find((each) => out.includes(each));
		out.splice(before ? out.indexOf(before) + 1 : 0, 0, id);
	});
	return out;
}

export const createStickerSync = (options: Omit<LibrarySyncOptions, "host" | "name" | "combine">) =>
	createLibrarySync({ ...options, name: "stickers", host, combine });
