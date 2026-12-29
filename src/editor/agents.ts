import type { ToolUse } from "@yumg/yueagent";
import { VaultError, wrapKeysForAgent } from "@yumg/yueditor/sync";
import { settings } from "../data/settings";
import { createStore } from "../data/store";
import { lookForNews } from "./news";
import { serverOf } from "./pairing";
import { randomLetters } from "./secret";
import { explain } from "./sync";

/**
 * AI tools that may read and change the notes through the server. Each has a key of its
 * own, made here and shown once, and says which notebooks it may see. See
 * docs/mcp.md.
 */

/** Only read; ask before it changes what is written; or change it right away. */
export type Preset = "read" | "ask" | "free";

/** Something else than the preset, for some notes or notebooks. */
interface Rule {
	in?: { folders?: string[]; items?: string[] };
	set: Record<string, string>;
	/** A date; missing: for good. */
	until?: string;
}

/** What a key may do, as the server keeps it. */
interface Grant {
	preset: Preset;
	rules?: Rule[];
	/** Missing: everything. */
	where?: { folders?: string[]; items?: string[] };
	/** A date; missing: for good. */
	expires?: string;
}

export interface Agent {
	id: string;
	name: string;
	/** How its key begins; empty for one that signed in. */
	prefix: string;
	/** Seconds since 1970, as are the others. */
	made: number;
	used: number | null;
	may: Grant;
	/** `host`: what vouches for it, may be empty. `over`: it has to sign in again. */
	login?: { host: string; over: boolean } | null;
}

export interface AgentCall {
	at: number;
	tool: string;
	/** `ok`, or what kind of thing went wrong. */
	outcome: string;
	notes: string[];
}

export type Agents =
	| { state: "loading" }
	/** This server does not offer it. */
	| { state: "off" }
	| { state: "error"; message: string }
	/**
	 * `signIn`: also those that cannot be given a key. `context`: it knows the rules of `ABOUT_ME`.
	 * `begins`: it tells the instructions when one connects.
	 */
	| ({ state: "ready" } & Listed);
interface Listed {
	agents: Agent[];
	signIn?: boolean;
	context?: boolean;
	begins?: boolean;
}

const store = createStore<Agents>({ state: "loading" });
export const useAgents = store.use;
export const agentsNow = store.get;

const PATIENCE_MS = 15_000;

async function ask<T>(path = "", body?: object): Promise<T> {
	const { syncServer, syncKey } = settings.get();
	const failed = (status?: number) => Object.assign(new Error(), { status });
	const response = await fetch(`${syncServer}/api/agents${path}`, {
		method: body ? "POST" : "GET",
		headers: { authorization: `Bearer ${syncKey}` },
		body: body && JSON.stringify(body),
		signal: AbortSignal.timeout?.(PATIENCE_MS),
	}).catch(() => {
		throw failed();
	});
	if (!response.ok) throw failed(response.status);
	return response.json();
}

/** Throws what to tell. */
const told = <T>(asked: Promise<T>): Promise<T> =>
	asked.catch((error) => {
		if (error instanceof VaultError) throw new Error(explain(error));
		if (error instanceof Gone) throw error;
		const { status } = error as { status?: number };
		if (!status) throw new Error("连不上服务器，请检查网络后再试");
		throw new Error(status === 404 ? "它已经不在了" : explain(error));
	});

let seenAt = "";

/** What there is, from the server: nothing of it is kept on the device. */
export async function loadAgents() {
	const { syncServer, syncKey } = settings.get();
	// Those of another server are not to be seen any more.
	if (seenAt !== syncServer + syncKey) store.set({ state: "loading" });
	seenAt = syncServer + syncKey;
	try {
		store.set({ state: "ready", ...(await ask<Listed>()) });
	} catch (error) {
		if ((error as { status?: number }).status === 404) return store.set({ state: "off" });
		// What was seen before is better than nothing.
		if (store.get().state === "ready") return;
		store.set({ state: "error", message: await told(Promise.reject(error)).catch((each: Error) => each.message) });
	}
}

/** Where an AI tool connects. */
export const mcpAddress = () => `${settings.get().syncServer}/mcp`;

/** Which notebooks it sees; null: all, also those that come later. */
export const notebooksOf = ({ may }: Agent) => (may.where ? (may.where.folders ?? []) : null);

export const presetOf = ({ may }: Agent) => may.preset;

const within = (notebooks: string[] | null) => (notebooks ? { where: { folders: notebooks } } : {});

const MARK = "ym_";
/** More than 200 bits: the server asks for 40 characters at least. */
const LENGTH = 42;
const SHOWN = MARK.length + 6;
const DAY_MS = 86_400_000;

/**
 * What is not in any note: what the assistant knows, and the stickers. No preset
 * includes it, so that a key from before does not see it one day. As in
 * `Preset::context_rule` of vendor/yueditor-mcp/src/policy.rs.
 */
const ABOUT_ME: Record<Preset, Record<string, string> | null> = {
	read: null,
	ask: { "context.read": "auto", "memory.write": "ask", "context.write": "review", "stickers.use": "auto" },
	free: { "context.read": "auto", "memory.write": "auto", "context.write": "review", "stickers.use": "auto" },
};
const isAboutMe = (rule: Rule) => !rule.in && !rule.until && "context.read" in rule.set;
const aboutMe = (preset: Preset): Rule[] => {
	const now = store.get();
	// A server from before refuses all of a key that has them.
	const set = now.state === "ready" && now.context ? ABOUT_ME[preset] : null;
	return set ? [{ set }] : [];
};
const ruled = (rules: Rule[]) => (rules.length ? { rules } : {});

const mayOf = (preset: Preset, notebooks: string[] | null, days: number | null): Grant => ({
	preset,
	...ruled(aboutMe(preset)),
	...within(notebooks),
	...(days && { expires: new Date(Date.now() + days * DAY_MS).toISOString() }),
});

/** A secret of its own, and the keys of the notes that only it opens. */
async function makeKey(mark: string, password: string) {
	const { syncServer, syncKey } = settings.get();
	const key = mark + randomLetters(LENGTH, LENGTH);
	return { key, wrapped: await told(wrapKeysForAgent(serverOf(syncServer, syncKey), password.trim(), key)) };
}

/**
 * The key of a new one. Only here is it whole: the server gets what it begins
 * with, its hash, and the keys of the notes wrapped with it.
 */
export async function addAgent(name: string, notebooks: string[] | null, preset: Preset, days: number | null, password: string) {
	const { key, wrapped } = await makeKey(MARK, password);
	const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key)));
	await told(
		ask("", {
			name: name.trim(),
			hash: [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join(""),
			prefix: key.slice(0, SHOWN),
			wrapped,
			may: mayOf(preset, notebooks, days),
		}),
	);
	await loadAgents();
	lookForNews();
	return key;
}

/* -------------------------------- signing in ------------------------------- */

/** Who waits on a web page with a code, as they say themselves. */
export interface Asking {
	name: string;
	/** What vouches for the name. */
	host: string | null;
	/** Where the web page goes afterwards: that is what counts. */
	back: string;
	/** A program on the computer where the page is open. */
	local: boolean;
}

/** Of a code, only what counts. */
export const plainCode = (typed: string) => typed.replace(/[^a-z0-9]/gi, "").toUpperCase();

const waits = <T>(asked: Promise<T>) =>
	told(
		asked.catch((error) => {
			throw (error as { status?: number }).status === 404 ? new Gone() : error;
		}),
	);
class Gone extends Error {
	message = "没有这个连接码。看看有没有输错；它 5 分钟就过期，过期了在平台那边重新连接一次";
}

export const whoAsks = (code: string) => waits(ask<Asking>(`/connect/${plainCode(code)}`));

export async function letIn(
	code: string,
	name: string,
	notebooks: string[] | null,
	preset: Preset,
	days: number | null,
	password: string,
) {
	// Becomes the code that the platform gets its tokens for.
	const { key: secret, wrapped } = await makeKey("yc_", password);
	const may = mayOf(preset, notebooks, days);
	await waits(ask(`/connect/${plainCode(code)}`, { name: name.trim(), secret, wrapped, may }));
	// It is there once the platform has fetched what it needs.
	for (const wait of [2500, 5000])
		setTimeout(() => {
			void loadAgents();
			lookForNews();
		}, wait);
}

export const turnAway = (code: string) => waits(ask(`/connect/${plainCode(code)}`, { refused: true }));

/** Counts from its next request on. */
async function save({ id }: Agent, may: Grant) {
	await told(ask(`/${id}`, { may }));
	await loadAgents();
}

export function changeAgent(agent: Agent, notebooks: string[] | null, preset: Preset) {
	const { where: _, rules = [], ...rest } = agent.may;
	const isQuiet = rules.some((rule) => isAboutMe(rule) && START in rule.set);
	const anew = aboutMe(preset).map(({ set }) => ({ set: { ...set, ...(isQuiet && { [START]: "no" }) } }));
	// Another choice is made anew, and says what it includes; else a key keeps what it had.
	const next = preset === agent.may.preset ? rules : [...rules.filter((rule) => !isAboutMe(rule)), ...anew];
	return save(agent, { ...rest, ...ruled(next), ...within(notebooks), preset });
}

/** What is written in the instructions is told when one connects, unless this says no. */
const START = "context.start";

export const readsFirst = ({ may }: Agent) =>
	(may.rules ?? []).some((rule) => isAboutMe(rule) && rule.set["context.read"] === "auto" && rule.set[START] !== "no");
/** Whether it sees what the assistant knows: without that it cannot be told either. */
export const knowsMe = ({ may }: Agent) => (may.rules ?? []).some(isAboutMe);

export function setReadsFirst(agent: Agent, on: boolean) {
	const { rules = [], ...rest } = agent.may;
	const known = rules.some(isAboutMe) ? rules : [...rules, { set: {} }];
	const next = known.map((rule) => {
		// The new one, or the one that is there.
		if (!isAboutMe(rule) && Object.keys(rule.set).length) return rule;
		const { [START]: _, ...set } = rule.set;
		return { ...rule, set: on ? { ...set, "context.read": "auto" } : { ...set, [START]: "no" } };
	});
	return save(agent, { ...rest, rules: next });
}

/* ------------------------------ for a while ------------------------------- */

/** What it may do in one note without asking; all of it anew is asked about still. */
const DIRECT = { "blocks.append": "auto", "blocks.edit": "auto", "files.add": "auto" };
const HOUR_MS = 3_600_000;

const isOver = ({ until }: Rule) => Boolean(until && Date.parse(until) <= Date.now());
/** Those of `letDirect` that still count: for a time, and for one note. */
const passes = ({ may }: Agent) =>
	(may.rules ?? []).flatMap((rule) =>
		rule.until && !isOver(rule) && rule.in?.items?.length === 1
			? [{ rule, noteId: rule.in.items[0], until: Date.parse(rule.until) }]
			: [],
	);
export const directIn = (agent: Agent) => passes(agent).map(({ noteId, until }) => ({ noteId, until }));

/** Without this note, and without what is over. */
const otherRules = (agent: Agent, noteId: string) => {
	const gone = new Set(passes(agent).flatMap((pass) => (pass.noteId === noteId ? pass.rule : [])));
	return (agent.may.rules ?? []).filter((rule) => !isOver(rule) && !gone.has(rule));
};

/** For the next hour it changes this note right away. Throws what to tell. */
export async function letDirect(agentId: string, noteId: string) {
	const { agents } = await told(ask<{ agents: Agent[] }>());
	const agent = agents.find(({ id }) => id === agentId);
	if (!agent) throw new Error("它已经不在了");
	const until = new Date(Date.now() + HOUR_MS).toISOString();
	const rules = [...otherRules(agent, noteId), { in: { items: [noteId] }, set: DIRECT, until }];
	await save(agent, { ...agent.may, rules });
}

export function askAgain(agent: Agent, noteId: string) {
	const { rules: _, ...rest } = agent.may;
	const rules = otherRules(agent, noteId);
	return save(agent, { ...rest, ...ruled(rules) });
}

export async function removeAgent({ id }: Agent) {
	await told(ask(`/${id}/remove`, {}));
	await loadAgents();
}

/** What it did last, the newest first. */
export const callsOf = async (id: string) => (await told(ask<{ calls: AgentCall[] }>(`/${id}/calls`))).calls;

/** How they got on with the tools, for whoever makes them. An older server does not know. */
export async function toolUse(): Promise<ToolUse[]> {
	if (!settings.get().syncServer) return [];
	try {
		return (await ask<{ uses: ToolUse[] }>("/uses")).uses;
	} catch (error) {
		if ([404, 405].includes((error as { status?: number }).status ?? 0)) return [];
		throw error;
	}
}
