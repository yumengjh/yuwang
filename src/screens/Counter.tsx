import { Popover, from } from "@yumg/float-glass/react";
import type { TextStats } from "@yumg/yueditor/react";
import { showOverlay } from "../app/router";
import { createStore } from "../data/store";

export const createStats = () => createStore<TextStats | null>(null);
export type Stats = ReturnType<typeof createStats>;

const say = (n: number) => n.toLocaleString("zh-CN");

/** For the end of a menu, which is where a phone tells it. */
export function StatsLines({ stats }: { stats: TextStats }) {
	const { words, chars, minutes, selected } = stats;
	return (
		<>
			{selected ? (
				<span>
					已选 {say(selected.words)} 字，{say(selected.chars)} 字符
				</span>
			) : null}
			<span>
				{say(words)} 字，{say(chars)} 字符，约 {say(minutes)} 分钟
			</span>
		</>
	);
}

function Details({ stats }: { stats: Stats }) {
	const now = stats.use();
	if (!now) return null;
	const { selected } = now;
	const rows: [string, number, number | undefined][] = [
		["字数", now.words, selected?.words],
		["字符（不含空格）", now.chars, selected?.chars],
	];
	return (
		<table className="counts">
			{selected ? (
				<thead>
					<tr>
						<td />
						<th scope="col">已选</th>
						<th scope="col">全文</th>
					</tr>
				</thead>
			) : null}
			<tbody>
				{rows.map(([label, all, part]) => (
					<tr key={label}>
						<th scope="row">{label}</th>
						{selected ? <td>{say(part ?? 0)}</td> : null}
						<td>{say(all)}</td>
					</tr>
				))}
				<tr>
					<th scope="row">读完大约</th>
					{selected ? <td /> : null}
					<td>{say(now.minutes)} 分钟</td>
				</tr>
			</tbody>
		</table>
	);
}

/** How much is written, in the corner of a note; with a mouse. */
export function Counter({ stats }: { stats: Stats }) {
	const now = stats.use();
	if (!now) return null;
	return (
		<button
			type="button"
			className="ui-glass counter"
			title="字数统计"
			// What is selected stays so, and is counted.
			onMouseDown={(e) => e.preventDefault()}
			onClick={(e) =>
				showOverlay(
					<Popover anchor={from(e.currentTarget)} label="字数统计">
						<Details stats={stats} />
					</Popover>,
				)
			}
		>
			{now.selected ? `已选 ${say(now.selected.words)} / ${say(now.words)} 字` : `${say(now.words)} 字`}
		</button>
	);
}
