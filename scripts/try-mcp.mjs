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
/** What it calls itself for those that sign in, as behind a proxy; nobody connects to it. */
const PUBLIC = "http://localhost:9";
const env = {
	...process.env,
	YUWANG_LISTEN: "127.0.0.1:0",
	YUWANG_DATA: join(folder, "try.db"),
	YUWANG_MCP: "1",
	YUWANG_PUBLIC_URL: PUBLIC,
	YUWANG_OAUTH_REGISTER: "1",
};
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
			put: async ({ id, type, props }, blocks) => {
				if (type === "note") notes.set(id, { props, blocks: blocks ?? notes.get(id).blocks });
			},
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
	const call = async ({ key }, method, params) => {
		const answer = await fetch(`${address}/mcp`, {
			method: "POST",
			headers: {
				authorization: `Bearer ${key}`,
				"content-type": "application/json",
				accept: "application/json, text/event-stream",
			},
			body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
		});
		assert.equal(answer.status, 200, await answer.clone().text());
		return (await answer.json()).result;
	};
	const ask = async (agent, name, args = {}) => {
		const result = await call(agent, "tools/call", { name, arguments: args });
		return result.isError ? { error: result.content[0].text } : { ...result.structuredContent, content: result.content };
	};

	const all = await make("什么都能看", { preset: "read" });
	const some = await make("只看旅行", { preset: "read", where: { folders: ["b1"] } });
	const ids = (answer) => answer.notes.map((note) => note.id);

	assert.deepEqual(ids(await ask(all, "list_notes")), ["n1", "n2"]);
	assert.deepEqual(ids(await ask(all, "list_notes", { trashed: true })), ["n3"]);
	assert.deepEqual((await ask(all, "list_notebooks")).notebooks.map((book) => book.title), ["旅行", "私人"]);
	const note = await ask(all, "read_note", { id: "n1" });
	assert.equal(note.title, "去海边");
	assert.deepEqual(note.blocks.map((block) => block.markdown), [
		"# 去海边",
		"周末去海边，带上防晒霜。",
		"- [ ] 买车票",
		"![海](yueditor:file/pic)",
	]);
	const found = await ask(all, "search_notes", { query: "防晒" });
	assert.equal(found.notes[0].blocks[0].id, "p");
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

	// Asked for: the device gets it, whole, and what it decides comes back.
	const requests = new Map();
	const inbox = new Map();
	const asked = createLibrarySync({
		...at,
		name: "requests",
		pullInterval: 0,
		codec: createVaultCodec({ ...at, keys }),
		state: {
			get: async (key) => inbox.get(key),
			set: async (key, value) => void inbox.set(key, structuredClone(value)),
			delete: async (key) => void inbox.delete(key),
		},
		host: {
			items: () => [...requests].map(([id, props]) => ({ id, type: "request", props })),
			put: async ({ id, props }) => void requests.set(id, props),
			remove: async (ids) => ids.forEach((id) => requests.delete(id)),
			read: async () => null,
		},
	});
	const helper = await make("先问我", { preset: "ask" });
	const wanted = await ask(helper, "update_blocks", {
		id: "n1",
		rev: (await ask(helper, "read_note", { id: "n1" })).rev,
		why: "改到周日",
		edits: [
			{ do: "set", block: "p", markdown: "周日去海边，带上防晒霜。" },
			{ do: "set", block: "pic", markdown: "![海边](yueditor:file/pic)" },
		],
	});
	assert.equal(wanted.status, "pending", wanted.error);
	await asked.sync();
	const [[id, request]] = requests;
	assert.equal(id, wanted.request);
	assert.equal(request.by, "先问我");
	assert.deepEqual(request.changes.map((change) => change.before), [trip[1], trip[3]]);
	assert.deepEqual(request.changes[1].after, { ...trip[3], props: { src: picture, alt: "海边" } });
	const waiting = ask(helper, "get_requests", { request: id, wait: true });
	requests.set(id, { ...request, decidedAt: Date.now(), decisions: Object.fromEntries(request.changes.map((change, i) => [change.id, { accepted: !i }])) });
	asked.changed();
	await asked.sync();
	const [told] = (await waiting).requests;
	assert.deepEqual([told.status, ...told.changes.map((change) => change.status)], ["decided", "accepted", "rejected"]);

	// Done at once: the other blocks come back as they were.
	const hand = await make("放手", { preset: "free" });
	const dot = randomBytes(40_000).toString("base64");
	assert.equal((await ask(hand, "edit_note", { id: "n1", why: "日期", edits: [{ old: "周末", new: "周六" }] })).status, "applied");
	assert.equal((await ask(hand, "add_file", { id: "n1", name: "点", type: "image/png", base64: dot, after: "h", why: "图" })).status, "applied");
	const made = await ask(hand, "create_note", { notebook: "b1", markdown: "# 清单\n\n- [ ] 毛巾", why: "新的" });
	await library.sync();
	const [head, added, ...rest] = notes.get("n1").blocks;
	assert.deepEqual(head, trip[0]);
	assert.equal(added.props.src, `data:image/png;base64,${dot}`);
	assert.deepEqual(rest, [text("p", "周六去海边，带上防晒霜。"), trip[2], trip[3], text("new", "记得带帽子。")]);
	assert.deepEqual(notes.get(made.id).blocks.map((block) => block.type), ["heading", "todo"]);
	assert.equal(notes.get(made.id).props.notebookId, "b1");
	await versionSync.sync("n1");
	const kept = (await versions.list("n1")).find((version) => version.createdBy === "放手");
	assert.equal(kept.stats.blocks, trip.length + 1);
	// Formulas and diagrams are blocks here too, and none is written that cannot be drawn.
	const drawn = await ask(hand, "create_note", {
		notebook: "b1",
		markdown: '# 画\n\n由 $x^2$ 得，票价 \\$5。\n\n$$\ny = 2\n$$\n\n```mermaid\npie\n  "甲" : 1\n```',
		why: "新的",
	});
	assert.equal(drawn.error, undefined);
	const seen = await ask(hand, "read_note", { id: drawn.id });
	const [, , formula, diagram] = seen.blocks;
	assert.deepEqual([formula.markdown, diagram.markdown], ["$$\ny = 2\n$$", '```mermaid\npie\n  "甲" : 1\n```']);
	const wrongly = async (name, args) => (await ask(hand, name, { id: drawn.id, why: "画", ...args })).error;
	assert.match(await wrongly("set_diagram", { block: diagram.id, code: "flowchart TD\n  A[甲 --> B" }), /Line 2/);
	assert.match(await wrongly("set_formula", { block: formula.id, tex: "\\foo" }), /\\foo is not known/);
	assert.match(await wrongly("edit_note", { edits: [{ old: "$x^2$", new: "$x^{2$" }] }), /cannot be shown/);
	assert.equal((await ask(hand, "set_diagram", { id: drawn.id, block: diagram.id, code: "flowchart TD\n  甲 --> 乙", why: "画" })).status, "applied");
	assert.equal((await ask(hand, "set_formula", { id: drawn.id, block: formula.id, tex: "y = \\frac{a}{b}", why: "画" })).status, "applied");
	await library.sync();
	const [, words, ...pictures] = notes.get(drawn.id).blocks;
	assert.deepEqual(words.content, [{ text: "由 " }, { text: "x^2", marks: { "x-math": true } }, { text: " 得，票价 $5。" }]);
	assert.deepEqual(pictures.map(({ props }) => props), [{ tex: "y = \\frac{a}{b}" }, { code: "flowchart TD\n  甲 --> 乙" }]);

	// What is drawn over the text is said in words, and words can be circled.
	const sticky = { type: "sticky", id: "s1", x: 10, y: 4, w: 120, h: 120, text: "买牛奶", fontSize: 18, fill: "#ffe27a" };
	const inked = notes.get(drawn.id);
	inked.blocks.push({ id: "ink1", type: "ink", props: { width: 736, elements: [sticky] } });
	inked.props = { ...inked.props, updatedAt: Date.now() + 1000 };
	await library.sync();
	const over = await ask(hand, "read_note", { id: drawn.id });
	assert.match(over.blocks.at(-1).markdown, /note \(yellow\): 买牛奶/);
	const circled = { id: drawn.id, rev: over.rev, edits: [{ blocks: [over.blocks[1].id], text: "票价", by_hand: "circle" }], why: "圈出来" };
	assert.equal((await ask(hand, "format_blocks", circled)).status, "applied");
	for (const [agent, most] of [[hand, 59], [all, 17]]) {
		const { tools } = await call(agent, "tools/list", {});
		console.log(`${agent === hand ? "放手" : "只读"}: ${tools.length} tools`);
		assert(tools.length <= most, "docs/mcp.md says how many there are");
	}

	// And the device goes on writing on top of that.
	notes.get("n1").blocks[2] = text("p", "周六去爬山。");
	notes.get("n1").props = { ...notes.get("n1").props, updatedAt: Date.now() + 1000 };
	library.changed();
	await library.sync();
	const last = await ask(hand, "read_note", { id: "n1" });
	assert.equal(last.blocks[2].markdown, "周六去爬山。");
	assert.equal(last.blocks.length, 6);
	asked.destroy();

	// One that signs in: a platform, its page in a browser, and the device that says yes.
	const send = async (path, form) => {
		const answer = await fetch(`${address}${path}`, { method: "POST", body: new URLSearchParams(form) });
		return { status: answer.status, ...(await answer.json()) };
	};
	const refused = await fetch(`${address}/mcp`, { method: "POST" });
	assert.equal(refused.status, 401);
	const [, about] = /resource_metadata="([^"]+)"/.exec(refused.headers.get("www-authenticate"));
	const { resource, authorization_servers: servers } = await (await fetch(about.replace(PUBLIC, address))).json();
	assert.deepEqual([resource, servers], [`${PUBLIC}/mcp`, [PUBLIC]]);
	const { client_id } = await (
		await fetch(`${address}/oauth/register`, {
			method: "POST",
			body: JSON.stringify({ client_name: "某个平台", redirect_uris: ["https://platform.example/back"] }),
		})
	).json();
	const signIn = async (answer) => {
		const code_verifier = randomBytes(40).toString("base64url");
		const code_challenge = createHash("sha256").update(code_verifier).digest("base64url");
		const back = { client_id, redirect_uri: "https://platform.example/back", resource };
		const query = new URLSearchParams({ ...back, response_type: "code", code_challenge, code_challenge_method: "S256", state: "s" });
		const page = await (await fetch(`${address}/oauth/authorize?${query}`)).text();
		const [, code] = />([0-9A-Z]{4}-[0-9A-Z]{4})</.exec(page);
		const [, ticket] = /data-ticket="(\w+)"/.exec(page);
		const who = await agents(`/connect/${code}`);
		assert.deepEqual([who.name, who.back, who.host], ["某个平台", "platform.example", null]);
		await agents(`/connect/${code}`, await answer());
		const { go } = await send("/oauth/wait", { ticket });
		const said = new URL(go).searchParams;
		assert.equal(said.get("state"), "s");
		if (said.has("error")) return said.get("error");
		return send("/oauth/token", { ...back, grant_type: "authorization_code", code: said.get("code"), code_verifier });
	};
	const yes = (may) => async () => {
		const secret = `yc_${[...randomBytes(40)].map((byte) => letters[byte % 32]).join("")}`;
		return { name: "平台", secret, wrapped: await wrapKeysForAgent(at, PASSWORD, secret), may };
	};
	assert.equal(await signIn(() => ({ refused: true })), "access_denied");
	const tokens = await signIn(yes({ preset: "read", where: { folders: ["b1"] } }));
	assert.equal((await ask({ key: tokens.access_token }, "read_note", { id: made.id })).title, "清单");
	assert((await ask({ key: tokens.access_token }, "read_note", { id: "n2" })).error);
	const renew = (refresh_token) => send("/oauth/token", { grant_type: "refresh_token", refresh_token, client_id });
	const next = await renew(tokens.refresh_token);
	assert.equal((await ask({ key: next.access_token }, "list_notes")).total, (await ask(some, "list_notes")).total);
	assert.equal((await renew((await renew(next.refresh_token)).access_token)).error, "invalid_grant");
	const signed = async () => (await agents("")).agents.filter((agent) => agent.login);
	const [platform] = await signed();
	assert.deepEqual([platform.name, platform.prefix, platform.login], ["平台", "", { host: "", over: false }]);
	// Its end, and the same one again.
	await send("/oauth/revoke", { token: next.refresh_token });
	const status = async (key) =>
		(await fetch(`${address}/mcp`, { method: "POST", headers: { authorization: `Bearer ${key}` } })).status;
	assert.equal(await status(next.access_token), 401);
	assert.equal((await signed())[0].login.over, true);
	const again = await signIn(yes({ preset: "ask" }));
	assert.deepEqual((await signed()).map((agent) => [agent.id, agent.may.preset]), [[platform.id, "ask"]]);
	assert.notEqual(await status(again.access_token), 401);
	await agents(`/${platform.id}/remove`, {});
	assert.equal(await status(again.access_token), 401);
	assert.equal((await renew(again.refresh_token)).error, "invalid_grant");

	// To-dos: with a date that is one, in the note that is begun for them.
	{
		const free = await make("放手的", { preset: "free" });
		const todo = { text: "交报告", due: "2026-12-30", time: "09:30", important: true };
		const added = await ask(free, "add_todos", { notebook: "b1", why: "记下来", todos: [todo] });
		assert.equal(added.status, "applied", added.error);
		const { todos } = await ask(free, "list_todos", { view: "planned", today: "2026-12-26" });
		assert.deepEqual(todos.map(({ id, title, text }) => [id, title, text]), [[added.id, "待办", "交报告"]]);
		const { blocks } = await ask(free, "read_note", { id: added.id });
		assert.equal(blocks[1].markdown, "- [ ] 交报告 ⏰ 2026-12-30 09:30 📅 2026-12-30 ⏫");
		await library.sync();
		const here = notes.get(added.id);
		assert.equal(here.props.inbox, true);
		assert.equal(here.blocks[1].props.due, "2026-12-30");
		await agents(`/${free.id}/remove`, {});
	}

	// A device that waits hears of a request at once, and of nothing else.
	{
		const before = await agents("/news");
		const asks = await make("先问的", { preset: "ask" });
		const waiting = agents(`/news?seen=${before.seen}`).then((said) => ({ ...said, at: performance.now() }));
		const quiet = await Promise.race([waiting, new Promise((done) => setTimeout(done, 700, "quiet"))]);
		assert.equal(quiet, "quiet", "told of nothing");
		const asked = await ask(asks, "append_to_note", { id: "n1", why: "试一下", markdown: "帽子" });
		assert.equal(asked.status, "pending", asked.error);
		const answered = performance.now();
		const told = await waiting;
		assert(told.seen > before.seen && told.at - answered < 500, `told ${Math.round(told.at - answered)} ms later`);
		console.log(`Told ${Math.round(told.at - answered)} ms after the answer.`);
		await ask(asks, "withdraw_request", { request: asked.request });
		await agents(`/${asks.id}/remove`, {});
	}

	// What the assistant keeps for all notes: told when one connects, and the hour of the user.
	{
		const kept = new Map([
			["guide:agents", { value: "句子写短一点。", updatedAt: 1 }],
			["clock:clock", { value: { zone: "Asia/Shanghai", offset: 480 }, updatedAt: 1 }],
		]);
		const seen = new Map();
		const known = createLibrarySync({
			...at,
			name: "agent",
			pullInterval: 0,
			codec: createVaultCodec({ ...at, keys }),
			state: {
				get: async (key) => seen.get(key),
				set: async (key, value) => void seen.set(key, structuredClone(value)),
				delete: async (key) => void seen.delete(key),
			},
			host: {
				items: () => [...kept].map(([id, props]) => ({ id, type: id.split(":")[0], props })),
				put: async ({ id, props }) => void kept.set(id, props),
				remove: async (ids) => ids.forEach((id) => kept.delete(id)),
				read: async () => null,
			},
		});
		await known.sync();
		const connect = async ({ key }) => {
			const params = { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "try", version: "1" } };
			const answer = await fetch(`${address}/mcp`, {
				method: "POST",
				headers: { authorization: `Bearer ${key}`, "content-type": "application/json", accept: "application/json, text/event-stream" },
				body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params }),
			});
			const text = await answer.text();
			assert.equal(answer.status, 200, text);
			return text;
		};
		const reads = { "context.read": "auto" };
		const knowing = await make("看说明的", { preset: "read", rules: [{ set: reads }] });
		assert((await agents("")).begins);
		assert.match(await connect(knowing), /句子写短一点。/);
		assert.doesNotMatch(await connect(all), /句子写短一点。/);
		await agents(`/${knowing.id}`, { may: { preset: "read", rules: [{ set: { ...reads, "context.start": "no" } }] } });
		assert.doesNotMatch(await connect(knowing), /句子写短一点。/);
		assert.equal((await ask(knowing, "get_context")).instructions, "句子写短一点。");
		const time = await ask(knowing, "get_time");
		assert.equal(time.zone, "Asia/Shanghai");
		assert.match(time.now, /\+08:00$/);

		// How the tools go: what it says is on the device, and what went wrong is counted.
		const said = await ask(knowing, "give_feedback", { kind: "missing", text: "没有日历" });
		assert(!said.error, said.error);
		await known.sync();
		const [feedback] = [...kept].filter(([id]) => id.startsWith("feedback:"));
		assert.equal(feedback[1].value.text, "没有日历");
		assert.equal(feedback[1].value.by.name, "看说明的");
		assert((await ask(knowing, "read_note", { id: "秘密的编号" })).error);
		assert(!(await ask(knowing, "read_note", { id: "n1" })).error);
		const { uses } = await agents("/uses");
		const [read] = uses.filter((use) => use.by === "看说明的" && use.tool === "read_note");
		assert.deepEqual([read.calls, read.failed, read.again, read.most], [2, 1, 1, 2]);
		assert(!JSON.stringify(uses).includes("秘密"), JSON.stringify(read));
		console.log("Of read_note:", read.why);
		known.destroy();
		await agents(`/${knowing.id}/remove`, {});
	}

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
