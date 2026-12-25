import { type Anchor, from, Icon, IconButton, Popover, Screen, Segments, SwipeRow, toast } from "@yumg/float-glass/react";
import { today } from "@yumg/yuetodo/tasks";
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { askToNotify, nextTime, useAllowed } from "../app/notices";
import { closeOverlay, push, showOverlay, usePage } from "../app/router";
import { useLibrary } from "../data/library";
import {
	DAY_NAMES,
	dayName,
	deleteReminder,
	type Reminder,
	reminders,
	saveReminder,
	useReminders,
	WEEK,
	whenWords,
} from "../data/reminders";
import { changeSettings, useSettings } from "../data/settings";
import type { Note } from "../data/types";

type Repeat = "daily" | "weekly" | "once";
const REPEATS: [Repeat, string][] = [
	["daily", "每天"],
	["weekly", "每周"],
	["once", "一次"],
];
const WORKDAYS = [1, 2, 3, 4, 5];

const wantedOf = ({ day, time, weekdays }: Pick<Reminder, "day" | "time" | "weekdays">) =>
	day ? { at: `${day}T${time}` } : { every: { time, weekdays } };
/** Said, or to be said again. */
const isOver = (reminder: Reminder) => !nextTime(wantedOf(reminder));

/** The reminder of a note that still comes, or else the last one. */
export function reminderOf(all: Reminder[], noteId: string) {
	const its = all.filter((each) => each.noteId === noteId);
	return its.find((each) => !each.off && !isOver(each));
}

/** The next full hour. */
function soon() {
	const time = new Date();
	time.setHours(time.getHours() + 1, 0);
	const two = (n: number) => String(n).padStart(2, "0");
	return {
		time: `${two(time.getHours())}:00`,
		day: `${time.getFullYear()}-${two(time.getMonth() + 1)}-${two(time.getDate())}`,
	};
}

/** `old`: change this one. `noteId`: about this note, which a tap on the notification opens. */
function ReminderPanel({ anchor, old, noteId }: { anchor: Anchor; old?: Reminder; noteId?: string }) {
	const [first] = useState(soon);
	const [text, setText] = useState(old?.text ?? "");
	const [detail, setDetail] = useState(old?.detail ?? "");
	const [time, setTime] = useState(old?.time ?? first.time);
	const [repeat, setRepeat] = useState<Repeat>(
		old ? (old.day ? "once" : old.weekdays ? "weekly" : "daily") : noteId ? "once" : "daily",
	);
	// One that is over is most likely wanted again.
	const [day, setDay] = useState(old?.day && !isOver(old) ? old.day : first.day);
	const [weekdays, setWeekdays] = useState(old?.weekdays ?? WORKDAYS);
	const input = useRef<HTMLInputElement>(null);
	useEffect(() => {
		if (!old && !noteId) input.current?.focus();
	}, [old, noteId]);
	const when = {
		time,
		...(repeat === "once" ? { day } : null),
		...(repeat === "weekly" ? { weekdays } : null),
	};
	const over = repeat === "once" && Boolean(time && day) && !nextTime(wantedOf(when));
	const complete =
		(text.trim() || noteId) && time && !over && (repeat !== "once" || day) && (repeat !== "weekly" || weekdays.length);
	const submit = (e: FormEvent) => {
		e.preventDefault();
		if (!complete) return;
		closeOverlay(() => {
			try {
				saveReminder({ text: text.trim(), detail: detail.trim() || undefined, noteId, ...when }, old);
			} catch (error) {
				console.error(error);
				return toast("没有保存成功，请检查剩余空间");
			}
			toast(`${whenWords(when)} ${time} 提醒`);
			void askToNotify();
		});
	};
	return (
		<Popover anchor={anchor} label={old ? "修改提醒" : "新提醒"}>
			<form className="ui-panel reminder-panel" onSubmit={submit}>
				<div className="ui-panel-row">
					<input
						ref={input}
						type="text"
						value={text}
						maxLength={100}
						autoComplete="off"
						placeholder={noteId ? "提醒什么，可以不写" : "例如：写完今天的代码"}
						aria-label="提醒什么"
						enterKeyHint="done"
						onChange={(e) => setText(e.target.value)}
					/>
					<button type="submit" className="ui-btn" aria-label="完成" title="完成" disabled={!complete}>
						<Icon name="check" />
					</button>
				</div>
				<div className="ui-panel-row">
					<input
						type="text"
						value={detail}
						maxLength={200}
						autoComplete="off"
						placeholder="小标题，可以不写"
						aria-label="小标题"
						enterKeyHint="done"
						onChange={(e) => setDetail(e.target.value)}
					/>
				</div>
				<Segments label="多久一次" value={repeat} options={REPEATS} onChange={setRepeat} />
				{repeat === "weekly" ? (
					<div className="weekdays" role="group" aria-label="星期几">
						{WEEK.map((each) => (
							<button
								key={each}
								type="button"
								aria-label={`星期${DAY_NAMES[each]}`}
								aria-pressed={weekdays.includes(each)}
								onClick={() =>
									setWeekdays((now) => (now.includes(each) ? now.filter((d) => d !== each) : [...now, each]))
								}
							>
								{DAY_NAMES[each]}
							</button>
						))}
					</div>
				) : null}
				<div className="ui-panel-row">
					{repeat === "once" ? (
						<input
							type="date"
							aria-label="日期"
							required
							min={today()}
							value={day}
							onChange={(e) => setDay(e.target.value)}
						/>
					) : null}
					<input type="time" aria-label="时间" required value={time} onChange={(e) => setTime(e.target.value)} />
				</div>
				{over ? <p className="ui-danger">这个时间已经过了</p> : null}
				<p className="reminder-hint">写的字会原样显示在通知里，锁屏上也看得到。</p>
				{old ? (
					<button type="button" className="ui-danger" onClick={() => closeOverlay(() => remove(old))}>
						删除提醒
					</button>
				) : null}
			</form>
		</Popover>
	);
}
export const editReminder = (anchor: Anchor, options: { old?: Reminder; noteId?: string } = {}) =>
	showOverlay(<ReminderPanel anchor={anchor} old={options.old} noteId={options.old?.noteId ?? options.noteId} />);

function remove(reminder: Reminder) {
	deleteReminder(reminder.id);
	toast("已删除提醒", { label: "撤销", run: () => saveReminder(reminder, reminder) });
}

/** Everything that rings: what was written here, and the to-dos that have a time. */
export function Reminders() {
	const { notes } = useLibrary();
	const all = useReminders();
	const { noticeText } = useSettings();
	const { onBack } = usePage();
	const { allowed, allow } = useAllowed();
	// What is over moves down, also while the page is open.
	const [, tick] = useState(0);
	useEffect(() => {
		const timer = window.setInterval(() => tick((n) => n + 1), 30_000);
		return () => window.clearInterval(timer);
	}, []);

	const noteOf = (id?: string) => notes.find((note) => note.id === id);
	const byNext = (a: Reminder, b: Reminder) => +(nextTime(wantedOf(a)) ?? 0) - +(nextTime(wantedOf(b)) ?? 0);
	const again = all.filter((each) => !each.day).sort((a, b) => a.time.localeCompare(b.time));
	const once = all.filter((each) => each.day && !isOver(each)).sort(byNext);
	const over = all.filter(isOver).sort((a, b) => `${b.day}${b.time}`.localeCompare(`${a.day}${a.time}`));
	const todos = notes
		.flatMap((note) =>
			(note.tasks ?? []).flatMap((task) => {
				const at = !task.checked && task.due && task.time ? `${task.due}T${task.time}` : "";
				return at && nextTime({ at }) ? [{ note, task, at }] : [];
			}),
		)
		.sort((a, b) => a.at.localeCompare(b.at));

	const row = (reminder: Reminder) => {
		const { id, text, detail, noteId, off, time } = reminder;
		const note = noteOf(noteId);
		const where = noteId ? (note?.title ?? "笔记已经删除，不会提醒") : "";
		// As in the notification, but that a note is gone is said in any case.
		const below = (note || !noteId ? detail : "") || (text ? where : "");
		return (
			<SwipeRow
				key={id}
				label={text || where}
				onClick={() => {
					const button = document.querySelector<HTMLElement>(`[data-reminder="${id}"]`);
					if (button) editReminder(from(button), { old: reminder });
				}}
				actions={[
					...(isOver(reminder)
						? []
						: [
								{
									icon: off ? ("bell" as const) : ("close" as const),
									label: off ? "重新打开" : "暂停",
									short: off ? "打开" : "暂停",
									run: () => saveReminder({ ...reminder, off: !off || undefined }, reminder),
								},
							]),
					{ icon: "trash", label: "删除", short: "删除", danger: true, run: () => remove(reminder) },
				]}
			>
				<Time id={id} time={time} off={off}>
					<span>{text || where}</span>
					<small>
						<span>{off ? `已暂停，${whenWords(reminder)}` : whenWords(reminder)}</span>
						{below ? <span className="todo-note">{below}</span> : null}
					</small>
				</Time>
			</SwipeRow>
		);
	};
	const group = (label: string, rows: ReactNode[]) =>
		rows.length ? (
			<section>
				<h2 className="ui-heading">{label}</h2>
				<div className="ui-card">{rows}</div>
			</section>
		) : null;

	return (
		<Screen
			title="提醒"
			onBack={onBack}
			actions={<IconButton icon="plus" label="新提醒" onClick={(button) => editReminder(from(button))} />}
		>
			{allowed && allowed !== "granted" ? (
				<>
					<div className="ui-card">
						<button type="button" className="ui-row" onClick={allow}>
							<span className="ui-row-icon">
								<Icon name="bell" />
							</span>
							<span className="ui-row-label">还不能发通知</span>
							<span className="ui-row-value reminder-allow">{allowed === "ask" ? "允许" : "去设置"}</span>
							<Icon name="next" size={16} />
						</button>
					</div>
					<p className="ui-hint">允许之后，到时间才会提醒。</p>
				</>
			) : null}
			{all.length || todos.length ? null : (
				<div className="empty">
					<p>还没有提醒，点右上角的加号写一条</p>
				</div>
			)}
			{group("定时", again.map(row))}
			{group("只一次", once.map(row))}
			{group("待办", todos.slice(0, 100).map(({ note, task, at }) => <TodoRow key={`${note.id} ${task.id} ${at}`} note={note} {...task} />))}
			{group("已经提醒过", over.map(row))}
			<h2 className="ui-heading">通知</h2>
			<div className="ui-card">
				<div className="ui-row">
					<span className="ui-row-label">写出待办内容</span>
					<Segments
						label="写出待办内容"
						value={noticeText ? "on" : "off"}
						options={[["on", "打开"], ["off", "关闭"]] as const}
						onChange={(next) => changeSettings({ noticeText: next === "on" })}
					/>
				</div>
			</div>
			<p className="ui-hint">
				关闭时只写“有一件待办到时间了”，锁屏上看不到是什么。自己写的提醒总是原样显示。待办在笔记里点日历按钮设几点提醒。
			</p>
		</Screen>
	);
}

function Time({ id, time, off, children }: { id?: string; time?: string; off?: boolean; children: ReactNode }) {
	return (
		<span className="reminder-row" data-reminder={id} data-off={off || undefined}>
			<time>{time}</time>
			<span className="todo-text">{children}</span>
		</span>
	);
}

function TodoRow({ note, id, text, due = "", time }: { note: Note; id: string; text: string; due?: string; time?: string }) {
	return (
		<button
			type="button"
			className="ui-row"
			onClick={() => push({ screen: "note", noteId: note.id, notebookId: note.notebookId, at: id })}
		>
			<Time time={time}>
				<span>{text}</span>
				<small>
					<span>{dayName(due)}</span>
					<span className="todo-note">{note.title}</span>
				</small>
			</Time>
		</button>
	);
}

/** For the settings: how many still ring. */
export const activeReminders = (all = reminders.get()) => all.filter((each) => !each.off && !isOver(each)).length;
