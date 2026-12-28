import { keep, newId } from "./library";
import { repository } from "./repository";
import { createStore } from "./store";
import { onOtherTab } from "./tabs";
import type { Sticker, StickerChange, StickerPack } from "./types";

/** A sticker with an address to show it, for as long as the app runs. */
export interface ShownSticker extends Sticker {
	src: string;
}
export interface ShownPack {
	id: string;
	name: string;
	order: number;
	stickers: ShownSticker[];
	/** All that are in it: some may still be on their way from another device. */
	ids: string[];
}

const FIRST_NAME = "我的贴纸";

/** Every one there is. From another device a sticker may come before its pack. */
const here = new Map<string, ShownSticker>();
/** Null until they are read: most of the time nobody asks. */
const store = createStore<ShownPack[] | null>(null);
export const useStickers = store.use;
const packs = () => store.get() ?? [];
const show = (sticker: Sticker): ShownSticker => ({
	...sticker,
	src: URL.createObjectURL(new Blob([sticker.bytes], { type: sticker.type })),
});
const shown = (pack: Omit<ShownPack, "stickers">): ShownPack => ({
	...pack,
	stickers: pack.ids.flatMap((id) => here.get(id) ?? []),
});
const inOrder = (all: ShownPack[]) => all.sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1));

async function read() {
	const found = await repository.loadStickers();
	const old = new Map(here);
	here.clear();
	for (const each of found.stickers) {
		const known = old.get(each.id);
		// The bytes of a sticker never change.
		here.set(each.id, known ? { ...each, src: known.src } : show(each));
	}
	store.set(inOrder(found.packs.map(({ stickers: ids, ...pack }) => shown({ ...pack, ids }))));
}

let loading: Promise<void> | null = null;
export function loadStickers() {
	loading ??= read().catch((error) => {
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

/** Writes on their way to the store. */
let writes = 0;
async function write(change: StickerChange) {
	writes++;
	const kept = await keep(repository.writeStickers(change), { stickers: true });
	writes--;
	return kept;
}
let readingAgain = 0;
function readAgain() {
	window.clearTimeout(readingAgain);
	readingAgain = window.setTimeout(() => {
		if (writes) readAgain();
		else void read().catch(console.error);
	}, 60);
}
onOtherTab(({ stickers }) => stickers && store.get() && readAgain());

const stored = ({ id, name, order, ids }: ShownPack): StickerPack => ({ id, name, order, stickers: ids });

/** As a pack is shown now, with those that are not here yet where they were. */
function idsOf({ ids, stickers }: ShownPack) {
	const all = stickers.map((each) => each.id);
	ids.forEach((id, i) => {
		if (!here.has(id)) all.splice(i ? all.indexOf(ids[i - 1]) + 1 : 0, 0, id);
	});
	return all;
}

/** Show the packs as they are now, and write those that are others than before. */
function change(next: ShownPack[], more: StickerChange = {}) {
	const old = new Set(packs());
	let last = -1;
	const changed: StickerPack[] = [];
	const all = next.map((pack) => {
		const order = pack.order > last ? pack.order : last + 1;
		last = order;
		if (old.has(pack) && order === pack.order) return pack;
		const now = { ...pack, order, ids: idsOf(pack) };
		changed.push(stored(now));
		return now;
	});
	store.set(all);
	return write({ packs: changed, ...more });
}
const inPack = (id: string, part: (pack: ShownPack) => Partial<ShownPack>) =>
	packs().map((pack) => (pack.id === id ? { ...pack, ...part(pack) } : pack));

const newPack = (name: string): ShownPack => ({ id: newId(), name, order: 0, stickers: [], ids: [] });
export function addPack(name: string) {
	const pack = newPack(name);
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

/** Not shown any more, and out of the memory. */
function forget(ids: string[]) {
	for (const id of ids) {
		const gone = here.get(id);
		if (gone) URL.revokeObjectURL(gone.src);
		here.delete(id);
	}
}

/** For good, with what is in it. */
export function deletePack(id: string) {
	const gone = packs().find((pack) => pack.id === id);
	if (!gone) return;
	void change(
		packs().filter((pack) => pack !== gone),
		{ deletePacks: [id], deleteStickers: gone.ids },
	);
	forget(gone.ids);
}

/** Into a pack; without one into the first, which is made when there is none. */
export async function addStickers(files: File[], packId?: string) {
	const added: ShownSticker[] = [];
	for (const file of files) {
		added.push(
			show({
				id: newId(),
				name: file.name.replace(/\.\w{1,5}$/, ""),
				type: file.type,
				bytes: await file.arrayBuffer(),
				createdAt: Date.now(),
			}),
		);
	}
	await loadStickers();
	const id = (packs().find((pack) => pack.id === packId) ?? packs()[0])?.id ?? addPack(FIRST_NAME);
	for (const each of added) here.set(each.id, each);
	return change(
		inPack(id, (pack) => ({ stickers: [...pack.stickers, ...added] })),
		{ stickers: added.map(record) },
	);
}
const record = ({ src: _, ...sticker }: ShownSticker): Sticker => sticker;

/** The packs that have it show it as it is now. */
const showAgain = (sticker: ShownSticker) => {
	here.set(sticker.id, sticker);
	return packs().map((pack) => (pack.ids.includes(sticker.id) ? shown(pack) : pack));
};

export function renameSticker(id: string, name: string) {
	const old = here.get(id);
	if (!old) return;
	const next = { ...old, name };
	store.set(showAgain(next));
	void write({ stickers: [record(next)] });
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
	const gone = here.get(id);
	if (!gone) return;
	void change(
		packs().map((pack) =>
			pack.stickers.includes(gone) ? { ...pack, stickers: pack.stickers.filter((each) => each !== gone) } : pack,
		),
		{ deleteStickers: [id] },
	);
	forget([id]);
}

/* ---------------------------- from elsewhere ---------------------------- */

/** All there is, for the sync: after `loadStickers`. */
export const everySticker = () => ({ packs: packs().map(stored), stickers: [...here.values()].map(record) });

export function receivePack({ stickers: ids, ...pack }: StickerPack) {
	const others = packs().filter((each) => each.id !== pack.id);
	store.setQuietly(inOrder([...others, shown({ ...pack, ids })]));
	return write({ packs: [{ ...pack, stickers: ids }] });
}

/** Its bytes only when they are new here. */
export async function receiveSticker(about: Omit<Sticker, "bytes">, bytes?: ArrayBuffer) {
	const old = here.get(about.id);
	if (!old && !bytes) return false;
	const next = old ? { ...old, ...about } : show({ ...about, bytes: bytes as ArrayBuffer });
	store.setQuietly(showAgain(next));
	return write({ stickers: [record(next)] });
}

/**
 * From a file: each into the pack that has it there, or one of that name here.
 * `gone` leave, and so do packs with nothing else in them.
 */
export async function placeStickers(stickers: Sticker[], places: StickerPack[], gone: string[]) {
	await loadStickers();
	const leaving = new Set(gone);
	const emptied: string[] = [];
	let next = packs().flatMap((pack) => {
		const ids = pack.ids.filter((id) => !leaving.has(id));
		if (ids.length === pack.ids.length) return [pack];
		if (!ids.length) emptied.push(pack.id);
		return ids.length ? [shown({ ...pack, ids })] : [];
	});
	for (const sticker of stickers) {
		const { id } = sticker;
		here.set(id, show(sticker));
		if (next.some((pack) => pack.ids.includes(id))) {
			next = next.map((pack) => (pack.ids.includes(id) ? shown(pack) : pack));
			continue;
		}
		const place = places.find((pack) => pack.stickers.includes(id));
		let pack = next.find((each) => each.id === place?.id) ?? next.find((each) => each.name === (place?.name ?? FIRST_NAME));
		if (!pack) {
			pack = { ...newPack(place?.name ?? FIRST_NAME), ...(place && { id: place.id }) };
			next.push(pack);
		}
		const { id: packId } = pack;
		next = next.map((each) => (each.id === packId ? shown({ ...each, ids: [...each.ids, id] }) : each));
	}
	const deletePacks = emptied.filter((id) => !next.some((pack) => pack.id === id));
	const kept = await change(next, { stickers, deletePacks, deleteStickers: gone });
	forget(gone);
	return kept;
}

/** Packs and stickers that were removed on another device. */
export function removeStickersHere(ids: string[]) {
	const gone = new Set(ids);
	const deleteStickers = ids.filter((id) => here.has(id));
	forget(deleteStickers);
	store.set(
		packs()
			.filter((pack) => !gone.has(pack.id))
			.map(shown),
	);
	return write({ deletePacks: ids.filter((id) => !deleteStickers.includes(id)), deleteStickers });
}

/** Two devices changed the packs at once: each sticker is in one pack, and none in no pack. */
export function tidyStickers() {
	const seen = new Set<string>();
	let twice = false;
	let next = packs().map((pack) => {
		const ids = pack.ids.filter((id) => !seen.has(id));
		for (const id of ids) seen.add(id);
		if (ids.length === pack.ids.length) return pack;
		twice = true;
		return shown({ ...pack, ids });
	});
	const lost = [...here.keys()].filter((id) => !seen.has(id)).sort();
	if (!lost.length && !twice) return;
	if (lost.length) {
		if (!next.length) next = [newPack(FIRST_NAME)];
		next[0] = shown({ ...next[0], ids: [...next[0].ids, ...lost] });
	}
	void change(next);
}

/** Two devices that meet for the first time may both have "我的贴纸": packs of the same name become one. */
export function joinPacks() {
	const kept = new Map<string, ShownPack>();
	const gone: string[] = [];
	for (const pack of packs()) {
		const first = kept.get(pack.name);
		if (first) gone.push(pack.id);
		kept.set(pack.name, first ? shown({ ...first, ids: [...first.ids, ...pack.ids] }) : pack);
	}
	if (gone.length) void change([...kept.values()], { deletePacks: gone });
}
