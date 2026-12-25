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
import { useEffect, useRef, useState } from "react";
import { closeOverlay, push, showOverlay, usePage } from "../app/router";
import { longDate, plainDate } from "../data/dates";
import { useLibrary } from "../data/library";
import { useSettings } from "../data/settings";
import {
	type Agent,
	type AgentCall,
	addAgent,
	callsOf,
	loadAgents,
	mcpAddress,
	notebooksOf,
	removeAgent,
	showNotebooks,
	useAgents,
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
			setKey(await addAgent(name, notebooks, lasts === "always" ? null : Number(lasts), password));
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
				<div className="connect-choice">
					<span>有效时间</span>
					<Segments label="有效时间" value={lasts} options={LASTS} onChange={setLasts} />
				</div>
				<Password
					ref={last}
					label="同步的密码"
					value={password}
					onChange={setPassword}
					kind="current-password"
					last
				/>
				<p className="connect-soft">
					笔记是加密的，要用密码给它包一把钥匙。密码只在这台设备上用，不会发出去。
				</p>
				<Problem>{task.problem}</Problem>
				<button type="submit" className="ui-done" disabled={task.busy}>
					{task.busy ? "正在建立…" : "建立密钥"}
				</button>
			</Step>
		</Popover>
	);
}

/* ----------------------------------- pages ---------------------------------- */

/** What it may see, in a few words. */
function useSees() {
	const { notebooks } = useLibrary();
	return (agent: Agent) => {
		if (isOver(agent)) return "已到期";
		const chosen = notebooksOf(agent);
		if (!chosen) return "全部本子";
		const there = notebooks.filter((notebook) => chosen.includes(notebook.id));
		return there.length === 1 ? there[0].name : there.length ? `${there.length} 个本子` : "什么也看不到";
	};
}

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
			<p className="ui-hint">让 Claude 这类 AI 工具读你的笔记，只看你选的本子。</p>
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
									<span className={`ui-row-value${isOver(agent) ? " ui-danger" : ""}`}>{sees(agent)}</span>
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
					</div>
					<p className="ui-hint">
						现在它们只能读，不能改。读过的内容会到 AI 的服务商那里，所以只选它用得着的本子；“最近删除”里的也看得到。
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
	get_status: "看了自己的权限",
	list_notebooks: "列出本子",
	list_notes: "列出笔记",
	search_notes: "搜索",
	read_note: "读",
	get_outline: "看大纲",
	export_note: "导出",
	list_versions: "看有哪些历史版本",
	compare_versions: "比较历史版本",
	list_files: "看有哪些图片和附件",
	get_file: "看图片或附件",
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

function ChooseNotebooks({ anchor, agent }: { anchor: Anchor; agent: Agent }) {
	const [chosen, setChosen] = useState(() => notebooksOf(agent));
	const task = useTask();
	const save = () => {
		if (chosen && !chosen.length) return task.setProblem("至少选一个本子");
		void task.run(async () => {
			await showNotebooks(agent, chosen);
			closeOverlay(() => toast("已更改，它下一次请求就按新的来"));
		});
	};
	return (
		<Popover anchor={anchor} label="能看哪些本子">
			<Step title={agent.name} onSubmit={save}>
				<Notebooks chosen={chosen} onChange={setChosen} />
				<Problem>{task.problem}</Problem>
				<button type="submit" className="ui-done" disabled={task.busy}>
					{task.busy ? "正在更改…" : "更改"}
				</button>
			</Step>
		</Popover>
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
				text="它的密钥马上不能用了。笔记不受影响，它已经读过的收不回来。"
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
					onClick={(e) => showOverlay(<ChooseNotebooks anchor={from(e.currentTarget)} agent={agent} />)}
				>
					<span className="ui-row-label">能看</span>
					<span className="ui-row-value">{sees(agent)}</span>
					<Icon name="next" size={16} />
				</button>
				<div className="ui-row">
					<span className="ui-row-label">有效期</span>
					<span className={`ui-row-value${isOver(agent) ? " ui-danger" : ""}`}>
						{until ? (isOver(agent) ? "已到期" : `到${plainDate(until)}`) : "不限"}
					</span>
				</div>
				<div className="ui-row">
					<span className="ui-row-label">密钥</span>
					<span className="ui-row-value">{agent.prefix}…</span>
				</div>
				<div className="ui-row">
					<span className="ui-row-label">最后使用</span>
					<span className="ui-row-value">{agent.used ? longDate(agent.used * 1000) : "还没有用过"}</span>
				</div>
			</div>
			<Calls agent={agent} />
			<div className="ui-card sync ui-apart">
				<button type="button" className="ui-row" onClick={remove}>
					<span className="ui-row-label ui-danger">删除…</span>
				</button>
			</div>
		</Screen>
	);
}
