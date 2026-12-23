import { keep, newId, repository } from "./library";
import { createStore } from "./store";
import type { Sticker, StickerChange, StickerPack } from "./types";

/** A sticker with an address to show it, for as long as the app runs. */
export interface ShownSticker extends Sticker {
	src: string;
}
export interface ShownPack {
	id: string;
	name: string;
	stickers: ShownSticker[];
}

const FIRST_NAME = "我的贴纸";

/** Null until they are read: most of the time nobody asks. */
const store = createStore<ShownPack[] | null>(null);
export const useStickers = store.use;
const packs = () => store.get() ?? [];
const show = (sticker: Sticker): ShownSticker => ({
	...sticker,
	src: URL.createObjectURL(new Blob([sticker.bytes], { type: sticker.type })),
});

let loading: Promise<void> | null = null;
export function loadStickers() {
	loading ??= (async () => {
		const found = await repository.loadStickers();
		const all = new Map(found.stickers.map((each) => [each.id, each]));
		store.set(
			found.packs
				.sort((a, b) => a.order - b.order)
				.map(({ id, name, stickers }) => ({
					id,
					name,
					stickers: stickers.flatMap((each) => {
						const sticker = all.get(each);
						return sticker ? [show(sticker)] : [];
					}),
				})),
		);
	})().catch((error) => {
		// Asked again next time.
		loading = null;
		throw error;
	});
	return loading;
}
export async function stickerPacks() {
	await loadStickers();
	return packs();
}

const stored = (pack: ShownPack, order: number): StickerPack => ({
	id: pack.id,
	name: pack.name,
	order,
	stickers: pack.stickers.map((each) => each.id),
});
/** Show the packs as they are now, and write those that are others than before. */
function change(next: ShownPack[], more: StickerChange = {}) {
	const old = packs();
	store.set(next);
	return keep(
		repository.writeStickers({
			packs: next.flatMap((pack, i) => (pack === old[i] ? [] : [stored(pack, i)])),
			...more,
		}),
	);
}
const inPack = (id: string, part: (pack: ShownPack) => Partial<ShownPack>) =>
	packs().map((pack) => (pack.id === id ? { ...pack, ...part(pack) } : pack));

export function addPack(name: string) {
	const pack: ShownPack = { id: newId(), name, stickers: [] };
	void change([...packs(), pack]);
	return pack.id;
}
export const renamePack = (id: string, name: string) => void change(inPack(id, () => ({ name })));

/** `by`: -1 up, 1 down. */
export function movePack(id: string, by: number) {
	const next = [...packs()];
	const at = next.findIndex((pack) => pack.id === id);
	const [pack] = next.splice(at, 1);
	next.splice(at + by, 0, pack);
	void change(next);
}

/** For good, with what is in it. */
export function deletePack(id: string) {
	const gone = packs().find((pack) => pack.id === id);
	if (!gone) return;
	void change(
		packs().filter((pack) => pack !== gone),
		{ deletePacks: [id], deleteStickers: gone.stickers.map((each) => each.id) },
	);
}

/** Into a pack; without one into the first, which is made when there is none. */
export async function addStickers(files: File[], packId?: string) {
	const added: Sticker[] = [];
	for (const file of files) {
		added.push({
			id: newId(),
			name: file.name.replace(/\.\w{1,5}$/, ""),
			type: file.type,
			bytes: await file.arrayBuffer(),
			createdAt: Date.now(),
		});
	}
	await loadStickers();
	const id = (packs().find((pack) => pack.id === packId) ?? packs()[0])?.id ?? addPack(FIRST_NAME);
	return change(
		inPack(id, (pack) => ({ stickers: [...pack.stickers, ...added.map(show)] })),
		{ stickers: added },
	);
}

export function renameSticker(id: string, name: string) {
	const pack = packs().find((each) => each.stickers.some((sticker) => sticker.id === id));
	const old = pack?.stickers.find((each) => each.id === id);
	if (!pack || !old) return;
	const next = { ...old, name };
	const { src: _, ...sticker } = next;
	void change(
		inPack(pack.id, () => ({ stickers: pack.stickers.map((each) => (each === old ? next : each)) })),
		{ stickers: [sticker] },
	);
}

/** The packs with a sticker at another place. */
export function withMoved(all: ShownPack[], id: string, packId: string, index: number): ShownPack[] {
	const sticker = all.flatMap((pack) => pack.stickers).find((each) => each.id === id);
	if (!sticker) return all;
	return all.map((pack) => {
		if (pack.id !== packId && !pack.stickers.includes(sticker)) return pack;
		const stickers = pack.stickers.filter((each) => each !== sticker);
		if (pack.id === packId) stickers.splice(index, 0, sticker);
		return { ...pack, stickers };
	});
}
export const moveSticker = (id: string, packId: string, index = Number.POSITIVE_INFINITY) =>
	void change(withMoved(packs(), id, packId, index));

/** For good. Notes that have it keep it. */
export function deleteSticker(id: string) {
	const gone = packs()
		.flatMap((pack) => pack.stickers)
		.find((each) => each.id === id);
	if (!gone) return;
	void change(
		packs().map((pack) =>
			pack.stickers.includes(gone) ? { ...pack, stickers: pack.stickers.filter((each) => each !== gone) } : pack,
		),
		{ deleteStickers: [id] },
	);
	URL.revokeObjectURL(gone.src);
}
