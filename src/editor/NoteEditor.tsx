import { floatGlass } from "@yumg/float-glass";
import type { Block, FolioAPI } from "@yumg/yueditor/react";
import { FolioEditor } from "@yumg/yueditor/react";
import "@yumg/yueditor/style.css";
import { type Ref, useEffect, useImperativeHandle, useRef } from "react";
import type { NoteDocument } from "../data/types";
import { emojiFont, useSettings } from "../data/settings";
import "./board";
import { noteStickers } from "./stickers";

const SAVE_MS = 400;
const PLACEHOLDERS = { placeholder: { h1: "标题", paragraph: "写点什么…" } };
const ignore = () => {};

/** What the app asks of an open note. */
export interface EditorHandle {
	document(): NoteDocument;
	markdown(): string;
	/** Open the find panel. */
	find(): void;
	/** Select the whole note, to copy or delete it. */
	selectAll(): void;
	/** Save now what was just written. */
	flush(): void;
}

/**
 * The editor package, set up for notes: no bars of its own, except the
 * toolbar above the keyboard. The rest of the app knows only these props.
 */
export function NoteEditor(props: {
	ref?: Ref<EditorHandle>;
	document: NoteDocument;
	readOnly?: boolean;
	/** Bring up the keyboard, for a note just started. */
	autoFocus?: boolean;
	onSave(document: NoteDocument): void;
}) {
	const { theme, font, textSize, pullDown, emoji } = useSettings();
	const editor = useRef<FolioAPI | null>(null);
	const onSave = useRef(props.onSave);
	onSave.current = props.onSave;
	const timer = useRef(0);

	const flush = useRef(() => {
		if (!timer.current) return;
		window.clearTimeout(timer.current);
		timer.current = 0;
		if (editor.current) onSave.current(editor.current.getBlocks());
	}).current;
	const later = useRef(() => {
		timer.current ||= window.setTimeout(flush, SAVE_MS);
		// A board hands over its drawing as the app goes to the background.
		if (document.hidden) flush();
	}).current;

	useImperativeHandle(
		props.ref,
		() => ({
			document: () => editor.current?.getBlocks() ?? [],
			markdown: () => editor.current?.getMarkdown() ?? "",
			find: () => editor.current?.openFind(),
			selectAll: () => editor.current?.selectAll(),
			flush,
		}),
		[flush],
	);

	useEffect(() => {
		// The system may end an app in the background without another word.
		const onHide = () => document.hidden && flush();
		document.addEventListener("visibilitychange", onHide);
		window.addEventListener("pagehide", flush);
		return () => {
			document.removeEventListener("visibilitychange", onHide);
			window.removeEventListener("pagehide", flush);
			flush();
		};
	}, [flush]);

	return (
		<div className="note-editor" data-text-size={textSize}>
			<FolioEditor
				immediate
				locale="zh"
				messages={PLACEHOLDERS}
				defaultBlocks={props.document as Block[]}
				theme={theme}
				skin={floatGlass}
				emojiFont={emojiFont(emoji)}
				stickers={noteStickers}
				onThemeChange={ignore}
				settings={{ font, outline: false, width: "narrow", toolbar: false }}
				readOnly={props.readOnly}
				header={false}
				toolbar={false}
				statusbar={false}
				versions={false}
				dropImport={false}
				modes={["wysiwyg"]}
				touchZoom={false}
				keyboardPullDown={pullDown}
				onChange={later}
				onReady={(api) => {
					editor.current = api;
					if (props.autoFocus) api.focus("start");
				}}
			/>
		</div>
	);
}
