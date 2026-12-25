/** Without letters that look alike, also when written by hand. */
const LETTERS = "abcdefghjkmnpqrstuvwxyz23456789";

/** So many of them that nobody can foresee, in groups: "abcd-efgh". */
export function randomLetters(count: number, group: number) {
	let out = "";
	for (let made = 0; made < count; ) {
		const [byte] = crypto.getRandomValues(new Uint8Array(1));
		if (byte >= 256 - (256 % LETTERS.length)) continue;
		if (made && made % group === 0) out += "-";
		out += LETTERS[byte % LETTERS.length];
		made++;
	}
	return out;
}
