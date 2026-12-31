import { type Anchor, from, Icon, Menu, Popover, Screen } from "@yumg/float-glass/react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { closeOverlay, push, showOverlay, usePage } from "../app/router";
import { longDate } from "../data/dates";
import { useLibrary } from "../data/library";
import { useSettings } from "../data/settings";
import {
	type Choice,
	type FoundPart,
	type ImportMode,
	isAssistants,
	isLocked,
	lastImport,
	listData,
	openData,
	type OpenedData,
	packData,
	type PartInfo,
	problemOf,
	readArchive,
	TELLS,
	TEXT,
	whatIsIn,
} from "../editor/transfer";
import { platform } from "../platform";
import { Password, Problem, Step, useTask } from "./connecting";

/** In the settings. */
export const DataRows = () => (
	<>
		<div className="ui-card">
			<button type="button" className="ui-row" onClick={() => push({ screen: "exportData" })}>
				<span className="ui-row-label">导出数据</span>
				<Icon name="next" size={16} />
			</button>
			<button type="button" className="ui-row" onClick={() => push({ screen: "importData" })}>
				<span className="ui-row-label">导入数据</span>
				<Icon name="next" size={16} />
			</button>
		</div>
		<p className="ui-hint">笔记、版本、贴纸、设置和 AI 助手的内容，选好以后存成一个文件，用来备份或换手机。可以加密码。</p>
	</>
);

/** Those of the notes first, then the assistant's. */
const groupsOf = <T extends { id: string }>(parts: T[]): [string, T[]][] =>
	(
		[
			["笔记和 app", parts.filter(({ id }) => !isAssistants(id))],
			["AI 助手", parts.filter(({ id }) => isAssistants(id))],
		] as [string, T[]][]
	).filter(([, some]) => some.length);
const titleOf = ({ known, title }: PartInfo) => (known ? title : `其他：${title}`);
const sizeOf = (bytes: number) =>
	bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

/** What leads on, or does something, in a card of its own. */
function Action(props: { label: string; disabled?: boolean; onClick(button: HTMLButtonElement): void }) {
	return (
		<div className="ui-card sync ui-apart">
			<button type="button" className="ui-row" disabled={props.disabled} onClick={(e) => props.onClick(e.currentTarget)}>
				<span className="ui-row-label">{props.label}</span>
			</button>
		</div>
	);
}

/* --------------------------------- export --------------------------------- */

function NewPassword({ anchor, onChosen }: { anchor: Anchor; onChosen(password: string): void }) {
	const [first, setFirst] = useState("");
	const [again, setAgain] = useState("");
	const [problem, setProblem] = useState("");
	const one = useRef<HTMLInputElement>(null);
	const two = useRef<HTMLInputElement>(null);
	useEffect(() => one.current?.focus(), []);
	const submit = () => {
		if (!first) return one.current?.focus();
		if (first !== again) {
			if (again) setProblem("两次输入的不一样");
			return two.current?.focus();
		}
		closeOverlay(() => onChosen(first));
	};
	return (
		<Popover anchor={anchor} label="设密码">
			<Step title="设密码" onSubmit={submit}>
				<Password ref={one} label="密码" value={first} onChange={setFirst} kind="new-password" />
				<Password ref={two} label="再输一次" value={again} onChange={setAgain} kind="new-password" last />
				<p>整个文件都会加密。忘了密码就打不开，没有别的办法。</p>
				<Problem>{problem}</Problem>
				<button type="submit" className="ui-done">
					好
				</button>
			</Step>
		</Popover>
	);
}

export function ExportData() {
	const { onBack } = usePage();
	const { deleted } = useLibrary();
	const [parts, setParts] = useState<PartInfo[] | null>(null);
	const [chosen, setChosen] = useState<string[]>([]);
	const [password, setPassword] = useState("");
	const [made, setMade] = useState("");
	const [problem, setProblem] = useState("");
	const [busy, setBusy] = useState(false);
	useEffect(() => {
		listData().then(
			(found) => {
				setParts(found);
				setChosen(found.filter((part) => part.chosen).map(({ id }) => id));
			},
			(error) => setProblem(problemOf(error)),
		);
	}, []);
	const secret = parts?.some((part) => part.secret && chosen.includes(part.id));
	const save = async () => {
		setBusy(true);
		setProblem("");
		setMade("");
		try {
			const file = await packData(chosen, password);
			await platform.shareFile(file);
			setMade(`已经做成一个文件：${file.name}，${sizeOf(file.size)}。`);
		} catch (error) {
			setProblem(problemOf(error));
		}
		setBusy(false);
	};
	const toggle = (id: string) => {
		setMade("");
		setChosen(chosen.includes(id) ? chosen.filter((each) => each !== id) : [...chosen, id]);
	};
	const askPassword = (button: HTMLButtonElement) => {
		const anchor = from(button);
		const ask = () => showOverlay(<NewPassword anchor={anchor} onChosen={setPassword} />);
		if (!password) return ask();
		showOverlay(
			<Menu
				anchor={anchor}
				label="密码"
				groups={[
					[
						{ label: "换一个密码…", icon: "edit", opens: true, run: ask },
						{ label: "不用密码", icon: "close", run: () => setPassword("") },
					],
				]}
			/>,
		);
	};
	return (
		<Screen title="导出数据" onBack={onBack}>
			<p className="ui-hint">选要放进文件里的。文件由你自己保管，在另一台设备的“导入数据”里打开。</p>
			{parts ? null : <p className="ui-hint">{problem ? "" : "正在看有些什么…"}</p>}
			{groupsOf(parts ?? []).map(([name, some]) => (
				<section key={name}>
					<h2 className="ui-heading">{name}</h2>
					<div className="ui-card">
						{some.map((part) => {
							const on = chosen.includes(part.id);
							return (
								<button
									key={part.id}
									type="button"
									role="checkbox"
									aria-checked={on}
									className="ui-row data-part"
									disabled={busy}
									onClick={() => toggle(part.id)}
								>
									<span className="ui-row-label">
										{titleOf(part)}
										{whatIsIn(part.id) ? <small>{whatIsIn(part.id)}</small> : null}
									</span>
									{part.count > 1 ? <span className="ui-row-value">{part.count}</span> : null}
									<span className="data-check">{on ? <Icon name="check" /> : null}</span>
								</button>
							);
						})}
					</div>
				</section>
			))}
			{parts ? (
				<>
					<p className="ui-hint">
						不会放进去的：{deleted.length ? `“最近删除”里的 ${deleted.length} 篇、` : ""}
						同步的服务器地址和密钥、AI 工具的密钥和还没决定的请求。
					</p>
					<div className="ui-card ui-apart">
						<button type="button" className="ui-row" disabled={busy} onClick={(e) => askPassword(e.currentTarget)}>
							<span className="ui-row-label">用密码加密</span>
							<span className={`ui-row-value${secret && !password ? " ui-danger" : ""}`}>
								{password ? "已设置" : secret ? "要设一个" : "不加密"}
							</span>
							<Icon name="next" size={16} />
						</button>
					</div>
					<p className="ui-hint">
						{password
							? "整个文件都会加密，忘了密码就打不开。"
							: secret
								? "选了密钥，要先设密码才能导出。"
								: "没有密码的文件，拿到的人都能看。"}
					</p>
					<Action
						label={busy ? "正在导出…" : "导出"}
						disabled={busy || !chosen.length || (secret && !password)}
						onClick={() => void save()}
					/>
				</>
			) : null}
			{made ? <output className="ui-hint data-said">{made}</output> : null}
			{problem ? (
				<p className="ui-hint ui-danger" role="alert">
					{problem}
				</p>
			) : null}
		</Screen>
	);
}

/* --------------------------------- import --------------------------------- */

const MODES: Record<ImportMode | "skip", string> = { merge: "合并", add: "只加没有的", replace: "覆盖", skip: "不导入" };

/** Those that would change something. */
const waysOf = ({ modes, would }: FoundPart) =>
	modes.filter((mode) => {
		const { added = 0, changed = 0, removed = 0 } = would[mode] ?? {};
		return added + changed + removed > 0;
	});
/** What is here is never replaced unless that was chosen. */
const firstChoice = (parts: FoundPart[]): Choice =>
	Object.fromEntries(
		parts.map((part) => {
			const [first] = waysOf(part);
			return [part.id, !first || first === "replace" ? "skip" : first];
		}),
	);

function wordsOf(part: FoundPart, mode: ImportMode | "skip", notebooks: number) {
	const would = mode === "skip" ? undefined : part.would[mode];
	if (!would) return "";
	const { added, changed, removed } = would;
	if (part.modes.length === 1 && part.modes[0] === "replace") return "换成文件里的";
	return [
		added && `加 ${added}`,
		changed && (part.id === TEXT ? `换掉 ${changed} 篇现在的内容` : `改 ${changed}`),
		removed && `去掉 ${removed}`,
		part.id === TEXT && notebooks && `新建 ${notebooks} 个本子`,
	]
		.filter(Boolean)
		.join("，");
}

function OldPassword({ anchor, open }: { anchor: Anchor; open(password: string): Promise<void> }) {
	const [password, setPassword] = useState("");
	const input = useRef<HTMLInputElement>(null);
	const task = useTask();
	useEffect(() => input.current?.focus(), []);
	const submit = () => {
		if (!password) return input.current?.focus();
		void task.run(async () => {
			try {
				await open(password);
			} catch (error) {
				throw new Error(problemOf(error));
			}
			closeOverlay();
		});
	};
	return (
		<Popover anchor={anchor} label="输入密码">
			<Step title="输入密码" onSubmit={submit}>
				<p>这个文件导出时设了密码。</p>
				<Password ref={input} label="密码" value={password} onChange={setPassword} kind="current-password" last />
				<Problem>{task.problem}</Problem>
				<button type="submit" className="ui-done" disabled={task.busy}>
					{task.busy ? "正在打开…" : "打开"}
				</button>
			</Step>
		</Popover>
	);
}

export function ImportData() {
	const { onBack } = usePage();
	const { syncServer } = useSettings();
	const picker = useRef<HTMLInputElement>(null);
	const [locked, setLocked] = useState<File | null>(null);
	const [found, setFound] = useState<{ data: OpenedData; parts: FoundPart[]; name: string } | null>(null);
	const [choice, setChoice] = useState<Choice>({});
	const [done, setDone] = useState(lastImport);
	const [said, setSaid] = useState("");
	const [problem, setProblem] = useState("");
	const [busy, setBusy] = useState(false);

	const open = async (file: File, password?: string) => {
		const data = openData(await readArchive(file, password));
		let parts = await data.inspect(true);
		const first = firstChoice(parts);
		// Without its notes there is nothing to go with them.
		if (first[TEXT] === "skip") parts = await data.inspect(false);
		setChoice(firstChoice(parts));
		setFound({ data, parts, name: file.name });
		setLocked(null);
	};
	const working = async (task: () => Promise<void>) => {
		setBusy(true);
		setProblem("");
		setSaid("");
		try {
			await task();
		} catch (error) {
			setProblem(problemOf(error));
		}
		setBusy(false);
	};
	const pick = (file: File | undefined) => {
		if (!file) return;
		setFound(null);
		setLocked(null);
		void working(async () => {
			try {
				await open(file);
			} catch (error) {
				if (!isLocked(error)) throw error;
				setLocked(file);
			}
		});
	};
	const choose = (part: FoundPart, mode: ImportMode | "skip") => {
		if (!found) return;
		const next = { ...choice, [part.id]: mode };
		setChoice(next);
		// What goes with notes comes only where the notes do.
		if (part.id === TEXT && (mode === "skip") !== (choice[TEXT] === "skip"))
			void working(async () => setFound({ ...found, parts: await found.data.inspect(mode !== "skip") }));
	};
	const take = () =>
		found &&
		void working(async () => {
			await found.data.take(choice);
			setDone(lastImport);
			setFound(null);
		});
	const back = () =>
		done &&
		void working(async () => {
			const left = await done.undo();
			setDone(null);
			setSaid(left ? `已经撤回。有 ${left} 篇导入以后又写过，留着没动。` : "已经撤回。");
		});
	const pickRow = (label: string) => <Action label={label} disabled={busy} onClick={() => picker.current?.click()} />;
	const nothing = Object.values(choice).every((mode) => mode === "skip");
	return (
		<Screen title="导入数据" onBack={onBack}>
			<input
				ref={picker}
				type="file"
				accept=".json,application/json"
				hidden
				onChange={(e) => {
					pick(e.target.files?.[0]);
					// The same one can be picked again.
					e.target.value = "";
				}}
			/>
			{found ? (
				<Found {...found} choice={choice} busy={busy} choose={choose}>
					{syncServer ? <p className="ui-hint">同步打开着，导入的也会到你的其他设备上。</p> : null}
					<Action label={busy ? "正在导入…" : "导入"} disabled={busy || nothing} onClick={take} />
				</Found>
			) : (
				<>
					<p className="ui-hint">打开“导出数据”存下的文件，先看里面有什么、会改掉什么，再决定导入哪些。选文件不会改动任何东西。</p>
					{locked ? (
						<>
							<Action
								label={`输入 ${locked.name} 的密码…`}
								onClick={(button) =>
									showOverlay(<OldPassword anchor={from(button)} open={(password) => open(locked, password)} />)
								}
							/>
							<p className="ui-hint">这个文件设了密码。</p>
						</>
					) : null}
				</>
			)}
			{done && !found && !locked ? (
				<>
					<output className="ui-hint data-said">导入好了。</output>
					<Action label="撤回这次导入" disabled={busy} onClick={back} />
					<p className="ui-hint">变回导入之前的样子；导入以后又写过的笔记留着。关掉 app 以后就不能再撤回。</p>
				</>
			) : null}
			{said ? <output className="ui-hint data-said">{said}</output> : null}
			{problem ? (
				<p className="ui-hint ui-danger" role="alert">
					{problem}
				</p>
			) : null}
			{pickRow(busy && !found && !done ? "正在打开…" : found || locked || done ? "换一个文件…" : "选文件…")}
		</Screen>
	);
}

function Found(props: {
	data: OpenedData;
	parts: FoundPart[];
	name: string;
	choice: Choice;
	busy: boolean;
	choose(part: FoundPart, mode: ImportMode | "skip"): void;
	children: ReactNode;
}) {
	const { data, parts, choice } = props;
	const notebooks = data.newNotebooks();
	const ask = (button: HTMLButtonElement, part: FoundPart) =>
		showOverlay(
			<Menu
				anchor={from(button)}
				label={part.title}
				groups={[
					[...waysOf(part), "skip" as const].map((mode) => ({
						label: MODES[mode],
						checked: choice[part.id] === mode,
						run: () => props.choose(part, mode),
					})),
				]}
			/>,
		);
	return (
		<>
			<p className="ui-hint">
				{props.name}
				{data.at ? `，${longDate(data.at)}导出` : ""}。{data.skipped ? `有 ${data.skipped} 处坏了，已经跳过。` : ""}
			</p>
			{parts.length ? null : <p className="ui-hint">里面没有能导入的内容。</p>}
			{groupsOf(parts).map(([name, some]) => (
				<section key={name}>
					<h2 className="ui-heading">{name}</h2>
					<div className="ui-card">
						{some.map((part) => {
							const mode = choice[part.id] ?? "skip";
							const words = wordsOf(part, mode, notebooks);
							const loses = mode === "replace" && Boolean(part.would.replace?.removed || part.id === TEXT);
							const same = !waysOf(part).length;
							return (
								<button
									key={part.id}
									type="button"
									className="ui-row data-part"
									disabled={props.busy || same}
									aria-haspopup="menu" onClick={(e) => ask(e.currentTarget, part)}
								>
									<span className="ui-row-label">
										{titleOf(part)}
										{part.count > 1 ? ` ${part.count}` : ""}
										<small className={loses ? "ui-danger" : undefined}>{words || whatIsIn(part.id)}</small>
									</span>
									<span className="ui-row-value">{same ? "没有新的" : MODES[mode]}</span>
									{same ? null : <Icon name="next" size={16} />}
								</button>
							);
						})}
					</div>
				</section>
			))}
			<p className="ui-hint">
				合并：两边都留，同一样东西后改的算。只加没有的：这里已有的都不动。覆盖：变成文件里的样子。覆盖笔记之前，现在的内容会先存进它的版本历史。
			</p>
			{parts.some(({ id }) => TELLS.includes(id) && choice[id] !== "skip") ? (
				<p className="ui-hint">说明、技能和外部工具会影响 AI 助手怎么做。文件是别人给的，先想想信不信得过。</p>
			) : null}
			{props.children}
		</>
	);
}
