import { imageManager, imageSettings } from "@yumg/yueimages";
import { useEffect, useRef } from "react";
import { Screen } from "@yumg/float-glass/react";
import { usePage } from "../app/router";
import { NOTES, PROVIDERS, sayHosting } from "../editor/hosting";
import { storage } from "../editor/storage";

const COMMON = { storage, providers: PROVIDERS, locale: "zh", translate: sayHosting };

/** Where the pictures of notes are kept; the same is in a note, with those of that one. */
export function Pictures() {
	const { onBack } = usePage();
	const place = useRef<HTMLDivElement>(null);
	useEffect(() => (place.current ? imageSettings(place.current, COMMON).destroy : undefined), []);
	return (
		<Screen title="图片存放" onBack={onBack}>
			<div ref={place} className="pictures" />
			<p className="ui-hint">只管之后加进笔记的图片。以前的留在原处，在笔记的“⋯”→ 本篇设置 → 图片存放里可以整篇传上去。</p>
		</Screen>
	);
}

/** Those that are there, which notes have them, and away with those that none has. */
export function ManagePictures() {
	const { onBack } = usePage();
	const place = useRef<HTMLDivElement>(null);
	useEffect(() => (place.current ? imageManager(place.current, { ...COMMON, documents: NOTES }).destroy : undefined), []);
	return (
		<Screen title="管理图片" onBack={onBack}>
			<div ref={place} className="pictures" />
		</Screen>
	);
}
