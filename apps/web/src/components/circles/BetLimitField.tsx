import { ListOrdered } from 'lucide-react';
import { MAX_BET_CELEBRITIES, MIN_BET_CELEBRITIES } from '@/lib/circles/betLimit';
import type { BetLimitFieldProps } from './BetLimitField.types';

/** Season-setting row for the most celebrities a bet of the circle may list. */
export function BetLimitField({ value, onChange, disabled, hint, invalid }: BetLimitFieldProps) {
    return (
        <label
            className="flex items-center gap-3.5 rounded-[13px] border border-line bg-surface p-3.5 data-[disabled=true]:opacity-55"
            data-disabled={disabled}
        >
            <span className="flex size-[38px] shrink-0 items-center justify-center rounded-[11px] border border-neon/25 bg-neon/10 text-neon">
                <ListOrdered size={19} />
            </span>
            <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold">Célébrités par pari</div>
                <div className="mt-0.5 text-xs text-ink-3">
                    Nombre maximum de célébrités dans un pari, de {MIN_BET_CELEBRITIES} à{' '}
                    {MAX_BET_CELEBRITIES}
                </div>
                {hint && <div className="mt-1 text-[11px] font-medium text-ink-3">{hint}</div>}
            </div>
            <input
                type="number"
                inputMode="numeric"
                min={MIN_BET_CELEBRITIES}
                max={MAX_BET_CELEBRITIES}
                step={1}
                value={value}
                onChange={(e) => onChange(e.target.value)}
                disabled={disabled}
                aria-invalid={invalid}
                className="h-10 w-[72px] shrink-0 rounded-[10px] border border-line-2 bg-surface-2 px-2.5 text-center font-mono text-[15px] text-ink outline-none transition-colors focus:border-neon/50 focus:ring-2 focus:ring-neon/30 aria-[invalid=true]:border-coral"
            />
        </label>
    );
}
