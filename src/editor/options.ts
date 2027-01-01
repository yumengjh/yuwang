import type { FolioAPI, FolioOptions } from "@yumg/yueditor/react";
import { clipboardPlugin } from "@yumg/yueclipboard";
import { loadingPlugin } from "@yumg/yueloading";
import { mathPlugin } from "@yumg/yuemath";
import "@yumg/yuemath/style.css";
import { mermaidPlugin } from "@yumg/yuemermaid";
import "@yumg/yuemermaid/style.css";
import "@yumg/yueoutline/style.css";
import { type Paper, paperOf, paperPlugin, setPaper } from "@yumg/yuepaper";
import "@yumg/yuepaper/style.css";
import { placePlugin } from "@yumg/yueplace";
import "@yumg/yueplace/style.css";
import { LOADING } from "../app/loading";
import { findAny } from "../data/library";
import { settings } from "../data/settings";
import { hosting } from "./hosting";
import { ink } from "./ink";
import { timetable } from "./timetable";
import { todos } from "./todo";

/** With a mouse there is no keyboard to put the tools above, and room for more. */
export const MOUSE = matchMedia("(pointer: fine)").matches;
/** What every note has. One list for good: the editor would set the plugins up anew for another. */
export const PLUGINS = [todos, timetable, hosting, ink, mathPlugin(), mermaidPlugin(), paperPlugin(), clipboardPlugin(), loadingPlugin(LOADING)];

/**
 * From so many blocks on only those near the window are drawn. The editor's own
 * 300 is meant for a computer: with 230, a phone stood still for 0.9 s each time
 * such a note was opened.
 */
export const VIRTUAL = { after: 60 };

/** Opens a note where it was left. Its own for each: the editor is not told which note it has. */
export const readingPlace = (noteId: string) => placePlugin({ doc: noteId, keep: () => findAny(noteId)?.readingPlace ?? settings.get().readingPlace });

/** What is behind the text of a note. It is a part of the note itself, see docs/features.md. */
export const PAPERS: [Paper, string][] = [
	["none", "空白"],
	["dots", "点阵"],
	["grid", "方格"],
	["lines", "横线"],
];
export const paperIn = (api: FolioAPI) => paperOf(api.getBlocks());
export { setPaper };

/** What a note can be seen as, in the order of ⌘⇧1–4. */
export type View = "wysiwyg" | "split" | "source" | "preview";
export const VIEWS: View[] = ["wysiwyg", "split", "source", "preview"];

/** What the list of shortcuts is made of; the views are in it with their own names. */
export const SHORTCUT_OPTIONS: FolioOptions = { locale: "zh", plugins: PLUGINS, modes: ["wysiwyg"], onSave() {} };
