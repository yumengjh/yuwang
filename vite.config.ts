import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { build, defineConfig, type Plugin } from "vite";
import pkg from "./package.json" with { type: "json" };

/** src/app/early.ts as one short script in the page: it runs before any file of the app is there. */
function earlyScript(): Plugin {
	let made: Promise<string> | undefined;
	const make = async () => {
		const result = await build({
			configFile: false,
			logLevel: "warn",
			publicDir: false,
			build: {
				write: false,
				target: ["es2022", "safari16", "chrome95"],
				lib: { entry: fileURLToPath(new URL("./src/app/early.ts", import.meta.url)), formats: ["iife"], name: "early" },
			},
		});
		const [output] = Array.isArray(result) ? result : [result];
		if (!("output" in output)) throw new Error("Nothing was built");
		// It must not end the element that it is in.
		return output.output[0].code.replace(/<\/(script)/gi, "<\\/$1");
	};
	return {
		name: "early-script",
		async transformIndexHtml() {
			made ??= make();
			return [{ tag: "script", children: await made, injectTo: "body-prepend" }];
		},
	};
}

export default defineConfig({
	plugins: [react(), earlyScript()],
	define: { __APP_VERSION__: JSON.stringify(pkg.version) },
	build: { target: ["es2022", "safari16", "chrome111"], chunkSizeWarningLimit: 1500 },
});
