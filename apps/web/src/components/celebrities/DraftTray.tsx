import { Check } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface DraftTrayProps {
    selected: number;
    total: number;
    onValidate?: () => void;
    /** Disables the validate action (e.g. empty selection or no circle). */
    disabled?: boolean;
    /** Shows a pending label while the bet is being saved. */
    saving?: boolean;
}

/** Sticky draft summary with the selection count and validate action (nl tray). */
export function DraftTray({ selected, total, onValidate, disabled, saving }: DraftTrayProps) {
    const remaining = Math.max(total - selected, 0);
    const excess = Math.max(selected - total, 0);
    let status = 'liste complète';
    if (excess > 0) status = `${excess} en trop`;
    else if (remaining > 0) status = `il reste ${remaining} choix`;
    return (
        <div className="sticky bottom-0 z-10 mx-4 mt-2 flex items-center gap-4 rounded-2xl border border-neon/40 bg-bg/85 p-3 px-4 shadow-glow-green backdrop-blur-md md:bottom-6 md:mx-8">
            <div
                className="font-display text-3xl font-extrabold leading-none text-glow-neon data-[over=true]:text-coral"
                data-over={excess > 0}
            >
                {selected}
                <span className="text-[0.62em] text-ink-3"> / {total}</span>
            </div>
            <div className="min-w-0">
                <div className="text-[13px] font-bold">Brouillon enregistré</div>
                <div className="truncate text-[11px] text-ink-3">{status}</div>
            </div>
            <div className="flex-1" />
            <Button onClick={onValidate} disabled={disabled} className="shrink-0">
                <Check size={16} strokeWidth={2.4} />{' '}
                <span className="hidden md:inline">
                    {saving ? 'Enregistrement…' : 'Valider mon pari'}
                </span>
                <span className="md:hidden">{saving ? 'Enregistrement' : 'Valider'}</span>
            </Button>
        </div>
    );
}
