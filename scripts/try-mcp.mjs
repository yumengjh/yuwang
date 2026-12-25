/**
 * AI tools, all the way: a server of its own, notes that the editor seals and
 * syncs, a key as the app makes it, and what an agent then gets. Everything is
 * made up and thrown away afterwards.
 *
 *     cargo build -p yuwang-server
 *     node scripts/try-mcp.mjs target/debug/yuwang-server
 *
 * With `--stay` it goes on running and shows how to connect an AI tool.
 */
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
	createLibrarySync,
	createVault,
	createVaultCodec,
	createVersionSync,
	wrapKeysForAgent,
} from "@yumg/yueditor/sync";
import { MemoryKV, StoredVersionStore } from "@yumg/yueditor/versions";

const [program] = process.argv.slice(2);
const stay = process.argv.includes("--stay");
if (!program) throw new Error("Which server?");

const folder = mkdtempSync(join(tmpdir(), "yuwang-mcp-"));
const env = { ...process.env, YUWANG_LISTEN: "127.0.0.1:0", YUWANG_DATA: join(folder, "try.db"), YUWANG_MCP: "1" };
const server = spawn(resolve(program), [], { env, stdio: ["ignore", "ignore", "pipe"] });
try {
	const address = await new Promise((done, failed) => {
		server.on("exit", () => failed(new Error("The server ended")));
		let said = "";
		server.stderr.on("data", (text) => {
			said += text;
			const found = /listening on ([\d.:]+),/.exec(said);
			if (found) done(`http://${found[1]}`);
		});
	});
	const userKey = execFileSync(resolve(program), ["key", "add", "ann"], { env, stdio: "pipe" }).toString().trim();
	await walk(address, { authorization: `Bearer ${userKey}` });
} finally {
	server.kill();
	rmSync(folder, { recursive: true, force: true });
}

async function walk(address, headers) {
	const PASSWORD = "鱼只记得七秒";
	const at = { url: `${address}/api/sync`, headers };
	const keys = await createVault(at, PASSWORD);

	const text = (id, words) => ({ id, type: "paragraph", props: {}, content: [{ text: words }] });
	const picture = `data:image/png;base64,${randomBytes(60_000).toString("base64")}`;
	const trip = [
		{ id: "h", type: "heading", props: { level: 1 }, content: [{ text: "去海边" }] },
		text("p", "周末去海边，带上防晒霜。"),
		{ id: "t", type: "todo", props: { checked: false }, content: [{ text: "买车票" }] },
		{ id: "pic", type: "image", props: { src: picture, alt: "海" } },
	];
	const notes = new Map([
		["n1", { props: { notebookId: "b1", createdAt: 1, updatedAt: 1766620900000 }, blocks: trip }],
		["n2", { props: { notebookId: "b2", createdAt: 1, updatedAt: 1766620800000 }, blocks: [text("x", "体检报告：一切正常。")] }],
		["n3", { props: { notebookId: "b1", createdAt: 1, updatedAt: 3, deletedAt: 5 }, blocks: [text("y", "不要了")] }],
	]);
	const books = [["b1", "旅行"], ["b2", "私人"]];
	const state = new Map();
	const library = createLibrarySync({
		...at,
		name: "index",
		pullInterval: 0,
		codec: createVaultCodec({ ...at, keys }),
		state: {
			get: async (key) => state.get(key),
			set: async (key, value) => void state.set(key, structuredClone(value)),
			delete: async (key) => void state.delete(key),
		},
		host: {
			items: () => [
				...books.map(([id, name]) => ({ id, type: "notebook", props: { name, createdAt: 1 } })),
				...[...notes].map(([id, { props }]) => ({ id, type: "note", props, version: props.updatedAt })),
			],
			put: async () => {},
			remove: async () => {},
			read: async (id) => notes.get(id)?.blocks ?? null,
		},
	});
	await library.sync();
	assert.equal(library.error ?? null, null);

	const kv = new MemoryKV();
	const versions = new StoredVersionStore(kv, { capture: () => ({ blocks: [] }) });
	await versions.add(
		{ id: "v1", docId: "n1", kind: "manual", name: "出发前", createdAt: 1000, contributors: [], stats: { blocks: 1, chars: 3 }, root: "", frontier: new Uint8Array() },
		[trip[0]],
	);
	const history = new Map();
	const versionSync = createVersionSync({
		...at,
		keys,
		store: kv,
		state: {
			get: async (key) => history.get(key),
			set: async (key, value) => void history.set(key, structuredClone(value)),
			delete: async (key) => void history.delete(key),
		},
	});
	await versionSync.sync("n1");

	// What is on the disk says nothing.
	const everything = readdirSync(folder, { recursive: true, withFileTypes: true })
		.filter((file) => file.isFile())
		.map((file) => readFileSync(join(file.parentPath, file.name)));
	const hidden = ["海边", "体检", "旅行"].every((word) => everything.every((bytes) => !bytes.includes(word)));
	assert(hidden, "Something is readable on the server");

	const agents = async (route, body) => {
		const answer = await fetch(`${address}/api/agents${route}`, {
			method: body ? "POST" : "GET",
			headers,
			...(body && { body: JSON.stringify(body) }),
		});
		assert.equal(answer.status, 200, await answer.clone().text());
		return answer.json();
	};
	const letters = "0123456789abcdefghjkmnpqrstvwxyz";
	const make = async (name, may) => {
		const key = `ym_${[...randomBytes(40)].map((byte) => letters[byte % 32]).join("")}`;
		const { id } = await agents("", {
			name,
			hash: createHash("sha256").update(key).digest("hex"),
			prefix: key.slice(0, 9),
			wrapped: await wrapKeysForAgent(at, PASSWORD, key),
			may,
		});
		return { key, id };
	};
	const ask = async ({ key }, name, args = {}) => {
		const answer = await fetch(`${address}/mcp`, {
			method: "POST",
			headers: {
				authorization: `Bearer ${key}`,
				"content-type": "application/json",
				accept: "application/json, text/event-stream",
			},
			body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
		});
		assert.equal(answer.status, 200, await answer.clone().text());
		const { result } = await answer.json();
		return result.isError ? { error: result.content[0].text } : { ...result.structuredContent, content: result.content };
	};

	const all = await make("什么都能看", { preset: "read" });
	const some = await make("只看旅行", { preset: "read", where: { folders: ["b1"] } });
	const ids = (answer) => answer.documents.map((note) => note.id);

	assert.deepEqual(ids(await ask(all, "list_notes")), ["n1", "n2"]);
	assert.deepEqual(ids(await ask(all, "list_notes", { trashed: true })), ["n3"]);
	assert.deepEqual((await ask(all, "list_notebooks")).folders.map((book) => book.title), ["旅行", "私人"]);
	const note = await ask(all, "read_note", { id: "n1" });
	assert.equal(note.title, "去海边");
	assert.deepEqual(note.blocks.map((block) => block.markdown), [
		"# 去海边",
		"周末去海边，带上防晒霜。",
		"- [ ] 买车票",
		"![海](yueditor:file/pic)",
	]);
	const found = await ask(all, "search_notes", { query: "防晒" });
	assert.equal(found.documents[0].blocks[0].id, "p");
	const file = await ask(all, "get_file", { id: "n1", block: "pic" });
	assert.equal(`data:image/png;base64,${file.content[1].data}`, picture);
	assert.equal((await ask(all, "list_versions", { id: "n1" })).versions[0].name, "出发前");
	assert.equal((await ask(all, "compare_versions", { id: "n1", before: "v1" })).total, 3);

	assert.deepEqual(ids(await ask(some, "list_notes")), ["n1"]);
	assert.equal((await ask(some, "search_notes", { query: "体检" })).total, 0);
	const { error } = await ask(some, "read_note", { id: "n2" });
	assert.equal(error, (await ask(some, "read_note", { id: "none" })).error);

	// What is written meanwhile is there at once.
	notes.set("n1", { props: { ...notes.get("n1").props, updatedAt: 1766620950000 }, blocks: [...trip, text("new", "记得带帽子。")] });
	library.changed();
	await library.sync();
	assert.equal((await ask(all, "search_notes", { query: "帽子" })).total, 1);

	const { calls } = await agents(`/${all.id}/calls`);
	assert(calls.some((call) => call.tool === "read_note" && call.notes[0] === "n1"));
	assert(!JSON.stringify(calls).includes("防晒"));
	library.destroy();
	versionSync.destroy();
	console.log("All as it should be.");
	if (!stay) return;
	console.log(`\nclaude mcp add --transport http yuwang ${address}/mcp --header "Authorization: Bearer ${all.key}"\n\nCtrl-C ends it.`);
	await new Promise((done) => process.once("SIGINT", done));
}
