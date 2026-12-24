import { toast } from "@yumg/float-glass/react";
import { closeOverlay, push } from "../app/router";
import { IMPORTED, importNotes } from "../editor/importNotes";

/** Choose files and make a note of each. Called right in a press: the system asks for that. */
export function askImport(notebookId: string) {
	const input = document.createElement("input");
	input.type = "file";
	input.multiple = true;
	input.accept = IMPORTED;
	input.hidden = true;
	input.addEventListener("cancel", () => input.remove());
	input.addEventListener("change", async () => {
		const files = [...(input.files ?? [])];
		input.remove();
		if (!files.length) return;
		const { ids, failed } = await importNotes(files, notebookId);
		const lost = failed ? `${failed} 个文件没有读出来` : "";
		// One alone opens, which says enough; the toast would lie over its buttons.
		if (ids.length === 1) push({ screen: "note", noteId: ids[0], notebookId });
		const got = ids.length > 1 ? `已导入 ${ids.length} 篇笔记` : "";
		if (got || lost) toast([got, lost].filter(Boolean).join("，"));
	});
	// Safari lets go of one that is not on the page.
	document.body.append(input);
	input.click();
	closeOverlay();
}
