import { type Anchor, Confirm, Popover, Segments, toast } from "@yumg/float-glass/react";
import { useEffect, useState } from "react";
import { closeOverlay, showOverlay } from "../app/router";
import { longDate } from "../data/dates";
import { useLibrary } from "../data/library";
import { addressOf, loadPages, type PublicPage, publish, takeBack, usePublicPages, versionOf } from "../editor/pages";
import { Problem, Step, useTask } from "./connecting";

/** Only this app needs it; drawn as the package's icons are. */
export const GLOBE = (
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
		<circle cx="12" cy="12" r="7.6" />
		<path d="M4.4 12h15.2M12 4.4c2.3 2.1 3.4 4.7 3.4 7.6s-1.1 5.5-3.4 7.6c-2.3-2.1-3.4-4.7-3.4-7.6s1.1-5.5 3.4-7.6Z" />
	</svg>
);

/** The note as others would see it now; null: it is not there to be read. */
type Written = () => Promise<{ title: string; html: string } | null>;

const copyAddress = async (page: PublicPage) => {
	try {
		await navigator.clipboard.writeText(addressOf(page));
		toast("已复制链接");
	} catch {
		toast("没有复制成功，请长按地址手动复制");
	}
};

const askTakeBack = ({ note, title }: PublicPage) =>
	showOverlay(
		<Confirm
			title={title ? `撤回“${title}”？` : "撤回这一页？"}
			text="网页和里面的图片会从服务器上删掉，这个地址以后也不能用了。别人已经存下来的收不回。"
			action="撤回"
			onAction={() =>
				void takeBack(note).then(
					() => toast("已撤回，这一页没有了"),
					(error: Error) => toast(error.message),
				)
			}
		/>,
		{ modal: true },
	);

function Begin({ noteId, written }: { noteId: string; written: Written }) {
	const [listed, setListed] = useState(false);
	const task = useTask();
	const start = () =>
		void task.run(async () => {
			const now = await written();
			if (now) await publish(noteId, now.title, now.html, listed);
		});
	return (
		<Step title="公开这篇笔记" onSubmit={start}>
			<p>变成一个网页，有地址的人都能看，不用登录。备注、标记和没有接受的修改不会公开。</p>
			<p className="connect-soft">公开的这一份在服务器上不加密。以后再改，要点「更新」别人才看得到。</p>
			<Listed on={listed} onChange={setListed} />
			<Problem>{task.problem}</Problem>
			<button type="submit" className="ui-done" disabled={task.busy}>
				{task.busy ? "正在公开…" : "公开"}
			</button>
		</Step>
	);
}

const Listed = (props: { on: boolean; onChange(on: boolean): void }) => (
	<div className="connect-choice">
		<span>搜索引擎</span>
		<Segments
			label="搜索引擎"
			value={props.on ? "on" : "off"}
			options={[["off", "不收录"], ["on", "可以收录"]] as const}
			onChange={(next) => props.onChange(next === "on")}
		/>
	</div>
);

function Going({ page, written }: { page: PublicPage; written: Written }) {
	const task = useTask();
	const [isNew, setNew] = useState<boolean | null>(null);
	useEffect(() => {
		let here = true;
		void written().then(async (now) => {
			const version = now && (await versionOf(now.html));
			if (here) setNew(version !== null && (version !== page.version || now?.title !== page.title));
		});
		return () => {
			here = false;
		};
	}, [written, page]);
	const again = (listed: boolean, said: string) =>
		void task.run(async () => {
			const now = await written();
			if (!now) return;
			await publish(page.note, now.title, now.html, listed);
			toast(said);
		});
	const address = addressOf(page);
	return (
		<Step title="已经公开" onSubmit={() => (isNew ? again(page.listed, "已更新") : void copyAddress(page))}>
			<div className="password agent-copy">
				<code>{address}</code>
			</div>
			<p className="connect-soft">
				{isNew ? "之后又改过，别人看到的还是" : "别人看到的是"}
				{longDate(page.changed * 1000)}的样子。
			</p>
			<Listed on={page.listed} onChange={(on) => again(on, on ? "搜索引擎可以收录了" : "已请搜索引擎不要收录")} />
			<Problem>{task.problem}</Problem>
			<button type="submit" className="ui-done" disabled={task.busy}>
				{task.busy ? "正在更新…" : isNew ? "更新" : "复制链接"}
			</button>
			<div className="connect-ends">
				{isNew ? (
					<button type="button" className="ui-btn ui-text" onClick={() => void copyAddress(page)}>
						复制链接
					</button>
				) : null}
				<a className="ui-btn ui-text" href={address} target="_blank" rel="noreferrer">
					打开看看
				</a>
				<button
					type="button"
					className="ui-btn ui-text ui-danger"
					disabled={task.busy}
					onClick={() => closeOverlay(() => askTakeBack(page))}
				>
					撤回…
				</button>
			</div>
		</Step>
	);
}

function PublicPanel({ anchor, noteId, written }: { anchor: Anchor; noteId: string; written: Written }) {
	const all = usePublicPages();
	useEffect(() => void loadPages(), []);
	const page = all.state === "ready" ? all.pages.find(({ note }) => note === noteId) : undefined;
	return (
		<Popover anchor={anchor} label="公开这篇笔记">
			{page ? (
				<Going page={page} written={written} />
			) : all.state === "ready" ? (
				<Begin noteId={noteId} written={written} />
			) : (
				<Step title="公开这篇笔记" onSubmit={() => void loadPages()}>
					<p>
						{all.state === "off"
							? "你的服务器没有打开公开笔记。启动它时设 YUWANG_PAGES=1，并让反向代理多转一个路径 /p/，就能用了。"
							: all.state === "error"
								? all.message
								: "正在问服务器…"}
					</p>
					{all.state === "loading" ? null : (
						<button type="submit" className="ui-done">
							再试一次
						</button>
					)}
				</Step>
			)}
		</Popover>
	);
}

export const askPublic = (anchor: Anchor, noteId: string, written: Written) =>
	showOverlay(<PublicPanel anchor={anchor} noteId={noteId} written={written} />);

/** Those that are public now, on the page of the sync: also of notes that are deleted. */
export function PublicNotes() {
	const all = usePublicPages();
	const { notes } = useLibrary();
	useEffect(() => void loadPages(), []);
	if (all.state !== "ready" || !all.pages.length) return null;
	return (
		<>
			<h2 className="ui-heading">公开的笔记</h2>
			<div className="ui-card">
				{all.pages.map((page) => (
					<div key={page.id} className="ui-row public-row">
						<a className="ui-row-label" href={addressOf(page)} target="_blank" rel="noreferrer">
							{page.title || "没有标题"}
						</a>
						<span className="ui-row-value">
							{notes.some(({ id }) => id === page.note) ? longDate(page.changed * 1000) : "笔记已经删除"}
						</span>
						<button
							type="button"
							className="ui-btn ui-text ui-danger"
							onClick={() => askTakeBack(page)}
						>
							撤回
						</button>
					</div>
				))}
			</div>
			<p className="ui-hint">有地址的人都能看。它们在服务器上不加密，和加密的笔记分开存。</p>
		</>
	);
}
