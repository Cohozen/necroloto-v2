import { cn } from '@/lib/utils';

interface YearTabsProps {
    value: number;
    onValueChange: (year: number) => void;
    years: number[];
    /** Years shown but not selectable (e.g. no bet in the circle). The selected one never is. */
    disabledYears?: number[];
    className?: string;
}

/** Segmented year filter (nl-tabs). */
export function YearTabs({
    value,
    onValueChange,
    years,
    disabledYears = [],
    className,
}: YearTabsProps) {
    return (
        <div
            className={cn(
                'inline-flex gap-1 rounded-xl border border-line bg-surface p-1',
                className,
            )}
        >
            {years.map((year) => {
                const selected = year === value;
                const disabled = !selected && disabledYears.includes(year);
                return (
                    <button
                        key={year}
                        type="button"
                        disabled={disabled}
                        aria-pressed={selected}
                        onClick={() => onValueChange(year)}
                        className={cn(
                            'rounded-lg px-3.5 py-1.5 text-[13px] font-semibold text-ink-2 transition-colors',
                            selected && 'bg-neon text-neon-ink shadow-glow-soft',
                            !selected && !disabled && 'hover:text-ink',
                            disabled && 'cursor-not-allowed text-ink-3 opacity-50',
                        )}
                    >
                        {year}
                    </button>
                );
            })}
        </div>
    );
}
