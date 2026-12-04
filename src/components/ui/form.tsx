import { Select as BaseSelect } from "@base-ui/react/select";
import { CheckIcon, ChevronDownIcon } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { tv } from "tailwind-variants";

const focusRing = "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#d97757]";
const field = "h-8 rounded-[10px] bg-white/8 text-[13px] text-text shadow-[inset_0_0_0_1px_var(--hairline)]";

const input = tv({ base: [field, focusRing, "min-w-0 px-3 select-text placeholder:text-text-faint"] });

export function Input({ className, ...rest }: ComponentProps<"input">) {
	return <input className={input({ class: className })} {...rest} />;
}

const select = tv({
	slots: {
		trigger: [
			field,
			focusRing,
			"inline-flex max-w-70 min-w-0 flex-none cursor-pointer items-center gap-2 pr-1.75 pl-3 text-left select-none data-disabled:cursor-default data-disabled:opacity-70 data-popup-open:bg-white/12",
		],
		value: "min-w-0 flex-1 truncate data-placeholder:text-text-faint",
		// 20px box: lucide draws the chevron 10px wide in its middle, like the old 10×6 image.
		icon: "flex-none text-[#aaa]",
		positioner: "z-50 outline-none select-none",
		popup: [
			"group max-h-(--available-height) min-w-(--anchor-width) origin-(--transform-origin) overflow-y-auto rounded-[11px] bg-[#1c1c22] p-1 text-[13px] text-text shadow-[0_10px_32px_rgba(0,0,0,0.5),inset_0_0_0_1px_var(--hairline)] outline-none",
			"transition-[scale,opacity] duration-100 ease-out data-ending-style:scale-[0.98] data-ending-style:opacity-0 data-starting-style:scale-[0.98] data-starting-style:opacity-0",
			"data-[side=none]:data-ending-style:transition-none data-[side=none]:data-starting-style:scale-100 data-[side=none]:data-starting-style:opacity-100",
		],
		item: "grid h-7.5 cursor-pointer grid-cols-[14px_1fr] items-center gap-2 rounded-[7px] pr-3 pl-2 outline-none select-none data-disabled:cursor-default data-disabled:opacity-40 data-highlighted:bg-white/10",
		check: "col-start-1 text-text-dim",
		itemText: "col-start-2 truncate",
	},
	variants: {
		/** Inline in a list row: shorter, tighter. */
		size: {
			sm: {
				trigger: "h-6.5 gap-1.5 pr-1.25 pl-2.5 text-[12px] data-disabled:opacity-35",
				popup: "text-[12px]",
				item: "h-6.5",
			},
			md: {},
		},
	},
	defaultVariants: { size: "md" },
});

export interface SelectOption<T> {
	value: T;
	label: ReactNode;
	disabled?: boolean;
}

/**
 * A dropdown (Base UI): the popup lines the selected entry up with the
 * trigger, like a native one, but styled like the rest of the app.
 */
export function Select<T extends string | number>({
	value,
	onChange,
	options,
	placeholder,
	size,
	disabled,
	className,
	title,
	"aria-label": ariaLabel,
}: {
	/** `null`: nothing picked, the `placeholder` shows. */
	value: T | null;
	onChange: (value: T) => void;
	options: SelectOption<T>[];
	placeholder?: ReactNode;
	size?: "sm" | "md";
	disabled?: boolean;
	/** On the trigger. */
	className?: string;
	title?: string;
	"aria-label"?: string;
}) {
	const s = select({ size });
	return (
		<BaseSelect.Root
			items={options}
			value={value}
			disabled={disabled}
			onValueChange={(v) => v != null && onChange(v as T)}
		>
			<BaseSelect.Trigger className={s.trigger({ class: className })} title={title} aria-label={ariaLabel}>
				<BaseSelect.Value className={s.value()} placeholder={placeholder} />
				<BaseSelect.Icon className={s.icon()}>
					<ChevronDownIcon size={size === "sm" ? 18 : 20} strokeWidth={1.9} />
				</BaseSelect.Icon>
			</BaseSelect.Trigger>
			<BaseSelect.Portal>
				<BaseSelect.Positioner className={s.positioner()} sideOffset={4}>
					<BaseSelect.Popup className={s.popup()}>
						<BaseSelect.List>
							{options.map((o) => (
								<BaseSelect.Item key={o.value} value={o.value} disabled={o.disabled} className={s.item()}>
									<BaseSelect.ItemIndicator className={s.check()}>
										<CheckIcon size={13} strokeWidth={2.2} />
									</BaseSelect.ItemIndicator>
									<BaseSelect.ItemText className={s.itemText()}>{o.label}</BaseSelect.ItemText>
								</BaseSelect.Item>
							))}
						</BaseSelect.List>
					</BaseSelect.Popup>
				</BaseSelect.Positioner>
			</BaseSelect.Portal>
		</BaseSelect.Root>
	);
}

const numberField = tv({
	slots: {
		base: "flex h-8 flex-none items-center gap-1.5 rounded-[10px] bg-white/8 pr-3 pl-1 focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-[#d97757]",
		input:
			"h-full w-13 px-0.5 py-px text-right outline-none [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none",
		unit: "text-[13px] text-text-dim",
	},
})();

/** A whole number with its unit ("5 s", "30 min"). */
export function NumberField({ unit, ...rest }: ComponentProps<"input"> & { unit: string }) {
	return (
		<span className={numberField.base()}>
			<input type="number" className={numberField.input()} {...rest} />
			<span className={numberField.unit()}>{unit}</span>
		</span>
	);
}

const segmented = tv({
	slots: {
		base: "flex flex-none rounded-[9px] bg-white/8 p-0.5",
		option: "rounded-[7px] px-3 py-1 text-[12px] text-text-dim hover:text-text",
	},
	variants: {
		active: {
			true: { option: "bg-white/16 text-text" },
		},
	},
});

/** A few mutually exclusive options side by side. */
export function Segmented<T extends string | number>({
	options,
	value,
	onChange,
	disabled,
}: {
	options: { value: T; label: string }[];
	value: T;
	onChange: (value: T) => void;
	disabled?: boolean;
}) {
	return (
		<div className={segmented().base()}>
			{options.map((o) => (
				<button
					type="button"
					key={o.value}
					className={segmented({ active: o.value === value }).option()}
					disabled={disabled}
					onClick={() => onChange(o.value)}
				>
					{o.label}
				</button>
			))}
		</div>
	);
}
