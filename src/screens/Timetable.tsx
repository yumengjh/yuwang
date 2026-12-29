import { Icon, IconButton, Islands, toast } from "@yumg/float-glass/react";
import { askFor, createTimetable, type Timetable, type TimetableView } from "@yumg/yuetimetable";
import { toTimetable } from "@yumg/yuetimetable/lessons";
import { useEffect, useRef, useState } from "react";
import { push, usePage, whenClosed } from "../app/router";
import { GUEST } from "../data/guest";
import { useLibrary } from "../data/library";
import { useSettings } from "../data/settings";
import { askIn } from "../editor/assistant";
import { changeTable, covering, lessonsNow } from "../editor/timetable";

/** The time, again with every minute, and when the app comes back. */
function useMinute() {
	const [now, setNow] = useState(() => new Date());
	useEffect(() => {
		const look = () => setNow((old) => (Math.floor(+old / 60_000) === Math.floor(Date.now() / 60_000) ? old : new Date()));
		const timer = window.setInterval(look, 5_000);
		document.addEventListener("visibilitychange", look);
		return () => {
			window.clearInterval(timer);
			document.removeEventListener("visibilitychange", look);
		};
	}, []);
	return now;
}

/** On the first page: the lesson that is on, or the next one. Not there without a timetable. */
export function LessonsRow() {
	const { notes } = useLibrary();
	const lessons = lessonsNow(notes, useMinute());
	if (!lessons) return null;
	const { noteId, block, text, about } = lessons;
	return (
		<button
			type="button"
			className="ui-row"
			aria-label={`课程表：${text}${about.length ? `，${about.join("")}` : ""}`}
			onClick={() => push({ screen: "timetable", noteId, block })}
		>
			<span className="ui-row-icon">
				<Icon name="calendar" />
			</span>
			<span className="lesson">
				<b>{text}</b>
				{about.length ? (
					<small>
						{about.map((part) => (
							<span key={part}>{part}</span>
						))}
					</small>
				) : null}
			</span>
			<Icon name="next" size={16} />
		</button>
	);
}

/** A timetable of a note by itself, on the whole page. What is changed here is written into the note. */
export function TimetablePage({ noteId, block }: { noteId: string; block: string }) {
	const { notes } = useLibrary();
	const { onBack } = usePage();
	const note = notes.find((each) => each.id === noteId);
	const table = note?.tables?.find((each) => each.block === block)?.table;
	const { assistant } = useSettings();
	const asks = assistant && !GUEST;
	/** In the note, where the assistant is, and where one decides on what it did. */
	const openNote = () => note && push({ screen: "note", noteId, notebookId: note.notebookId, at: block });
	const open = useRef(openNote);
	open.current = openNote;
	const place = useRef<HTMLDivElement>(null);
	const view = useRef<TimetableView | null>(null);
	/** What is drawn, and how many changes are on their way into the note. */
	const drawn = useRef("");
	const writing = useRef(0);
	const latest = useRef<Timetable | undefined>(undefined);
	latest.current = table;

	const show = () => {
		// Until the note has all of them, it would take back what was just changed.
		if (!latest.current || writing.current) return;
		const next = toTimetable(latest.current);
		const text = JSON.stringify(next);
		if (text === drawn.current) return;
		drawn.current = text;
		view.current?.update({ table: next });
	};
	const there = Boolean(table);
	useEffect(() => {
		if (!there || !place.current || !latest.current) return;
		const first = toTimetable(latest.current);
		drawn.current = JSON.stringify(first);
		const made = createTimetable(place.current, {
			table: first,
			locale: "zh",
			fill: true,
			actions: false,
			...covering,
			onAsk(text) {
				askIn(noteId, { text, prompt: askFor(text, block) });
				// The card it was written in is still on its way out of the history.
				whenClosed(() => open.current());
			},
			async onChange(next) {
				drawn.current = JSON.stringify(toTimetable({ ...next }));
				writing.current++;
				const kept = await changeTable(noteId, block, next).catch((error) => {
					console.error(error);
					return false;
				});
				writing.current--;
				if (!kept) toast("没有存下来，请再试一次");
				show();
			},
		});
		view.current = made;
		return () => {
			made.destroy();
			view.current = null;
		};
	}, [there, noteId, block]);
	useEffect(show, [table]);

	return (
		<div className="ui-screen">
			{note && table ? (
				<main className="timetable" ref={place} aria-label="课程表" />
			) : (
				<div className="empty whole">
					<p>这张课程表已经删除</p>
				</div>
			)}
			<Islands onBack={onBack}>
				{note && table ? (
					<>
						<IconButton icon="edit" label="打开这篇笔记" onClick={openNote} />
						{asks ? <IconButton icon="spark" label="让 AI 整理" onClick={(button) => view.current?.ask(button)} /> : null}
						<IconButton icon="more" label="课程表设置" onClick={(button) => view.current?.settings(button)} />
						<IconButton icon="plus" label="加课" onClick={(button) => view.current?.add(button)} />
					</>
				) : null}
			</Islands>
		</div>
	);
}
