import { Component, type Command, type SettingDefinitionItem } from 'obsidian';
import { Feature, SwitchesModule } from '../switches-module';
import { AutoFraction } from './auto-fraction';
import { toggleChemicalInEditor } from './chemical';
import { MathPreview } from './math-preview';

export interface LatexSettings {
	autoFraction: boolean;
	mathPreview: boolean;
	chemicalFormula: boolean;
	stripSubscripts: boolean;
}

type Key = keyof LatexSettings;

const MATH: Feature<Key>[] = [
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

const CHEMISTRY: Feature<Key>[] = [
	{
		key: 'chemicalFormula',
		name: 'Toggle chemical formula',
		desc: 'A command that wraps the selection, or the formula at the cursor, in $\\ce{…}$, or removes the \\ce{…} it is in.',
		// The command is always registered; it checks this switch.
		start: () => new Component(),
		options: [
			{
				key: 'stripSubscripts',
				name: 'Strip subscripts in chemical formulas',
				desc: 'Turn number subscripts into plain numbers, which \\ce shows as subscripts anyway: C_{40}H_{56}O_2 becomes \\ce{C40H56O2}.',
			},
		],
	},
];

/** Faster LaTeX math typing, after Latex Suite; each feature switched on below. */
export class LatexModule extends SwitchesModule<LatexSettings> {
	readonly id = 'latex';
	readonly name = 'LaTeX';
	readonly icon = 'sigma';
	readonly description = 'Faster LaTeX math typing, each feature switched on below.';
	readonly defaultSettings: LatexSettings = { autoFraction: false, mathPreview: false, chemicalFormula: false, stripSubscripts: false };
	protected readonly features = [...MATH, ...CHEMISTRY];

	protected defineCommands(): Command[] {
		return [
			{
				id: 'toggle-chemical',
				name: 'Toggle chemical formula',
				hotkeys: [{ modifiers: ['Mod'], key: '\\' }],
				editorCheckCallback: (checking, editor) => {
					if (!this.settings.chemicalFormula) return false;
					if (!checking) toggleChemicalInEditor(editor, this.settings.stripSubscripts);
					return true;
				},
			},
		];
	}

	settingDefinitions(refresh?: () => void): SettingDefinitionItem[] {
		return [
			{ type: 'group', heading: 'Math', items: this.switchRows(MATH, refresh) },
			{ type: 'group', heading: 'Chemistry', items: this.switchRows(CHEMISTRY, refresh) },
		];
	}
}
