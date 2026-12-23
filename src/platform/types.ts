/**
 * Everything that differs between phones. Screens never ask which system they
 * run on: they use this, and src/styles/<name>.css for looks.
 */
export interface Platform {
	name: "ios" | "android" | "web";
	/** Pages can be dragged back from the left edge; Android has its own gesture. */
	edgeSwipeBack: boolean;
	/** A look of its own for the toolbar above the keyboard. */
	loadToolbarSkin?(): Promise<unknown>;
	/** The system draws the status bar: its colors have to fit the app's theme. */
	setTheme(theme: "auto" | "light" | "dark"): void;
	/** Android's back button. `goBack` says false when there is nothing to go back to. */
	onBackButton?(goBack: () => boolean): void;
}
