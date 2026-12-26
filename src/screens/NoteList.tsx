import type { ReactNode } from "react";
import { Icon, type RowAction, SwipeRow } from "@yumg/float-glass/react";
import { emojiOf } from "../data/emoji";
import { type NoteGroup, shortDate } from "../data/dates";
import { splitMatches } from "../data/search";
import type { Note, Notebook } from "../data/types";
import { countOf, useRequests } from "../editor/requests";

interface Props {
	groups: NoteGroup[];
	view?: "list" | "gallery";
	/** Where each note is, when they are from several notebooks. */
	notebooks?: Notebook[];
	/** The one that is open beside the list. */
	current?: string;
	/** Notes are being chosen: a tap adds or takes away. */
	chosen?: ReadonlySet<string> | null;
	onOpen(note: Note): void;
	actions(note: Note): RowAction[];
	lead?(note: Note): RowAction;
	/** Instead of when it was written. */
	when?(note: Note): string;
	/** Instead of how it goes on. */
	line?(note: Note): string;
	/** Words to mark. */
	query?: string;
}

const Marked = ({ text, query }: { text: string; query?: string }) =>
	query
		? splitMatches(text, query).map((piece, i) =>
				// biome-ignore lint/suspicious/noArrayIndexKey: pieces have no other name
				i % 2 ? <mark key={i}>{piece}</mark> : piece,
			)
		: text;

/** Notes as rows or as a gallery; everywhere the same. */
export function NoteList(props: Props) {
	const { groups, view = "list", notebooks, chosen, query } = props;
	const gallery = view === "gallery";
	const { changes, others } = useRequests();
	return groups.map((group) => (
		<section key={group.label}>
			{group.label ? <h2 className="ui-heading">{group.label}</h2> : null}
			<div className={gallery ? "gallery" : "ui-card"}>
				{group.notes.map((note) => {
					const home = notebooks?.find((each) => each.id === note.notebookId);
					const when = props.when?.(note) ?? shortDate(note.updatedAt);
					const count = countOf(changes.get(note.id) ?? []);
					const asks = others.some(({ item, items }) => item === note.id || items?.includes(note.id));
					const asked = count
						? `AI 改了 ${count} 处，${asks ? "也在等你回答" : "等你看"}`
						: asks
							? "AI 在等你回答"
							: "";
					const place =
						home || note.conflictOf || asked ? (
							<span className="note-home">
								{home ? (
									<>
										<span className="ui-emoji ui-small">{emojiOf(home)}</span>
										<span>{home.name}</span>
									</>
								) : null}
								{note.conflictOf ? <small>冲突副本</small> : null}
								{asked ? <small>{asked}</small> : null}
							</span>
						) : null;
					const body = gallery ? (
						<>
							<Sheet note={note} />
							<strong>{note.title}</strong>
							<time>{when}</time>
							{place}
						</>
					) : (
						<>
							<span className="note-row">
								<strong>
									<Marked text={note.title} query={query} />
								</strong>
								<span className="note-line">
									<time>{when}</time>
									<span>
										<Marked text={props.line?.(note) || note.preview || "没有更多内容"} query={query} />
									</span>
								</span>
								{place}
							</span>
							{note.thumb ? <img className="thumb" src={note.thumb} alt="" /> : null}
						</>
					);
					return chosen ? (
						<Choice key={note.id} on={chosen.has(note.id)} tile={gallery} onClick={() => props.onOpen(note)}>
							{body}
						</Choice>
					) : (
						<SwipeRow
							key={note.id}
							label={note.title}
							tile={gallery}
							current={note.id === props.current}
							onClick={() => props.onOpen(note)}
							actions={props.actions(note)}
							lead={props.lead?.(note)}
						>
							{body}
						</SwipeRow>
					);
				})}
			</div>
		</section>
	));
}

/** A note as a small page. */
function Sheet({ note }: { note: Note }) {
	const text = note.text ?? `${note.title}\n${note.preview}`;
	return (
		<span className="sheet" data-picture={note.thumb ? "" : undefined}>
			{note.thumb ? <img src={note.thumb} alt="" /> : <span>{text.slice(0, 300)}</span>}
		</span>
	);
}

function Choice(props: { on: boolean; tile: boolean; onClick(): void; children: ReactNode }) {
	const mark = (
		<span className="ui-choice">
			<Icon name="check" size={16} />
		</span>
	);
	return (
		<div className={props.tile ? "ui-swipe ui-tile" : "ui-swipe"}>
			<button
				type="button"
				className={props.tile ? "ui-tile-body" : "ui-row"}
				aria-pressed={props.on}
				onClick={props.onClick}
			>
				{mark}
				{props.children}
			</button>
		</div>
	);
}
