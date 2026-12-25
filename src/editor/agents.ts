import { VaultError, wrapKeysForAgent } from "@yumg/yueditor/sync";
import { settings } from "../data/settings";
import { createStore } from "../data/store";
import { serverOf } from "./pairing";
import { randomLetters } from "./secret";
import { explain } from "./sync";

/**
 * AI tools that may read the notes through the server. Each has a key of its
 * own, made here and shown once, and says which notebooks it may see. See
 * docs/mcp.md.
 */

/** What a key may do, as the server keeps it. */
interface Grant {
	preset: string;
	/** Missing: everything. */
	where?: { folders?: string[]; items?: string[] };
	/** A date; missing: for good. */
	expires?: string;
}

export interface Agent {
	id: string;
	name: string;
	/** How its key begins. */
	prefix: string;
	/** Seconds since 1970, as are the others. */
	made: number;
	used: number | null;
	may: Grant;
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
	| { state: "ready"; agents: Agent[] };

const store = createStore<Agents>({ state: "loading" });
export const useAgents = store.use;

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
		store.set({ state: "ready", ...(await ask<{ agents: Agent[] }>()) });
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

const within = (notebooks: string[] | null) => (notebooks ? { where: { folders: notebooks } } : {});

const MARK = "ym_";
/** More than 200 bits: the server asks for 40 characters at least. */
const LENGTH = 42;
const SHOWN = MARK.length + 6;
const DAY_MS = 86_400_000;

/**
 * The key of a new one. Only here is it whole: the server gets what it begins
 * with, its hash, and the keys of the notes wrapped with it.
 */
export async function addAgent(name: string, notebooks: string[] | null, days: number | null, password: string) {
	const { syncServer, syncKey } = settings.get();
	const key = MARK + randomLetters(LENGTH, LENGTH);
	const wrapped = await told(wrapKeysForAgent(serverOf(syncServer, syncKey), password.trim(), key));
	const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key)));
	const may: Grant = {
		preset: "read",
		...within(notebooks),
		...(days && { expires: new Date(Date.now() + days * DAY_MS).toISOString() }),
	};
	await told(
		ask("", {
			name: name.trim(),
			hash: [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join(""),
			prefix: key.slice(0, SHOWN),
			wrapped,
			may,
		}),
	);
	await loadAgents();
	return key;
}

/** Counts from its next request on. */
export async function showNotebooks({ id, may }: Agent, notebooks: string[] | null) {
	const { where: _, ...rest } = may;
	await told(ask(`/${id}`, { may: { ...rest, ...within(notebooks) } }));
	await loadAgents();
}

export async function removeAgent({ id }: Agent) {
	await told(ask(`/${id}/remove`, {}));
	await loadAgents();
}

/** What it did last, the newest first. */
export const callsOf = async (id: string) => (await told(ask<{ calls: AgentCall[] }>(`/${id}/calls`))).calls;
