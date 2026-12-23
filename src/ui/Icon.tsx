const PATHS = {
	back: "M15 5l-7 7 7 7",
	next: "M9 5l7 7-7 7",
	more: "M5.5 12h.01M12 12h.01M18.5 12h.01",
	done: "M5 12.5l4.5 4.5L19 7.5",
	write: "M12 20h8M16.2 4.3a2.12 2.12 0 0 1 3 3L8 18.5l-4 1 1-4z",
	settings: "M4 7h9M17 7h3M4 17h3M11 17h9M13 7a2 2 0 1 0 4 0 2 2 0 1 0-4 0M7 17a2 2 0 1 0 4 0 2 2 0 1 0-4 0",
	addBook: "M19 11V5.5A1.5 1.5 0 0 0 17.5 4H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h5M5 16.5A2 2 0 0 1 7 15h6M18 15v6M15 18h6",
	book: "M5 18V6a2 2 0 0 1 2-2h12v13H7a2 2 0 0 0-2 2 1 1 0 0 0 1 1h13M9 8h6",
	stack: "M4 8.5l8-4 8 4-8 4zM4 12.5l8 4 8-4M4 16.5l8 4 8-4",
	move: "M4 7.5A1.5 1.5 0 0 1 5.5 6H9l2 2h7.5A1.5 1.5 0 0 1 20 9.5V17a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17zM9.5 13.2h5M12.5 11l2.2 2.2-2.2 2.2",
	trash: "M4.5 7h15M9.5 7V4.5h5V7M6.5 7l.8 12.5h9.4L17.5 7M10 11v5M14 11v5",
	edit: "M16.2 4.3a2.12 2.12 0 0 1 3 3L8 18.5l-4 1 1-4z",
	sort: "M7 5v14M4 16l3 3 3-3M13 7h7M13 12h5M13 17h3",
} as const;
export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 24 }: { name: IconName; size?: number }) {
	return (
		<svg
			width={size}
			height={size}
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth={name === "more" ? 2.6 : 1.8}
			strokeLinecap="round"
			strokeLinejoin="round"
			aria-hidden="true"
		>
			<path d={PATHS[name]} />
		</svg>
	);
}
