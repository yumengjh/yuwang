import { type FormEvent, type PointerEvent, useEffect, useLayoutEffect, useRef, useState } from "react";
import { type Anchor, Confirm, from, Icon, IconButton, Menu, Popover, Screen, toast } from "@yumg/float-glass/react";
import { closeOverlay, showOverlay, usePage } from "../app/router";
import {
	addPack,
	deletePack,
	deleteSticker,
	loadStickers,
	movePack,
	moveSticker,
	renamePack,
	renameSticker,
	type ShownPack,
	type ShownSticker,
	useStickers,
	withMoved,
} from "../data/stickers";
import { makeStickers } from "../editor/stickers";

const LONG_PRESS_MS = 350;
/** Farther than this a finger is scrolling. */
const SLOP = 8;

/* ------------------------------- popovers ------------------------------ */

function NamePanel(props: { anchor: Anchor; label: string; name: string; onName(name: string): void }) {
	const [name, setName] = useState(props.name);
	const input = useRef<HTMLInputElement>(null);
	useEffect(() => input.current?.focus(), []);
	const clean = name.trim();
	const submit = (e: FormEvent) => {
		e.preventDefault();
		if (clean) closeOverlay(() => props.onName(clean));
	};
	return (
		<Popover anchor={props.anchor} label={props.label}>
			<form className="ui-panel" onSubmit={submit}>
				<div className="ui-panel-row">
					<input
						ref={input}
						value={name}
						maxLength={30}
						placeholder={props.label}
						aria-label={props.label}
						enterKeyHint="done"
						onChange={(e) => setName(e.target.value)}
					/>
					<button type="submit" className="ui-btn" aria-label="完成" title="完成" disabled={!clean}>
						<Icon name="check" />
					</button>
				</div>
			</form>
		</Popover>
	);
}
const askName = (anchor: Anchor, label: string, name: string, onName: (name: string) => void) =>
	showOverlay(<NamePanel anchor={anchor} label={label} name={name} onName={onName} />);

function askDeletePack(pack: ShownPack) {
	if (!pack.stickers.length) return closeOverlay(() => deletePack(pack.id));
	showOverlay(
		<Confirm
			title={`删除“${pack.name}”？`}
			text={`里面的 ${pack.stickers.length} 张贴纸会一起删除，无法恢复。已经放进笔记的贴纸还在。`}
			action="删除"
			onAction={() => deletePack(pack.id)}
		/>,
		{ modal: true },
	);
}

function packMenu(anchor: Anchor, pack: ShownPack, packs: ShownPack[]) {
	const at = packs.indexOf(pack);
	showOverlay(
		<Menu
			anchor={anchor}
			label={pack.name}
			groups={[
				[
					{
						label: "重命名…",
						icon: "edit",
						opens: true,
						run: () => askName(anchor, "贴纸包名称", pack.name, (name) => renamePack(pack.id, name)),
					},
					{ label: "上移", icon: "up", disabled: at === 0, run: () => movePack(pack.id, -1) },
					{ label: "下移", icon: "down", disabled: at === packs.length - 1, run: () => movePack(pack.id, 1) },
				],
				[{ label: "删除贴纸包…", icon: "trash", danger: true, opens: true, run: () => askDeletePack(pack) }],
			]}
		/>,
	);
}

function stickerMenu(anchor: Anchor, sticker: ShownSticker, packs: ShownPack[]) {
	const home = packs.find((pack) => pack.stickers.includes(sticker));
	const pickPack = () =>
		showOverlay(
			<Menu
				anchor={anchor}
				label="移到贴纸包"
				groups={[
					packs.map((pack) => ({
						label: pack.name,
						checked: pack === home,
						run: () => {
							if (pack !== home) moveSticker(sticker.id, pack.id);
						},
					})),
				]}
			/>,
		);
	showOverlay(
		<Menu
			anchor={anchor}
			label={sticker.name || "贴纸"}
			head={
				<div className="sticker-head">
					<img src={sticker.src} alt="" />
					<span>{sticker.name}</span>
				</div>
			}
			groups={[
				[
					{
						label: "重命名…",
						icon: "edit",
						opens: true,
						run: () => askName(anchor, "贴纸名称", sticker.name, (name) => renameSticker(sticker.id, name)),
					},
					...(packs.length > 1
						? [{ label: "移到其他贴纸包…", icon: "move" as const, opens: true, run: pickPack }]
						: []),
				],
				[{ label: "删除", icon: "trash", danger: true, run: () => deleteSticker(sticker.id) }],
			]}
		/>,
	);
}

/* -------------------------------- screen ------------------------------- */

/** The user's stickers, in packs. A tap has the menu; holding one moves it. */
export function Stickers() {
	const kept = useStickers();
	const { onBack } = usePage();
	const [failed, setFailed] = useState(false);
	const picker = useRef<HTMLInputElement>(null);
	const target = useRef<string | undefined>(undefined);
	const load = () => {
		setFailed(false);
		loadStickers().catch((error) => {
			console.error(error);
			setFailed(true);
		});
	};
	useEffect(load, []);
	const { packs, root, lifted, ghost, onDown } = useSorting(kept);

	const add = (packId?: string) => {
		target.current = packId;
		picker.current?.click();
	};
	const onFiles = async (input: HTMLInputElement) => {
		const files = [...(input.files ?? [])];
		// The same file can be chosen again.
		input.value = "";
		if (!files.length) return;
		try {
			await makeStickers(files, target.current);
		} catch (error) {
			console.error(error);
			toast("没有添加成功，请再试一次");
		}
	};

	return (
		<Screen
			title="我的贴纸"
			onBack={onBack}
			actions={
				<IconButton
					icon="plus"
					label="新建贴纸包"
					disabled={!packs}
					onClick={(button) => askName(from(button), "贴纸包名称", "", addPack)}
				/>
			}
		>
			<input ref={picker} type="file" accept="image/*" multiple hidden onChange={(e) => void onFiles(e.currentTarget)} />
			{failed ? (
				<div className="empty">
					<p>贴纸没有读出来</p>
					<button type="button" className="ui-done" onClick={load}>
						重试
					</button>
				</div>
			) : null}
			{packs && !packs.length ? (
				<div className="empty">
					<p>把图片和动图做成自己的贴纸</p>
					<button type="button" className="ui-done" onClick={() => add()}>
						添加贴纸
					</button>
				</div>
			) : null}
			<div ref={root} data-sorting={lifted ? "" : undefined}>
				{packs?.map((pack) => (
					<section key={pack.id}>
						<div className="ui-heading-row">
							<h2 className="ui-heading">{pack.name}</h2>
							<button
								type="button"
								className="ui-btn"
								aria-label={`${pack.name}：更多`}
								title="更多"
								aria-haspopup="menu"
								onClick={(e) => packMenu(from(e.currentTarget), pack, packs)}
							>
								<Icon name="more" size={20} />
							</button>
						</div>
						<div className="ui-card stickers" data-pack={pack.id}>
							{pack.stickers.map((sticker) => (
								<button
									key={sticker.id}
									type="button"
									className="sticker-tile"
									data-sticker={sticker.id}
									data-lifted={lifted === sticker.id ? "" : undefined}
									aria-label={sticker.name || "贴纸"}
									onPointerDown={(e) => onDown(e, sticker)}
									onContextMenu={(e) => e.preventDefault()}
									aria-haspopup="menu"
									onClick={(e) => stickerMenu(from(e.currentTarget), sticker, packs)}
								>
									<img src={sticker.src} alt="" draggable={false} />
								</button>
							))}
							<button
								type="button"
								className="sticker-tile add"
								aria-label={`添加到${pack.name}`}
								title="添加贴纸"
								onClick={() => add(pack.id)}
							>
								<Icon name="plus" />
							</button>
						</div>
					</section>
				))}
			</div>
			{packs?.some((pack) => pack.stickers.length) ? <p className="ui-hint">按住一张贴纸可以拖动，换位置或换贴纸包。</p> : null}
			{ghost}
		</Screen>
	);
}

/** The pack at a height, or the one closest to it. */
function nearestCard(root: HTMLElement | null, y: number) {
	let found: HTMLElement | undefined;
	let least = Number.POSITIVE_INFINITY;
	for (const card of root?.querySelectorAll<HTMLElement>("[data-pack]") ?? []) {
		const { top, bottom } = card.getBoundingClientRect();
		const away = Math.max(top - y, y - bottom, 0);
		if (away >= least) continue;
		least = away;
		found = card;
	}
	return found;
}
/**
 * The cell closest to a point. Not what is under the finger: there are gaps
 * between the cells, and stickers on their way to a new one.
 */
function nearestCell(card: HTMLElement, at: { x: number; y: number }) {
	const { left, top } = card.getBoundingClientRect();
	const away = [...card.children].map((cell) => {
		const { offsetLeft: x, offsetTop: y, offsetWidth: w, offsetHeight: h } = cell as HTMLElement;
		return Math.hypot(left + x + w / 2 - at.x, top + y + h / 2 - at.y);
	});
	return away.indexOf(Math.min(...away));
}

/** Holding a sticker lifts it; the others make room as it moves. */
function useSorting(kept: ShownPack[] | null) {
	const root = useRef<HTMLDivElement>(null);
	const ghost = useRef<HTMLImageElement>(null);
	/** The packs while one is moved: written when it is put down. */
	const [now, setNow] = useState<{ packs: ShownPack[]; sticker: ShownSticker; x: number; y: number } | null>(null);
	const packs = now?.packs ?? kept;
	const latest = useRef(now);
	latest.current = now;
	const stop = useRef<(() => void) | null>(null);
	useEffect(() => () => stop.current?.(), []);

	// Neither scrolling nor going back a page while one is moved. It listens all
	// the time: browsers settle at the first touch whether a page may do this.
	const onTouchMove = useRef((e: TouchEvent) => {
		if (!latest.current) return;
		e.preventDefault();
		e.stopPropagation();
	}).current;
	useEffect(() => {
		const el = root.current;
		el?.addEventListener("touchmove", onTouchMove, { passive: false });
		return () => el?.removeEventListener("touchmove", onTouchMove);
	}, [onTouchMove]);

	// Slide to the new places instead of jumping.
	const places = useRef(new Map<string, DOMRect>());
	useLayoutEffect(() => {
		const tiles = root.current?.querySelectorAll<HTMLElement>("[data-sticker]") ?? [];
		const before = places.current;
		places.current = new Map();
		if (!now) return;
		const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
		for (const tile of tiles) {
			const id = tile.dataset.sticker as string;
			const box = tile.getBoundingClientRect();
			places.current.set(id, box);
			const old = before.get(id);
			if (still || !old || (old.x === box.x && old.y === box.y)) continue;
			tile.animate([{ transform: `translate(${old.x - box.x}px, ${old.y - box.y}px)` }, { transform: "none" }], {
				duration: 220,
				easing: "cubic-bezier(0.2, 0.9, 0.25, 1)",
			});
		}
	}, [now]);

	const onDown = (e: PointerEvent<HTMLButtonElement>, sticker: ShownSticker) => {
		if (e.button !== 0 || !kept || stop.current) return;
		const { pointerId, clientX, clientY } = e;
		const tile = e.currentTarget;
		const scroller = tile.closest<HTMLElement>(".ui-scroll");
		let at = { x: clientX, y: clientY };
		let lifted = false;
		let frame = 0;

		const place = () => {
			if (ghost.current) ghost.current.style.transform = `translate(${at.x}px, ${at.y}px) translate(-50%, -60%) scale(1.15)`;
			const state = latest.current;
			const card = nearestCard(root.current, at.y);
			const pack = state?.packs.find((each) => each.id === card?.dataset.pack);
			if (!state || !card || !pack) return;
			const from = pack.stickers.indexOf(sticker);
			const index = Math.min(nearestCell(card, at), pack.stickers.length - (from < 0 ? 0 : 1));
			if (index === from) return;
			const next = { ...state, packs: withMoved(state.packs, sticker.id, pack.id, index) };
			latest.current = next;
			setNow(next);
		};
		/** Held near an end of the screen, the page goes on. */
		const follow = () => {
			frame = requestAnimationFrame(follow);
			const edge = 90;
			const by = at.y < edge ? at.y - edge : Math.max(0, at.y - window.innerHeight + edge);
			if (!scroller || !by) return;
			const before = scroller.scrollTop;
			scroller.scrollTop += by / 8;
			if (scroller.scrollTop !== before) place();
		};
		const lift = () => {
			lifted = true;
			// In another pack it is another button, and this one is gone. The finger
			// stays with what remains, and the touch with the button it began on.
			root.current?.setPointerCapture(pointerId);
			tile.addEventListener("touchmove", onTouchMove, { passive: false });
			const next = { packs: kept, sticker, ...at };
			latest.current = next;
			setNow(next);
			frame = requestAnimationFrame(follow);
		};
		const press = window.setTimeout(lift, LONG_PRESS_MS);

		const onMove = (ev: globalThis.PointerEvent) => {
			if (ev.pointerId !== pointerId) return;
			at = { x: ev.clientX, y: ev.clientY };
			if (lifted) return place();
			if (Math.hypot(at.x - clientX, at.y - clientY) <= SLOP) return;
			// A mouse has a wheel for scrolling: it drags at once.
			if (ev.pointerType === "mouse") {
				window.clearTimeout(press);
				lift();
			} else finish();
		};
		// The click that ends a move opens no menu.
		const onClick = (ev: MouseEvent) => {
			ev.preventDefault();
			ev.stopPropagation();
		};
		const finish = () => {
			window.clearTimeout(press);
			cancelAnimationFrame(frame);
			window.removeEventListener("pointermove", onMove);
			window.removeEventListener("pointerup", onUp);
			window.removeEventListener("pointercancel", onUp);
			// Its own click still comes.
			window.setTimeout(() => window.removeEventListener("click", onClick, true));
			stop.current = null;
			latest.current = null;
			setNow(null);
		};
		const onUp = (ev: globalThis.PointerEvent) => {
			if (ev.pointerId !== pointerId) return;
			const state = latest.current;
			if (lifted) window.addEventListener("click", onClick, true);
			finish();
			if (!state || ev.type !== "pointerup" || state.packs === kept) return;
			const pack = state.packs.find((each) => each.stickers.includes(sticker));
			if (pack) moveSticker(sticker.id, pack.id, pack.stickers.indexOf(sticker));
		};
		window.addEventListener("pointermove", onMove);
		window.addEventListener("pointerup", onUp);
		window.addEventListener("pointercancel", onUp);
		stop.current = finish;
	};

	return {
		packs,
		root,
		lifted: now?.sticker.id,
		onDown,
		ghost: now ? (
			<img
				ref={ghost}
				className="sticker-ghost"
				src={now.sticker.src}
				alt=""
				style={{ transform: `translate(${now.x}px, ${now.y}px) translate(-50%, -60%) scale(1.15)` }}
			/>
		) : null,
	};
}
