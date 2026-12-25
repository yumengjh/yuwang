import { applyBlockChanges, type EditorChange } from "@yumg/yueditor/core";
import {
	type Block,
	createHttpSync,
	createVaultCodec,
	type HttpSyncOptions,
	type SyncTarget,
	type VaultKeys,
} from "@yumg/yueditor/sync";
import { randomLetters } from "./secret";

/**
 * What both sides of a note that is open elsewhere have in common: the code,
 * and how to reach the copy on the server. See docs/write-elsewhere.md.
 */

/* ---------------------------------- code --------------------------------- */

export const makeCode = () => randomLetters(8, 4);

type Bytes = Uint8Array<ArrayBuffer>;
const utf8 = (text: string) => new TextEncoder().encode(text) as Bytes;
const ITERATIONS = 600_000;
const NONCE = 12;

/** What the server finds it by, and what the password is sealed with. The server gets only the first. */
async function fromCode(code: string) {
	const { subtle } = crypto;
	const typed = utf8(code.toLowerCase().replace(/[^a-z0-9]/g, ""));
	const secret = await subtle.importKey("raw", typed, "PBKDF2", false, ["deriveBits"]);
	const salt = utf8("yuwang pair 1");
	const slow = await subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: ITERATIONS }, secret, 256);
	const main = await subtle.importKey("raw", slow, "HKDF", false, ["deriveBits", "deriveKey"]);
	const as = (info: string) => ({ name: "HKDF", hash: "SHA-256", salt: new Uint8Array(), info: utf8(info) });
	const name = new Uint8Array(await subtle.deriveBits(as("name"), main, 256));
	return {
		name: [...name].map((byte) => byte.toString(16).padStart(2, "0")).join(""),
		key: await subtle.deriveKey(as("seal"), main, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]),
	};
}

export async function sealWith(code: string, password: string) {
	const { name, key } = await fromCode(code);
	const iv = crypto.getRandomValues(new Uint8Array(NONCE));
	const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, utf8(password)));
	return { name, sealed: btoa(String.fromCharCode(...iv, ...sealed)) };
}

export async function openWith(code: string) {
	const { name, key } = await fromCode(code);
	return {
		name,
		async open(sealed: string) {
			const bytes = Uint8Array.from(atob(sealed), (letter) => letter.charCodeAt(0));
			const iv = bytes.subarray(0, NONCE);
			return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, bytes.subarray(NONCE)));
		},
	};
}

/* --------------------------------- server -------------------------------- */

export class ShareError extends Error {
	/** `status`: 0 when there was no answer. */
	constructor(readonly status: number) {
		super(`The server said ${status}`);
	}
}

/** How a note that is open elsewhere stands. */
export interface ShareState {
	/** Seconds. */
	left: number;
	writes: boolean;
	/** A code waits to be used. */
	code: boolean;
	guest: "none" | "here" | "away";
	/** Another number whenever the copy changed. */
	rev: number;
}

const PATIENCE_MS = 15_000;

/** Ask for something at `/api/share`: with a body to change something, or how it stands. */
export async function askShare<T = ShareState>(
	address: string,
	key: string | null,
	path = "",
	body?: object,
	init?: RequestInit,
): Promise<T> {
	const gone = () => {
		throw new ShareError(0);
	};
	const response = await fetch(`${address}/api/share${path}`, {
		method: body ? "POST" : "GET",
		headers: key ? { authorization: `Bearer ${key}` } : {},
		body: body && JSON.stringify(body),
		signal: AbortSignal.timeout?.(PATIENCE_MS),
		...init,
	}).catch(gone);
	if (!response.ok) throw new ShareError(response.status);
	return response.json().catch(gone);
}

export const serverOf = (address: string, key: string) => ({
	url: `${address}/api/sync`,
	headers: { authorization: `Bearer ${key}` },
});

/** Two people look at the same: more often than between one's own devices. */
export const PULL_MS = 3000;

/** The copy of the note on the server, for an editor or `held()`. */
export const followCopy = (
	address: string,
	key: string,
	keys: VaultKeys,
	options: Pick<HttpSyncOptions, "initial" | "kv" | "persist" | "pullInterval">,
) => {
	const server = serverOf(address, key);
	return createHttpSync({ ...server, docId: "note", codec: createVaultCodec({ ...server, keys }), ...options });
};

/** A document that no editor has open. */
export function held(blocks: Block[]): SyncTarget {
	const listeners = new Set<(change: EditorChange) => void>();
	let revision = 0;
	const target = {
		state: { blocks },
		subscribeChanges(listener: (change: EditorChange) => void) {
			listeners.add(listener);
			return () => void listeners.delete(listener);
		},
		applyRemote(changes: Parameters<SyncTarget["applyRemote"]>[0]) {
			if (changes.length) change(applyBlockChanges(target.state.blocks, changes), "remote");
		},
		load: (next: Block[]) => change(next, "load"),
	};
	function change(next: Block[], origin: EditorChange["origin"]) {
		target.state = { blocks: next };
		revision++;
		for (const listener of [...listeners]) listener({ revision, origin });
	}
	return target;
}
