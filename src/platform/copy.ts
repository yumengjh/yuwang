/** Without the newer way, or where it is refused: as when the user copies. */
function copyByCommand(text: string, html?: string) {
	const field = document.createElement("textarea");
	field.value = text;
	field.style.cssText = "position:fixed;top:0;left:0;opacity:0";
	field.setAttribute("readonly", "");
	const before = document.activeElement as HTMLElement | null;
	const onCopy = (e: ClipboardEvent) => {
		e.preventDefault();
		e.stopImmediatePropagation();
		e.clipboardData?.setData("text/plain", text);
		if (html) e.clipboardData?.setData("text/html", html);
	};
	document.body.append(field);
	field.select();
	document.addEventListener("copy", onCopy, true);
	const done = document.execCommand("copy");
	document.removeEventListener("copy", onCopy, true);
	field.remove();
	before?.focus({ preventScroll: true });
	if (!done) throw new Error("copying was refused");
}

/** Has to be called right in a press. With `html`, other apps get the look too. */
export async function copy(text: string, html?: string) {
	try {
		if (!html) await navigator.clipboard.writeText(text);
		else
			await navigator.clipboard.write([
				new ClipboardItem({
					"text/plain": new Blob([text], { type: "text/plain" }),
					"text/html": new Blob([html], { type: "text/html" }),
				}),
			]);
	} catch {
		copyByCommand(text, html);
	}
}
