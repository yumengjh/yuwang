import { Confirm, Islands, TextButton, toast } from "@yumg/float-glass/react";
import { useEffect, useRef, useState } from "react";
import { showOverlay } from "../app/router";
import { Ui } from "../app/Ui";
import { longDate } from "../data/dates";
import { reopen } from "../data/guest";
import { type Guest, openPaired } from "../editor/guest";
import { NoteEditor } from "../editor/NoteEditor";
import type { View } from "../editor/options";
import { EXACT, NO_SITE, Problem, Step, useTask } from "./connecting";
import { ask } from "./overlays";
import { useToolsRoom } from "./toolsRoom";

/** One note of somebody's, on a computer that is not theirs: docs/write-elsewhere.md. */
export function GuestPage() {
	const [guest, setGuest] = useState<Guest | null>(null);
	return <Ui>{guest ? <Writing guest={guest} /> : <Enter onOpen={setGuest} />}</Ui>;
}

function Enter({ onOpen }: { onOpen(guest: Guest): void }) {
	const [code, setCode] = useState("");
	const input = useRef<HTMLInputElement>(null);
	const task = useTask();
	useEffect(() => input.current?.focus(), []);
	const submit = () => {
		if (!code.trim()) return input.current?.focus();
		void task.run(async () => onOpen(await openPaired(code)));
	};
	return (
		<div className="ui-screen">
			<div className="empty whole pair">
				<img src="/fish.svg" alt="" />
				<Step title="输入配对码" onSubmit={submit}>
					<input
						{...EXACT}
						{...NO_SITE}
						ref={input}
						value={code}
						maxLength={20}
						enterKeyHint="go"
						placeholder="abcd-efgh"
						aria-label="配对码"
						onChange={(e) => setCode(e.target.value)}
					/>
					<Problem>{task.problem}</Problem>
					<button type="submit" className="ui-done" disabled={task.busy}>
						{task.busy ? "正在打开…" : "打开"}
					</button>
					<p>在手机上打开笔记，点“⋯” → 导出和公开 → 在别的电脑上写，就有配对码。关掉这个页面后，这台电脑上不留内容。</p>
				</Step>
			</div>
			<Islands onBack={() => reopen(false)} />
		</div>
	);
}

/** Only the note itself: no source or preview beside it. */
const VIEWS: View[] = ["wysiwyg"];
const SOON_MS = 5 * 60_000;

function Writing({ guest }: { guest: Guest }) {
	const page = useToolsRoom();
	const { until, offline, over } = guest.use();
	const [now, setNow] = useState(Date.now);
	useEffect(() => {
		const timer = window.setInterval(() => setNow(Date.now()), 15_000);
		return () => window.clearInterval(timer);
	}, []);
	if (over) return <Over lost={over.lost} />;
	const rest = until - now;
	const said = offline
		? "没有连上"
		: rest < SOON_MS
			? `还剩 ${Math.max(1, Math.ceil(rest / 60_000))} 分钟`
			: guest.writes
				? ""
				: "只能看";
	const end = () =>
		showOverlay(
			<Confirm
				title="结束在这台电脑上写？"
				text={`写的都会传到手机，这台电脑上不留内容。不结束的话，到${longDate(until)}为止。`}
				action="结束"
				onAction={() => void guest.end().catch(() => toast("还没有传完，请等网络恢复后再结束"))}
			/>,
			{ modal: true },
		);
	return (
		<div className="ui-screen" ref={page}>
			<NoteEditor
				noteId="note"
				document={guest.document}
				readOnly={!guest.writes}
				onSave={async () => true}
				onOutline={() => {}}
				view="wysiwyg"
				views={VIEWS}
				onView={() => {}}
				onStats={() => {}}
				onHistory={() => {}}
				onReview={() => {}}
				onSheet={() => {}}
				onSide={() => {}}
				confirm={ask}
				sync={guest.sync}
			/>
			<Islands>
				{said ? (
					<span className="pair-said" role="status">
						{said}
					</span>
				) : null}
				<TextButton label="结束" onClick={end} />
			</Islands>
		</div>
	);
}

function Over({ lost }: { lost: string }) {
	const copy = () =>
		navigator.clipboard.writeText(lost).then(
			() => toast("已复制"),
			() => toast("没有复制成功，请再试一次"),
		);
	return (
		<div className="ui-screen">
			<div className="empty whole">
				<img src="/fish.svg" alt="" />
				{lost ? (
					<>
						<p>已经到期，或者在手机上断开了。最后写的有一些没有传出去，关掉页面前可以复制走。</p>
						<button type="button" className="ui-done" onClick={copy}>
							复制全文
						</button>
					</>
				) : (
					<p>已经结束，这台电脑上没有留下内容</p>
				)}
				<button type="button" className="ui-btn ui-text" onClick={() => reopen(true)}>
					再输一个配对码
				</button>
			</div>
		</div>
	);
}
