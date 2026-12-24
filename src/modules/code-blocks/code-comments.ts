import { ChangeSpec, EditorSelection, EditorState, Line, Text, TransactionSpec } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import { App, Command, Component, Editor, MarkdownFileInfo, MarkdownView, Notice } from 'obsidian';
import { codeBlockLanguage } from './code-block-keys';

/*
 * In a fenced code block, Obsidian's "Toggle comment" (Cmd/Ctrl+/) wraps
 * the text in %% Markdown comments. With this on it comments lines out in
 * the block's own language, as VS Code does. Blocks in a language not
 * listed here, or with none named, keep Obsidian's behaviour.
 */

type Syntax = { line: string } | { open: string; close: string };

export const LINE_COMMENTS: Record<string, string[]> = {
	'//': ['js', 'javascript', 'jsx', 'ts', 'typescript', 'tsx', 'java', 'c', 'h', 'cpp', 'c++', 'cs', 'csharp', 'go', 'rust', 'rs', 'swift', 'kotlin', 'kt', 'scala', 'php', 'dart', 'groovy', 'json', 'jsonc', 'json5', 'objc', 'zig', 'glsl', 'scss', 'less', 'dataviewjs'],
	'#': ['python', 'py', 'sh', 'bash', 'zsh', 'shell', 'fish', 'ruby', 'rb', 'perl', 'pl', 'r', 'yaml', 'yml', 'toml', 'make', 'makefile', 'dockerfile', 'powershell', 'ps1', 'nix', 'julia', 'elixir', 'ex', 'coffee', 'conf', 'gitignore'],
	'--': ['sql', 'lua', 'haskell', 'hs', 'elm', 'ada'],
	'%': ['matlab', 'tex', 'latex', 'erlang', 'prolog'],
	';': ['lisp', 'clojure', 'clj', 'scheme', 'asm', 'ini'],
	'"': ['vim'],
};
export const BLOCK_COMMENTS: [string, string, string[]][] = [
	['<!--', '-->', ['html', 'xml', 'svg', 'markdown', 'md', 'vue']],
	['/*', '*/', ['css']],
];

export function commentSyntax(language: string): Syntax | null {
	for (const [line, languages] of Object.entries(LINE_COMMENTS)) {
		if (languages.includes(language)) return { line };
	}
	for (const [open, close, languages] of BLOCK_COMMENTS) {
		if (languages.includes(language)) return { open, close };
	}
	return null;
}

const indentOf = (line: Line) => /^\s*/.exec(line.text)?.[0].length ?? 0;

/** Where block marks go: after the first line's indent, and at the end of the last line's text. */
function blockSpan(lines: Line[]): { from: number; to: number } | null {
	const first = lines[0];
	const last = lines[lines.length - 1];
	if (!first || !last) return null;
	const from = first.from + indentOf(first);
	return { from, to: Math.max(from, last.from + last.text.trimEnd().length) };
}

/** Comment the selected lines out, or back in if all are commented. Null outside code blocks of a known language. */
export function toggleCodeComment(state: EditorState): TransactionSpec | null {
	const { doc } = state;
	const numbers = new Set<number>();
	for (const range of state.selection.ranges) {
		const first = doc.lineAt(range.from).number;
		let last = doc.lineAt(range.to).number;
		// A selection ending at the start of a line doesn't include it, as in VS Code.
		if (last > first && range.to === doc.line(last).from) last--;
		for (let n = first; n <= last; n++) numbers.add(n);
	}
	const lines = [...numbers].sort((a, b) => a - b).map((n) => doc.line(n));
	const syntaxes = lines.map((line) => {
		const language = codeBlockLanguage(doc, line.number);
		return language === null ? null : commentSyntax(language);
	});
	const syntax = syntaxes[0];
	if (!syntax || syntaxes.some((s) => JSON.stringify(s) !== JSON.stringify(syntax))) return null;

	const specs = 'line' in syntax ? lineCommentChanges(lines, syntax.line) : blockCommentChanges(doc, lines, syntax);
	const changes = state.changes(specs);
	// As in VS Code, a cursor where a mark goes ends up after it, except
	// before a closing block mark, which it stays in front of: on an
	// empty line, between the two marks.
	const span = 'open' in syntax ? blockSpan(lines) : null;
	const between = span?.from === span?.to && 'open' in syntax ? syntax.open.length + 1 : 0;
	const map = (pos: number) =>
		pos !== span?.to ? changes.mapPos(pos, 1) : changes.mapPos(pos, -1) + between;
	const selection = EditorSelection.create(
		state.selection.ranges.map((range) => EditorSelection.range(map(range.anchor), map(range.head))),
		state.selection.mainIndex,
	);
	return { changes, selection, scrollIntoView: true, userEvent: 'input' };
}

function lineCommentChanges(lines: Line[], token: string): ChangeSpec[] {
	const filled = lines.filter((line) => line.text.trim() !== '');
	const commented = filled.length > 0 && filled.every((line) => line.text.trimStart().startsWith(token));
	if (commented) {
		return filled.map((line) => {
			const at = indentOf(line);
			const space = line.text.charAt(at + token.length) === ' ' ? 1 : 0;
			return { from: line.from + at, to: line.from + at + token.length + space };
		});
	}
	const targets = filled.length > 0 ? filled : lines;
	const column = Math.min(...targets.map(indentOf));
	return targets.map((line) => ({ from: line.from + column, insert: `${token} ` }));
}

function blockCommentChanges(doc: Text, lines: Line[], { open, close }: { open: string; close: string }): ChangeSpec[] {
	const span = blockSpan(lines);
	if (!span) return [];
	const { from, to } = span;
	const text = doc.sliceString(from, to);
	if (text.length >= open.length + close.length && text.startsWith(open) && text.endsWith(close)) {
		const openSpace = text.charAt(open.length) === ' ' ? 1 : 0;
		const closeSpace = text.charAt(text.length - close.length - 1) === ' ' ? 1 : 0;
		return [
			{ from, to: from + open.length + openSpace },
			{ from: to - close.length - closeSpace, to },
		];
	}
	return [
		{ from, insert: `${open} ` },
		{ from: to, insert: ` ${close}` },
	];
}

interface CommandsInternals {
	commands?: { commands?: Record<string, Command | undefined> };
}

const TOGGLE_COMMENT = 'editor:toggle-comments';

/**
 * Wraps Obsidian's "Toggle comment" command, so its hotkey, wherever it's
 * set, and the command palette both use it. Obsidian 1.15.1 reads
 * `editorCallback` each time the command runs, and its editor keeps the
 * CodeMirror view in `cm`.
 */
export class CodeComments extends Component {
	constructor(private readonly app: App) {
		super();
	}

	onload(): void {
		const command = (this.app as App & CommandsInternals).commands?.commands?.[TOGGLE_COMMENT];
		const original = command?.editorCallback;
		if (!command || !original) {
			new Notice("Comments in code blocks: couldn't find Obsidian's toggle comment command.");
			return;
		}
		let active = true;
		const wrapped = (editor: Editor, ctx: MarkdownView | MarkdownFileInfo) => {
			const view = (editor as Editor & { cm?: EditorView }).cm;
			const spec = active && view ? toggleCodeComment(view.state) : null;
			if (view && spec) view.dispatch(spec);
			else original.call(command, editor, ctx);
		};
		command.editorCallback = wrapped;
		this.register(() => {
			active = false;
			// If another plugin wrapped it after us, leave its wrapper; ours then passes calls on.
			if (command.editorCallback === wrapped) command.editorCallback = original;
		});
	}
}
