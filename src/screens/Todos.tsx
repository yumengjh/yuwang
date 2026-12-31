import { type Anchor, BottomBar, from, Icon, IconButton, Menu, type MenuItem, Screen, Segments, toast } from "@yumg/float-glass/react";
import {
	compareTasks,
	dayLabel,
	dueGroup,
	isInView,
	type Task,
	type TaskView,
	today as dayOfToday,
} from "@yumg/yuetodo/tasks";
import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { push, showOverlay, start, useBeside, useCovered, usePage } from "../app/router";
import { emojiOf } from "../data/emoji";
import { leaveTodosOut, updateNotebook, useLibrary } from "../data/library";
import { changeSettings, useSettings } from "../data/settings";
import { createStore } from "../data/store";
import type { Note } from "../data/types";
import { openNotes } from "../editor/sync";
import { addTask, changeTask, inboxOf, listedNotes, type TaskChange } from "../editor/todo";
import { platform } from "../platform";
import { startingNotebook } from "./Home";

const VIEWS: [TaskView, string][] = [
	["today", "今天"],
	["important", "重要"],
	["planned", "计划"],
	["all", "全部"],
];
const EMPTY: Record<TaskView, string> = {
	today: "今天没有要做的",
	important: "还没有标为重要的待办",
	planned: "还没有设日期的待办",
	all: "还没有待办，在下面写第一条",
};
const GROUPS = { overdue: "已过期", today: "今天", tomorrow: "明天", week: "7 天内", later: "以后" };
const DAYS = { yesterday: "昨天", today: "今天", tomorrow: "明天" };
/** More than anybody looks through. */
const MOST = 100;

interface Item {
	note: Note;
	task: Task;
}
interface Group {
	key: string;
	label: string;
	items: Item[];
}
const keyOf = ({ note, task }: Item) => `${note.id} ${task.id}`;

/** The day it is, also after midnight and when the app comes back. */
function useToday() {
	const [day, setDay] = useState(dayOfToday);
	useEffect(() => {
		const look = () => setDay(dayOfToday());
		const timer = window.setInterval(look, 60_000);
		document.addEventListener("visibilitychange", look);
		return () => {
			window.clearInterval(timer);
			document.removeEventListener("visibilitychange", look);
		};
	}, []);
	return day;
}

/** Ticked one shortly after the other: as long as the message is there, all of them can be taken back. */
let lately: { message: ReturnType<typeof toast>; undo: Map<string, () => void> } | null = null;

function offerUndo(key: string, undo: (() => void) | null) {
	const all = lately?.message.open ? lately.undo : new Map<string, () => void>();
	if (undo) all.set(key, undo);
	else if (!all.delete(key)) return;
	if (!all.size) return lately?.message.close();
	const run = () => {
		for (const each of all.values()) each();
	};
	lately = { undo: all, message: toast(`已完成 ${all.size} 项`, { label: "撤销", run }) };
}

const asked = createStore(false);
/** From outside the app: this page, ready to write one down. */
export function addTodo() {
	start({ screen: "todos" });
	asked.set(true);
}

/** The to-dos of all notes: they stay where they are written, and are ticked from here as well. */
export function Todos() {
	const { notes, notebooks } = useLibrary();
	const { todoView: view, defaultNotebook, todoNote } = useSettings();
	const { onBack } = usePage();
	const beside = useBeside();
	const today = useToday();
	const [showDone, setShowDone] = useState(false);
	/** What was changed here, until the note says so. */
	const [pending, setPending] = useState<ReadonlyMap<string, TaskChange>>(new Map());
	const turns = useRef(new Map<string, number>()).current;
	/** What was changed here stays where it is until the page is left: nothing moves under the finger. */
	const [staying, setStaying] = useState<ReadonlySet<string>>(new Set());
	const covered = useCovered();
	useEffect(() => {
		if (covered) setStaying(new Set());
	}, [covered]);

	const inbox = inboxOf(notes, todoNote);
	const all = useMemo(() => {
		// By when they were begun: a tick changes a note, and must not move it.
		const order = listedNotes(notes, notebooks, todoNote).sort(
			(a, b) => Number(b === inbox) - Number(a === inbox) || b.createdAt - a.createdAt || (a.id < b.id ? -1 : 1),
		);
		return order.flatMap((note) => (note.tasks ?? []).map((task): Item => ({ note, task })));
	}, [notes, notebooks, todoNote, inbox]);

	const { groups, done } = useMemo(() => {
		const open: Item[] = [];
		const done: Item[] = [];
		for (const item of all) {
			const { task } = item;
			const stays = staying.has(keyOf(item));
			// Without its star it stays as well.
			if (!isInView(task, view, today) && !(stays && view === "important")) continue;
			if (!task.checked || stays) open.push(item);
			// What was done days ago does not belong to today.
			else if (view !== "today" || task.due === today) done.push(item);
		}
		return { groups: grouped(open, view, today), done };
	}, [all, view, today, staying]);

	const change = ({ note, task }: Item, props: TaskChange) => {
		const key = keyOf({ note, task });
		const turn = (turns.get(key) ?? 0) + 1;
		turns.set(key, turn);
		setStaying((now) => new Set(now).add(key));
		setPending((now) => new Map(now).set(key, { ...now.get(key), ...props }));
		const settled = () => {
			// Changed again meanwhile: that one is still on its way.
			if (turns.get(key) !== turn) return;
			setPending((now) => {
				const next = new Map(now);
				next.delete(key);
				return next;
			});
		};
		changeTask(note.id, task.id, props).catch(console.error).then(settled);
	};
	const tick = (item: Item, checked: boolean) => {
		change(item, { checked });
		offerUndo(keyOf(item), checked ? () => change(item, { checked: false }) : null);
	};
	const open = ({ note, task }: Item) => {
		push({ screen: "note", noteId: note.id, notebookId: note.notebookId, at: task.id });
		// Open already, beside this page.
		openNotes.get(note.id)?.editor()?.scrollToBlock(task.id);
	};
	const row = (item: Item) => (
		<Row
			key={keyOf(item)}
			item={item}
			now={{ ...item.task, ...pending.get(keyOf(item)) }}
			today={today}
			named={view !== "all"}
			current={beside.note === item.note.id}
			onTick={(checked) => tick(item, checked)}
			onStar={(important) => change(item, { important: important || undefined })}
			onOpen={() => open(item)}
		/>
	);

	return (
		<>
			<Screen
				title="待办"
				onBack={onBack}
				actions={
					<>
						{platform.notifier ? (
							<IconButton icon="bell" label="提醒" onClick={() => push({ screen: "reminders" })} />
						) : null}
						<IconButton
							menu
							icon="more"
							label="列出哪些待办"
							onClick={(button) => showOverlay(<Listed anchor={from(button)} />)}
						/>
					</>
				}
			>
				<Segments
					label="看哪些待办"
					value={view}
					options={VIEWS}
					onChange={(todoView) => changeSettings({ todoView })}
				/>
				{groups.length ? null : (
					<div className="empty">
						<p>{EMPTY[view]}</p>
					</div>
				)}
				{groups.map(({ key, label, items }) => (
					<section key={key}>
						{label ? <h2 className="ui-heading">{label}</h2> : null}
						<div className="ui-card todo-card">{items.map(row)}</div>
					</section>
				))}
				{done.length ? (
					<section>
						<button
							type="button"
							className="ui-heading todo-done"
							aria-expanded={showDone}
							onClick={() => setShowDone(!showDone)}
						>
							<Icon name="next" size={16} />
							已完成 {done.length} 项
						</button>
						{showDone ? <div className="ui-card todo-card">{done.slice(0, MOST).map(row)}</div> : null}
						{showDone && done.length > MOST ? <p className="ui-hint">只列出前 {MOST} 项。</p> : null}
					</section>
				) : null}
			</Screen>
			<BottomBar>
				<Adding view={view} today={today} notebookId={() => startingNotebook(notebooks, defaultNotebook)} />
			</BottomBar>
		</>
	);
}

/** Which notebooks have their to-dos here, and the notes that were left out on their own. Stays open for several. */
function Listed({ anchor }: { anchor: Anchor }) {
	const { notes, notebooks } = useLibrary();
	const [alone] = useState(() => new Set(notes.filter((note) => note.noTodos).map((note) => note.id)));
	const groups: MenuItem[][] = [
		notebooks.map((each) => ({
			label: each.name,
			emoji: emojiOf(each),
			checked: !each.noTodos,
			opens: true,
			run: () => updateNotebook(each.id, { noTodos: each.noTodos ? undefined : true }),
		})),
	];
	const left = notes.filter((note) => alone.has(note.id));
	if (left.length)
		groups.push(
			left.map((note) => ({
				label: note.title,
				icon: "file",
				checked: !note.noTodos,
				opens: true,
				run: () => leaveTodosOut(note.id, !note.noTodos),
			})),
		);
	return (
		<Menu
			anchor={anchor}
			label="列出哪些待办"
			groups={groups}
			foot={<span>不打勾的，待办不列在这里，也不算进首页的数字。只想去掉一篇，在那篇的“⋯”→ 本篇设置里选。</span>}
		/>
	);
}

/** By day where days matter, by note where it is all there is. */
function grouped(items: Item[], view: TaskView, today: string): Group[] {
	const groups: Group[] = [];
	const add = (key: string, label: string, item: Item) => {
		const last = groups.at(-1);
		if (last?.key === key) last.items.push(item);
		else groups.push({ key, label, items: [item] });
	};
	if (view === "all") for (const item of items) add(item.note.id, item.note.title, item);
	else
		for (const item of [...items].sort((a, b) => compareTasks(a.task, b.task))) {
			const { due } = item.task;
			const group = view === "important" || !due ? "" : dueGroup(due, today);
			add(group, group && GROUPS[group], item);
		}
	return groups;
}

function Row(props: {
	item: Item;
	/** With what was just changed. */
	now: Task;
	today: string;
	/** Say which note it is in. */
	named: boolean;
	current: boolean;
	onTick(checked: boolean): void;
	onStar(important: boolean): void;
	onOpen(): void;
}) {
	const { item, now, today } = props;
	const { text, checked, due, time, important, steps } = now;
	const day = due && dueGroup(due, today);
	return (
		<div className="ui-row todo-row" data-done={checked || undefined}>
			<button
				type="button"
				role="checkbox"
				className="todo-check"
				aria-checked={checked}
				aria-label={text}
				onClick={() => props.onTick(!checked)}
			>
				<span>
					<Icon name="check" size={16} />
				</span>
			</button>
			<button type="button" className="todo-text" aria-current={props.current || undefined} onClick={props.onOpen}>
				<span>{text}</span>
				{props.named || steps || due ? (
					<small>
						{steps ? <span>{`${steps.done}/${steps.total}`}</span> : null}
						{due ? (
							<time dateTime={due} data-when={checked ? undefined : day}>
								{dayLabel(due, { locale: "zh-CN", names: DAYS, now: today })}
								{time ? ` ${time}` : ""}
							</time>
						) : null}
						{props.named ? <span className="todo-note">{item.note.title}</span> : null}
					</small>
				) : null}
			</button>
			<button
				type="button"
				className="todo-star"
				aria-pressed={Boolean(important)}
				aria-label="重要"
				title={important ? "取消重要" : "标为重要"}
				onClick={() => props.onStar(!important)}
			>
				<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
					<path d="m12 3.8 2.5 5.1 5.6.8-4 4 .9 5.6-5-2.7-5 2.7.9-5.6-4-4 5.6-.8z" />
				</svg>
			</button>
		</div>
	);
}

/** Written down here, it belongs to the list that is open: in "today" it is for today. */
function Adding({ view, today, notebookId }: { view: TaskView; today: string; notebookId(): string }) {
	const [text, setText] = useState("");
	const input = useRef<HTMLInputElement>(null);
	const wanted = asked.use();
	useEffect(() => {
		if (!wanted) return;
		asked.set(false);
		input.current?.focus({ preventScroll: true });
	}, [wanted]);
	const clean = text.trim();
	const add = (e: FormEvent) => {
		e.preventDefault();
		if (!clean) return input.current?.blur();
		setText("");
		const facts = {
			...(view === "today" || view === "planned" ? { due: today } : null),
			...(view === "important" ? { important: true as const } : null),
		};
		void addTask(clean, facts, notebookId()).then(
			(kept) => {
				if (!kept) setText((now) => now || clean);
			},
			(error) => {
				console.error(error);
				toast("没有保存成功，请再试一次");
				setText((now) => now || clean);
			},
		);
	};
	return (
		<form className="todo-add" onSubmit={add}>
			<div className="ui-glass ui-search">
				<Icon name="plus" size={20} />
				<input
					ref={input}
					type="text"
					enterKeyHint={clean ? "send" : "done"}
					autoComplete="off"
					placeholder={view === "today" ? "添加今天的待办" : "添加待办"}
					aria-label="添加待办"
					value={text}
					onChange={(e) => setText(e.target.value)}
				/>
			</div>
			{clean ? (
				<button
					type="submit"
					className="ui-done ui-round"
					aria-label="添加"
					title="添加"
					// The keyboard stays, for the next one.
					onPointerDown={(e) => e.preventDefault()}
					onMouseDown={(e) => e.preventDefault()}
				>
					<Icon name="check" size={24} />
				</button>
			) : null}
		</form>
	);
}
