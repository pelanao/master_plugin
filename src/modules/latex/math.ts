import type { Text } from '@codemirror/state';

const FENCE = /^\s*(`{3,}|~{3,})/;

/**
 * Where the math holding `pos` starts (just after its `$` or `$$`), or null
 * outside math. Read from the text, as Obsidian marks math: `$$` blocks may
 * span lines; `$` opens before a non-space, closes after one, and ends with
 * its line; `\$`, code blocks and inline code don't count. An unclosed `$`
 * counts, so math being typed is math.
 */
export function mathStart(doc: Text, pos: number): number | null {
	let fence: string | null = null;
	let display: number | null = null;
	for (let n = 1; n <= doc.lineAt(pos).number; n++) {
		const line = doc.line(n);
		const text = line.text;
		const fenceMark = display === null ? FENCE.exec(text)?.[1] : undefined;
		if (fenceMark && (fence === null || (fenceMark[0] === fence[0] && fenceMark.length >= fence.length))) {
			fence = fence === null ? fenceMark : null;
			continue;
		}
		if (fence !== null) continue;
		let inline: number | null = null;
		const end = Math.min(text.length, pos - line.from);
		for (let i = 0; i < end; i++) {
			const char = text[i];
			if (char === '\\') i++;
			else if (char === '`' && display === null && inline === null) {
				const ticks = /^`+/.exec(text.slice(i))?.[0] ?? '`';
				const close = text.indexOf(ticks, i + ticks.length);
				if (close < 0) i += ticks.length - 1;
				else if (close + ticks.length > end) return null;
				else i = close + ticks.length - 1;
			} else if (char === '$' && text[i + 1] === '$' && inline === null) {
				display = display === null ? line.from + i + 2 : null;
				i++;
			} else if (char === '$' && display === null) {
				if (inline === null && /\S/.test(text[i + 1] ?? '')) inline = line.from + i + 1;
				else if (inline !== null && /\S/.test(text[i - 1] ?? '')) inline = null;
			}
		}
		if (n === doc.lineAt(pos).number) return inline ?? display;
	}
	return null;
}
