import type { FolioOptions } from "@yumg/yueditor/react";
import { todos } from "./todo";

/** With a mouse there is no keyboard to put the tools above, and room for more. */
export const MOUSE = matchMedia("(pointer: fine)").matches;
/** One list for good: the editor would set the plugins up anew for another. */
export const PLUGINS = [todos];

/** What a note can be seen as, in the order of ⌘⇧1–4. */
export type View = "wysiwyg" | "split" | "source" | "preview";
export const VIEWS: View[] = ["wysiwyg", "split", "source", "preview"];

/** What the list of shortcuts is made of; the views are in it with their own names. */
export const SHORTCUT_OPTIONS: FolioOptions = { locale: "zh", plugins: PLUGINS, modes: ["wysiwyg"], onSave() {} };
