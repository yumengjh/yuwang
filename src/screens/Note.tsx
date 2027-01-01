import { type CSSProperties, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { type Anchor, BottomBar, from, Icon, IconButton, Islands, Menu, type MenuItem, TextButton, toast } from "@yumg/float-glass/react";
import { beginLoading } from "@yumg/yueloading";
import { forgetPlaces } from "@yumg/yueplace";
import { columnCount, useRoomForTwo } from "../app/columnCount";
import { LOADING, takeFirstLoading } from "../app/loading";
import { closeOverlay, goBack, isCovered, isOpen, push, showOverlay, swap, useMode, usePage } from "../app/router";
import { followEdge } from "../app/Stack";
import { daysLeft, longDate } from "../data/dates";
import {
	deleteNotes,
	eraseNotes,
	findAny,
	hideDone,
	setHeadingWeight,
	setOwn,
	isReadOnly,
	keepCopy,
	newId,
	leaveTodosOut,
	pinNotes,
	readDocument,
	saveNote,
	setFont,
	setReadOnly,
	useLibrary,
	writtenElsewhere,
} from "../data/library";
import { useReminders, whenWords } from "../data/reminders";
import {
	BORDERS,
	changeSettings,
	FONT_NAMES,
	FONTS,
	INDENTS,
	type OwnSettings,
	ownOf,
	READING_PLACES,
	type Settings,
	settings,
	TEXT_SIZES,
	TEXT_WIDTHS,
	useSettings,
	WEIGHT_NAMES,
	WEIGHTS,
} from "../data/settings";
import type { NoteDocument } from "../data/types";
import { emptyDocument, summarize, toPlainText } from "../editor/document";
import { type EditorHandle, NoteEditor } from "../editor/NoteEditor";
import { isShared, useSharedHere, useShares, withShare } from "../editor/share";
import { letDirect } from "../editor/agents";
import { isAsked } from "../editor/assistant";
import { requestsAbout, setsOf, useAsksAbout } from "../editor/requests";
import { type OpenDocument, type OpenNote, openNotes, useRunningSync } from "../editor/sync";
import { hasRecords, loadRecords } from "../editor/records";
import { forgetKept, storage } from "../editor/storage";
import { inboxOf } from "../editor/todo";
import { MOUSE, PAPERS, paperIn, setPaper, VIEWS, type View } from "../editor/options";
import { platform } from "../platform";
import { copy } from "../platform/copy";
import { withMod } from "../platform/keys";
import { Counter, createStats, StatsLines } from "./Counter";
import { restore } from "./Deleted";
import { createNotePanel, focusSearch, hasPanelRoom, notePanel, type PanelButton, type PanelHost, WaitingPanel } from "./NotePanel";
import { ask, askErase, askMoveNotes } from "./overlays";
import { askPublic, GLOBE } from "./Public";
import { askElsewhere, COMPUTER } from "./Sharing";
import { editReminder, reminderOf } from "./Reminders";
import { askToSay, showAsks, SPARK } from "./Requests";
import { showReviewHelp } from "./ReviewHelp";
import { showShortcuts } from "./Shortcuts";
import { useSyncing } from "./syncing";
import { useToolsRoom } from "./toolsRoom";

const VIEW_NAMES: Record<View, string> = { wysiwyg: "编辑", split: "对照", source: "源码", preview: "预览" };
/** Without the two beside each other, which need the room. */
const NARROW_VIEWS = VIEWS.filter((view) => view !== "split");

/** A large and a small letter: the font. */
const LETTERS = (
	<svg
		width={24}
		height={24}
		viewBox="0 0 24 24"
		fill="none"
		stroke="currentColor"
		strokeWidth={1.7}
		strokeLinecap="round"
		strokeLinejoin="round"
		aria-hidden="true"
	>
		<path d="M3 18 8 6l5 12M4.7 14h6.6M20.5 11.5V18M20.5 14.75a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z" />
	</svg>
);
/** A small and a large one: the size of the text. */
const SIZES = (
	<svg width={24} height={24} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
		<path d="M3 18l3.2-8 3.2 8M4.1 15.4h4.2M11.5 18 16.2 6 21 18M13.1 14h6.3" />
	</svg>
);
/** Arrows to both sides: how wide it is. */
const WIDTH = (
	<svg width={24} height={24} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
		<path d="M3.5 5v14M20.5 5v14M7 12h10M9.5 9.5 7 12l2.5 2.5M14.5 9.5 17 12l-2.5 2.5" />
	</svg>
);
/** A paragraph of which the first line begins further in. */
const INDENT = (
	<svg width={24} height={24} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
		<path d="M10 7h10M4 12h16M4 17h12" />
	</svg>
);
const TABLE = (
	<svg width={24} height={24} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
		<path d="M4 5.5h16v13H4zM4 10h16M4 14.3h16M12 5.5v13" />
	</svg>
);
/** A ribbon in a page: where one was. */
const RIBBON = (
	<svg width={24} height={24} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
		<path d="M7 4.5h10v15l-5-4-5 4z" />
	</svg>
);
/** Three strokes, each heavier: how heavy headings are. As on the toolbar. */
const STROKES = (
	<svg width={24} height={24} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" aria-hidden="true">
		<path d="M5 5v14" strokeWidth={1.3} />
		<path d="M11 5v14" strokeWidth={2.6} />
		<path d="M18.2 5v14" strokeWidth={4.6} />
	</svg>
);

/** Narrower, a note has no cards beside its text. */
const ROOM_FOR_CARDS = 1000;

/** Copying has to begin right in the press; the menu goes after that. */
const copied = (copying: Promise<void>) => {
	copying.then(
		() => toast("已复制"),
		(error) => {
			console.error(error);
			toast("没有复制成功，请再试一次");
		},
	);
	closeOverlay();
};

/** Sharing ends in the system's sheet; not getting there is said. */
const share = (sharing: Promise<void>) =>
	sharing.catch((error) => {
		console.error(error);
		toast("没有分享成功，请再试一次");
	});

/** The page of the versions that going back takes away; the editor marks it. */
function versionsPage(note: HTMLElement) {
	const top = note.querySelector<HTMLElement>(".fo-versions [data-leaves]");
	return top && { top, under: top.previousElementSibling as HTMLElement | null };
}

interface Props {
	noteId: string;
	notebookId: string;
	fresh?: boolean;
	/** The block it was opened for. */
	at?: string;
	show?: "review" | "records";
}

export function NoteScreen({ noteId, notebookId, fresh, at, show }: Props) {
	const { notebooks, notes, deleted } = useLibrary();
	const { readOnly: byDefault, font: usualFont, headingWeight: usualWeight, drawerSide, panelOpen, focusMode, counter, syncServer, todoNote, markOwn, allNotes, allLines, assistant } =
		useSettings();
	const reminder = reminderOf(useReminders(), noteId);
	const { leave, onBack } = usePage();
	const page = useToolsRoom();
	const note = notes.find((each) => each.id === noteId) ?? deleted.find((each) => each.id === noteId);
	const home = notebooks.find((each) => each.id === note?.notebookId);
	const [document, setDocument] = useState<NoteDocument | "failed" | null>(() => (fresh && !note ? emptyDocument() : null));
	const removed = useRef(false);
	// In "recently deleted": to read, until it is restored. Not when it is
	// deleted here, as the page is leaving then.
	const trashed = Boolean(note?.deletedAt) && !removed.current;
	// It was there and is no more: erased from the list beside it, or in another
	// tab, or the browser went back to it.
	const known = useRef(!fresh);
	if (note) known.current = true;
	const gone = known.current && !note && !removed.current;
	const locked = note ? isReadOnly(note, byDefault) : byDefault && Boolean(fresh);
	// Writing in a note that opens to read, until it is left.
	// Opened to decide about changes, which are writing as well.
	const [writing, setWriting] = useState(Boolean(fresh && !note) || show === "review" || isAsked(noteId));
	/** Closes the versions, while they cover the note. */
	const [history, setHistory] = useState<(() => void) | null>(null);
	const versions = history !== null;
	useMode(versions, () => history?.());
	useEffect(() => {
		if (versions && platform.edgeSwipeBack && page.current) return followEdge(page.current, goBack, versionsPage);
	}, [versions, page]);
	// Its menu offers them when there are some.
	useEffect(() => void loadRecords().catch(console.error), []);
	/** Puts the changes in the text out of sight, while they are shown. */
	const [review, setReview] = useState<(() => void) | null>(null);
	useMode(review !== null, () => review?.());
	/** Closes the panel that came up from below: the conversation. */
	const [sheet, setSheet] = useState<(() => void) | null>(null);
	useMode(sheet !== null, () => sheet?.());
	/** Closes the drawer with the headings and the other notes. */
	const [drawer, setDrawer] = useState<(() => void) | null>(null);
	useMode(drawer !== null, () => drawer?.());
	/** Beside the text it takes some of the page: the buttons over it make way. */
	const [side, setSide] = useState(0);
	// Setting up the editor takes a moment, in which the page could not start to
	// move: let it start first.
	const [moving, setMoving] = useState(false);
	useEffect(() => {
		let frame = requestAnimationFrame(() => {
			frame = requestAnimationFrame(() => setMoving(true));
		});
		return () => cancelAnimationFrame(frame);
	}, []);
	// The caret that writes two lines, where the text takes longer than a moment.
	// The editor sees to its end when it comes: see LOADING in editor/options.ts.
	const failed = document === "failed";
	useEffect(() => {
		if (failed || gone || !page.current) return;
		const top = page.current.querySelector(".ui-top-left")?.getBoundingClientRect().bottom ?? 0;
		const begun = takeFirstLoading() ?? beginLoading(page.current, { ...LOADING, top: top + 28 });
		return () => begun.destroy();
	}, [failed, gone]);
	const editor = useRef<EditorHandle>(null);
	const panelHost = useRef<PanelHost>(null as never);
	const [panel] = useState(() => createNotePanel(() => panelHost.current));
	const panelButton = useRef<HTMLButtonElement>(null);
	/** What that button does now: with room for it the notes stay beside the text. */
	const [opens, setOpens] = useState<PanelButton | null>(null);
	const isText = Boolean(document) && !failed && moving && !gone;
	const [roomy, setRoomy] = useState(false);
	useLayoutEffect(() => {
		if (isText) return;
		// Until there is a text the editor does not say.
		setOpens(null);
		const el = page.current;
		if (!el) return;
		const look = () => setRoomy(hasPanelRoom(el));
		look();
		const observer = new ResizeObserver(look);
		observer.observe(el);
		return () => observer.disconnect();
	}, [isText, page]);
	const [stats] = useState(createStats);
	// How it is shown is for now: opened again, a note is there to be written.
	const [view, setView] = useState<View>("wysiwyg");
	const views = useRoomForTwo() ? VIEWS : NARROW_VIEWS;
	const other = view !== "wysiwyg";
	const leaveView = useMode(other, () => setView("wysiwyg"));
	useEffect(() => {
		if (!views.includes(view)) setView("wysiwyg");
	}, [views, view]);
	useEffect(() => {
		if (view !== "source" && view !== "preview") return;
		const onKey = (e: KeyboardEvent) => {
			if (!withMod(e) || e.altKey || e.shiftKey || e.code !== "KeyF" || isCovered()) return;
			e.preventDefault();
			editor.current?.find();
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [view]);
	const inBook = note?.notebookId ?? notebookId;
	panelHost.current = {
		noteId,
		notebookId: inBook,
		onOpen: (next) => next.id !== noteId && swap({ screen: "note", noteId: next.id, notebookId: next.notebookId }),
		onWrite: () => swap({ screen: "note", noteId: newId(), notebookId: inBook, fresh: true }),
		onDrawer: (close) => setDrawer(() => close),
		onButton: setOpens,
	};
	const togglePanel = () => {
		const api = editor.current?.api();
		if (api && opens) panel.toggle(api, panelButton.current);
		else if (roomy) changeSettings({ panelOpen: !panelOpen });
	};
	const searchPanel = () => {
		const api = editor.current?.api();
		if (api && opens) panel.show(api, "notes", panelButton.current);
		else if (roomy) changeSettings({ panelOpen: true });
		focusSearch();
	};
	useEffect(() => {
		if (history) return;
		const mine = { toggle: togglePanel, search: searchPanel };
		notePanel.current = mine;
		return () => {
			if (notePanel.current === mine) notePanel.current = null;
		};
	});
	const empty = useRef(false);

	// A question about it is no change in its text: without a word here it would
	// only be found on the first page.
	const asks = useAsksAbout(noteId);
	const asksButton = useRef<HTMLButtonElement>(null);
	const told = useRef(new Set<string>());
	const notice = useRef<ReturnType<typeof toast> | null>(null);
	const openAsks = () => {
		notice.current?.close();
		if (asksButton.current) showAsks(from(asksButton.current), noteId);
	};
	const asked = asks.length > 0 && !trashed && !gone && !versions;
	useEffect(() => {
		if (!asked || !moving) return;
		const more = asks.filter(({ id }) => !told.current.has(id));
		if (!more.length) return;
		for (const { id } of more) told.current.add(id);
		const { by, about } = more[more.length - 1];
		notice.current = toast(about === "question" ? `${by}有话问你` : `${by}有事等你同意`, { label: "看看", run: openAsks });
	});
	// It leads to a button of this page, and goes with it.
	useEffect(() => {
		if (!asked) notice.current?.close();
		return () => notice.current?.close();
	}, [asked]);

	const elsewhere = writtenElsewhere.use();
	const seen = useRef(elsewhere);
	useEffect(() => {
		if (elsewhere === seen.current) return;
		seen.current = elsewhere;
		// Read again, and set up anew with what is there now.
		if (elsewhere?.noteId === noteId) setDocument(null);
	}, [elsewhere, noteId]);

	// Before the text is read: from then on this page gets what other devices
	// write, and nothing is written behind its back.
	const sync = useRunningSync();
	const [link, setLink] = useState<OpenDocument | null>(null);
	useEffect(() => {
		if (!sync) return;
		const opened = sync.open(noteId);
		setLink(opened);
		return () => {
			opened.close();
			setLink(null);
		};
	}, [sync, noteId]);
	// Open on another computer as well: then it follows both.
	const sharedHere = useSharedHere(noteId);
	const provider = useMemo(
		() => (sharedHere ? withShare(noteId, link?.sync) : link?.sync),
		[sharedHere, link, noteId],
	);
	const shared = useShares().has(noteId);
	const { possible: syncs, words: synced, askAndTell } = useSyncing();
	const syncThis = () => {
		const waiting = () => setsOf(noteId).flatMap(({ id, changes }) => changes.map((change) => `${id}/${change.id}`));
		const before = editor.current?.came();
		const asked = new Set(waiting());
		void askAndTell(() => {
			if (waiting().some((change) => !asked.has(change))) return "已同步，AI 提了修改，等你决定";
			return editor.current?.came() === before ? "已同步，这篇没有变化" : "已同步，这篇有更新";
		});
	};
	useEffect(() => {
		const open: OpenNote = {
			save: async () => (await editor.current?.flush()) ?? true,
			editor: () => editor.current?.api() ?? null,
		};
		openNotes.set(noteId, open);
		return () => {
			if (openNotes.get(noteId) === open) openNotes.delete(noteId);
		};
	}, [noteId]);

	useEffect(() => {
		if (document) return;
		let here = true;
		readDocument(noteId).then(
			(found) => here && setDocument(found?.length ? found : emptyDocument()),
			() => here && setDocument("failed"),
		);
		return () => {
			here = false;
		};
	}, [noteId, document]);

	const save = async (next: NoteDocument, here: boolean) => {
		// Erased meanwhile, saving would bring it back.
		if (removed.current || (known.current && !findAny(noteId))) return false;
		const summary = summarize(next);
		if (summary || here) empty.current = !summary;
		// Nothing written yet: there is no note to keep.
		if (!summary && !findAny(noteId)) return true;
		return saveNote(noteId, notebookId, next, summary, here);
	};
	// A note emptied by hand goes when it is left. After the editor's last save;
	// not when the window only got another number of columns.
	useEffect(
		() => () => {
			window.setTimeout(() => {
				if (removed.current || isOpen(noteId) || isShared(noteId)) return;
				if (empty.current) void eraseNotes([noteId]);
				// Talked about, but never written: without the note nobody would find that again.
				else if (!findAny(noteId)) void forgetKept([noteId]).catch(console.error);
			});
		},
		[noteId],
	);
	/** Before it is opened elsewhere there has to be a note, if only an empty one. */
	const begin = async () => {
		if (findAny(noteId)) return true;
		// Unless something comes of it, it goes when it is left.
		empty.current = true;
		return saveNote(noteId, notebookId, editor.current?.document() ?? emptyDocument(), null, true);
	};
	const menuAnchor = useRef<Anchor>(null as never);
	/** The page goes too; what was just written is kept first. */
	const leaveWith = (run: () => void) => {
		editor.current?.flush();
		removed.current = true;
		leave();
		run();
	};

	const original = notes.find((each) => each.id === note?.conflictOf) ?? deleted.find((each) => each.id === note?.conflictOf);
	const copyMenu = (anchor: Anchor) =>
		showOverlay(
			<Menu
				anchor={anchor}
				label="冲突副本"
				groups={[
					[
						{
							label: "打开原来那篇",
							icon: "stack",
							disabled: !original,
							run: () => original && push({ screen: "note", noteId: original.id, notebookId: original.notebookId }),
						},
						{ label: "不再标为副本", icon: "close", run: () => keepCopy(noteId) },
					],
				]}
				foot={
					<span>
						{original
							? "两台设备都改了那一篇，这里是另存下来的一份。对照之后，删掉不要的。"
							: "两台设备都改了同一篇，这里是另存下来的一份。原来那篇已经删除。"}
					</span>
				}
			/>,
		);

	const readOnly = trashed || (locked && !writing);
	const copyAll = () => {
		const text = toPlainText(editor.current?.document() ?? []);
		const html = editor.current?.html() ?? "";
		copied(copy(text, html.length > (platform.mostCopied ?? Number.POSITIVE_INFINITY) ? undefined : html));
	};
	const exportMenu = (anchor: Anchor) => {
		const file = (format: "md" | "html") => () => {
			const made = editor.current?.file(format);
			if (made) void share(platform.shareFile(made));
		};
		showOverlay(
			<Menu
				anchor={anchor}
				label={syncServer ? "导出和公开" : "导出"}
				onBack={() => menu(anchor)}
				groups={[
					[
						{
							label: "复制为 Markdown",
							icon: "copy",
							opens: true,
							run: () => copied(copy(editor.current?.markdown() ?? "")),
						},
						{ label: "Markdown 文件", icon: "file", run: file("md") },
						{ label: "网页（HTML）", icon: "file", run: file("html") },
					],
					...(syncServer ? [[elsewhereItem, publicItem]] : []),
				]}
			/>,
		);
	};
	const fontMenu = (anchor: Anchor) =>
		showOverlay(
			<Menu
				anchor={anchor}
				label="字体"
				onBack={() => ownMenu(anchor)}
				groups={[
					[
						{
							label: `跟随设置（${FONT_NAMES.get(usualFont)}）`,
							checked: !note?.font,
							run: () => setFont(noteId),
						},
					],
					FONTS.map(([name, label]) => ({
						label,
						checked: note?.font === name,
						run: () => setFont(noteId, name),
					})),
				]}
			/>,
		);
	const weightMenu = (anchor: Anchor) =>
		showOverlay(
			<Menu
				anchor={anchor}
				label="标题字重"
				onBack={() => ownMenu(anchor)}
				groups={[
					[
						{
							label: `跟随设置（${WEIGHT_NAMES.get(usualWeight)}）`,
							checked: !note?.headingWeight,
							run: () => setHeadingWeight(noteId),
						},
					],
					WEIGHTS.map(([weight, label]) => ({
						label,
						checked: note?.headingWeight === weight,
						run: () => setHeadingWeight(noteId, weight),
					})),
				]}
			/>,
		);
	/** One of the settings, for this note alone. */
	const ownItem = <K extends keyof OwnSettings>(
		anchor: Anchor,
		name: K,
		label: string,
		icon: MenuItem["icon"],
		choices: readonly (readonly [Settings[K], string])[],
		changed?: (now: Settings[K]) => void,
	): MenuItem => {
		const names = new Map<unknown, string>(choices);
		const own: unknown = note?.[name];
		const choose = (value?: Settings[K]) => {
			setOwn(noteId, { [name]: value });
			changed?.(value ?? settings.get()[name]);
		};
		return {
			label: own === undefined ? `${label}…` : `${label}：${names.get(own)}`,
			icon,
			opens: true,
			run: () =>
				showOverlay(
					<Menu
						anchor={anchor}
						label={label}
						onBack={() => ownMenu(anchor)}
						groups={[
							[{ label: `跟随设置（${names.get(settings.get()[name])}）`, checked: own === undefined, run: () => choose() }],
							choices.map(([value, text]) => ({ label: text, checked: own === value, run: () => choose(value) })),
						]}
					/>,
				),
		};
	};
	const paperMenu = (anchor: Anchor) => {
		const api = editor.current?.api();
		if (!api) return;
		const now = paperIn(api);
		showOverlay(
			<Menu
				anchor={anchor}
				label="页面背景"
				onBack={() => ownMenu(anchor)}
				groups={[PAPERS.map(([paper, label]) => ({ label, checked: paper === now, run: () => void setPaper(api, paper) }))]}
			/>,
		);
	};
	/** What is this note's alone. */
	const ownMenu = (anchor: Anchor) => {
		const api = editor.current?.api();
		const paper = api ? paperIn(api) : "none";
		showOverlay(
			<Menu
				anchor={anchor}
				label="本篇设置"
				onBack={() => menu(anchor)}
				groups={[
					[
						{
							label: note?.font ? `字体：${FONT_NAMES.get(note.font) ?? "系统"}` : "字体…",
							icon: LETTERS,
							opens: true,
							run: () => fontMenu(anchor),
						},
						{
							label: note?.headingWeight ? `标题字重：${WEIGHT_NAMES.get(note.headingWeight) ?? "粗"}` : "标题字重…",
							icon: STROKES,
							opens: true,
							run: () => weightMenu(anchor),
						},
						ownItem(anchor, "textSize", "字号", SIZES, TEXT_SIZES),
						// On a phone there is only one.
						...(columnCount() > 1 ? [ownItem(anchor, "textWidth", "宽度", WIDTH, TEXT_WIDTHS)] : []),
						ownItem(anchor, "paragraphIndent", "段落缩进", INDENT, INDENTS),
						...(readOnly
							? []
							: [
									{
										label: paper === "none" ? "页面背景…" : `页面背景：${new Map(PAPERS).get(paper)}`,
										icon: "grid" as const,
										opens: true,
										run: () => paperMenu(anchor),
									},
								]),
					],
					[
						ownItem(anchor, "readingPlace", "记住读到哪里", RIBBON, READING_PLACES, (now) => {
							void forgetPlaces(storage, now, (doc) => doc === noteId).catch(console.error);
						}),
						...(readOnly ? [] : [ownItem(anchor, "tableBorders", "新表格的边框", TABLE, BORDERS)]),
						...(readOnly ? [] : [{ label: "图片存放…", icon: "image" as const, opens: true, run: () => editor.current?.pictures() }]),
						...(note?.tasks?.length
							? [
									{
										label: "收起已完成的待办",
										icon: "list" as const,
										checked: Boolean(note.hideDone),
										run: () => hideDone(noteId, !note.hideDone),
									},
									// New ones go into this note: those are always listed.
									...(inboxOf(notes, todoNote)?.id === noteId
										? []
										: [
												{
													label: "不列入待办",
													icon: "select" as const,
													checked: Boolean(note.noTodos || home?.noTodos),
													// By its notebook: that is where it can be changed.
													disabled: home?.noTodos,
													run: () => leaveTodosOut(noteId, !note.noTodos),
												},
											]),
								]
							: []),
					],
				]}
			/>,
		);
	};
	/** What is shown of changes that wait, and what became of them. */
	const reviewMenu = (anchor: Anchor) => {
		const api = editor.current?.api();
		const review = api?.review;
		const state = review?.getState();
		showOverlay(
			<Menu
				anchor={anchor}
				label={assistant ? "审阅和标记" : "审阅"}
				onBack={() => menu(anchor)}
				groups={[
					[
						{
							label: state?.open ? "收起改动" : "显示改动",
							icon: "scribble",
							disabled: !state?.count || other,
							run: () => review?.setOpen(!state?.open),
						},
						// The tools have it too, but on a phone they are only there with the keyboard.
						{
							label: "撤销",
							icon: "restore",
							disabled: readOnly || !api?.store.state.canUndo,
							run: () => {
								api?.undo();
								toast("已撤销", { label: "重做", run: () => api?.redo() });
							},
						},
						{ label: "修改记录", icon: "list", disabled: !hasRecords(noteId), run: () => editor.current?.records() },
						...(assistant ? [{ label: "全部标记", icon: "clip" as const, disabled: other, run: () => editor.current?.marks() }] : []),
						{ label: "编辑、对照、改后是什么", icon: "read", opens: true, run: showReviewHelp },
					],
					[
						{ label: "标出自己的修改", checked: markOwn, run: () => changeSettings({ markOwn: !markOwn }) },
						// Beside the text there is only room for them on a wide window.
						...(window.innerWidth >= ROOM_FOR_CARDS
							? [
									{ label: "显示全部备注", checked: allNotes, run: () => changeSettings({ allNotes: !allNotes }) },
									...(assistant
										? [{ label: "显示全部连线", checked: allLines, run: () => changeSettings({ allLines: !allLines }) }]
										: []),
								]
							: []),
					],
				]}
			/>,
		);
	};
	/** About each AI tool that wants something here, or did lately. */
	const agentItems = (anchor: Anchor): MenuItem[] => {
		const last = new Map(requestsAbout(noteId).map((request) => [request.agent, request]));
		return [...last.values()].flatMap((request) => [
			{
				label: last.size > 1 ? `${request.by}：1 小时内直接改` : "AI 接下来 1 小时直接改",
				icon: SPARK,
				run: () =>
					void letDirect(request.agent, noteId).then(
						() => toast(`接下来 1 小时，${request.by}改这篇不用先问`),
						(error: Error) => toast(error.message),
					),
			},
			{
				label: `给${request.by}留句话…`,
				icon: "write" as const,
				opens: true,
				run: () => askToSay(anchor, request),
			},
		]);
	};
	const viewMenu = (anchor: Anchor) =>
		showOverlay(
			<Menu
				anchor={anchor}
				label="视图"
				onBack={() => menu(anchor)}
				groups={[views.map((each) => ({ label: VIEW_NAMES[each], checked: view === each, run: () => setView(each) }))]}
			/>,
		);
	const elsewhereItem: MenuItem = {
		label: "在别的电脑上写…",
		icon: COMPUTER,
		opens: true,
		run: () => askElsewhere(menuAnchor.current, noteId, begin),
	};
	const publicItem: MenuItem = {
		label: "公开…",
		icon: GLOBE,
		opens: true,
		run: () =>
			askPublic(menuAnchor.current, noteId, () => {
				const { current } = editor;
				return current && { title: findAny(noteId)?.title ?? "", blocks: current.document(), look: current.look() };
			}),
	};
	const menu = (anchor: Anchor) => {
		menuAnchor.current = anchor;
		// Nothing is written yet: it can begin on the other computer.
		if (!note) return showOverlay(<Menu anchor={anchor} label="更多" groups={[[elsewhereItem]]} />);
		const written = () => editor.current?.document() ?? [];
		const counted = stats.get();
		const viewItem: MenuItem = { label: `视图：${VIEW_NAMES[view]}`, icon: "grid", opens: true, run: () => viewMenu(anchor) };
		const groups: MenuItem[][] = trashed
			? [
					[viewItem],
					[
						{
							label: "永久删除…",
							icon: "trash",
							danger: true,
							opens: true,
							run: () => askErase([noteId], () => leaveWith(() => {})),
						},
					],
				]
			: [
					[
						// First, for those who wait for what an AI tool writes.
						...(syncs ? [{ label: "立即同步", icon: "sync" as const, run: syncThis }] : []),
						...(platform.notifier
							? [
									{
										label: reminder ? `提醒：${whenWords(reminder)} ${reminder.time}` : "提醒我…",
										icon: "bell" as const,
										opens: true,
										run: () => editReminder(anchor, { old: reminder, noteId }),
									},
								]
							: []),
					],
					agentItems(anchor),
					[
						viewItem,
						{ label: "本篇设置…", icon: "settings", opens: true, run: () => ownMenu(anchor) },
						{ label: assistant ? "审阅和标记…" : "审阅…", icon: "scribble", opens: true, run: () => reviewMenu(anchor) },
						{ label: syncServer ? "导出和公开…" : "导出…", icon: "file", opens: true, run: () => exportMenu(anchor) },
					],
					...(MOUSE
						? [
								[
									{
										label: "专注模式",
										icon: "focus" as const,
										checked: focusMode,
										run: () => changeSettings({ focusMode: !focusMode }),
									},
									{ label: "快捷键", icon: "keyboard" as const, opens: true, run: showShortcuts },
								],
							]
						: []),
					[
						{
							label: "删除笔记",
							icon: "trash",
							danger: true,
							run: () => leaveWith(() => void deleteNotes([noteId])),
						},
					],
				];
		/** Pressed most: icons, always in the same places. */
		const tiles: MenuItem[] = [
			{ label: "查找", icon: "search", run: () => editor.current?.find() },
			{ label: "置顶", icon: "pin", checked: Boolean(note.pinned), run: () => pinNotes([noteId], !note.pinned) },
			{
				label: "只读",
				icon: "read",
				checked: locked,
				run: () => {
					editor.current?.flush();
					setWriting(false);
					setReadOnly(noteId, !locked);
				},
			},
			{ label: "版本历史", icon: "history", run: () => editor.current?.history() },
			{ label: "全选", icon: "selectAll", disabled: readOnly || (other && view !== "split"), run: () => editor.current?.selectAll() },
			{ label: "复制全文", icon: "copy", opens: true, run: copyAll },
			{ label: "分享文字", icon: "share", run: () => void share(platform.shareText(toPlainText(written()))) },
			{ label: "移动", icon: "move", opens: true, run: () => askMoveNotes(anchor, [noteId], note.notebookId, notebooks) },
		];
		showOverlay(
			<Menu
				anchor={anchor}
				label="更多"
				tiles={trashed ? undefined : tiles}
				groups={groups.filter((group) => group.length)}
				foot={
					<>
						{counted ? <StatsLines stats={counted} /> : null}
						<span>{home?.name}</span>
						{syncServer ? <span>{synced}</span> : null}
						<span>修改于 {longDate(note.updatedAt)}</span>
						<span>创建于 {longDate(note.createdAt)}</span>
					</>
				}
			/>,
		);
	};

	/** On the side where it opens something. */
	const { kind, open: isPanelOpen } = opens ?? { kind: roomy ? "panel" : "drawer", open: roomy && panelOpen };
	const atRight = kind === "drawer" && drawerSide === "right";
	const panelName = kind === "panel" ? "笔记" : "目录和笔记";
	// Where there is no text, there is nothing that it could be over.
	const toPanel = (gone || failed) && !roomy ? null : (
		<button
			ref={panelButton}
			type="button"
			className="ui-btn"
			aria-label={panelName}
			title={panelName}
			aria-expanded={isPanelOpen}
			// Text being written keeps its caret, where this stays beside it.
			onMouseDown={(e) => e.preventDefault()}
			onClick={togglePanel}
		>
			<Icon name={kind === "panel" ? "sidebar" : "outline"} />
		</button>
	);

	return (
		<div
			className="ui-screen"
			ref={page}
			style={side ? ({ "--note-side": `${side}px` } as CSSProperties) : undefined}
		>
			{gone ? (
				<div className="empty whole">
					<p>这篇笔记已经删除</p>
				</div>
			) : document === "failed" ? (
				<div className="empty whole">
					<p>这篇笔记没有读出来，返回后再打开试试</p>
				</div>
			) : document && moving ? (
				<NoteEditor
					ref={editor}
					noteId={noteId}
					document={document}
					writtenAt={note?.updatedAt}
					autoFocus={fresh && !note}
					at={at}
					show={trashed ? undefined : show}
					hideDone={note?.hideDone}
					font={note?.font}
					headingWeight={note?.headingWeight}
					own={note && ownOf(note)}
					readOnly={readOnly}
					onSave={save}
					outline={panel}
					view={view}
					views={views}
					onView={setView}
					onStats={stats.set}
					sync={provider}
					onHistory={(close) => setHistory(() => close)}
					onReview={(leave) => setReview(() => leave)}
					onSheet={(close) => setSheet(() => close)}
					onSide={setSide}
					confirm={ask}
				/>
			) : null}
			{history ? null : (
				<Islands
					left={
						<>
							{onBack ? <IconButton icon="back" label="返回" onClick={onBack} /> : null}
							{atRight ? null : toPanel}
						</>
					}
				>
					{atRight ? toPanel : null}
					{note?.conflictOf && !trashed ? (
						<TextButton menu label="冲突副本" onClick={(button) => copyMenu(from(button))} />
					) : null}
					{other && !gone ? (
						<IconButton icon="edit" label={`离开${VIEW_NAMES[view]}，回到编辑`} onClick={leaveView} />
					) : null}
					{locked && !trashed && !gone && !other ? (
						<IconButton
							icon={writing ? "check" : "edit"}
							label={writing ? "完成" : "修改"}
							onClick={() => {
								editor.current?.flush();
								setWriting(!writing);
							}}
						/>
					) : null}
					{asked ? (
						<button
							ref={asksButton}
							type="button"
							className="ui-btn note-asks"
							aria-label="AI 在等你回答"
							title="AI 在等你回答"
							// Text being written keeps its caret and keyboard.
							onMouseDown={(e) => e.preventDefault()}
							onClick={openAsks}
						>
							{SPARK}
						</button>
					) : null}
					{shared && !trashed && !gone ? (
						<IconButton
							icon={COMPUTER}
							label="正在别的电脑上写"
							onClick={(button) => askElsewhere(from(button), noteId, begin)}
						/>
					) : null}
					<IconButton menu icon="more" label="更多" disabled={!note && (gone || !syncServer)} onClick={(button) => menu(from(button))} />
				</Islands>
			)}
			{opens || !roomy || !panelOpen ? null : (
				<WaitingPanel
					noteId={noteId}
					notebookId={inBook}
					onOpen={panelHost.current.onOpen}
					onWrite={panelHost.current.onWrite}
				/>
			)}
			{MOUSE && counter && !trashed && !history && !gone ? <Counter stats={stats} /> : null}
			{trashed && note?.deletedAt && !history ? (
				<BottomBar>
					<div className="ui-glass ui-bar">
						<span>还剩 {Math.max(1, daysLeft(note.deletedAt))} 天</span>
						<TextButton
							icon="restore"
							label="恢复"
							onClick={() => restore([noteId])}
						/>
					</div>
				</BottomBar>
			) : null}
		</div>
	);
}
