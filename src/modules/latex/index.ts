import { Feature, SwitchesModule } from '../switches-module';
import { AutoFraction } from './auto-fraction';

export interface LatexSettings {
	autoFraction: boolean;
}

const FEATURES: Feature<keyof LatexSettings>[] = [
	{
		key: 'autoFraction',
		name: 'Auto fraction',
		desc: 'In math, / turns what\'s before the cursor (or the selection) into a fraction: x/ becomes \\frac{x}{}. Tab then jumps past it.',
		start: ({ addExtension }) => new AutoFraction(addExtension),
	},
];

/** Faster LaTeX math typing, after Latex Suite; each feature switched on below. */
export class LatexModule extends SwitchesModule<LatexSettings> {
	readonly id = 'latex';
	readonly name = 'LaTeX';
	readonly icon = 'sigma';
	readonly description = 'Faster LaTeX math typing, each feature switched on below.';
	readonly defaultSettings: LatexSettings = { autoFraction: false };
	protected readonly features = FEATURES;
}
