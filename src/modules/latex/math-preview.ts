import { EditorState, StateEffect, StateField } from '@codemirror/state';
import { EditorView, showTooltip, Tooltip } from '@codemirror/view';
import { Component, editorLivePreviewField, finishRenderMath, loadMathJax, renderMath } from 'obsidian';
import type { AddExtension } from '../switches-module';
import { mathAt } from './math';

/*
 * As in Latex Suite (its defaults): while the cursor is in math, a popup
 * above it shows the equation rendered, with ▶ where the cursor is. Not
 * for empty math, while the editor isn't focused, or for `$$` blocks in
 * Live Preview, which Obsidian renders below them already.
 */

const CURSOR = '▶';

/** The equation to show for the cursor in `state`, with its bounds, or null for no popup. */
export function previewOf(state: EditorState): { source: string; from: number; display: boolean } | null {
	const pos = state.selection.main.head;
	const math = mathAt(state.doc, pos);
	if (!math || state.sliceDoc(math.from, math.to).trim() === '') return null;
	if (math.display && state.field(editorLivePreviewField, false)) return null;
	const source = state.sliceDoc(math.from, pos) + CURSOR + state.sliceDoc(pos, math.to);
	return { source, from: math.from, display: math.display };
}

const setFocus = StateEffect.define<boolean>();
const focused = StateField.define<boolean>({
	create: () => false,
	update: (value, tr) => tr.effects.find((effect) => effect.is(setFocus))?.value ?? value,
});

interface Preview {
	source: string;
	tooltip: Tooltip;
}

/** The popup; kept as it is while the equation and cursor don't change, so it isn't redrawn. */
export const preview = StateField.define<Preview | null>({
	create: () => null,
	update(old, tr) {
		const next = tr.state.field(focused) ? previewOf(tr.state) : null;
		if (!next) return null;
		if (old?.source === next.source && old.tooltip.pos === next.from) return old;
		const tooltip: Tooltip = {
			pos: next.from,
			above: true,
			arrow: true,
			create: () => {
				const dom = createDiv({ cls: 'master-plugin-math-preview' });
				try {
					dom.appendChild(renderMath(next.source, next.display));
					void finishRenderMath();
				} catch {
					dom.setText(next.source);
				}
				return { dom };
			},
		};
		return { source: next.source, tooltip };
	},
	provide: (field) => showTooltip.from(field, (value) => value?.tooltip ?? null),
});

export class MathPreview extends Component {
	constructor(private readonly addExtension: AddExtension) {
		super();
	}

	onload(): void {
		this.register(
			this.addExtension([
				focused,
				EditorView.focusChangeEffect.of((_, focusing) => setFocus.of(focusing)),
				preview,
			]),
		);
		void loadMathJax();
	}
}
