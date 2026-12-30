import { type Documents, imageHosting, imagePlace, messages, type Translate, translator } from "@yumg/yueimages";
import { github } from "@yumg/yueimages/github";
import { s3 } from "@yumg/yueimages/s3";
import "@yumg/yueimages/style.css";
import { useSyncExternalStore } from "react";
import { getLibrary } from "../data/library";
import { repository } from "../data/repository";
import { storage } from "./storage";
import { syncNow } from "./sync";
import { versionStoreOf } from "./versions";

/**
 * Pictures of notes in a place of one's own. Off until one is chosen, on the
 * page of settings or from the menu of a note. What was chosen is kept with what the other
 * plugins keep, see storage.ts; so it is synced like that, and the keys only
 * where one asked for it.
 */

export const PROVIDERS = [github(), s3()];
/**
 * Every note, to find the pictures that none has any more. Another one than for
 * exports: here those in "recently deleted" count, as they can come back.
 */
export const NOTES: Documents = {
	/** What was written on another device may not be here yet, but its pictures are there. */
	async ready() {
		const { state, message } = await syncNow();
		if (!["off", "elsewhere", "synced"].includes(state)) {
			throw new Error(`要先和别的设备同步好，但同步没有完成${message ? `：${message}` : ""}。`);
		}
	},
	async list() {
		const { notes, deleted } = getLibrary();
		return [...notes, ...deleted].map(({ id, title }) => ({ id, title: title || "没有标题" }));
	},
	read: (id) => repository.readDocument(id),
	versions: async (id) => ({ store: versionStoreOf(id) }),
};

/** Which place it is, and how much is there: for the settings. */
const picturePlace = imagePlace({ storage, providers: PROVIDERS });
export const usePicturePlace = () => useSyncExternalStore(picturePlace.subscribe, picturePlace.get);

/** In a note it is in the menu of the note: this app shows no settings of the editor. */
export const hosting = imageHosting({ providers: PROVIDERS, settings: false, documents: NOTES });

/** In this app a document is a note. */
const inNotes = (text: string) => text.replaceAll("文档", "笔记");
export const HOSTING_WORDS = {
	images: JSON.parse(inNotes(JSON.stringify(messages.zh.images))) as typeof messages.zh.images,
};
const say = translator("zh");
export const sayHosting: Translate = (key, vars) => inNotes(say(key, vars));
