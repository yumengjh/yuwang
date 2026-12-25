import type { CapacitorConfig } from "@capacitor/cli";

/**
 * LIVE_URL=http://<this computer>:8900 npx cap sync
 * makes the app load the dev server, for hot reload. Notes written there stay
 * there: storage belongs to the address the page came from.
 */
const live = process.env.LIVE_URL;

const config: CapacitorConfig = {
	appId: "cn.yumg.yuwanglu",
	appName: "鱼忘",
	webDir: "dist",
	// They are ours, see ios/App/App/RemindersPlugin.swift: Capacitor would take them over.
	ios: { handleApplicationNotifications: false },
	...(live ? { server: { url: live, cleartext: true } } : {}),
};

export default config;
