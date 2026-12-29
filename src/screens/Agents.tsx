import {
	type Anchor,
	Confirm,
	from,
	Icon,
	IconButton,
	Popover,
	Screen,
	Segments,
	toast,
} from "@yumg/float-glass/react";
import { type Ref, useEffect, useRef, useState } from "react";
import { closeOverlay, push, showOverlay, usePage } from "../app/router";
import { longDate, plainDate } from "../data/dates";
import { useLibrary } from "../data/library";
import { useSettings } from "../data/settings";
import {
	type Agent,
	type AgentCall,
	type Asking,
	addAgent,
	agentsNow,
	askAgain,
	callsOf,
	changeAgent,
	directIn,
	knowsMe,
	letIn,
	loadAgents,
	mcpAddress,
	notebooksOf,
	plainCode,
	type Preset,
	presetOf,
	readsFirst,
	removeAgent,
	setReadsFirst,
	turnAway,
	useAgents,
	whoAsks,
} from "../editor/agents";
import { copy } from "../platform/copy";
import { NO_SITE, Password, Problem, Step, useTask } from "./connecting";

const LASTS = [
	["30", "30 天"],
	["90", "90 天"],
	["365", "一年"],
	["always", "不限"],
] as const;
type Lasts = (typeof LASTS)[number][0];

const expiryOf = ({ may }: Agent) => (may.expires ? Date.parse(may.expires) : null);
const isOver = (agent: Agent) => (expiryOf(agent) ?? Number.POSITIVE_INFINITY) <= Date.now();
/** It cannot come back by itself. */
const isOut = (agent: Agent) => Boolean(agent.login?.over);
const daysOf = (lasts: Lasts) => (lasts === "always" ? null : Number(lasts));

/* ---------------------------------- choosing --------------------------------- */

/** All, or some of them; `null` is all. */
function Notebooks(props: { chosen: string[] | null; onChange(chosen: string[] | null): void }) {
	const { notebooks } = useLibrary();
	const { chosen, onChange } = props;
	return (
		<>
			<div className="connect-choice">
				<span>能看哪些本子</span>
				<Segments
					label="能看哪些本子"
					value={chosen ? "some" : "all"}
					options={[["all", "全部"], ["some", "只选几个"]] as const}
					onChange={(next) => onChange(next === "all" ? null : [])}
				/>
			</div>
			{chosen ? (
				<div className="agent-books">
					{notebooks.map(({ id, name }) => {
						const on = chosen.includes(id);
						return (
							<button
								key={id}
								type="button"
								className="ui-btn"
								aria-pressed={on}
								onClick={() => onChange(on ? chosen.filter((each) => each !== id) : [...chosen, id])}
							>
								<span>{name}</span>
								{on ? <Icon name="check" size={16} /> : null}
							</button>
						);
					})}
				</div>
			) : null}
		</>
	);
}

const PRESETS: Record<Preset, [name: string, what: string]> = {
	read: ["只读", "只能看，不能改。"],
	ask: ["先问我", "改你写的内容，先标在笔记里等你接受；新建笔记、加待办、改它自己新建的，不用问。它看得到 AI 助手的说明、记忆和技能，要记住什么先问你。"],
	free: ["放手", "直接改，记在“修改记录”里，随时能变回去。整篇重写、删除、会去掉很多内容、你刚写过或标了只读的，仍然先问。它看得到 AI 助手的说明、记忆和技能，也会自己记。"],
};
const CHOICES = (Object.keys(PRESETS) as Preset[]).map((preset) => [preset, PRESETS[preset][0]] as const);

function May({ preset, onChange }: { preset: Preset; onChange(preset: Preset): void }) {
	return (
		<div className="connect-choice">
			<span>能做什么</span>
			<Segments label="能做什么" value={preset} options={CHOICES} onChange={onChange} />
			<p className="connect-soft">{PRESETS[preset][1]}</p>
		</div>
	);
}

function Lasting({ lasts, onChange }: { lasts: Lasts; onChange(lasts: Lasts): void }) {
	return (
		<div className="connect-choice">
			<span>有效时间</span>
			<Segments label="有效时间" value={lasts} options={LASTS} onChange={onChange} />
		</div>
	);
}

function Confirming(props: { ref: Ref<HTMLInputElement>; password: string; onChange(password: string): void }) {
	const { ref, password, onChange } = props;
	return (
		<>
			<Password ref={ref} label="同步的密码" value={password} onChange={onChange} kind="current-password" last />
			<p className="connect-soft">笔记是加密的，要用密码给它包一把钥匙。密码只在这台设备上用，不会发出去。</p>
		</>
	);
}

/** Something to take along, and a button for that. */
function Copied({ label, text }: { label: string; text: string }) {
	const [done, setDone] = useState(false);
	const code = useRef<HTMLElement>(null);
	const take = () =>
		copy(text).then(
			() => setDone(true),
			() => {
				if (code.current) getSelection()?.selectAllChildren(code.current);
				toast("没有复制成功，已经替你选中，请手动复制");
			},
		);
	return (
		<div className="connect-choice">
			<span>{label}</span>
			<div className="password agent-copy">
				<code ref={code} onMouseDown={(e) => e.stopPropagation()}>
					{text}
				</code>
				<IconButton
					icon={done ? "check" : "copy"}
					label={done ? "已复制" : `复制${label}`}
					onClick={() => void take()}
				/>
			</div>
		</div>
	);
}

/* ------------------------------------ new ----------------------------------- */

function NewAgent({ anchor }: { anchor: Anchor }) {
	const [name, setName] = useState("");
	const [notebooks, setNotebooks] = useState<string[] | null>(null);
	const [preset, setPreset] = useState<Preset>("ask");
	const [lasts, setLasts] = useState<Lasts>("90");
	const [password, setPassword] = useState("");
	const [key, setKey] = useState("");
	const task = useTask();
	const first = useRef<HTMLInputElement>(null);
	const last = useRef<HTMLInputElement>(null);
	useEffect(() => first.current?.focus(), []);
	const make = () => {
		if (!name.trim()) return first.current?.focus();
		if (notebooks && !notebooks.length) return task.setProblem("至少选一个本子");
		if (!password.trim()) return last.current?.focus();
		void task.run(async () => {
			setKey(await addAgent(name, notebooks, preset, daysOf(lasts), password));
		});
	};
	if (key)
		return (
			<Popover anchor={anchor} label="连接 AI 工具">
				<Step title={`连接“${name.trim()}”`} onSubmit={() => closeOverlay()}>
					<p>
						把地址和密钥填到 AI 工具的 MCP 设置里。<strong>密钥只显示这一次</strong>，丢了就删掉再建一个。
					</p>
					<Copied label="地址" text={mcpAddress()} />
					<Copied label="密钥" text={key} />
					<Copied
						label="Claude Code 的命令"
						text={`claude mcp add --transport http yuwang ${mcpAddress()} --header "Authorization: Bearer ${key}"`}
					/>
					<button type="submit" className="ui-done">
						记好了
					</button>
				</Step>
			</Popover>
		);
	return (
		<Popover anchor={anchor} label="新的 AI 工具">
			<Step title="新的 AI 工具" onSubmit={make}>
				<label>
					<span>名称</span>
					<input
						{...NO_SITE}
						ref={first}
						value={name}
						maxLength={40}
						enterKeyHint="next"
						placeholder="例如：工作助手"
						onChange={(e) => setName(e.target.value)}
					/>
				</label>
				<Notebooks chosen={notebooks} onChange={setNotebooks} />
				<May preset={preset} onChange={setPreset} />
				<Lasting lasts={lasts} onChange={setLasts} />
				<Confirming ref={last} password={password} onChange={setPassword} />
				<Problem>{task.problem}</Problem>
				<button type="submit" className="ui-done" disabled={task.busy}>
					{task.busy ? "正在建立…" : "建立密钥"}
				</button>
			</Step>
		</Popover>
	);
}

/* --------------------------------- signing in -------------------------------- */

/** `CODE`: as many letters and digits as one has. */
const CODE = 8;

/** One that shows a code on a web page, instead of taking a key. */
function SignIn({ anchor }: { anchor: Anchor }) {
	const [code, setCode] = useState("");
	const [asking, setAsking] = useState<Asking | null>(null);
	const task = useTask();
	const first = useRef<HTMLInputElement>(null);
	useEffect(() => first.current?.focus(), []);
	const look = () => {
		if (plainCode(code).length !== CODE) return first.current?.focus();
		void task.run(async () => setAsking(await whoAsks(code)));
	};
	if (asking)
		return (
			<Popover anchor={anchor} label="允许连接">
				<LetIn code={code} asking={asking} />
			</Popover>
		);
	return (
		<Popover anchor={anchor} label="输入连接码">
			<Step title="输入连接码" onSubmit={look}>
				<p>在 claude.ai、ChatGPT 这类平台上添加连接器，地址填下面这个。它会打开一个网页，上面有连接码。</p>
				<Copied label="地址" text={mcpAddress()} />
				<label>
					<span>连接码</span>
					<input
						{...NO_SITE}
						ref={first}
						className="agent-code"
						value={code}
						maxLength={16}
						autoCapitalize="characters"
						enterKeyHint="next"
						placeholder="8 个字母和数字"
						onChange={(e) => setCode(e.target.value)}
					/>
				</label>
				<Problem>{task.problem}</Problem>
				<button type="submit" className="ui-done" disabled={task.busy}>
					{task.busy ? "正在看…" : "下一步"}
				</button>
			</Step>
		</Popover>
	);
}

/** What somebody else calls themselves says little, where they go says more. */
function LetIn({ code, asking }: { code: string; asking: Asking }) {
	const all = agentsNow();
	// The same one as before, that has to sign in again: as it was.
	const before =
		all.state === "ready" && asking.host
			? all.agents.find((agent) => agent.login?.host === asking.host && (isOut(agent) || isOver(agent)))
			: undefined;
	const [name, setName] = useState(before?.name ?? (asking.name || asking.back));
	const [notebooks, setNotebooks] = useState(before ? notebooksOf(before) : null);
	const [preset, setPreset] = useState<Preset>(before ? presetOf(before) : "ask");
	const [lasts, setLasts] = useState<Lasts>("90");
	const [password, setPassword] = useState("");
	const task = useTask();
	const named = useRef<HTMLInputElement>(null);
	const last = useRef<HTMLInputElement>(null);
	const allow = () => {
		if (!name.trim()) return named.current?.focus();
		if (notebooks && !notebooks.length) return task.setProblem("至少选一个本子");
		if (!password.trim()) return last.current?.focus();
		void task.run(async () => {
			await letIn(code, name, notebooks, preset, daysOf(lasts), password);
			closeOverlay(() => toast("好了，回到刚才的网页"));
		});
	};
	const refuse = () =>
		void task.run(async () => {
			await turnAway(code);
			closeOverlay(() => toast("已拒绝"));
		});
	return (
		<Step title="允许它连接？" onSubmit={allow}>
			<p>
				{asking.name ? `对方自称“${asking.name}”。` : ""}允许以后，
				{asking.local ? (
					<>
						钥匙会交给<strong>打开那个网页的电脑上的程序</strong>。
					</>
				) : (
					<>
						钥匙会交给 <strong>{asking.back}</strong>。
					</>
				)}
			</p>
			<p>
				<strong>只有你自己刚刚在连接时才允许。</strong>连接码是别人发给你的，就点“不是我”。
			</p>
			<label>
				<span>名称</span>
				<input
					{...NO_SITE}
					ref={named}
					value={name}
					maxLength={40}
					enterKeyHint="next"
					onChange={(e) => setName(e.target.value)}
				/>
			</label>
			<Notebooks chosen={notebooks} onChange={setNotebooks} />
			<May preset={preset} onChange={setPreset} />
			<Lasting lasts={lasts} onChange={setLasts} />
			<Confirming ref={last} password={password} onChange={setPassword} />
			<Problem>{task.problem}</Problem>
			<button type="submit" className="ui-done" disabled={task.busy}>
				{task.busy ? "正在连接…" : "允许"}
			</button>
			<button type="button" className="ui-btn agent-no" disabled={task.busy} onClick={refuse}>
				不是我
			</button>
		</Step>
	);
}

/* ----------------------------------- pages ---------------------------------- */

/** What it may see, in a few words. */
function useSees() {
	const { notebooks } = useLibrary();
	return (agent: Agent) => {
		const chosen = notebooksOf(agent);
		if (!chosen) return "全部本子";
		const there = notebooks.filter((notebook) => chosen.includes(notebook.id));
		return there.length === 1 ? there[0].name : there.length ? `${there.length} 个本子` : "什么也看不到";
	};
}
/** Why it can do nothing any more. */
const endOf = (agent: Agent) => (isOver(agent) ? "已到期" : isOut(agent) ? "要重新登录" : "");

/** In the settings of the sync: without a server there is no such thing. */
export function AgentsRow() {
	return (
		<>
			<div className="ui-card ui-apart">
				<button type="button" className="ui-row" onClick={() => push({ screen: "agents" })}>
					<span className="ui-row-label">AI 工具</span>
					<Icon name="next" size={16} />
				</button>
			</div>
			<p className="ui-hint">让 Claude 这类 AI 工具读你的笔记，只看你选的本子；要改时先问你。</p>
		</>
	);
}

export function Agents() {
	const { onBack } = usePage();
	const { syncServer } = useSettings();
	const all = useAgents();
	const sees = useSees();
	useEffect(() => {
		if (syncServer) void loadAgents();
	}, [syncServer]);
	return (
		<Screen title="AI 工具" onBack={onBack}>
			{!syncServer ? <p className="ui-hint">要先连接同步。</p> : null}
			{syncServer && all.state === "loading" ? <p className="ui-hint">正在看服务器上有哪些…</p> : null}
			{all.state === "error" ? (
				<>
					<p className="ui-hint ui-danger">{all.message}</p>
					<div className="ui-card sync">
						<button type="button" className="ui-row" onClick={() => void loadAgents()}>
							<span className="ui-row-label">再试一次</span>
						</button>
					</div>
				</>
			) : null}
			{all.state === "off" ? (
				<p className="ui-hint">
					这台服务器没有打开这个功能，或者版本太旧。管服务器的人要更新它，并在启动时设 YUWANG_MCP=1。
				</p>
			) : null}
			{all.state === "ready" ? (
				<>
					{all.agents.length ? (
						<div className="ui-card">
							{all.agents.map((agent) => (
								<button
									key={agent.id}
									type="button"
									className="ui-row"
									onClick={() => push({ screen: "agent", agentId: agent.id })}
								>
									<span className="ui-row-label">{agent.name}</span>
									<span className={`ui-row-value${endOf(agent) ? " ui-danger" : ""}`}>
										{endOf(agent) || sees(agent)}
									</span>
									<Icon name="next" size={16} />
								</button>
							))}
						</div>
					) : null}
					<div className={`ui-card sync${all.agents.length ? " ui-apart" : ""}`}>
						<button
							type="button"
							className="ui-row"
							onClick={(e) => showOverlay(<NewAgent anchor={from(e.currentTarget)} />)}
						>
							<span className="ui-row-label">新的 AI 工具…</span>
						</button>
						{all.signIn ? (
							<button
								type="button"
								className="ui-row"
								onClick={(e) => showOverlay(<SignIn anchor={from(e.currentTarget)} />)}
							>
								<span className="ui-row-label">输入连接码…</span>
							</button>
						) : null}
					</div>
					{all.signIn ? (
						<p className="ui-hint">能填密钥的用“新的 AI 工具”；claude.ai、ChatGPT 这类要登录的用“输入连接码”。</p>
					) : null}
					<p className="ui-hint">
						它们提出的修改在首页的“AI 的请求”里，也标在笔记里，你接受了才算数。读过的内容会到 AI 的服务商那里，所以只选它用得着的本子；“最近删除”里的也看得到。
					</p>
					<p className="ui-hint">
						AI 工具在用的时候，服务器会在内存里临时打开笔记，10 分钟不用就抹掉。这期间，能控制服务器的人有办法看到全部笔记。一个
						AI 工具也没有时，服务器从头到尾打不开。
					</p>
				</>
			) : null}
		</Screen>
	);
}

/** What the tools are, for people. One that is not here is shown by its name. */
const DOES: Record<string, string> = {
	initialize: "连上，看了你的说明",
	"server/discover": "连上，看了你的说明",
	get_status: "看了自己的权限",
	get_time: "看时间",
	give_feedback: "说工具好不好用",
	get_context: "看你的说明和记忆",
	search_memory: "翻记忆",
	remember: "记住一件事",
	forget: "忘掉一件事",
	use_skill: "用技能",
	read_skill_file: "看技能里的文件",
	save_skill: "存技能",
	edit_instructions: "改说明",
	list_stickers: "找贴纸",
	look_at_stickers: "看贴纸",
	add_sticker: "放贴纸",
	name_stickers: "给贴纸起名",
	replace_words: "替换文字",
	format_blocks: "改格式",
	crop_picture: "裁图片",
	list_notebooks: "列出本子",
	list_notes: "列出笔记",
	search_notes: "搜索",
	count_notes: "统计",
	read_note: "读",
	read_notes: "读几篇",
	get_outline: "看大纲",
	export_note: "导出",
	list_versions: "看有哪些历史版本",
	compare_versions: "比较历史版本",
	list_files: "看有哪些图片和附件",
	get_file: "看图片或附件",
	edit_note: "修改",
	update_blocks: "修改",
	offer_versions: "给几个版本选",
	append_to_note: "加内容",
	list_todos: "看待办",
	add_todos: "加待办",
	update_todos: "修改待办",
	delete_todos: "删除待办",
	replace_note: "重写",
	create_note: "新建笔记",
	add_file: "加图片或附件",
	update_notes: "置顶或设只读",
	move_notes: "移动",
	trash_notes: "删除",
	restore_notes: "恢复",
	create_notebook: "新建本子",
	rename_notebook: "给本子改名",
	delete_notebook: "删除本子",
	save_version: "保存一个版本",
	restore_version: "恢复一个版本",
	get_requests: "看请求有没有结果",
	withdraw_request: "收回请求",
	ask_user: "问你一句",
	request_access: "想看或想改更多",
};

function Calls({ agent }: { agent: Agent }) {
	const { notes, deleted } = useLibrary();
	const [calls, setCalls] = useState<AgentCall[] | null>(null);
	const [problem, setProblem] = useState("");
	useEffect(() => {
		let here = true;
		callsOf(agent.id).then(
			(all) => here && setCalls(all),
			(error: Error) => here && setProblem(error.message),
		);
		return () => {
			here = false;
		};
	}, [agent.id]);
	const titleOf = (id: string) => [...notes, ...deleted].find((note) => note.id === id)?.title || "一篇已经没有的笔记";
	return (
		<>
			<h2 className="ui-heading">最近做了什么</h2>
			<Problem>{problem}</Problem>
			{calls?.length ? (
				<div className="ui-card">
					{calls.map((call, at) => (
						// biome-ignore lint/suspicious/noArrayIndexKey: they never change places
						<div key={at} className="ui-row agent-call">
							<span className="ui-row-label">
								{DOES[call.tool] ?? call.tool}
								{call.notes.length ? `：${call.notes.map(titleOf).join("、")}` : ""}
								{call.outcome === "ok" ? "" : "（没有成功）"}
							</span>
							<span className="ui-row-value">{longDate(call.at * 1000)}</span>
						</div>
					))}
				</div>
			) : null}
			<p className="ui-hint">
				{calls?.length === 0 ? "还没有用过。" : ""}
				服务器留 90 天，这里显示最近 200 次。只记用了什么、哪一篇，不记内容和搜索的词。
			</p>
		</>
	);
}

/** What it may see, what it may do, or both. */
function ChangeMay(props: { anchor: Anchor; agent: Agent; of?: "books" | "preset"; then?(): Promise<void> }) {
	const { agent, of } = props;
	const [chosen, setChosen] = useState(() => notebooksOf(agent));
	const [preset, setPreset] = useState(presetOf(agent));
	const task = useTask();
	const save = () => {
		if (chosen && !chosen.length) return task.setProblem("至少选一个本子");
		void task.run(async () => {
			await changeAgent(agent, chosen, preset);
			await props.then?.();
			closeOverlay(() => toast("已更改，它下一次请求就按新的来"));
		});
	};
	return (
		<Popover anchor={props.anchor} label="更改权限">
			<Step title={agent.name} onSubmit={save}>
				{of === "preset" ? null : <Notebooks chosen={chosen} onChange={setChosen} />}
				{of === "books" ? null : <May preset={preset} onChange={setPreset} />}
				{preset !== presetOf(agent) && preset !== "read" ? (
					<p className="connect-soft">它要是说没有能改的工具，让它重新连接一次。</p>
				) : null}
				<Problem>{task.problem}</Problem>
				<button type="submit" className="ui-done" disabled={task.busy}>
					{task.busy ? "正在更改…" : "更改"}
				</button>
			</Step>
		</Popover>
	);
}

/** Somebody asked for more: choose what it gets. `then`: tell it, after that is done. */
export async function askMay(anchor: Anchor, agentId: string, then: () => Promise<void>) {
	await loadAgents();
	const all = agentsNow();
	const agent = all.state === "ready" ? all.agents.find((each) => each.id === agentId) : undefined;
	if (!agent) return void toast(all.state === "error" ? all.message : "这个 AI 工具已经不在了");
	showOverlay(<ChangeMay anchor={anchor} agent={agent} then={then} />);
}

/** Notes it may change right away for a while. */
function Direct({ agent }: { agent: Agent }) {
	const { notes } = useLibrary();
	const passes = directIn(agent);
	if (!passes.length) return null;
	return (
		<>
			<h2 className="ui-heading">暂时可以直接改</h2>
			<div className="ui-card sync">
				{passes.map(({ noteId, until }) => (
					<button
						key={noteId}
						type="button"
						className="ui-row"
						onClick={() =>
							void askAgain(agent, noteId).then(
								() => toast("已收回，再改这篇会先问你"),
								(error: Error) => toast(error.message),
							)
						}
					>
						<span className="ui-row-label">
							收回：{notes.find((note) => note.id === noteId)?.title ?? "一篇已经没有的笔记"}
						</span>
						<span className="ui-row-value">到{longDate(until)}</span>
					</button>
				))}
			</div>
		</>
	);
}

/** Told right away, as other tools read an AGENTS.md: it does not have to think of asking. */
function ReadsFirst({ agent }: { agent: Agent }) {
	const [busy, setBusy] = useState(false);
	const on = readsFirst(agent);
	const change = (next: "on" | "off") => {
		if ((next === "on") === on || busy) return;
		setBusy(true);
		void setReadsFirst(agent, next === "on")
			.then(
				() => toast("已更改，它下一次连接就按新的来"),
				(error: Error) => toast(error.message),
			)
			.finally(() => setBusy(false));
	};
	return (
		<>
			<div className="ui-card ui-apart">
				<div className="ui-row">
					<span className="ui-row-label">连接时先看说明</span>
					<Segments
						label="连接时先看说明"
						value={on ? "on" : "off"}
						options={[["on", "打开"], ["off", "关闭"]] as const}
						onChange={change}
					/>
				</div>
			</div>
			<p className="ui-hint">
				一连上就把 AI 助手的“说明”交给它，不用它自己想起来去看。
				{knowsMe(agent) ? "关掉以后，它要看还是看得到。" : "它现在看不到这些；打开以后，也看得到 AI 助手的记忆和技能。"}
			</p>
		</>
	);
}

export function AgentPage({ agentId }: { agentId: string }) {
	const { leave, onBack } = usePage();
	const all = useAgents();
	const sees = useSees();
	// The page may be the first after the app was started again.
	const { state } = all;
	useEffect(() => {
		if (state === "loading") void loadAgents();
	}, [state]);
	const agent = all.state === "ready" ? all.agents.find((each) => each.id === agentId) : undefined;
	if (!agent)
		return (
			<Screen title="AI 工具" onBack={onBack}>
				<p className="ui-hint">{state === "loading" ? "正在看…" : "它已经不在了。"}</p>
			</Screen>
		);
	const until = expiryOf(agent);
	const remove = () =>
		showOverlay(
			<Confirm
				title={`删除“${agent.name}”？`}
				text={`它的${agent.login ? "登录" : "密钥"}马上不能用了。笔记不受影响，它已经读过的收不回来。`}
				action="删除"
				onAction={() =>
					void removeAgent(agent).then(leave, (error: Error) => toast(error.message))
				}
			/>,
			{ modal: true },
		);
	return (
		<Screen title={agent.name} onBack={onBack}>
			<div className="ui-card">
				<button
					type="button"
					className="ui-row"
					onClick={(e) => showOverlay(<ChangeMay anchor={from(e.currentTarget)} agent={agent} of="books" />)}
				>
					<span className="ui-row-label">能看</span>
					<span className="ui-row-value">{sees(agent)}</span>
					<Icon name="next" size={16} />
				</button>
				<button
					type="button"
					className="ui-row"
					onClick={(e) => showOverlay(<ChangeMay anchor={from(e.currentTarget)} agent={agent} of="preset" />)}
				>
					<span className="ui-row-label">能做</span>
					<span className="ui-row-value">{PRESETS[presetOf(agent)]?.[0] ?? "自定义"}</span>
					<Icon name="next" size={16} />
				</button>
				<div className="ui-row">
					<span className="ui-row-label">有效期</span>
					<span className={`ui-row-value${isOver(agent) ? " ui-danger" : ""}`}>
						{until ? (isOver(agent) ? "已到期" : `到${plainDate(until)}`) : "不限"}
					</span>
				</div>
				<div className="ui-row">
					<span className="ui-row-label">{agent.login ? "登录" : "密钥"}</span>
					<span className={`ui-row-value${isOut(agent) ? " ui-danger" : ""}`}>
						{!agent.login ? `${agent.prefix}…` : isOut(agent) ? "要在平台那边重新连接" : agent.login.host || "连着"}
					</span>
				</div>
				<div className="ui-row">
					<span className="ui-row-label">最后使用</span>
					<span className="ui-row-value">{agent.used ? longDate(agent.used * 1000) : "还没有用过"}</span>
				</div>
			</div>
			{all.state === "ready" && all.begins ? <ReadsFirst agent={agent} /> : null}
			<Direct agent={agent} />
			<Calls agent={agent} />
			<div className="ui-card sync ui-apart">
				<button type="button" className="ui-row" onClick={remove}>
					<span className="ui-row-label ui-danger">删除…</span>
				</button>
			</div>
		</Screen>
	);
}
