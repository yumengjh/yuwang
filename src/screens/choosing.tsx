import { type ReactNode, useState } from "react";
import { BottomBar, IconButton, TextButton } from "@yumg/float-glass/react";
import { useMode } from "../app/router";
import type { Note } from "../data/types";

/** Choosing several of a page's notes, to do one thing with all of them. */
export function useChoosing(notes: Note[]) {
	const [chosen, setChosen] = useState<ReadonlySet<string> | null>(null);
	const leave = useMode(chosen !== null, () => setChosen(null));
	const all = chosen !== null && notes.length > 0 && notes.every((note) => chosen.has(note.id));
	return {
		chosen,
		/** Those that are still there. */
		ids: chosen ? notes.filter((note) => chosen.has(note.id)).map((note) => note.id) : [],
		start: () => setChosen(new Set()),
		leave,
		toggle(id: string) {
			const next = new Set(chosen);
			if (!next.delete(id)) next.add(id);
			setChosen(next);
		},
		title: chosen?.size ? `已选 ${chosen.size} 篇` : "选择笔记",
		left: (
			<TextButton
				label={all ? "全不选" : "全选"}
				onClick={() => setChosen(new Set(all ? [] : notes.map((note) => note.id)))}
			/>
		),
		done: <IconButton icon="check" label="完成" onClick={leave} />,
	};
}

export const ChoosingBar = ({ children }: { children: ReactNode }) => (
	<BottomBar>
		<div className="ui-glass ui-bar">{children}</div>
	</BottomBar>
);
