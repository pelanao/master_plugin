import type { Setting, SettingDefinitionItem, TextComponent } from 'obsidian';
import { NumberRange, setUpNumberInput } from '../../ui/number-input';
import { settingRow } from '../../ui/setting-definitions';
import { RENDERERS, RendererId, STYLE_NAMES, StructureStyle } from './renderer';

export type HeightUnit = 'px' | '%';

/** Per unit: its range and the setting holding its value, so switching units loses nothing. */
const HEIGHTS: Record<HeightUnit, { range: NumberRange; key: 'height' | 'heightPercent' }> = {
	px: { range: { min: 50, max: 1000, decimals: 0, digits: 4 }, key: 'height' },
	'%': { range: { min: 10, max: 100, decimals: 0, digits: 3 }, key: 'heightPercent' },
};

export interface MacromoleculeViewerSettings {
	/** Library that draws the structures. */
	renderer: RendererId;
	/** Style for blocks without a `style:` line. */
	style: StructureStyle;
	/** Unit of a viewer's height in a note. */
	heightUnit: HeightUnit;
	/** Viewer height in pixels, while `heightUnit` is px. */
	height: number;
	/** Viewer height in % of the visible height of the note's pane, while `heightUnit` is %. */
	heightPercent: number;
	/** Open structure files from the file list in a 3D viewer tab. */
	openFiles: boolean;
}

export const DEFAULT_MACROMOLECULE_VIEWER_SETTINGS: MacromoleculeViewerSettings = {
	renderer: '3dmol',
	style: 'cartoon',
	heightUnit: 'px',
	height: 400,
	heightPercent: 50,
	openFiles: false,
};

/** The module's settings, as rows for its settings page. */
export function macromoleculeViewerSettingDefinitions(
	settings: MacromoleculeViewerSettings,
	save: () => Promise<void>,
): SettingDefinitionItem[] {
	const rendererNames = Object.fromEntries(
		Object.entries(RENDERERS).map(([id, backend]) => [id, backend.name]),
	);
	return [
		settingRow(
			'Viewer',
			'Library that draws the structures.',
			(row) =>
				row.addDropdown((dropdown) =>
					dropdown
						.addOptions(rendererNames)
						.setValue(settings.renderer)
						.onChange(async (value) => {
							settings.renderer = value as RendererId;
							await save();
						}),
				),
		),
		settingRow(
			'Default style',
			'How structures are drawn when a block has no "style:" line.',
			(row) =>
				row.addDropdown((dropdown) =>
					dropdown
						.addOptions(STYLE_NAMES)
						.setValue(settings.style)
						.onChange(async (value) => {
							settings.style = value as StructureStyle;
							await save();
						}),
				),
		),
		settingRow(
			'Open structure files in a tab',
			'Selecting a .pdb, .ent, .cif or .mmcif file in the file list opens it in a 3D viewer tab, drawn with the viewer and default style above. If another plugin already opens one of these file types, that type is left to it.',
			(row) =>
				row.addToggle((toggle) =>
					toggle.setValue(settings.openFiles).onChange(async (value) => {
						settings.openFiles = value;
						await save();
					}),
				),
		),
		settingRow(
			'Viewer height',
			'Height of each viewer in a note, in pixels or in % of the visible height of the pane showing the note.',
			(row) => {
				let removeBox = addHeightBox(row, settings, save);
				row.addDropdown((dropdown) =>
					dropdown
						.addOptions({ px: 'px', '%': '%' })
						.setValue(settings.heightUnit)
						.onChange(async (value) => {
							settings.heightUnit = value as HeightUnit;
							// Only this row's box and range line change, so the page keeps its scroll position.
							removeBox();
							removeBox = addHeightBox(row, settings, save);
							await save();
						}),
				);
			},
		),
	];
}

/** Add the number box for the current height unit before the row's other controls; returns how to remove it. */
function addHeightBox(row: Setting, settings: MacromoleculeViewerSettings, save: () => Promise<void>): () => void {
	const { range, key } = HEIGHTS[settings.heightUnit];
	let box!: TextComponent;
	row.addText((text) => {
		box = text;
		setUpNumberInput(row, text, range, () => settings[key], async (value) => {
			settings[key] = value;
			await save();
		});
	});
	const rangeLine = row.descEl.lastElementChild;
	row.controlEl.prepend(box.inputEl);
	return () => {
		box.inputEl.remove();
		rangeLine?.remove();
	};
}
