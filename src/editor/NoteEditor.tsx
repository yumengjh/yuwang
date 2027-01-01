import { floatGlass } from "@yumg/float-glass";
import { toast } from "@yumg/float-glass/react";
import type { Block, DocumentOutline, EditorChange, FolioAPI, FolioOptions, TextStats } from "@yumg/yueditor/react";
import { FolioEditor } from "@yumg/yueditor/react";
import type { SyncProvider } from "@yumg/yueditor/sync";
import "@yumg/yueditor/style.css";
import { type CSSProperties, type Ref, useEffect, useImperativeHandle, useMemo, useRef } from "react";
import type { NoteDocument } from "../data/types";
import { usePanels } from "../app/glass";
import { useColumns } from "../app/columnCount";
import { GUEST } from "../data/guest";
import { emojiFont, loadFont, type OwnSettings, settings as kept, useSettings } from "../data/settings";
import "./board";
import { createAssistant, takeAsked } from "./assistant";
import { HOSTING_WORDS, hosting } from "./hosting";
import { noteImages } from "./images";
import { inkCover } from "./ink";
import type { PageLook } from "./pages";
import { VIRTUAL, MOUSE, PLUGINS, readingPlace, type View } from "./options";
import { recordsOf } from "./records";
import { followRequests } from "./reviewing";
import { comesFromGuest } from "./share";
import { noteStickers } from "./stickers";
import { keepsAgain, storage } from "./storage";
import { todos } from "./todo";
import { versionChangesOf, versionsDue } from "./syncVersions";
import { keepFirst, versionStoreOf } from "./versions";

const SAVE_MS = 400;
const ignore = () => {};
/** In px, as in editor.css. */
const TEXT_SIZES = { small: 16, medium: 17, large: 20 };
const WORDS = { ...HOSTING_WORDS, placeholder: { h1: "标题", paragraph: MOUSE ? "写点什么，输入 / 插入内容…" : "写点什么…" } };
/** The assistant says that a key is only on this device: not so where those are synced. */
const SYNCED_KEYS = {
	...WORDS,
	agent: {
		chat: {
			privacy: "正文和你说的话会从这台设备直接发给 {{service}}。密钥会加密同步到你的其他设备，建议在那边给它设一个限额。",
			paintPrivacy: "画面的描述，和要改的那张图，会从这台设备直接发给 {{service}}。密钥会加密同步到你的其他设备。",
		},
	},
};
const TOOLS: FolioOptions["toolbar"] = ["undo", "redo", "|", ...floatGlass.defaults.toolbar];

/** Which look a panel has is only told on the editor itself, and it changes with the window. */
function followSheet(api: FolioAPI, tell: (close: (() => void) | null) => void) {
	const { root } = api;
	if (!root) return () => {};
	let open = false;
	const look = () => {
		const now = root.dataset.side === "sheet" && api.getSide() !== null;
		if (now === open) return;
		open = now;
		// While one writes, the keyboard has the bottom, and the panel would wait unseen behind it.
		const { activeElement: active } = document;
		if (now && !MOUSE && active instanceof HTMLElement && active.closest(".fo-workspace")) active.blur();
		tell(now ? () => api.closeSide() : null);
	};
	const watching = new MutationObserver(look);
	watching.observe(root, { attributeFilter: ["data-side"] });
	return () => {
		watching.disconnect();
		if (open) tell(null);
	};
}

/** What the app asks of an open note. */
export interface EditorHandle {
	document(): NoteDocument;
	markdown(): string;
	/** With the look, for other apps. */
	html(): string;
	/** The note as a file, named after its title. */
	file(format: "md" | "html"): File | null;
	/** For a page of the note that others read. */
	look(): PageLook;
	/** Open the find panel, in the text itself. */
	find(): void;
	/** Select the whole note, to copy or delete it. */
	selectAll(): void;
	/** Show a block at the top, such as a heading. */
	goTo(blockId: string): void;
	/** Open the versions of the note, over it. */
	history(): void;
	/** The same for what was accepted and rejected in it. */
	records(): void;
	/** All marks of the note in a list, or not any more. */
	marks(): void;
	/** Where its pictures are, in the panel beside the text. */
	pictures(): void;
	/** Save now what was just written; false when it could not be kept. */
	flush(): Promise<boolean>;
	/** For what changes the note from outside of its page: src/editor/todo.ts. */
	api(): FolioAPI | null;
	/** How often something came from elsewhere since it was opened. */
	came(): number;
}

/**
 * The editor package, set up for notes: no bars of its own, except the
 * toolbar above the keyboard. The rest of the app knows only these props.
 */
export function NoteEditor(props: {
	ref?: Ref<EditorHandle>;
	noteId: string;
	document: NoteDocument;
	/** When it was written; missing for a new note. */
	writtenAt?: number;
	readOnly?: boolean;
	/** Bring up the keyboard, for a note just started. */
	autoFocus?: boolean;
	/** The block to begin at. */
	at?: string;
	/** Begin with what AI tools ask for in it, or with what was changed. */
	show?: "review" | "records";
	/** Finished to-dos are put away. */
	hideDone?: boolean;
	/** Its own font, else that of the settings. */
	font?: string;
	/** How heavy its headings are, else as the settings say. */
	headingWeight?: number;
	/** What else it has of its own; the rest is as the settings say. */
	own?: OwnSettings;
	/** `here`: something was written here, not only on another device. */
	onSave(document: NoteDocument, here: boolean): Promise<boolean>;
	/** The headings, and which one is in view: at first, and whenever that changes. */
	onOutline(outline: DocumentOutline): void;
	/** How the note is shown; the editor's shortcuts change it as well. */
	view: View;
	/** The ones there is room for; keep the list. */
	views: View[];
	onView(view: View): void;
	/** How much is written, and how much of it selected. */
	onStats(stats: TextStats): void;
	/** Follows the note on the server; keep the object. */
	sync?: SyncProvider;
	/** The versions or records cover the note, and what closes them; null: not any more. */
	onHistory(close: (() => void) | null): void;
	/** Changes are shown in the text, and what going back does then; null: not any more. */
	onReview(leave: (() => void) | null): void;
	/** A panel came up from below, beside the text there is no room: what closes it; null: not any more. */
	onSheet(close: (() => void) | null): void;
	/** How much of the right a panel takes, in px. */
	onSide(width: number): void;
	/** Before a version is restored or deleted. */
	confirm(message: string): Promise<boolean>;
}) {
	const panels = usePanels();
	const usual = useSettings();
	const columns = useColumns();
	const { theme, font: usualFont, headingWeight: usualWeight, restingTools, codeSize, pullDown, toolbar, inlineToolbar, focusMode, typewriter, spacing, emoji } = usual;
	const { tableBorders, paragraphIndent, textSize, textWidth } = { ...usual, ...props.own };
	const editor = useRef<FolioAPI | null>(null);
	const onSave = useRef(props.onSave);
	onSave.current = props.onSave;
	const timer = useRef(0);
	const here = useRef(false);
	const saving = useRef(Promise.resolve(true));

	const flush = useRef(() => {
		if (timer.current && editor.current) {
			window.clearTimeout(timer.current);
			timer.current = 0;
			saving.current = onSave.current(editor.current.getBlocks(), here.current);
			here.current = false;
		}
		return saving.current;
	}).current;
	const later = useRef(() => {
		timer.current ||= window.setTimeout(flush, SAVE_MS);
		// A board hands over its drawing as the app goes to the background.
		if (document.hidden) flush();
	}).current;

	const { noteId } = props;
	const latest = useRef(props);
	latest.current = props;
	const versions = useMemo(
		() => ({
			store: versionStoreOf(noteId),
			docId: noteId,
			changes: versionChangesOf(noteId),
			onOpen: (close: () => void) => {
				versionsDue(noteId);
				latest.current.onHistory(close);
			},
			onClose: () => latest.current.onHistory(null),
		}),
		[noteId],
	);
	const { markOwn, allNotes, allLines, showRequests, assistant, syncServer, syncModelKeys } = useSettings();
	const records = useMemo(
		() =>
			GUEST
				? undefined
				: recordsOf(noteId, {
						onOpen: (close) => latest.current.onHistory(close),
						onClose: () => latest.current.onHistory(null),
					}),
		[noteId],
	);
	const review = useMemo(
		() => ({ own: markOwn, cards: allNotes ? ("all" as const) : ("current" as const), records }),
		[markOwn, allNotes, records],
	);
	// This note's own: it says which note its marks and conversations go with.
	const lines = useRef(allLines);
	lines.current = allLines;
	const helper = useMemo(() => (GUEST || !assistant ? null : createAssistant(noteId, lines.current)), [assistant, noteId]);
	const marking = useRef(helper);
	marking.current = helper;
	useEffect(() => helper?.setLines(allLines ? "all" : "current"), [helper, allLines]);
	// On a computer that is not one's own nothing is remembered.
	const place = useMemo(() => (GUEST ? null : readingPlace(noteId)), [noteId]);
	const plugins = useMemo(() => [...PLUGINS, ...[place, helper].filter((plugin) => plugin !== null)], [place, helper]);
	useEffect(() => keepsAgain(noteId), [noteId]);
	const changed = useRef(false);
	const came = useRef(0);
	const onChange = ({ origin }: EditorChange) => {
		if (origin === "remote") came.current++;
		if (origin !== "remote" || comesFromGuest()) here.current = true;
		later();
		if (changed.current) return;
		changed.current = true;
		const { document: before, writtenAt } = props;
		if (writtenAt) void keepFirst(versions.store, noteId, before, writtenAt).catch(console.error);
	};

	const looks = useRef<PageLook>(null as never);
	const headingWeight = props.headingWeight ?? usualWeight;
	looks.current = {
		font: props.font ?? usualFont,
		...(headingWeight === 700 ? null : { headingWeight }),
		paragraphIndent,
		spacing,
		textSize: TEXT_SIZES[textSize],
		codeSize,
	};

	useImperativeHandle(
		props.ref,
		() => ({
			document: () => editor.current?.getBlocks() ?? [],
			markdown: () => editor.current?.getMarkdown() ?? "",
			html: () => editor.current?.getHTML() ?? "",
			file: (format) => editor.current?.getFile(format) ?? null,
			look: () => looks.current,
			find: () => {
				const api = editor.current;
				if (!api) return;
				if (api.getMode() === "wysiwyg" || api.getMode() === "split") return api.openFind();
				api.setMode("wysiwyg");
				// Its panel comes with the text.
				requestAnimationFrame(() => requestAnimationFrame(() => api.openFind()));
			},
			selectAll: () => editor.current?.selectAll(),
			goTo: (id) => editor.current?.scrollToBlock(id, "start"),
			history: () => editor.current?.openHistory(),
			records: () => void editor.current?.review.openRecords(),
			marks: () => {
				if (editor.current) marking.current?.toggleMarks(editor.current);
			},
			pictures: () => {
				if (editor.current) hosting.openSettings(editor.current);
			},
			flush,
			api: () => editor.current,
			came: () => came.current,
		}),
		[flush],
	);

	const leaveReview = useRef(() => editor.current?.review.leave()).current;
	const unwatch = useRef<(() => void) | null>(null);
	useEffect(() => () => unwatch.current?.(), []);

	const font = props.font ?? usualFont;
	const settings = useMemo(
		() => ({
			font,
			headingWeight,
			tableBorders,
			paragraphIndent,
			outline: false,
			width: "narrow" as const,
			toolbar: MOUSE && toolbar !== "none",
			inlineToolbar,
			focusMode,
			typewriter,
			spacing,
		}),
		[font, headingWeight, tableBorders, paragraphIndent, toolbar, inlineToolbar, focusMode, typewriter, spacing],
	);
	// The editor takes them as it opens, and later only like this.
	useEffect(() => editor.current?.setSettings(settings), [settings]);

	const { hideDone = false } = props;
	useEffect(() => {
		if (editor.current) todos.setHideFinished(editor.current, hideDone);
	}, [hideDone]);

	useEffect(() => {
		// The system may end an app in the background without another word.
		const onHide = () => document.hidden && flush();
		document.addEventListener("visibilitychange", onHide);
		window.addEventListener("pagehide", flush);
		// Before another number of columns puts the note into another place.
		window.addEventListener("resize", flush);
		return () => {
			document.removeEventListener("visibilitychange", onHide);
			window.removeEventListener("pagehide", flush);
			window.removeEventListener("resize", flush);
			flush();
		};
	}, [flush]);

	return (
		<div
			className="note-editor"
			data-text-size={textSize}
			style={{ "--fo-code-size": `${codeSize}px` } as CSSProperties}
			data-text-width={columns > 1 ? textWidth : undefined}
			data-tools={settings.toolbar ? toolbar : undefined}
		>
			<FolioEditor
				immediate
				locale="zh"
				messages={syncServer && syncModelKeys ? SYNCED_KEYS : WORDS}
				defaultBlocks={props.document as Block[]}
				theme={theme}
				skin={floatGlass}
				onKeyboardPanel={panels}
				emojiFont={emojiFont(emoji)}
				loadFont={loadFont}
				stickers={GUEST ? undefined : noteStickers}
				images={noteImages}
				plugins={plugins}
				virtualize={VIRTUAL}
				storage={storage}
				onThemeChange={ignore}
				settings={settings}
				readOnly={props.readOnly}
				header={false}
				toolbar={MOUSE ? TOOLS : false}
				toolbarPlacement={toolbar === "bottom" ? "bottom" : "top"}
				statusbar={false}
				cover={inkCover}
				versions={versions}
				review={review}
				sync={props.sync}
				onSide={props.onSide}
				confirm={props.confirm}
				dropImport={false}
				mode={props.view}
				modes={props.views}
				onModeChange={props.onView}
				onSave={() => void flush().then((kept) => kept && toast("已保存"))}
				touchZoom={false}
				keyboardPullDown={pullDown}
				restingToolbar={restingTools}
				onChange={onChange}
				onReady={(api) => {
					editor.current = api;
					todos.setHideFinished(api, hideDone);
					if (props.autoFocus) api.focus("start");
					if (props.at) api.scrollToBlock(props.at);
					unwatch.current?.();
					const offs = [
						api.subscribeOutline((outline) => latest.current.onOutline(outline)),
						api.subscribeStats((stats) => latest.current.onStats(stats)),
						followSheet(api, (close) => latest.current.onSheet(close)),
						api.review.subscribe(() =>
							latest.current.onReview(api.review.getState()?.open ? leaveReview : null),
						),
					];
					if (!GUEST)
						offs.push(
							followRequests(api, noteId, {
								open: showRequests || props.show === "review",
								follow: () => kept.get().followRequests,
								onCome: (by, count) =>
									toast(`${by}提了 ${count} 处修改`, { label: "看看", run: () => api.review.setOpen(true) }),
							}),
						);
					if (props.show === "records") void api.review.openRecords();
					const asked = takeAsked(noteId);
					if (asked) marking.current?.ask(api, asked);
					unwatch.current = () => {
						for (const off of offs) off();
					};
				}}
			/>
		</div>
	);
}
