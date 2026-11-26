/*
 * Works out which whitespace to remove from a note. Pure text logic, no
 * Obsidian parts, so it can be tested on its own.
 *
 * Instead of returning a new copy of the whole note, it returns the small
 * edits to make. Applying those keeps the cursor, folds and scroll
 * position, and the undo history gets one step that only touches the
 * trimmed spots.
 */

export interface TrimOptions {
	/** Remove spaces at the end of each line. */
	trailingSpaces: boolean;
	/** Remove tabs at the end of each line. */
	trailingTabs: boolean;
	/** Remove empty lines (and other whitespace) at the end of the note. */
	trailingLines: boolean;
	/** Line breaks to leave at the very end when `trailingLines` is on. */
	trailingLinesToKeep: number;
	/**
	 * Remove spaces from each line's indentation, also between or after
	 * tabs. Tabs are kept.
	 */
	leadingSpaces: boolean;
	/** Turn each run of `spacesPerTab` spaces in the indentation into a tab. */
	leadingSpacesToTabs: boolean;
	spacesPerTab: number;
	/** Turn runs of spaces between words into one space. */
	multipleSpaces: boolean;
	/** Turn runs of tabs between words into one tab. */
	multipleTabs: boolean;
	/** Turn runs of blank lines into one blank line. */
	multipleLines: boolean;
	/** Remove blank lines between two list items. */
	listGaps: boolean;
	/** Leave lines inside fenced code blocks (``` or ~~~) untouched. */
	preserveCodeBlocks: boolean;
}

/** Replace the text from offset `from` up to `to` with `text`. */
export interface TrimEdit {
	from: number;
	to: number;
	text: string;
}

/**
 * Start of a code fence. Allows the fence to sit in a blockquote or list
 * item (`> ```` or `- ````). Matching more lines than strictly needed is
 * the safe side: a line taken for code is just left alone.
 */
const FENCE = /^[ \t]*(?:>[ \t]*)*(?:(?:[-+*]|\d+[.)])[ \t]+)?(`{3,}|~{3,})(.*)$/;

/**
 * A list item with nothing written yet (`- `, `1. `, `- [ ] `, also in a
 * quote). Its trailing whitespace starts with the one character after the
 * marker, which is kept: without it, `-` is no longer a list item.
 */
const EMPTY_LIST_ITEM = /^[ \t]*(?:>[ \t]*)*(?:[-+*]|\d+[.)])(?:[ \t]+\[.\])?(?=[ \t]+$)/;

/** A list item (`- `, `1. `), indented or not. */
const LIST_ITEM = /^[ \t]*(?:[-+*]|\d+[.)])(?:[ \t]|$)/;

/**
 * What a line is, which decides the rules that apply to it:
 * - `code`: inside a fenced code block, left alone;
 * - `protected`: a fence line or YAML frontmatter (properties), where
 *   indentation and spacing can matter, so only trailing whitespace goes;
 * - `text`: everything else, where every rule applies.
 */
type LineKind = 'code' | 'protected' | 'text';

/** The edits that trim `text`, in document order and never overlapping. */
export function findTrimEdits(text: string, options: TrimOptions): TrimEdit[] {
	const edits: TrimEdit[] = [];
	const trailing = trailingRun(options.trailingSpaces, options.trailingTabs);
	const blanks = new BlankRun(edits, options.multipleLines, options.listGaps);

	// Lines inside an open fence: the fence's character and length.
	let fence: Fence | null = null;
	let inFrontmatter = false;
	let lineStart = 0;

	while (lineStart <= text.length) {
		const newline = text.indexOf('\n', lineStart);
		const lineEnd = newline === -1 ? text.length : newline;
		const line = text.slice(lineStart, lineEnd);

		let kind: LineKind = 'text';
		if (lineStart === 0 && line === '---') {
			inFrontmatter = true;
			kind = 'protected';
		} else if (inFrontmatter) {
			if (line === '---' || line === '...') inFrontmatter = false;
			kind = 'protected';
		} else if (options.preserveCodeBlocks) {
			const wasOpen = fence !== null;
			fence = nextFenceState(fence, line);
			if (wasOpen && fence !== null) kind = 'code';
			else if (wasOpen || fence !== null) kind = 'protected';
		}

		if (kind === 'text' && /^[ \t]*$/.test(line)) {
			// Blank line: remove what the leading and trailing rules allow.
			let kept = trailing ? line.replace(trailing, '') : line;
			kept = kept.replace(/ +/g, (spaces) => indentSpaces(spaces, options));
			blanks.add(
				lineStart,
				lineEnd,
				kept === line ? null : { from: lineStart, to: lineEnd, text: kept },
			);
		} else {
			blanks.end(kind === 'text' ? line : null);
			if (kind === 'text') {
				edits.push(...lineEdits(line, lineStart, trailing, options));
			} else if (kind === 'protected' && trailing) {
				const edit = trailingEdit(line, lineStart, trailing);
				if (edit) edits.push(edit);
			}
		}

		if (newline === -1) break;
		lineStart = newline + 1;
	}
	blanks.end(null);

	// A note that ends inside an unclosed fence ends with code: leave it.
	if (!options.trailingLines || fence !== null) return edits;
	return withEndTrimmed(text, edits, options.trailingLinesToKeep);
}

/** Apply `edits` (as found by `findTrimEdits`) to `text`. */
export function applyTrimEdits(text: string, edits: TrimEdit[]): string {
	let result = '';
	let at = 0;
	for (const edit of edits) {
		result += text.slice(at, edit.from) + edit.text;
		at = edit.to;
	}
	return result + text.slice(at);
}

/** A run of spaces, tabs or both at the end of a line. */
function trailingRun(spaces: boolean, tabs: boolean): RegExp | null {
	if (spaces && tabs) return /[ \t]+$/;
	if (spaces) return / +$/;
	if (tabs) return /\t+$/;
	return null;
}

function trailingEdit(line: string, lineStart: number, trailing: RegExp): TrimEdit | null {
	const keptLength = Math.max(line.replace(trailing, '').length, emptyItemLength(line));
	if (keptLength === line.length) return null;
	return { from: lineStart + keptLength, to: lineStart + line.length, text: '' };
}

/** For an empty list item, its length up to and with the space after the marker; else 0. */
function emptyItemLength(line: string): number {
	const marker = EMPTY_LIST_ITEM.exec(line)?.[0];
	return marker === undefined ? 0 : marker.length + 1;
}

/** Edits for a line with visible text: start, middle, then end. */
function lineEdits(
	line: string,
	lineStart: number,
	trailing: RegExp | null,
	options: TrimOptions,
): TrimEdit[] {
	const edits: TrimEdit[] = [];

	const indent = /^[ \t]*/.exec(line)?.[0] ?? '';
	edits.push(...indentSpaceEdits(indent, lineStart, options));

	if (options.multipleSpaces || options.multipleTabs) {
		edits.push(...collapseEdits(line, lineStart, options));
	}

	const end = trailing ? trailingEdit(line, lineStart, trailing) : null;
	if (end) edits.push(end);
	return edits;
}

/**
 * Edits for each run of spaces in `indent`, keeping its tabs. With trim
 * leading spaces on, `\t  text` becomes `\ttext`, ` \t text` becomes `\ttext`.
 */
function indentSpaceEdits(indent: string, lineStart: number, options: TrimOptions): TrimEdit[] {
	const edits: TrimEdit[] = [];
	for (const match of indent.matchAll(/ +/g)) {
		const text = indentSpaces(match[0], options);
		const from = lineStart + match.index;
		if (text !== match[0]) edits.push({ from, to: from + match[0].length, text });
	}
	return edits;
}

/** What a run of indentation spaces becomes: tabs first, then leftover spaces trimmed. */
function indentSpaces(spaces: string, options: TrimOptions): string {
	const perTab = options.spacesPerTab;
	const tabs = options.leadingSpacesToTabs ? Math.floor(spaces.length / perTab) : 0;
	const rest = spaces.length - tabs * perTab;
	return '\t'.repeat(tabs) + (options.leadingSpaces ? '' : ' '.repeat(rest));
}

/**
 * Shorten runs of two or more spaces (or tabs) to one, but only between
 * visible characters: not indentation, not padding next to a table's `|`,
 * and not inside inline `code`.
 */
function collapseEdits(line: string, lineStart: number, options: TrimOptions): TrimEdit[] {
	const pattern =
		options.multipleSpaces && options.multipleTabs
			? / {2,}|\t{2,}/g
			: options.multipleSpaces
				? / {2,}/g
				: /\t{2,}/g;
	const spans = inlineCodeSpans(line);
	const edits: TrimEdit[] = [];

	for (const match of line.matchAll(pattern)) {
		const start = match.index;
		const end = start + match[0].length;
		const before = line.charAt(start - 1);
		const after = line.charAt(end);
		if (!isWordChar(before) || !isWordChar(after)) continue;
		if (spans.some(([from, to]) => start >= from && start < to)) continue;
		edits.push({ from: lineStart + start + 1, to: lineStart + end, text: '' });
	}
	return edits;
}

/** A visible character that isn't a table border. Empty means line edge. */
function isWordChar(char: string): boolean {
	return char !== '' && char !== '|' && !/\s/.test(char);
}

/**
 * Where inline code sits in a line, as [start, end) ranges. A backtick
 * run that never closes on this line may close on a later one, so the
 * rest of the line is counted as code.
 */
function inlineCodeSpans(line: string): [number, number][] {
	const spans: [number, number][] = [];
	let open: { start: number; length: number } | null = null;
	for (const match of line.matchAll(/`+/g)) {
		if (!open) {
			open = { start: match.index, length: match[0].length };
		} else if (match[0].length === open.length) {
			spans.push([open.start, match.index + match[0].length]);
			open = null;
		}
	}
	if (open) spans.push([open.start, line.length]);
	return spans;
}

/**
 * Collects a run of blank lines. With collapsing on, only the first
 * line's edit is kept, and the lines after it are removed in one edit.
 * With list gaps on, a run between two list items is removed whole.
 */
class BlankRun {
	private count = 0;
	private firstStart = 0;
	private firstEnd = 0;
	private lastEnd = 0;
	private lineEdits: TrimEdit[] = [];
	private afterListItem = false;

	constructor(
		private readonly edits: TrimEdit[],
		private readonly collapse: boolean,
		private readonly listGaps: boolean,
	) {}

	/** A blank line from `lineStart` to `lineEnd`, with its own trim edit if any. */
	add(lineStart: number, lineEnd: number, edit: TrimEdit | null): void {
		if (this.count === 0) {
			this.firstStart = lineStart;
			this.firstEnd = lineEnd;
		}
		this.count++;
		this.lastEnd = lineEnd;
		if (edit && (!this.collapse || this.count === 1)) this.lineEdits.push(edit);
	}

	/**
	 * The run is over: `next` is the text line after it, or null at a
	 * protected line or the end of the note.
	 */
	end(next: string | null): void {
		const nextIsListItem = next !== null && LIST_ITEM.test(next);
		if (this.count > 0 && this.listGaps && this.afterListItem && nextIsListItem) {
			// The line break after the last blank line goes too.
			this.edits.push({ from: this.firstStart, to: this.lastEnd + 1, text: '' });
		} else {
			this.edits.push(...this.lineEdits);
			if (this.collapse && this.count > 1) {
				this.edits.push({ from: this.firstEnd, to: this.lastEnd, text: '' });
			}
		}
		this.count = 0;
		this.lineEdits = [];
		this.afterListItem = nextIsListItem;
	}
}

interface Fence {
	char: string;
	length: number;
}

/** Whether the next line is inside a fence, after reading `line`. */
function nextFenceState(fence: Fence | null, line: string): Fence | null {
	const match = FENCE.exec(line);
	if (!match) return fence;
	const marks = match[1] ?? '';
	const rest = match[2] ?? '';
	const char = marks.charAt(0);

	if (fence === null) {
		// A backtick fence's info text can't contain backticks; if it does,
		// it's inline code, not a fence.
		if (char === '`' && rest.includes('`')) return null;
		return { char, length: marks.length };
	}
	// Closes only with the same character, at least as many, nothing after.
	const closes =
		char === fence.char && marks.length >= fence.length && rest.trim() === '';
	return closes ? null : fence;
}

/**
 * Replace everything after the last non-whitespace character with
 * `keep` line breaks, dropping the edits that fall in that stretch.
 */
function withEndTrimmed(text: string, edits: TrimEdit[], keep: number): TrimEdit[] {
	let contentEnd = text.trimEnd().length;
	// An empty or all-blank note is left as it is.
	if (contentEnd === 0) return edits;
	// A last line that is an empty list item keeps the space after its marker.
	const lastStart = text.lastIndexOf('\n', contentEnd - 1) + 1;
	const lastEnd = text.indexOf('\n', contentEnd);
	contentEnd = Math.max(
		contentEnd,
		lastStart + emptyItemLength(text.slice(lastStart, lastEnd === -1 ? undefined : lastEnd)),
	);

	const wanted = '\n'.repeat(Math.max(0, Math.floor(keep)));
	if (text.slice(contentEnd) === wanted) return edits;

	// Every edit only covers whitespace, so each lies wholly before or
	// wholly after contentEnd.
	const kept = edits.filter((edit) => edit.to <= contentEnd);
	kept.push({ from: contentEnd, to: text.length, text: wanted });
	return kept;
}
