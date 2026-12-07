import type { Command } from 'obsidian';
import { Feature, SwitchesModule } from '../switches-module';
import { AutoFraction } from './auto-fraction';
import { toggleChemicalInEditor } from './chemical';
import { MathPreview } from './math-preview';

export interface LatexSettings {
	autoFraction: boolean;
	mathPreview: boolean;
}

const FEATURES: Feature<keyof LatexSettings>[] = [
	{
		key: 'autoFraction',
		name: 'Auto fraction',
		desc: 'In math, / turns what\'s before the cursor (or the selection) into a fraction: x/ becomes \\frac{x}{}. Tab then jumps past it.',
		start: ({ addExtension }) => new AutoFraction(addExtension),
	},
	{
		key: 'mathPreview',
		name: 'Math preview',
		desc: 'While the cursor is in math, a popup above it shows the equation rendered, with ▶ at the cursor. Not for $$ blocks in Live Preview, which Obsidian renders already.',
		start: ({ addExtension }) => new MathPreview(addExtension),
	},
];

/** Faster LaTeX math typing, after Latex Suite; each feature switched on below. */
export class LatexModule extends SwitchesModule<LatexSettings> {
	readonly id = 'latex';
	readonly name = 'LaTeX';
	readonly icon = 'sigma';
	readonly description = 'Faster LaTeX math typing, each feature switched on below.';
	readonly defaultSettings: LatexSettings = { autoFraction: false, mathPreview: false };
	protected readonly features = FEATURES;

	protected defineCommands(): Command[] {
		return [
			{
				id: 'toggle-chemical',
				name: 'Toggle chemical formula',
				hotkeys: [{ modifiers: ['Mod'], key: '\\' }],
				editorCallback: (editor) => toggleChemicalInEditor(editor),
			},
		];
	}
}
