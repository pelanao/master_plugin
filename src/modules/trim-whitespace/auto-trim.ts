import type { TrimEdit } from './trim';

/*
 * Trimming while you type: a short while after the last edit, the note is
 * trimmed. Like the Trim Whitespace plugin's auto-trim, the whitespace
 * touching a cursor is left alone, so the space or line break you just
 * typed isn't removed before you type the next word, and so is anything
 * selected.
 */

/**
 * Drop the edits that touch any of `selections` ([from, to] offsets into
 * `text`; equal for a plain cursor) or the whitespace around their ends.
 * That whitespace includes line breaks, so blank lines just added at the
 * cursor stay too.
 */
export function withoutEditsAtCursors(
	text: string,
	edits: TrimEdit[],
	selections: [number, number][],
): TrimEdit[] {
	const kept = selections.map(([from, to]): [number, number] => [
		whitespaceAround(text, from)[0],
		whitespaceAround(text, to)[1],
	]);
	return edits.filter(
		(edit) => !kept.some(([from, to]) => edit.from <= to && edit.to >= from),
	);
}

/** The run of spaces, tabs and line breaks around `offset`, as [from, to). */
function whitespaceAround(text: string, offset: number): [number, number] {
	let from = offset;
	while (from > 0 && /\s/.test(text.charAt(from - 1))) from--;
	let to = offset;
	while (to < text.length && /\s/.test(text.charAt(to))) to++;
	return [from, to];
}

interface Timers {
	set(callback: () => void, ms: number): number;
	clear(id: number): void;
}

const windowTimers: Timers = {
	set: (callback, ms) => window.setTimeout(callback, ms),
	clear: (id) => window.clearTimeout(id),
};

/**
 * Trims editors once they've had no changes for a while. Each change
 * restarts the wait, so nothing is trimmed while you keep typing.
 */
export class AutoTrimmer<E> {
	private timer: number | null = null;
	/** Changed editors, each with a check that it still shows the same note. */
	private readonly pending = new Map<E, () => boolean>();
	/** Set while trimming, so the trim's own change doesn't count as an edit. */
	private trimming = false;

	constructor(
		private readonly trim: (editor: E) => void,
		private readonly delayMs: () => number,
		private readonly timers: Timers = windowTimers,
	) {}

	/**
	 * `editor` changed. `stillValid` is asked at trim time whether it
	 * still shows the note that changed (tabs can switch notes or close).
	 */
	changed(editor: E, stillValid: () => boolean): void {
		if (this.trimming) return;
		this.pending.set(editor, stillValid);
		if (this.timer !== null) this.timers.clear(this.timer);
		this.timer = this.timers.set(() => this.run(), this.delayMs());
	}

	/** Forget pending trims (the module turned off). */
	cancel(): void {
		if (this.timer !== null) this.timers.clear(this.timer);
		this.timer = null;
		this.pending.clear();
	}

	private run(): void {
		this.timer = null;
		const due = [...this.pending];
		this.pending.clear();
		this.trimming = true;
		try {
			for (const [editor, stillValid] of due) {
				if (!stillValid()) continue;
				try {
					this.trim(editor);
				} catch (error) {
					console.error('Master plugin: trimming while typing failed', error);
				}
			}
		} finally {
			this.trimming = false;
		}
	}
}
