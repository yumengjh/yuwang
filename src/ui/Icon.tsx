/** Line icons, drawn as section 7 of docs/float-glass-ui.md says. */
const dot = (cx: number, cy: number, r = 1.2) => <circle key={cx} cx={cx} cy={cy} r={r} fill="currentColor" stroke="none" />;
const PATHS = {
	back: <path d="M14.5 5.5 8 12l6.5 6.5" />,
	next: <path d="m9.5 6 6 6-6 6" />,
	// The button is a circle already.
	more: <>{[5.6, 12, 18.4].map((x) => dot(x, 12, 1.75))}</>,
	plus: <path d="M12 6v12M6 12h12" />,
	check: <path d="m5.5 12.5 4.2 4.3L18.5 7.5" strokeWidth="2.2" />,
	edit: <path d="M14.8 5.2 18.8 9.2 9 19l-5 1 1-5z" />,
	write: (
		<>
			<path d="M12 4.5H7.5a3 3 0 0 0-3 3v9a3 3 0 0 0 3 3h9a3 3 0 0 0 3-3V12" />
			<path d="m9.8 14.2.6-2.9 7.7-7.7a1.63 1.63 0 0 1 2.3 2.3l-7.7 7.7z" />
		</>
	),
	settings: (
		<>
			<path d="M4 8h7.5M16.5 8H20M4 16h3.5M12.5 16H20" />
			<circle cx="14" cy="8" r="2.5" />
			<circle cx="10" cy="16" r="2.5" />
		</>
	),
	stack: (
		<>
			<rect x="4" y="9.5" width="16" height="10.5" rx="3" />
			<path d="M5.8 6.6h12.4M8 3.8h8" />
		</>
	),
	move: (
		<>
			<path d="M4 8a2 2 0 0 1 2-2h3l2 2h7a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z" />
			<path d="M9 13.5h5.5M12.3 11.3l2.2 2.2-2.2 2.2" />
		</>
	),
	trash: (
		<path d="M4.5 6.5h15M9.5 6.5V5a1.2 1.2 0 0 1 1.2-1.2h2.6A1.2 1.2 0 0 1 14.5 5v1.5M6.3 6.5l.8 11.9a2 2 0 0 0 2 1.9h5.8a2 2 0 0 0 2-1.9l.8-11.9M10.2 10.2v6.3M13.8 10.2v6.3" />
	),
};
export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 24 }: { name: IconName; size?: number }) {
	return (
		<svg
			width={size}
			height={size}
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="1.7"
			strokeLinecap="round"
			strokeLinejoin="round"
			aria-hidden="true"
		>
			{PATHS[name]}
		</svg>
	);
}
