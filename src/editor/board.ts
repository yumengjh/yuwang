import { boardBlock } from "@yumg/yueboard/block";
import "@yumg/yueboard/style.css";
import { defineBlock } from "@yumg/yueditor/react";
import { coverScreen } from "../app/router";
import { platform } from "../platform";

/** The board among the blocks of a note: "+" → 画板. Its code loads when one is opened. */
let uncover: (() => unknown) | null = null;

defineBlock(
	boardBlock({
		locale: "zh",
		saveFile: platform.shareFile,
		// Android's back button reaches the app, not the board.
		onOpen: (close) => {
			uncover = coverScreen(close);
		},
		onClose: () => {
			uncover?.();
			uncover = null;
		},
	}),
);
