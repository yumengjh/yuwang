import { Sheet } from "@yumg/float-glass/react";
import { showOverlay } from "../app/router";

/** The three ways the editor's switch offers to see changes that wait. */
const VIEWS = [
	["编辑", "笔记现在的样子，不是改之前：AI 的改动还没进来，你自己写的已经存在里面。页边的彩条是还没决定的地方。在这里写字不标记。"],
	["对照", "红绿黄蓝标出每一处改动，一处一处接受或拒绝；按住 ✓ 或 ✕ 处理全部。谁改的、为什么，写在旁边或底部的卡片里，边上有「!」的要自己选。AI 写的也能改：选中后再点一下。自己写的字也会标出来，要看原来的字，看划掉的红字。"],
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
				切换只是换个看法，不会接受或拒绝任何一处。有的要你来选：提出之后那一段又被改过或删掉了，或者同一段有几种合不到一起的改法。这种不会自动接受，「改后」里先不变，下面用虚线框写明原因，点「去选」就到「对照」的那一处。
			</p>
		</Sheet>,
		{ modal: true },
	);
