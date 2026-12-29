import { Confirm, from, Icon, Screen, Segments } from "@yumg/float-glass/react";
import type { ReactNode } from "react";
import { push, showOverlay, usePage } from "../app/router";
import { changeSettings, type Settings, useSettings } from "../data/settings";
import { disconnectSync } from "../editor/sync";
import { AgentsRow } from "./Agents";
import { askConnect, askNewPassword } from "./connecting";
import { PublicNotes } from "./Public";
import { SharedNotes } from "./Sharing";
import { useSyncing } from "./syncing";

const askStop = (then: () => void) =>
	showOverlay(
		<Confirm
			title="停止同步？"
			text="两边的笔记都会留着。再连接要重新填密钥和密码，这期间改过的段落可能会出现两次。只想停一阵，选“暂停”就好。"
			action="停止"
			onAction={() => {
				then();
				void disconnectSync();
			}}
		/>,
		{ modal: true },
	);

/** All there is about it in the settings, for the many who do not use it. */
export function SyncRow() {
	const { syncServer } = useSettings();
	const { words, wrong } = useSyncing();
	return (
		<>
			<div className="ui-card sync">
				<button
					type="button"
					className="ui-row"
					onClick={(e) => (syncServer ? push({ screen: "sync" }) : askConnect(from(e.currentTarget)))}
				>
					<span className="ui-row-label">同步</span>
					<span className={`ui-row-value${wrong ? " ui-danger" : ""}`}>{words}</span>
					<Icon name="next" size={16} />
				</button>
			</div>
			{syncServer ? null : (
				<p className="ui-hint">可选。有自己的服务器时，几台设备的笔记保持一样；不用也不影响任何功能。</p>
			)}
		</>
	);
}

const MODES: Record<Settings["syncMode"], [string, string]> = {
	auto: ["自动", "写完一会儿就同步，打开着的时候也会看看别的设备改了什么。"],
	manual: ["手动", "只在你要的时候同步：点上面的“立即同步”，或首页和笔记列表右上角的“立即同步”。"],
	off: ["暂停", "暂时不同步，改动先留在这台设备上，以后一起同步。"],
};

function Choice<T extends string>(props: {
	label: string;
	value: T;
	options: readonly (readonly [T, string])[];
	onChange(value: NoInfer<T>): void;
}): ReactNode {
	return (
		<div className="ui-row">
			<span className="ui-row-label">{props.label}</span>
			<Segments {...props} />
		</div>
	);
}
const onOff = (on: boolean) => ({ value: on ? "on" : "off", options: [["on", "打开"], ["off", "关闭"]] }) as const;

export function Sync() {
	const { syncServer, syncMode, syncVersions, syncStickers, syncAgent, syncModelKeys, syncConflicts } = useSettings();
	const { leave, onBack } = usePage();
	const { words, wrong, possible, ask } = useSyncing();
	// Stopped in another tab while this was open.
	if (!syncServer)
		return (
			<Screen title="同步" onBack={onBack}>
				<SyncRow />
			</Screen>
		);
	return (
		<Screen title="同步" onBack={onBack}>
			<div className="ui-card sync">
				<div className="ui-row">
					<span className="ui-row-label">服务器</span>
					<span className="ui-row-value">{new URL(syncServer).host}</span>
				</div>
				<div className="ui-row">
					<span className="ui-row-label">状态</span>
					<span className={`ui-row-value${wrong ? " ui-danger" : ""}`}>{words}</span>
				</div>
				<button type="button" className="ui-row" disabled={!possible} onClick={() => void ask()}>
					<span className="ui-row-label">立即同步</span>
				</button>
			</div>
			<div className="ui-card ui-apart">
				<Choice
					label="同步方式"
					value={syncMode}
					options={(["auto", "manual", "off"] as const).map((mode) => [mode, MODES[mode][0]] as const)}
					onChange={(next) => changeSettings({ syncMode: next })}
				/>
			</div>
			<p className="ui-hint">{MODES[syncMode][1]}</p>
			<SharedNotes />
			<PublicNotes />
			<h2 className="ui-heading">和笔记一起同步</h2>
			<div className="ui-card">
				<Choice
					label="版本历史"
					{...onOff(syncVersions)}
					onChange={(next) => changeSettings({ syncVersions: next === "on" })}
				/>
				<Choice
					label="贴纸"
					{...onOff(syncStickers)}
					onChange={(next) => changeSettings({ syncStickers: next === "on" })}
				/>
				<Choice
					label="AI 助手"
					{...onOff(syncAgent)}
					onChange={(next) => changeSettings({ syncAgent: next === "on" })}
				/>
				<Choice
					label="密钥"
					{...onOff(syncModelKeys)}
					onChange={(next) => changeSettings({ syncModelKeys: next === "on" })}
				/>
			</div>
			<p className="ui-hint">修改记录、AI 的请求和你的决定跟着笔记，总是同步。</p>
			<p className="ui-hint">AI 助手：标记、对话、说明、记忆和技能，还有图片存在哪里。</p>
			<p className="ui-hint">
				密钥：助手连接模型用的，外接服务的令牌，和图床的密钥。要用的每台设备都要打开。加密后才上传；建了 AI 工具的话，它们在用的时候，能控制服务器的人有办法看到，建议给密钥设一个限额。
			</p>
			<p className="ui-hint">关闭的不再同步，两边已有的都留着。设置里的选项不会同步，每台设备各选各的。</p>
			<h2 className="ui-heading">两台设备改了同一段</h2>
			<div className="ui-card">
				<Choice
					label="冲突时"
					value={syncConflicts}
					options={[["merge", "合在一起"], ["copy", "另存副本"]] as const}
					onChange={(next) => changeSettings({ syncConflicts: next })}
				/>
			</div>
			<p className="ui-hint">合在一起：两种写法都留在这篇里，一上一下。另存副本：这台设备写的，另存为一篇“冲突副本”。</p>
			<AgentsRow />
			<h2 className="ui-heading">密码</h2>
			<div className="ui-card sync">
				<button type="button" className="ui-row" onClick={(e) => askNewPassword(from(e.currentTarget))}>
					<span className="ui-row-label">更改密码…</span>
				</button>
			</div>
			<p className="ui-hint">内容在设备上加密后才上传，没有密码谁也打不开，管服务器的人也一样。建了 AI 工具时有例外，见那一页的说明。</p>
			<div className="ui-card sync ui-apart">
				<button type="button" className="ui-row" onClick={() => askStop(leave)}>
					<span className="ui-row-label ui-danger">停止同步…</span>
				</button>
			</div>
		</Screen>
	);
}
