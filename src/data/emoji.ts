import type { Notebook } from "./types";

/**
 * What a notebook can carry, eight in a row: covers first, then work, home,
 * nature, going out, learning, health and people, animals, faces. All of them
 * are in Emoji 12 or older, so that Android 10 and later draw them.
 */
export const NOTEBOOK_EMOJIS = [
	"📒 📕 📗 📘 📙 📓 📝 📌",
	"📚 🗂️ 📅 📎 💡 ⭐ ❤️ 🔥",
	"💼 💻 📊 💰 🎯 🚀 🔧 🔬",
	"🏠 🛒 🍳 🍎 ☕ 🍰 👕 🧹",
	"🌿 🌸 🌊 ⛰️ ☀️ 🌙 🌈 🍀",
	"✈️ 🚗 🚲 🗺️ 📷 🎵 🎬 🎮",
	"🎨 ✏️ 🎓 🎸 ⚽ 🏃 💪 🧘",
	"💊 💤 🎁 🎉 💌 👶 👪 🤝",
	"🐟 🐱 🐶 🐰 🐼 🦊 🐦 🦋",
	"😀 😎 🤔 🥰 👻 🤖 👀 🔒",
].flatMap((row) => row.split(" "));

/** Notebooks once had a color in place of an emoji: the book nearest to it. */
const BOOKS: Record<string, string> = {
	blue: "📘",
	teal: "📗",
	green: "📗",
	yellow: "📒",
	orange: "📙",
	pink: "📕",
	purple: "📓",
	gray: "📓",
};

export const emojiOf = (notebook: Pick<Notebook, "emoji" | "color">) =>
	notebook.emoji ?? BOOKS[notebook.color ?? ""] ?? "📒";
