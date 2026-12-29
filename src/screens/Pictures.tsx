import { imageSettings } from "@yumg/yueimages";
import { useEffect, useRef } from "react";
import { Screen } from "@yumg/float-glass/react";
import { usePage } from "../app/router";
import { PROVIDERS, sayHosting } from "../editor/hosting";
import { storage } from "../editor/storage";

/** Where the pictures of notes are kept; the same is in a note, with those of that one. */
export function Pictures() {
	const { onBack } = usePage();
	const place = useRef<HTMLDivElement>(null);
	useEffect(() => {
		if (!place.current) return;
		return imageSettings(place.current, { storage, providers: PROVIDERS, locale: "zh", translate: sayHosting }).destroy;
	}, []);
	return (
		<Screen title="图片存放" onBack={onBack}>
			<div ref={place} className="pictures" />
			<p className="ui-hint">只管之后加进笔记的图片。以前的留在原处，在笔记的“＋”→ 图片存放里可以整篇传上去。</p>
		</Screen>
	);
}
