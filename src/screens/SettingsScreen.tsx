import { type ReactNode, useEffect } from "react";
import { type Anchor, from, Icon, Menu, Screen, Segments } from "@yumg/float-glass/react";
import { forgetPlaces } from "@yumg/yueplace";
import { useColumns } from "../app/columnCount";
import { push, type Route, showOverlay, usePage } from "../app/router";
import { emojiOf } from "../data/emoji";
import { findAny, findNotebook, useLibrary } from "../data/library";
import { useReminders } from "../data/reminders";
import { BORDERS, CODE_SIZES, LEVELS, changeSettings, FONT_NAMES, FONTS, INDENTS, loadFont, needsFiles, OUTLINES, READING_PLACES, type Settings, SIDES, TEXT_SIZES, TEXT_WIDTHS, useSettings, WEIGHTS } from "../data/settings";
import { loadStickers, useStickers } from "../data/stickers";
import type { Notebook } from "../data/types";
import { usePicturePlace } from "../editor/hosting";
import { storage } from "../editor/storage";
import { inboxOf } from "../editor/todo";
import { BENDS } from "../app/glass";
import { platform } from "../platform";
import { MOD } from "../platform/keys";
import { DataRows } from "./Data";
import { startingNotebook, startNoteOf, startRoute } from "./Home";
import { SortSegments } from "./Notes";
import { pickNotebook } from "./overlays";
import { activeReminders } from "./Reminders";
import { showShortcuts } from "./Shortcuts";
import { SyncRow } from "./Sync";

/** With a mouse there is no toolbar above a keyboard. */
const TOUCH = !matchMedia("(pointer: fine)").matches;
/** What older phones cannot draw is not offered. */
const FADES = CSS.supports("selector(:has(a))");
const SPACES = CSS.supports("text-autospace", "normal");

function Row({ label, children }: { label: string; children: ReactNode }) {
	return (
		<div className="ui-row">
			<span className="ui-row-label">{label}</span>
			{children}
		</div>
	);
}

type Switched = { [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings];

/** Something that is on or off. */
function Switch({ label, of }: { label: string; of: Switched }) {
	const on = useSettings()[of];
	return (
		<Row label={label}>
			<Segments
				label={label}
				value={on ? "on" : "off"}
				options={[["on", "打开"], ["off", "关闭"]] as const}
				onChange={(next) => changeSettings({ [of]: next === "on" })}
			/>
		</Row>
	);
}

/** One of several sizes, a step at a time. */
function Stepper(props: {
	label: string;
	value: number;
	values: readonly number[];
	unit: string;
	/** What it looks like, before the number. */
	sample?: ReactNode;
	onChange(value: number): void;
}) {
	const { label, value, values, unit, sample, onChange } = props;
	const at = values.indexOf(value);
	const step = (by: 1 | -1, name: string, icon: "minus" | "plus") => (
		<button
			type="button"
			aria-label={`${label}${name}`}
			disabled={values[at + by] === undefined}
			onClick={() => onChange(values[at + by])}
		>
			<Icon name={icon} size={16} />
		</button>
	);
	return (
		<Row label={label}>
			{sample}
			<div className="stepper" role="group" aria-label={label}>
				{step(-1, "减小", "minus")}
				<output aria-live="polite">
					{value} {unit}
				</output>
				{step(1, "增大", "plus")}
			</div>
		</Row>
	);
}

const pickFont = (anchor: Anchor, current: Settings["font"]) =>
	showOverlay(
		<Menu
			anchor={anchor}
			label="字体"
			groups={[
				FONTS.map(([name, label]) => ({
					label,
					checked: name === current,
					run: () => changeSettings({ font: name }),
				})),
			]}
		/>,
	);

const pickBorders = (anchor: Anchor, current: Settings["tableBorders"]) =>
	showOverlay(
		<Menu
			anchor={anchor}
			label="新表格的边框"
			groups={[
				BORDERS.map(([name, label]) => ({
					label,
					checked: name === current,
					run: () => changeSettings({ tableBorders: name }),
				})),
			]}
		/>,
	);

const pickStart = (anchor: Anchor, current: Route, notebooks: Notebook[]) => {
	const list = current.screen === "notes" ? current.notebookId : undefined;
	showOverlay(
		<Menu
			anchor={anchor}
			label="打开时显示"
			groups={[
				[
					{
						label: "首页",
						checked: current.screen === "home",
						run: () => changeSettings({ startPage: "home" }),
					},
					{
						label: "全部笔记",
						checked: list === null,
						run: () => changeSettings({ startPage: "notes" }),
					},
					{
						label: "某一篇笔记…",
						checked: current.screen === "note",
						run: () => push({ screen: "chooseNote", use: "start" }),
					},
				],
				notebooks.map((each) => ({
					label: each.name,
					emoji: emojiOf(each),
					checked: each.id === list,
					run: () => changeSettings({ startPage: "notebook", startNotebook: each.id }),
				})),
			]}
		/>,
	);
};

export function SettingsScreen() {
	const { notebooks, notes } = useLibrary();
	const { onBack } = usePage();
	const settings = useSettings();
	const columns = useColumns();
	const { theme, toolbar, font, readingPlace, headingWeight, tableBorders, paragraphIndent, textSize, codeSize, textWidth, outlineView, drawerSide, emoji, defaultNotebook, todoNote, syncServer, syncStickers } =
		settings;
	const pictures = usePicturePlace();
	const stickers = useStickers()?.reduce((n, pack) => n + pack.stickers.length, 0);
	useEffect(() => void loadStickers().catch(console.error), []);
	// For the sample below.
	useEffect(() => {
		if (needsFiles(font)) loadFont().catch(console.error);
	}, [font]);
	const rings = activeReminders(useReminders());
	const home = startingNotebook(notebooks, defaultNotebook);
	const first = startRoute(notes, settings);
	return (
		<Screen title="设置" onBack={onBack}>
			<h2 className="ui-heading">外观</h2>
			<div className="ui-card">
				<Row label="主题">
					<Segments
						label="主题"
						value={theme}
						options={[["auto", "自动"], ["light", "浅色"], ["dark", "深色"]] as const}
						onChange={(next) => changeSettings({ theme: next })}
					/>
				</Row>
				{platform.androidEmoji ? null : (
					<Row label="表情 😀❤️🐟">
						<Segments
							label="表情"
							value={emoji}
							options={[["android", "安卓"], ["system", "系统"]] as const}
							onChange={(next) => changeSettings({ emoji: next })}
						/>
					</Row>
				)}
				<Switch label="毛玻璃" of="glass" />
				{settings.glass ? <Switch label="液态玻璃" of="liquidGlass" /> : null}
				{settings.glass && settings.liquidGlass ? (
					<>
						<Stepper
							label="通透度"
							value={settings.clear}
							values={LEVELS}
							unit="%"
							sample={
								<i className="clear-sample" aria-hidden="true">
									<i>
										<Icon name="edit" size={18} />
										<Icon name="more" size={18} />
									</i>
								</i>
							}
							onChange={(clear) => changeSettings({ clear })}
						/>
						<Stepper
							label="扫光强度"
							value={settings.light}
							values={LEVELS}
							unit="%"
							sample={<i className="light-sample" aria-hidden="true" />}
							onChange={(light) => changeSettings({ light })}
						/>
					</>
				) : null}
			</div>
			<p className="ui-hint">
				关闭毛玻璃后，浮在内容上的按钮和菜单用实色，不再透出后面的内容。
				{settings.glass ? `液态玻璃主要看笔记右上角的“⋯”菜单和工具栏：更透，边缘发亮${BENDS ? "，边上会折射后面的内容" : platform.picture ? "，菜单边上会折射后面的内容" : ""}。后面有图片或颜色时最明显。${settings.liquidGlass ? "通透度越高，后面的内容看得越清楚，按钮和菜单一起变。扫光是跟着鼠标或手指走的那道光，菜单和工具栏一起变。" : ""}` : ""}
			</p>
			<h2 className="ui-heading">正文</h2>
			<div className="ui-card">
				<button type="button" className="ui-row" aria-haspopup="menu" onClick={(e) => pickFont(from(e.currentTarget), font)}>
					<span className="ui-row-label">字体</span>
					<span className="ui-row-value">{FONT_NAMES.get(font)}</span>
					<Icon name="next" size={16} />
				</button>
				<Row label="标题字重">
					<Segments
						label="标题字重"
						value={String(headingWeight)}
						options={WEIGHTS.map(([weight, name]) => [String(weight), name] as const)}
						onChange={(next) => changeSettings({ headingWeight: Number(next) })}
					/>
				</Row>
				<Row label="字号">
					<Segments
						label="字号"
						value={textSize}
						options={TEXT_SIZES}
						onChange={(next) => changeSettings({ textSize: next })}
					/>
				</Row>
				<Stepper
					label="代码字号"
					value={codeSize}
					values={CODE_SIZES}
					unit="px"
					onChange={(next) => changeSettings({ codeSize: next })}
				/>
				{columns > 1 ? (
					<Row label="宽度">
						<Segments
							label="正文宽度"
							value={textWidth}
							options={TEXT_WIDTHS}
							onChange={(next) => changeSettings({ textWidth: next })}
						/>
					</Row>
				) : null}
				<Row label="段落缩进">
					<Segments
						label="段落缩进"
						value={paragraphIndent}
						options={INDENTS}
						onChange={(next) => changeSettings({ paragraphIndent: next })}
					/>
				</Row>
				{SPACES ? <Switch label="中英文间距" of="spacing" /> : null}
				<button
					type="button"
					className="ui-row"
					aria-haspopup="menu"
					onClick={(e) => pickBorders(from(e.currentTarget), tableBorders)}
				>
					<span className="ui-row-label">新表格的边框</span>
					<span className="ui-row-value">{new Map<string, string>(BORDERS).get(tableBorders)}</span>
					<Icon name="next" size={16} />
				</button>
				<div className="ui-row">
					<span className="sample" data-font={font} data-text-size={textSize}>
						<b style={{ fontWeight: headingWeight }}>鱼忘 Fish 2027</b>
						鱼的记忆只有7秒，所以要用App写下来。
						<code style={{ fontSize: codeSize }}>const seconds = 7;</code>
					</span>
				</div>
			</div>
			<p className="ui-hint">苹方：中文、英文和数字都用苹方，和语雀一样；Windows 上是微软雅黑。一篇笔记可以有自己的字体、标题字重、字号、宽度、缩进、新表格的边框，和要不要记住读到哪里：打开它，右上角“⋯”→ 本篇设置。表格的边框只管以后新插入的，已有的在表格的工具条里改。</p>
			<h2 className="ui-heading">阅读</h2>
			<div className="ui-card">
				<Row label="记住读到哪里">
					<Segments
						label="记住读到哪里"
						value={readingPlace}
						options={READING_PLACES}
						onChange={(next) => {
							changeSettings({ readingPlace: next });
							// Not of the notes that have a choice of their own.
							void forgetPlaces(storage, next, (doc) => findAny(doc)?.readingPlace === undefined).catch(console.error);
						}}
					/>
				</Row>
			</div>
			<p className="ui-hint">
				再打开一篇长笔记，就在上次离开的地方。选「所有设备」时，别的设备后来又读过，会在底部提示一下，点了才过去；要先打开同步。换成别的选项，不该再留的记录会一起清掉。
			</p>
			<div className="ui-card ui-apart">
				{columns > 1 ? (
					<Row label="正文右边的目录">
						<Segments
							label="正文右边的目录"
							value={outlineView}
							options={OUTLINES}
							onChange={(next) => changeSettings({ outlineView: next })}
						/>
					</Row>
				) : null}
				<Row label="目录和笔记的抽屉">
					<Segments
						label="目录和笔记的抽屉"
						value={drawerSide}
						options={SIDES}
						onChange={(next) => changeSettings({ drawerSide: next })}
					/>
				</Row>
			</div>
			<p className="ui-hint">
				{columns > 1
					? "短横：一个标题一根，长的那根是正在看的，鼠标移过去看标题和开头几行，点一下过去。窗口放不下展开的目录时，也是短横。窗口窄时，目录和笔记从侧边滑出来，"
					: "目录和别的笔记从侧边滑出来，"}
				按钮跟着放到那一侧。
			</p>
			<h2 className="ui-heading">写作</h2>
			<div className="ui-card">
				{FADES ? <Switch label="专注模式" of="focusMode" /> : null}
				<Switch label="打字机滚动" of="typewriter" />
				{TOUCH ? <Switch label="下拉收起键盘" of="pullDown" /> : null}
				{TOUCH ? <Switch label="收起键盘后留下常用工具" of="restingTools" /> : null}
			</div>
			<p className="ui-hint">
				{FADES ? "专注模式只突出正在写的一段，其余变淡。" : null}
				打字机滚动让正在写的一行停在同样的高度。
				{TOUCH ? "下拉收起：按住键盘上方的工具栏往下拖，键盘就收起来。常用工具：标记、待办、图片、撤销，不用先点进正文。" : null}
			</p>
			<p className="ui-hint">
				从 AI 对话里复制回答时，用它的网页版，点回答下面的“复制”：标题、列表、表格、代码都能保留。从手机 app 里复制的，常常只剩文字。
			</p>
			<div className="ui-card ui-apart">
				<Switch label="标出自己的修改" of="markOwn" />
				<Switch label="显示全部备注" of="allNotes" />
				<Switch label="显示全部连线" of="allLines" />
				<Switch label="打开笔记就标出 AI 的修改" of="showRequests" />
				<Switch label="跟着 AI 的修改走" of="followRequests" />
			</div>
			<p className="ui-hint">
				逐处恢复一个版本时，这时自己写的也标成红绿黄，可以加备注，一起接受或拒绝。平时写字不标。
				正文右边放得下时，每处改动的备注都显示在它旁边；关掉就只显示正在看的那一处。手机上放不下，总是只显示一处。
				全部连线：从做了标记的字，到旁边每一张卡片都画一条线；关掉就只画点开的那一张。
				有 AI 工具提了修改时，打开那篇就能看到红绿黄；关掉就只在页边留彩条，点底部的“对照”再看。
				跟着走：笔记开着时来了新的修改，页面一处接一处滚过去；自己一滚动、写字就停，底部可以点“继续跟着看”。
			</p>
			<div className="ui-card ui-apart">
				<Switch label="AI 助手" of="assistant" />
			</div>
			<p className="ui-hint">
				在字上做标记，或者在笔记右上角打开对话，让 AI 说说、改改这一篇。要先在它的设置里填模型的密钥。关掉后按钮都收起，标记和对话还留着。
			</p>
			{TOUCH ? null : (
				<>
					<div className="ui-card ui-apart">
						<Row label="工具栏">
							<Segments
								label="工具栏"
								value={toolbar}
								options={[["top", "上面"], ["bottom", "下面"], ["none", "隐藏"]] as const}
								onChange={(next) => changeSettings({ toolbar: next })}
							/>
						</Row>
						<Switch label="选中文字时的浮动工具栏" of="inlineToolbar" />
						<Switch label="字数统计" of="counter" />
						<button type="button" className="ui-row" onClick={showShortcuts}>
							<span className="ui-row-label">快捷键</span>
							<span className="ui-row-value">{MOD} /</span>
							<Icon name="next" size={16} />
						</button>
					</div>
					<p className="ui-hint">隐藏工具栏后，用 / 插入内容，用浮动工具栏或快捷键改格式。字数在笔记的右下角。</p>
				</>
			)}
			<h2 className="ui-heading">启动</h2>
			<div className="ui-card">
				<button type="button" className="ui-row" aria-haspopup="menu" onClick={(e) => pickStart(from(e.currentTarget), first, notebooks)}>
					<span className="ui-row-label">打开时显示</span>
					<span className="ui-row-value one-line">
						{first.screen === "notes"
							? (findNotebook(first.notebookId)?.name ?? "全部笔记")
							: (startNoteOf(notes, settings)?.title ?? "首页")}
					</span>
					<Icon name="next" size={16} />
				</button>
			</div>
			<p className="ui-hint">重新打开 app 时先显示这一页，返回就到首页。app 还在后台时，回来仍是离开时的那一页。</p>
			<h2 className="ui-heading">笔记</h2>
			<div className="ui-card">
				<Row label="排序">
					<SortSegments />
				</Row>
				<button
					type="button"
					className="ui-row" aria-haspopup="menu"
					onClick={(e) =>
						pickNotebook(from(e.currentTarget), "新笔记存到", notebooks, home, (id) =>
							changeSettings({ defaultNotebook: id }),
						)
					}
				>
					<span className="ui-row-label">新笔记存到</span>
					<span className="ui-row-value">{notebooks.find((each) => each.id === home)?.name}</span>
					<Icon name="next" size={16} />
				</button>
				<button type="button" className="ui-row" onClick={() => push({ screen: "chooseNote", use: "todos" })}>
					<span className="ui-row-label">待办存到</span>
					<span className="ui-row-value one-line">{inboxOf(notes, todoNote)?.title ?? "添加时新建"}</span>
					<Icon name="next" size={16} />
				</button>
			</div>
			<p className="ui-hint">在某个本子里新建的笔记，直接存进那个本子。在“待办”页面添加的，都加进选好的那篇笔记。</p>
			<div className="ui-card ui-apart">
				<Switch label="默认只读" of="readOnly" />
			</div>
			<p className="ui-hint">打开后，笔记先只能看，点右上角的笔再修改。某一篇想不一样，在它的“更多”里改“只读”。</p>
			{platform.notifier ? (
				<>
					<h2 className="ui-heading">提醒</h2>
					<div className="ui-card">
						<button type="button" className="ui-row" onClick={() => push({ screen: "reminders" })}>
							<span className="ui-row-label">提醒和通知</span>
							<span className="ui-row-value">{rings || ""}</span>
							<Icon name="next" size={16} />
						</button>
					</div>
					<p className="ui-hint">每天、每周或只一次，到时间由系统通知。只在这台设备上，不同步。</p>
				</>
			) : null}
			<h2 className="ui-heading">图片</h2>
			<div className="ui-card">
				<button type="button" className="ui-row" onClick={() => push({ screen: "pictures" })}>
					<span className="ui-row-label">图片存放</span>
					<span className="ui-row-value">{pictures.name ?? "笔记里"}</span>
					<Icon name="next" size={16} />
				</button>
				{pictures.canManage ? (
					<button type="button" className="ui-row" onClick={() => push({ screen: "managePictures" })}>
						<span className="ui-row-label">管理图片</span>
						<span className="ui-row-value">{pictures.count === undefined ? "" : `${pictures.count} 张`}</span>
						<Icon name="next" size={16} />
					</button>
				) : null}
			</div>
			<p className="ui-hint">默认和文字一起存在笔记里。也可以传到自己的 GitHub 仓库或 S3，笔记里只留地址。</p>
			<h2 className="ui-heading">贴纸</h2>
			<div className="ui-card">
				<button type="button" className="ui-row" onClick={() => push({ screen: "stickers" })}>
					<span className="ui-row-label">我的贴纸</span>
					<span className="ui-row-value">{stickers || ""}</span>
					<Icon name="next" size={16} />
				</button>
			</div>
			<p className="ui-hint">写笔记时，在表情面板的“贴纸”里使用。</p>
			<h2 className="ui-heading">同步</h2>
			<SyncRow />
			<h2 className="ui-heading">数据</h2>
			<DataRows />
			<h2 className="ui-heading">关于</h2>
			<div className="ui-card">
				<Row label="内容">
					<span className="ui-row-value">
						{notebooks.length} 个本子，{notes.length} 篇笔记
					</span>
				</Row>
				<Row label="版本">
					<span className="ui-row-value">{__APP_VERSION__}</span>
				</Row>
			</div>
			<p className="ui-hint">
				{syncServer
					? syncStickers
						? "笔记和贴纸在这台设备上，也加密存在你的服务器上。"
						: `笔记在这台设备上，也加密存在你的服务器上。${platform.kept("贴纸")}`
					: platform.kept("笔记和贴纸")}
			</p>
		</Screen>
	);
}
