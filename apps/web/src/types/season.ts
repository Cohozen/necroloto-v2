/** Lifecycle state of a season, derived from its dates relative to now. */
export type SeasonStatus = 'upcoming' | 'open' | 'bets-open' | 'closed';

/** UI view model for a season (admin screens). Dates are ISO strings. */
export interface Season {
    id: string;
    year: number;
    name: string | null;
    openDate: string;
    betStartDate: string;
    betEndDate: string;
    closeDate: string;
    /** Derived from the dates vs. now. */
    status: SeasonStatus;
}

/** Human-readable French label for each season status. */
export const SEASON_STATUS_LABEL: Record<SeasonStatus, string> = {
    upcoming: 'À venir',
    open: 'Ouverte',
    'bets-open': 'Paris ouverts',
    closed: 'Clôturée',
};

/** Year selector of a circle's tabs: every season year, the default one and the greyed ones. */
export interface CircleYearTabs {
    years: number[];
    defaultYear: number;
    /** Season years without any bet in the circle. */
    disabledYears: number[];
}
