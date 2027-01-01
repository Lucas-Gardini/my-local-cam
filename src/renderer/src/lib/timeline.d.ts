/** In seconds since the midnight of the day. */
export interface Period {
	from: number;
	to: number;
}
export const WHOLE_DAY: Period;
export function isWholeDay(view: Period): boolean;
export function periodsOf(segments: Period[]): Period[];
export function fit(periods: Period[], at?: number | null): Period;
export function zoom(view: Period, factor: number, at: number): Period;
export function pan(view: Period, seconds: number): Period;
export function focusOf(view: Period, periods: Period[], at: number | null): number;
export function follow(view: Period, before: number | null, at: number | null): Period;
export function timeAt(view: Period, fraction: number): number;
export function percent(view: Period, at: number): number;
export function place(view: Period, period: Period): { left: number; width: number } | null;
export function draw<T extends Period>(segments: T[], view: Period, width: number): { left: number; width: number; segment: T }[];
export function ticks(view: Period, width: number): { at: number; left: number; label: string }[];
export function summary(periods: Period[]): { from: string; to: string; pieces: number } | null;
export function arrowStep(view: Period): number;
export function bindGestures(node: HTMLElement, options: { view(): Period; change(view: Period): void }): () => void;
