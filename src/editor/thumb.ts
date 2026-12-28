import { boardToSvg, readBoard } from "@yumg/yueboard/render";

/** What a note's small picture is made from: its first image or board. */
export type Picture = { src: string } | { board: object };

/** Of the longer side; lists show it at about a third, the gallery at most of it. */
const SIZE = 360;

function contentOf(picture: Picture) {
	if ("src" in picture) return picture.src;
	const board = readBoard(picture.board);
	return board.elements.length ? `data:image/svg+xml,${encodeURIComponent(boardToSvg(board, { padding: 16 }))}` : null;
}

/** Tells whether the picture is another one, without keeping it twice. */
export function keyOf(picture: Picture) {
	const text = "src" in picture ? picture.src : JSON.stringify(picture.board);
	let hash = 0;
	// A photo has millions of characters: some of them will do.
	const step = Math.max(1, Math.floor(text.length / 4000));
	for (let i = 0; i < text.length; i += step) hash = (hash * 31 + text.charCodeAt(i)) | 0;
	return `${text.length}.${hash}`;
}

/** One after the other: hundreds of photos may come at once, and each is large while it is read. */
let last: Promise<unknown> = Promise.resolve();
export function makeThumb(picture: Picture) {
	const thumb = last.then(() => draw(picture));
	last = thumb;
	return thumb;
}

/** A small JPEG on white; nothing when the picture cannot be read. */
async function draw(picture: Picture): Promise<string | undefined> {
	try {
		const content = contentOf(picture);
		if (!content) return;
		const image = new Image();
		image.crossOrigin = "anonymous";
		image.src = content;
		await image.decode();
		const width = image.naturalWidth || SIZE;
		const height = image.naturalHeight || SIZE;
		const scale = Math.min(1, SIZE / Math.max(width, height));
		const canvas = document.createElement("canvas");
		canvas.width = Math.max(1, Math.round(width * scale));
		canvas.height = Math.max(1, Math.round(height * scale));
		const context = canvas.getContext("2d");
		if (!context) return;
		context.fillStyle = "#fff";
		context.fillRect(0, 0, canvas.width, canvas.height);
		context.drawImage(image, 0, 0, canvas.width, canvas.height);
		return canvas.toDataURL("image/jpeg", 0.8);
	} catch {
		// Another site's picture, or one that is gone.
	}
}
