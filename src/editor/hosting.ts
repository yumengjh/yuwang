import { imageHosting, messages, type Translate, translator } from "@yumg/yueimages";
import { github } from "@yumg/yueimages/github";
import { s3 } from "@yumg/yueimages/s3";
import "@yumg/yueimages/style.css";

/**
 * Pictures of notes in a place of one's own. Off until one is chosen, on the
 * page of settings or from the menu of a note. What was chosen is kept with what the other
 * plugins keep, see storage.ts; so it is synced like that, and the keys only
 * where one asked for it.
 */

export const PROVIDERS = [github(), s3()];
/** In a note it is in the menu of the note: this app shows no settings of the editor. */
export const hosting = imageHosting({ providers: PROVIDERS, settings: false });

/** In this app a document is a note. */
const inNotes = (text: string) => text.replaceAll("文档", "笔记");
export const HOSTING_WORDS = {
	images: JSON.parse(inNotes(JSON.stringify(messages.zh.images))) as typeof messages.zh.images,
};
const say = translator("zh");
export const sayHosting: Translate = (key, vars) => inNotes(say(key, vars));
