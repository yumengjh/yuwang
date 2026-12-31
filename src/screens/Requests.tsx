import {
	type Anchor,
	Confirm,
	from,
	Icon,
	IconButton,
	Menu,
	Popover,
	Screen,
	toast,
} from "@yumg/float-glass/react";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { closeOverlay, push, showOverlay, useBeside, usePage } from "../app/router";
import { shortDate } from "../data/dates";
import { findAny, restoreNotes, useLibrary } from "../data/library";
import type { NoteDocument } from "../data/types";
import { summarize } from "../editor/document";
import {
	type AgentRequest,
	type Answer,
	acceptAll,
	answer,
	countOf,
	notebookOf,
	placesNow,
	say,
	titlesOf,
	useAsksAbout,
	useRequests,
} from "../editor/requests";
import { askMay } from "./Agents";
import { Problem, useTask } from "./connecting";

/** For what comes from an AI tool; drawn as the package's icons are. */
export const SPARK = (
	<svg
		width={24}
		height={24}
		viewBox="0 0 24 24"
		fill="none"
		stroke="currentColor"
		strokeWidth="1.7"
		strokeLinecap="round"
		strokeLinejoin="round"
		aria-hidden="true"
	>
		<path d="M11 4.5c.7 4 2.5 5.8 6.5 6.5-4 .7-5.8 2.5-6.5 6.5-.7-4-2.5-5.8-6.5-6.5 4-.7 5.8-2.5 6.5-6.5Z" />
		<path d="M18 15.5v4M16 17.5h4" />
	</svg>
);

/* ----------------------------------- words ---------------------------------- */

const some = (titles: string[]) =>
	titles.length === 1 ? `“${titles[0]}”` : titles.length ? `${titles.length} 篇笔记` : "已经没有的笔记";

/** What it wants, or did: "把“清单”移到 💼 工作". */
function deed(request: AgentRequest, titles: string[]) {
	const { set = {}, title, folder } = request;
	const notebook = notebookOf(request) ?? "一个已经没有的本子";
	const flags = [
		set.pinned !== undefined && (set.pinned ? "置顶" : "取消置顶"),
		set.readOnly !== undefined && (set.readOnly ? "设为只读" : "取消只读"),
	].filter(Boolean);
	switch (request.do) {
		case "create":
			return folder ? `在 ${notebook} 里新建一篇笔记` : "新建一篇笔记";
		case "flags":
			return `把${some(titles)}${flags.join("，")}`;
		case "move":
			return `把${some(titles)}移到 ${notebook}`;
		case "move_to_new":
			return `新建本子“${title}”，把${some(titles)}移进去`;
		case "trash":
			return `删除${some(titles)}`;
		case "restore":
			return `恢复${some(titles)}`;
		case "create_folder":
			return `新建本子“${title}”`;
		case "rename_folder":
			return `把本子 ${notebook} 改名为“${title}”`;
		case "delete_folder":
			return `删除本子 ${notebook}，里面的笔记移到“最近删除”`;
		case "access":
			return request.change ? "看到并且能改更多笔记" : "看到更多笔记";
		default:
			return "做一件这个版本的鱼忘还不认识的事";
	}
}

/* ----------------------------------- cards ---------------------------------- */

/** One thing to be agreed to or not, or a question; answered right here. */
function Card({ request, inNote }: { request: AgentRequest; inNote?: boolean }) {
	const { choices = [], many, by, why } = request;
	const question = request.about === "question";
	const [chosen, setChosen] = useState<string[]>([]);
	const [text, setText] = useState("");
	const task = useTask();
	const titles = titlesOf(request);
	const give = (said: Answer) =>
		void task.run(async () => {
			await answer(request, { ...said, text });
			if (request.do === "trash" && said.accepted)
				toast(`已删除${some(titles)}`, { label: "撤销", run: () => restoreNotes(request.items ?? []) });
			else toast(said.accepted === false ? `已告诉${by}：不同意` : question ? `已告诉${by}` : "好了");
		});
	const pick = (choice: string) => {
		const on = chosen.includes(choice);
		setChosen(on ? chosen.filter((each) => each !== choice) : many ? [...chosen, choice] : [choice]);
	};
	const agree = (anchor: Anchor) => {
		if (request.do === "access") return void askMay(anchor, request.agent, () => answer(request, { accepted: true, text }));
		if (request.do !== "delete_folder") return give({ accepted: true });
		showOverlay(
			<Confirm
				title={`${deed(request, titles)}？`}
				text="笔记在“最近删除”里保留 30 天，本子不能恢复。"
				action="删除"
				onAction={() => give({ accepted: true })}
			/>,
			{ modal: true },
		);
	};
	const submit = (e: FormEvent) => {
		e.preventDefault();
		if (!question) return;
		if (!chosen.length && !text.trim()) return task.setProblem(choices.length ? "选一个，或者写一句" : "写一句回答");
		give({ choices: chosen.length ? chosen : undefined });
	};
	const about = request.item && !inNote ? findAny(request.item) : undefined;
	const preview = request.do === "create" ? previewOf(request) : null;
	return (
		<form className="ui-card request" onSubmit={submit}>
			<p className="request-head">
				<strong>{question ? `${by}问你` : `${by}想${deed(request, titles)}`}</strong>
				<time>{shortDate(request.createdAt)}</time>
			</p>
			{question ? <p className="request-words">{request.question}</p> : null}
			{about ? (
				<button
					type="button"
					className="request-link"
					onClick={() => push({ screen: "note", noteId: about.id, notebookId: about.notebookId })}
				>
					关于“{about.title}”
				</button>
			) : null}
			{titles.length > 1 ? <p className="request-soft">{titles.join("、")}</p> : null}
			{preview ? <p className="request-preview">{preview}</p> : null}
			{request.what ? <p className="request-words">{request.what}</p> : null}
			{why ? <p className="request-soft">AI 说：{why}</p> : null}
			{choices.length ? (
				<div className="request-choices">
					{choices.map((choice) => (
						<button
							key={choice}
							type="button"
							className="ui-btn ui-text"
							aria-pressed={chosen.includes(choice)}
							onClick={() => pick(choice)}
						>
							{choice}
							{chosen.includes(choice) ? <Icon name="check" size={16} /> : null}
						</button>
					))}
				</div>
			) : null}
			<input
				value={text}
				maxLength={500}
				enterKeyHint={question ? "send" : "done"}
				aria-label={question ? "回答" : "留一句话"}
				placeholder={question && !choices.length ? "回答" : "还想说的（可以不写）"}
				onChange={(e) => setText(e.target.value)}
			/>
			<Problem>{task.problem}</Problem>
			<div className="request-ends">
				<button type="button" className="ui-btn ui-text" disabled={task.busy} onClick={() => give({ accepted: false })}>
					{question ? "不回答" : "不同意"}
				</button>
				{question ? (
					<button type="submit" className="ui-done" disabled={task.busy}>
						回答
					</button>
				) : (
					<button type="button" className="ui-done" disabled={task.busy} onClick={(e) => agree(from(e.currentTarget))}>
						{request.do === "access" ? "选给它什么…" : "同意"}
					</button>
				)}
			</div>
		</form>
	);
}

/** How the note begins that it would like to add. */
function previewOf({ changes = [] }: AgentRequest) {
	const summary = summarize(changes.flatMap(({ after }) => after ?? []) as NoteDocument);
	return summary ? (summary.text || summary.title).slice(0, 400) : null;
}

/** The same cards, out of the button in the note they are about. */
function Asks({ anchor, noteId }: { anchor: Anchor; noteId: string }) {
	const asks = useAsksAbout(noteId);
	const last = useRef(asks);
	// The last one answered stays while the panel goes.
	if (asks.length) last.current = asks;
	const over = !asks.length;
	useEffect(() => {
		if (over) closeOverlay();
	}, [over]);
	return (
		<Popover anchor={anchor} label="等你回答">
			<div className="asks">
				{last.current.map((request) => (
					<Card key={request.id} request={request} inNote />
				))}
			</div>
		</Popover>
	);
}

export const showAsks = (anchor: Anchor, noteId: string) => showOverlay(<Asks anchor={anchor} noteId={noteId} />);

/* ----------------------------------- page ----------------------------------- */

export function Requests() {
	// Titles and notes that go: they are drawn from the library.
	useLibrary();
	const { changes, others, done } = useRequests();
	const { onBack } = usePage();
	const beside = useBeside();
	const asked = [...changes].flatMap(([noteId, requests]) => {
		const note = findAny(noteId);
		return note ? [{ note, requests, count: countOf(requests) }] : [];
	});
	const all = asked.reduce((sum, { count }) => sum + count, 0);

	const accept = async () => {
		const undo: (() => Promise<void>)[] = [];
		for (const { note } of asked) undo.push(await acceptAll(note.id));
		const left = placesNow();
		const action = {
			label: "撤销",
			run: async () => {
				for (const each of undo) await each();
			},
		};
		if (left < all) return void toast(left ? `已接受 ${all - left} 处，其余 ${left} 处要自己看` : `已接受 ${all} 处修改`, action);
		toast("这些地方后来又改过，要打开笔记自己看");
	};
	const menu = (anchor: Anchor) =>
		showOverlay(
			<Menu
				anchor={anchor}
				label="更多"
				groups={[
					[
						{
							label: all ? `接受全部 ${all} 处修改` : "接受全部修改",
							icon: "check",
							disabled: !all,
							run: () => void accept(),
						},
						{ label: "AI 工具", icon: "settings", opens: true, run: () => push({ screen: "agents" }) },
					],
				]}
			/>,
		);

	return (
		<Screen
			title="AI 的请求"
			onBack={onBack}
			actions={<IconButton menu icon="more" label="更多" onClick={(button) => menu(from(button))} />}
		>
			{asked.length ? (
				<>
					<h2 className="ui-heading">想改这些笔记</h2>
					<div className="ui-card">
						{asked.map(({ note, requests, count }) => (
							<button
								key={note.id}
								type="button"
								className="ui-row"
								aria-current={beside.note === note.id || undefined}
								onClick={() => push({ screen: "note", noteId: note.id, notebookId: note.notebookId, show: "review" })}
							>
								<span className="note-row">
									<strong>{note.title}</strong>
									<span className="note-line">
										<span>
											{requests.map(({ by, why }) => `${by}：${why}`).join("；")}
										</span>
									</span>
								</span>
								<span className="ui-row-value">{count} 处</span>
								<Icon name="next" size={16} />
							</button>
						))}
					</div>
				</>
			) : null}
			{others.length ? (
				<>
					<h2 className="ui-heading">等你回答</h2>
					{others.map((request) => (
						<Card key={request.id} request={request} />
					))}
				</>
			) : null}
			{done.length ? (
				<>
					<h2 className="ui-heading">一天内直接做的</h2>
					<div className="ui-card">
						{done.map((request) => (
							<Done key={request.id} request={request} current={beside.note} />
						))}
					</div>
					<p className="ui-hint">你允许它直接做，不用先问的。点开改过的笔记，可以一处一处变回去。</p>
				</>
			) : null}
			{asked.length || others.length || done.length ? null : (
				<div className="empty">
					<p>没有要你决定的</p>
				</div>
			)}
		</Screen>
	);
}

function Done({ request, current }: { request: AgentRequest; current?: string }) {
	const note = request.item ? findAny(request.item) : undefined;
	const titles = note ? [note.title] : [];
	const changed = request.do === "change";
	const what =
		request.do === "create" ? `新建了${some(titles)}` : changed ? `改了${some(titles)}` : deed(request, titles);
	const body = (
		<>
			<span className="note-row">
				<strong>{what}</strong>
				<span className="note-line">
					<time>{shortDate(request.createdAt)}</time>
					<span>
						{request.by}：{request.why}
					</span>
				</span>
			</span>
			{note ? <Icon name="next" size={16} /> : null}
		</>
	);
	if (!note) return <div className="ui-row">{body}</div>;
	return (
		<button
			type="button"
			className="ui-row"
			aria-current={current === note.id || undefined}
			onClick={() =>
				push({ screen: "note", noteId: note.id, notebookId: note.notebookId, ...(changed && { show: "records" as const }) })
			}
		>
			{body}
		</button>
	);
}

/* ---------------------------------- a word ---------------------------------- */

function Word({ anchor, request }: { anchor: Anchor; request: AgentRequest }) {
	const [text, setText] = useState(request.said ?? "");
	const input = useRef<HTMLInputElement>(null);
	useEffect(() => input.current?.focus(), []);
	const submit = (e: FormEvent) => {
		e.preventDefault();
		say(request.id, text);
		closeOverlay(() => toast(text.trim() ? `${request.by}下次来看结果时会看到` : "已去掉"));
	};
	return (
		<Popover anchor={anchor} label={`给${request.by}留句话`}>
			<form className="ui-panel" onSubmit={submit}>
				<div className="ui-panel-row">
					<input
						ref={input}
						value={text}
						maxLength={500}
						placeholder="例如：短一点，不要改标题"
						aria-label={`给${request.by}留句话`}
						enterKeyHint="send"
						onChange={(e) => setText(e.target.value)}
					/>
					<button type="submit" className="ui-btn" aria-label="完成" title="完成">
						<Icon name="check" />
					</button>
				</div>
			</form>
		</Popover>
	);
}

/** Something to tell with what was decided, such as why not. */
export const askToSay = (anchor: Anchor, request: AgentRequest) =>
	showOverlay(<Word anchor={anchor} request={request} />);
