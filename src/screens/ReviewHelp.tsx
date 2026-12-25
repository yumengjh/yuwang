import { Sheet } from "@yumg/float-glass/react";
import { showOverlay } from "../app/router";

/** The three ways the editor's switch offers to see changes that wait. */
const VIEWS = [
	["编辑", "笔记现在的样子，改动还没进来，只在页边留彩条。照常写字，不标记。"],
	["对照", "红绿黄蓝标出每一处改动，一处一处接受或拒绝；按住 ✓ 或 ✕ 处理全部。自己写的字也会标出来。"],
	["改后", "预览全部接受以后的样子，笔记还没有变。点「全部接受」或「全部拒绝」才算数。"],
] as const;

export const showReviewHelp = () =>
	showOverlay(
		<Sheet title="三种看法">
			<dl className="review-help">
				{VIEWS.map(([name, what]) => (
					<div key={name}>
						<dt>{name}</dt>
						<dd>{what}</dd>
					</div>
				))}
			</dl>
			<p className="review-help-note">
				切换只是换个看法，不会接受或拒绝任何一处。有的改动和后来的修改冲突：提出之后，那一段又被改过或删掉了。这种不会自动接受，「改后」里用虚线框标出来，点它自己选。
			</p>
		</Sheet>,
		{ modal: true },
	);
