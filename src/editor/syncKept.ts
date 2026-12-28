import { type Block, createLibrarySync, type LibraryHost, type LibrarySync, type LibrarySyncOptions } from "@yumg/yueditor/sync";
import type { KeptRecord } from "../data/types";
import { repository } from "../data/repository";
import { type KeptGroup, keptGroups, receiveKept, SETTINGS, secretGroups } from "./storage";
import { sure } from "./syncNotes";

/**
 * Syncs what the editor's plugins keep, without knowing the plugins: another
 * one is synced without a change here. Three libraries, for three kinds of things:
 *
 * - `kept`, for what belongs to a note, and all else: a document for each kind
 *   of thing in each note, with a block for each record. Long conversations are
 *   only fetched when they changed, and two devices that add some have all.
 * - `agent`, for what the assistant keeps for all notes: an item for each. The
 *   name and the form are those of vendor/yueditor-mcp/src/context.rs, so that
 *   AI tools outside find the same instructions, memories and skills.
 *
 * - `keys`, for secrets, only where one asked for it: as in `kept`, but apart,
 *   so that no AI tool reads them and none can come along by mistake.
 */

type Options = Omit<LibrarySyncOptions, "host" | "name" | "conflicts" | "combine" | "mineWins">;
type Report = (part: "kept" | "agent" | "keys", ...status: Parameters<NonNullable<LibrarySyncOptions["onStatus"]>>) => void;

const isLater = (a: Pick<KeptRecord, "at" | "value">, b: Pick<KeptRecord, "at" | "value">) =>
	a.at === b.at ? JSON.stringify(a.value) > JSON.stringify(b.value) : a.at > b.at;

/* ------------------------------- by the note ------------------------------ */

type Sealed = { key: string; at: number; value: unknown };
const blockOf = ({ key, at, value }: KeptRecord) =>
	({ id: key, type: "kept", props: { json: JSON.stringify({ key, at, value } satisfies Sealed) } }) as Block;

/** Another one whenever a record comes, goes or changes. */
function versionOf({ records }: KeptGroup) {
	let sum = 0;
	for (const { at } of records.values()) sum = (sum + at) % Number.MAX_SAFE_INTEGER;
	return `${records.size}:${sum}`;
}

type Groups = ReadonlyMap<string, KeptGroup>;

/** The records of a group as they are elsewhere; what is not among them goes. */
function changesTo(groups: Groups, name: string, doc: string, blocks: Block[]): KeptRecord[] {
	const next = new Map<string, Sealed>();
	for (const { props } of blocks) {
		const sealed = JSON.parse(props?.json as string) as Sealed;
		const other = next.get(sealed.key);
		// Changed on two devices: both came, and the later one counts.
		if (!other || isLater(sealed, other)) next.set(sealed.key, sealed);
	}
	const about = { name, doc, ...(groups === secretGroups && { secret: true as const }) };
	const here = groups.get(`${name}:${doc}`)?.records ?? new Map();
	const gone = [...here.keys()].filter((key) => !next.has(key));
	return [
		...[...next.values()].filter(({ key, at }) => here.get(key)?.at !== at).map((sealed) => ({ ...about, ...sealed })),
		...gone.map((key) => ({ ...about, key, at: Date.now(), value: null })),
	];
}

const hostOf = (groups: Groups): LibraryHost => ({
	items: () =>
		[...groups].flatMap(([id, group]) => {
			const { name, doc } = group;
			return name === SETTINGS ? [] : [{ id, type: "kept", props: { name, doc }, version: versionOf(group) }];
		}),
	async put({ props }, blocks) {
		const { name, doc } = props as Pick<KeptGroup, "name" | "doc">;
		const changes = blocks ? changesTo(groups, name, doc, blocks) : [];
		if (changes.length) await sure(receiveKept(changes));
	},
	async remove(ids) {
		const gone = ids.flatMap((id) => groups.get(id) ?? []);
		await sure(receiveKept(gone.flatMap(({ name, doc }) => changesTo(groups, name, doc, []))));
	},
	async read(id) {
		const group = groups.get(id);
		if (!group) return null;
		const records = await repository.readKept({ name: group.name, doc: group.doc });
		return records.filter(({ secret }) => Boolean(secret) === (groups === secretGroups)).map(blockOf);
	},
});

/* ------------------------------ for all notes ----------------------------- */

type Props = Record<string, unknown>;
const recordOf = (id: string, { value, updatedAt }: Props): KeptRecord => ({
	name: SETTINGS,
	doc: "",
	// "memory:x" there, "memory/x" here.
	key: id.replace(":", "/"),
	at: Number(updatedAt) || 0,
	value: value ?? null,
});
const markOf = (value: unknown, at: unknown) => `${at} ${JSON.stringify(value)}`;

function createSettingSync(options: Options): LibrarySync {
	/**
	 * The sync merges property by property. Where one side only went back to the
	 * value from before, that gives the value of one with the time of the other:
	 * by what such a mix looks like, the one that should have won.
	 */
	const mixes = new Map<string, Props>();
	/** Of the two that are being merged. */
	let won: Props = {};
	let lost: Props = {};
	const sync: LibrarySync = createLibrarySync({
		...options,
		name: "agent",
		// Asked before each merge.
		mineWins(mine, theirs) {
			const isMine = isLater(recordOf("", mine), recordOf("", theirs));
			[won, lost] = isMine ? [mine, theirs] : [theirs, mine];
			return isMine;
		},
		// Asked only for what both sides changed. It leaves that to `mineWins`.
		combine(name) {
			if (name === "updatedAt") mixes.set(markOf(lost.value, won.updatedAt), won);
			return undefined;
		},
		host: {
			items: () =>
				[...(keptGroups.get(`${SETTINGS}:`)?.records ?? [])].map(([key, { at, value }]) => ({
					id: key.replace("/", ":"),
					type: key.slice(0, key.indexOf("/")),
					props: { value, updatedAt: at },
				})),
			async put({ id, props }) {
				const mixed = mixes.get(markOf(props.value, props.updatedAt));
				if (mixed) sync.changed();
				await sure(receiveKept([recordOf(id, mixed ?? props)]));
			},
			remove: (ids) => sure(receiveKept(ids.map((id) => recordOf(id, { updatedAt: Date.now() })))),
			read: async () => null,
		},
	});
	return sync;
}

/** After `loadKept`: what one wants of it. */
export function createKeptSyncs(options: Omit<Options, "onStatus">, report: Report, wanted: { agent: boolean; keys: boolean }) {
	const told = (part: Parameters<Report>[0]): Options => ({ ...options, onStatus: (...status) => report(part, ...status) });
	const agent = wanted.agent ? createSettingSync(told("agent")) : null;
	const all = [
		...(agent ? [agent, createLibrarySync({ ...told("kept"), name: "kept", host: hostOf(keptGroups) })] : []),
		...(wanted.keys ? [createLibrarySync({ ...told("keys"), name: "keys", host: hostOf(secretGroups) })] : []),
	];
	return { agent, all };
}
