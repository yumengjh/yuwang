import { useLibrary } from "../data/library";
import { changeSettings, type Settings, useSettings } from "../data/settings";
import { Icon } from "../ui/Icon";
import { Screen } from "../ui/Screen";
import { startingNotebook } from "./Home";
import { pickSort, SORTS } from "./Notes";
import { pickNotebook } from "./overlays";

function Segments<K extends "theme" | "font" | "textSize">(props: {
	name: K;
	label: string;
	value: Settings[K];
	options: [Settings[K], string][];
}) {
	return (
		<div className="row still">
			<span className="row-label">{props.label}</span>
			<div className="segments" role="radiogroup" aria-label={props.label}>
				{props.options.map(([value, label]) => (
					<button
						key={value}
						type="button"
						role="radio"
						aria-checked={value === props.value}
						onClick={() => changeSettings({ [props.name]: value })}
					>
						{label}
					</button>
				))}
			</div>
		</div>
	);
}

export function SettingsScreen() {
	const { notebooks, notes } = useLibrary();
	const { theme, font, textSize, sort, defaultNotebook } = useSettings();
	const home = startingNotebook(notebooks, defaultNotebook);
	return (
		<Screen title="设置" back="鱼忘录">
			<h2>外观</h2>
			<div className="card">
				<Segments name="theme" label="主题" value={theme} options={[["auto", "自动"], ["light", "浅色"], ["dark", "深色"]]} />
				<Segments name="font" label="正文字体" value={font} options={[["sans", "系统"], ["serif", "宋体"]]} />
				<Segments name="textSize" label="正文字号" value={textSize} options={[["small", "小"], ["medium", "标准"], ["large", "大"]]} />
			</div>
			<p className="sample" data-font={font} data-text-size={textSize}>
				鱼的记忆只有七秒，所以要写下来。
			</p>
			<h2>笔记</h2>
			<div className="card">
				<button
					type="button"
					className="row"
					onClick={() => pickNotebook("新笔记存到", notebooks, home, (id) => changeSettings({ defaultNotebook: id }))}
				>
					<span className="row-label">新笔记存到</span>
					<span className="row-value">{notebooks.find((each) => each.id === home)?.name}</span>
					<Icon name="next" size={16} />
				</button>
				<button type="button" className="row" onClick={() => pickSort(sort)}>
					<span className="row-label">排序方式</span>
					<span className="row-value">{SORTS[sort]}</span>
					<Icon name="next" size={16} />
				</button>
			</div>
			<p className="hint">在某个本子里新建的笔记，会直接存进那个本子。</p>
			<h2>关于</h2>
			<div className="card">
				<div className="row still">
					<span className="row-label">内容</span>
					<span className="row-value">
						{notebooks.length} 个本子，{notes.length} 篇笔记
					</span>
				</div>
				<div className="row still">
					<span className="row-label">版本</span>
					<span className="row-value">{__APP_VERSION__}</span>
				</div>
			</div>
			<p className="hint">笔记只保存在这台设备上，删除 app 会一起删除。</p>
		</Screen>
	);
}
