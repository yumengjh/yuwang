import { type Anchor, Icon, IconButton, Popover, toast } from "@yumg/float-glass/react";
import { type FormEvent, type ReactNode, type Ref, useEffect, useRef, useState } from "react";
import { closeOverlay, push, showOverlay } from "../app/router";
import { reopen } from "../data/guest";
import { changePassword, type FoundServer, findServer, makePassword, startWith } from "../editor/sync";
import { platform } from "../platform";

/** Typed as it is: nothing to correct. */
export const EXACT = { autoCorrect: "off", autoCapitalize: "none", spellCheck: false } as const;
/** A key is not a password of a site: nothing to fill in, or to keep. */
export const NO_SITE = { autoComplete: "off", "data-1p-ignore": "", "data-lpignore": "true", "data-bwignore": "" } as const;

const SHORTEST = 10;

/** One thing at a time; what went wrong is said, and what was typed stays. */
export function useTask() {
	const [busy, setBusy] = useState(false);
	const [problem, setProblem] = useState("");
	const run = async (task: () => Promise<void>) => {
		if (busy) return;
		setBusy(true);
		setProblem("");
		try {
			await task();
		} catch (error) {
			setProblem((error as Error).message);
		}
		setBusy(false);
	};
	return { busy, problem, setProblem, run };
}
type Task = ReturnType<typeof useTask>;

/** A panel may be higher than a phone: what is said has to be seen. */
export function Problem({ children }: { children: string }) {
	const line = useRef<HTMLParagraphElement>(null);
	useEffect(() => {
		if (children) line.current?.scrollIntoView({ block: "nearest" });
	}, [children]);
	return children ? (
		<p ref={line} className="ui-danger" role="alert">
			{children}
		</p>
	) : null;
}

export function Password(props: {
	ref?: Ref<HTMLInputElement>;
	label: string;
	value: string;
	onChange(value: string): void;
	/** For password managers. */
	kind: "new-password" | "current-password";
	last?: boolean;
}) {
	const [shown, setShown] = useState(false);
	return (
		<label>
			<span>{props.label}</span>
			<div className="ui-panel-row">
				<input
					{...EXACT}
					ref={props.ref}
					type={shown ? "text" : "password"}
					value={props.value}
					autoComplete={props.kind}
					enterKeyHint={props.last ? "go" : "next"}
					onChange={(e) => props.onChange(e.target.value)}
				/>
				<button
					type="button"
					className="ui-btn"
					aria-label="显示密码"
					title="显示密码"
					aria-pressed={shown}
					onClick={() => setShown(!shown)}
				>
					<Icon name="read" />
				</button>
			</div>
		</label>
	);
}

/** The same one when the panel is opened again: it may be written down already. */
let suggested = "";

/** A suggested password, or one's own; `chosen` gives it, or says what is missing. */
function useNewPassword(task: Task) {
	const [password] = useState(() => {
		suggested ||= makePassword();
		return suggested;
	});
	const [own, setOwn] = useState(false);
	const [copied, setCopied] = useState(false);
	const [first, setFirst] = useState("");
	const [again, setAgain] = useState("");
	const text = useRef<HTMLElement>(null);
	const one = useRef<HTMLInputElement>(null);
	const two = useRef<HTMLInputElement>(null);
	useEffect(() => {
		if (own) one.current?.focus();
	}, [own]);
	const copy = async () => {
		try {
			await navigator.clipboard.writeText(password);
			setCopied(true);
		} catch {
			if (text.current) getSelection()?.selectAllChildren(text.current);
			task.setProblem("没有复制成功，已经替你选中，请手动复制");
		}
	};
	const chosen = () => {
		if (!own) return password;
		const missing = first.trim().length < SHORTEST ? one : first === again ? null : two;
		if (!missing) return first.trim();
		task.setProblem(missing === one ? `密码至少要 ${SHORTEST} 个字符` : "两次输入的不一样");
		missing.current?.focus();
		return null;
	};
	const fields = own ? (
		<>
			<Password
				ref={one}
				label={`密码（至少 ${SHORTEST} 个字符）`}
				value={first}
				onChange={setFirst}
				kind="new-password"
			/>
			<Password ref={two} label="再输一次" value={again} onChange={setAgain} kind="new-password" last />
		</>
	) : (
		<div className="password">
			{/* Where it cannot be copied it is selected, also with a mouse. */}
			<code ref={text} onMouseDown={(e) => e.stopPropagation()}>
				{password}
			</code>
			<IconButton icon={copied ? "check" : "copy"} label={copied ? "已复制" : "复制密码"} onClick={() => void copy()} />
		</div>
	);
	const other = (
		<button
			type="button"
			className="ui-btn ui-text"
			onClick={() => {
				task.setProblem("");
				setOwn(!own);
			}}
		>
			{own ? "用生成的密码" : "自己设一个"}
		</button>
	);
	return { fields, other, own, chosen };
}

/** One panel, and one step of it after another. */
export function Step(props: { title: string; onBack?(): void; onSubmit(): void; children: ReactNode }) {
	const submit = (e: FormEvent) => {
		e.preventDefault();
		props.onSubmit();
	};
	return (
		<form className="ui-panel connect" onSubmit={submit}>
			<div className="connect-title">
				{props.onBack ? <IconButton icon="back" label="上一步" onClick={props.onBack} /> : null}
				<h2>{props.title}</h2>
			</div>
			{props.children}
		</form>
	);
}

function NewPassword({ onBack, onChosen, task }: { onBack(): void; onChosen(password: string): void; task: Task }) {
	const { fields, other, own, chosen } = useNewPassword(task);
	const submit = () => {
		const password = chosen();
		if (password) onChosen(password);
	};
	return (
		<Step title="设置密码" onBack={onBack} onSubmit={submit}>
			<p>{own ? "笔记在这台设备上加密后才上传，用的是你设的密码。" : "笔记在这台设备上加密后才上传，用的是这个密码："}</p>
			{fields}
			<p>
				<strong>没有它，谁也打不开服务器上的笔记</strong>，管服务器的人也不行，忘了找不回来。请抄下来，以后每连接一台设备都要用。
			</p>
			<Problem>{task.problem}</Problem>
			<button type="submit" className="ui-done" disabled={task.busy}>
				{task.busy ? "正在连接…" : own ? "开始同步" : "记好了，开始同步"}
			</button>
			{other}
		</Step>
	);
}

function OldPassword({ onBack, onChosen, task }: { onBack(): void; onChosen(password: string): void; task: Task }) {
	const [password, setPassword] = useState("");
	const input = useRef<HTMLInputElement>(null);
	useEffect(() => input.current?.focus(), []);
	const submit = () => {
		if (password.trim()) onChosen(password.trim());
		else input.current?.focus();
	};
	return (
		<Step title="输入密码" onBack={onBack} onSubmit={submit}>
			<p>服务器上已经有加密的笔记，要用同步的密码打开。改过密码的话，用新的那个。</p>
			<Password ref={input} label="密码" value={password} onChange={setPassword} kind="current-password" last />
			<Problem>{task.problem}</Problem>
			<button type="submit" className="ui-done" disabled={task.busy}>
				{task.busy ? "正在打开…" : "开始同步"}
			</button>
		</Step>
	);
}

function ConnectPanel({ anchor }: { anchor: Anchor }) {
	const [address, setAddress] = useState("");
	const [key, setKey] = useState("");
	const [found, setFound] = useState<FoundServer | null>(null);
	const task = useTask();
	const server = useRef<HTMLInputElement>(null);
	const secret = useRef<HTMLInputElement>(null);
	const asking = useRef(new AbortController());
	useEffect(() => {
		if (!found) server.current?.focus();
	}, [found]);
	// Closed: not to be connected any more.
	useEffect(() => () => asking.current.abort(), []);
	const find = () => {
		// Enter in one field goes on to the other.
		if (!address.trim()) return server.current?.focus();
		if (!key.trim()) return secret.current?.focus();
		void task.run(async () => {
			asking.current = new AbortController();
			const { signal } = asking.current;
			const next = await findServer(address, key, asking.current);
			if (!signal.aborted) setFound(next);
		});
	};
	const start = (password: string) =>
		void task.run(async () => {
			if (!found) return;
			asking.current = new AbortController();
			const { signal } = asking.current;
			await startWith(found, password, signal);
			suggested = "";
			// Closed meanwhile, something else may be open by now.
			if (!signal.aborted) closeOverlay(() => push({ screen: "sync" }));
		});
	const back = () => {
		asking.current.abort();
		task.setProblem("");
		setFound(null);
	};
	const Next = found?.locked ? OldPassword : NewPassword;
	return (
		<Popover anchor={anchor} label="连接服务器">
			{found ? (
				<Next onBack={back} onChosen={start} task={task} />
			) : (
				<Step title="连接服务器" onSubmit={find}>
					<label>
						<span>地址</span>
						<input
							{...EXACT}
							{...NO_SITE}
							ref={server}
							value={address}
							inputMode="url"
							enterKeyHint="next"
							placeholder="https://notes.example.com"
							onChange={(e) => setAddress(e.target.value)}
						/>
					</label>
					<label>
						<span>密钥</span>
						<input
							{...EXACT}
							{...NO_SITE}
							ref={secret}
							type="password"
							value={key}
							enterKeyHint="next"
							placeholder="yw_…"
							onChange={(e) => setKey(e.target.value)}
						/>
					</label>
					<Problem>{task.problem}</Problem>
					<button type="submit" className="ui-done" disabled={task.busy}>
						{task.busy ? "正在连接…" : "继续"}
					</button>
					{platform.visits ? (
						<button type="button" className="ui-btn ui-text" onClick={() => reopen(true)}>
							有配对码
						</button>
					) : null}
				</Step>
			)}
		</Popover>
	);
}

export const askConnect = (anchor: Anchor) => showOverlay(<ConnectPanel anchor={anchor} />);

function ChangePanel({ anchor }: { anchor: Anchor }) {
	const [old, setOld] = useState("");
	const input = useRef<HTMLInputElement>(null);
	const task = useTask();
	const { fields, other, own, chosen } = useNewPassword(task);
	const here = useRef(true);
	useEffect(() => {
		here.current = true;
		input.current?.focus();
		return () => {
			here.current = false;
		};
	}, []);
	const submit = () => {
		if (!old.trim()) return input.current?.focus();
		const next = chosen();
		if (!next) return;
		void task.run(async () => {
			await changePassword(old.trim(), next);
			suggested = "";
			const tell = () => toast("密码已更改");
			if (here.current) closeOverlay(tell);
			else tell();
		});
	};
	return (
		<Popover anchor={anchor} label="更改密码">
			<Step title="更改密码" onSubmit={submit}>
				<Password ref={input} label="现在的密码" value={old} onChange={setOld} kind="current-password" />
				{own ? null : <p>新密码，请抄下来：</p>}
				{fields}
				<p>别的设备照常同步，重新连接时才要用新密码。</p>
				<Problem>{task.problem}</Problem>
				<button type="submit" className="ui-done" disabled={task.busy}>
					{task.busy ? "正在更改…" : own ? "更改" : "记好了，更改"}
				</button>
				{other}
			</Step>
		</Popover>
	);
}

export const askNewPassword = (anchor: Anchor) => showOverlay(<ChangePanel anchor={anchor} />);
