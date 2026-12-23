/** One of a few: the chosen one is the raised cell. */
export function Segments<T extends string>(props: {
	label: string;
	value: T;
	options: readonly (readonly [T, string])[];
	onChange(value: T): void;
}) {
	return (
		<div className="ui-segments" role="group" aria-label={props.label}>
			{props.options.map(([value, label]) => (
				<button
					key={value}
					type="button"
					className="ui-segment"
					aria-pressed={value === props.value}
					onClick={() => props.onChange(value)}
				>
					{label}
				</button>
			))}
		</div>
	);
}
