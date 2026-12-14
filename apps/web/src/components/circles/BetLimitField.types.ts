export interface BetLimitFieldProps {
    /** Raw input text, so the field can be emptied while typing. */
    value: string;
    onChange: (value: string) => void;
    /** Greys out the row and locks the input (e.g. bets cannot be written now). */
    disabled?: boolean;
    /** Optional hint shown under the description (e.g. why the field is locked). */
    hint?: string;
    /** Flags a value outside the bounds. */
    invalid?: boolean;
}
