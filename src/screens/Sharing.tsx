import { type Anchor, Icon, Popover, Segments, toast } from "@yumg/float-glass/react";
import { useEffect, useState } from "react";
import { closeOverlay, push, showOverlay } from "../app/router";
import { longDate } from "../data/dates";
import { useLibrary } from "../data/library";
import { useSettings } from "../data/settings";
import { endShare, extendShare, lookAt, newCode, openElsewhere, type Share, useShares } from "../editor/share";
import { Problem, Step, useTask } from "./connecting";

/** Only this app needs it; drawn as the package's icons are. */
export const COMPUTER = (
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
		<rect x="4.5" y="5" width="15" height="10.5" rx="2.4" />
		<path d="M2.8 19h18.4" />
	</svg>
);

const HOUR = 3600;
const LASTS = [
	["1", "1 小时"],
	["2", "2 小时"],
	["today", "今天"],
	["week", "7 天"],
] as const;
type Lasts = (typeof LASTS)[number][0];
/** Never less than a few minutes, right before midnight. */
const secondsOf = (lasts: Lasts) =>
	lasts === "week"
		? 7 * 24 * HOUR
		: lasts === "today"
			? Math.max(300, Math.round((new Date().setHours(24, 0, 0, 0) - Date.now()) / 1000))
			: Number(lasts) * HOUR;
const LONGEST = secondsOf("week");
/** How often to look, for somebody who waits for the other computer. */
const LOOK_MS = 2500;

const stands = ({ guest, writes, until }: Share) => {
	const to = `到${longDate(until)}为止`;
	if (guest === "offline") return `连不上服务器，那台电脑写的要等连上才会过来。${to}。`;
	if (guest === "here") return `有一台电脑开着这篇，${writes ? "可以修改" : "只能看"}，${to}。`;
	if (guest === "away") return `那台电脑有一会儿没有回应了，可能已经关掉。${to}。`;
	return `现在没有电脑开着这篇，${to}。`;
};

function Begin({ noteId, prepare }: { noteId: string; prepare(): Promise<boolean> }) {
	const [lasts, setLasts] = useState<Lasts>("2");
	const [writes, setWrites] = useState(true);
	const task = useTask();
	const start = () =>
		void task.run(async () => {
			if (await prepare()) await openElsewhere(noteId, secondsOf(lasts), writes);
		});
	return (
		<Step title="在别的电脑上写" onSubmit={start}>
			<p>那台电脑只打得开这一篇，看不到别的笔记。两边写的互相看得到。</p>
			<div className="connect-choice">
				<span>有效时间</span>
				<Segments label="有效时间" value={lasts} options={LASTS} onChange={setLasts} />
			</div>
			<div className="connect-choice">
				<span>权限</span>
				<Segments
					label="权限"
					value={writes ? "write" : "read"}
					options={[["write", "可以修改"], ["read", "只能看"]] as const}
					onChange={(next) => setWrites(next === "write")}
				/>
			</div>
			<p className="connect-soft">到{longDate(Date.now() + secondsOf(lasts) * 1000)}为止，之后那台电脑上什么也不留。</p>
			<Problem>{task.problem}</Problem>
			<button type="submit" className="ui-done" disabled={task.busy}>
				{task.busy ? "正在准备…" : "生成配对码"}
			</button>
		</Step>
	);
}

function Going({ noteId, share }: { noteId: string; share: Share }) {
	const { syncServer } = useSettings();
	const task = useTask();
	// A code runs out without anybody saying so.
	const [now, setNow] = useState(Date.now);
	useEffect(() => {
		const look = () => {
			setNow(Date.now());
			void lookAt(noteId);
		};
		look();
		const timer = window.setInterval(look, LOOK_MS);
		return () => window.clearInterval(timer);
	}, [noteId]);
	const code = share.code && share.code.until > now ? share.code.text : null;
	const more = Math.min(LONGEST, Math.max(0, Math.round((share.until - now) / 1000)) + HOUR);
	return (
		<Step title="在别的电脑上写" onSubmit={() => void task.run(() => newCode(noteId))}>
			{code ? (
				<>
					<p>
						在那台电脑的浏览器里打开 <strong>{syncServer && new URL(syncServer).host}</strong>，点「输入配对码」：
					</p>
					<div className="password pair-code">
						<code>{code}</code>
					</div>
					<p className="connect-soft">
						配对码 5 分钟内有效，只能用一次。打开之后可以{share.writes ? "写" : "看"}到{longDate(share.until)}。
						{share.guest === "here" || share.guest === "away" ? "用了之后，现在开着的那台会断开。" : null}
					</p>
				</>
			) : (
				<p>{stands(share)}</p>
			)}
			<Problem>{task.problem}</Problem>
			{code ? null : (
				<button type="submit" className="ui-done" disabled={task.busy}>
					再出一个配对码
				</button>
			)}
			<div className="connect-ends">
				<button
					type="button"
					className="ui-btn ui-text"
					disabled={task.busy || more >= LONGEST}
					onClick={() => void task.run(() => extendShare(noteId, more))}
				>
					延长 1 小时
				</button>
				<button
					type="button"
					className="ui-btn ui-text ui-danger"
					disabled={task.busy}
					onClick={() =>
						void task.run(async () => {
							await endShare(noteId);
							closeOverlay(() => toast("已断开，那台电脑打不开这篇了"));
						})
					}
				>
					断开
				</button>
			</div>
		</Step>
	);
}

function ElsewherePanel(props: { anchor: Anchor; noteId: string; prepare(): Promise<boolean> }) {
	const share = useShares().get(props.noteId);
	return (
		<Popover anchor={props.anchor} label="在别的电脑上写">
			{share ? <Going noteId={props.noteId} share={share} /> : <Begin noteId={props.noteId} prepare={props.prepare} />}
		</Popover>
	);
}

/** `prepare`: see that there is a note to open; false when there is none. */
export const askElsewhere = (anchor: Anchor, noteId: string, prepare: () => Promise<boolean>) =>
	showOverlay(<ElsewherePanel anchor={anchor} noteId={noteId} prepare={prepare} />);

/** Those that are open elsewhere now, on the page of the sync. */
export function SharedNotes() {
	const shares = useShares();
	const { notes } = useLibrary();
	const open = notes.filter((note) => shares.has(note.id));
	if (!open.length) return null;
	return (
		<>
			<h2 className="ui-heading">正在别的电脑上写</h2>
			<div className="ui-card">
				{open.map(({ id, title, notebookId }) => (
					<button
						key={id}
						type="button"
						className="ui-row"
						onClick={() => push({ screen: "note", noteId: id, notebookId })}
					>
						<span className="ui-row-label">{title}</span>
						<span className="ui-row-value">到{longDate(shares.get(id)?.until ?? 0)}</span>
						<Icon name="next" size={16} />
					</button>
				))}
			</div>
		</>
	);
}
