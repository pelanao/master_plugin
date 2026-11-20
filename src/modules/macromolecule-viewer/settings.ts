import { Platform, Setting, SettingDefinitionItem, TextComponent } from 'obsidian';
import { NumberRange, setUpNumberInput } from '../../ui/number-input';
import { settingRow } from '../../ui/setting-definitions';
import { RENDERERS, RendererId, STYLE_NAMES, StructureStyle } from './renderer';

export type SizeUnit = 'px' | '%';

/** The settings holding one size: its unit and a value per unit, so switching units loses nothing. */
export interface SizeKeys {
	unit: 'heightUnit' | 'tabHeightUnit' | 'widthUnit';
	px: 'height' | 'tabHeight' | 'width';
	'%': 'heightPercent' | 'tabHeightPercent' | 'widthPercent';
	ranges: Record<SizeUnit, NumberRange>;
}

const HEIGHT_RANGES: Record<SizeUnit, NumberRange> = {
	px: { min: 50, max: 1000, decimals: 0, digits: 4 },
	'%': { min: 10, max: 100, decimals: 0, digits: 3 },
};

export const BLOCK_HEIGHT: SizeKeys = { unit: 'heightUnit', px: 'height', '%': 'heightPercent', ranges: HEIGHT_RANGES };
export const TAB_HEIGHT: SizeKeys = {
	unit: 'tabHeightUnit',
	px: 'tabHeight',
	'%': 'tabHeightPercent',
	ranges: HEIGHT_RANGES,
};
export const BLOCK_WIDTH: SizeKeys = {
	unit: 'widthUnit',
	px: 'width',
	'%': 'widthPercent',
	ranges: { px: { min: 50, max: 2000, decimals: 0, digits: 4 }, '%': HEIGHT_RANGES['%'] },
};

export interface MacromoleculeViewerSettings {
	/** Library that draws the structures. */
	renderer: RendererId;
	/** Style for blocks without a `style:` line. */
	style: StructureStyle;
	/** Unit of a viewer's height in a note. */
	heightUnit: SizeUnit;
	/** Viewer height in pixels, while `heightUnit` is px. */
	height: number;
	/** Viewer height in % of the visible height of the note's pane, while `heightUnit` is %. */
	heightPercent: number;
	/** Like the height, for a viewer's width in a note; in % of the width of the note's text. */
	widthUnit: SizeUnit;
	width: number;
	widthPercent: number;
	/** Open structure files from the file list in a 3D viewer tab. */
	openFiles: boolean;
	/** Like `heightUnit`, `height` and `heightPercent`, for the viewer in a structure file's tab. */
	tabHeightUnit: SizeUnit;
	tabHeight: number;
	tabHeightPercent: number;
	/** `![[file.pdb]]` embeds draw a viewer. */
	embeds: boolean;
	/** Behind every viewer: the note showing through, or `backgroundColor`. */
	background: 'transparent' | 'color';
	backgroundColor: string;
	/** The scroll wheel over a viewer scrolls the page unless Cmd/Ctrl is held. */
	holdToZoom: boolean;
}

export const DEFAULT_MACROMOLECULE_VIEWER_SETTINGS: MacromoleculeViewerSettings = {
	renderer: '3dmol',
	style: 'cartoon',
	heightUnit: 'px',
	height: 400,
	heightPercent: 50,
	widthUnit: '%',
	width: 600,
	widthPercent: 100,
	openFiles: false,
	tabHeightUnit: 'px',
	tabHeight: 400,
	tabHeightPercent: 50,
	embeds: false,
	background: 'transparent',
	backgroundColor: '#ffffff',
	holdToZoom: false,
};

/** The height in `keys` in pixels, in a pane whose visible height is `paneHeight`. */
export function viewerHeight(settings: MacromoleculeViewerSettings, keys: SizeKeys, paneHeight: number): number {
	const unit = settings[keys.unit];
	const value = settings[keys[unit]];
	return unit === 'px' ? value : Math.round((paneHeight * value) / 100);
}

export function sizeChanged(
	now: MacromoleculeViewerSettings,
	before: MacromoleculeViewerSettings,
	keys: SizeKeys,
): boolean {
	return [keys.unit, keys.px, keys['%']].some((key) => now[key] !== before[key]);
}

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
			'How structures are drawn when a block has no "style:" line. Cartoon draws chains as cartoon and everything else, like ligands and small molecules, as sticks, without water.',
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
			'Show embedded structure files',
			'Embeds like ![[file.pdb]] of .pdb, .ent, .cif or .mmcif files in notes show a viewer instead of the file name, drawn with the viewer, default style and viewer height set here.',
			(row) =>
				row.addToggle((toggle) =>
					toggle.setValue(settings.embeds).onChange(async (value) => {
						settings.embeds = value;
						await save();
					}),
				),
		),
		settingRow(
			'Open structure files in a tab',
			'Selecting a .pdb, .ent, .cif or .mmcif file in the file list opens it in a 3D viewer tab, drawn with the viewer and default style above, this tall in pixels or in % of the visible height of the tab. If another plugin already opens one of these file types, that type is left to it.',
			(row) => {
				addSizeControls(row, TAB_HEIGHT, settings, save);
				row.addToggle((toggle) =>
					toggle.setValue(settings.openFiles).onChange(async (value) => {
						settings.openFiles = value;
						await save();
					}),
				);
			},
		),
		settingRow(
			'Viewer height',
			'Height of each viewer in a note, in pixels or in % of the visible height of the pane showing the note.',
			(row) => addSizeControls(row, BLOCK_HEIGHT, settings, save),
		),
		settingRow(
			'Viewer width',
			'Width of each viewer in a note, in pixels or in % of the width of the note\'s text. A block\'s "width:" line sets its own.',
			(row) => addSizeControls(row, BLOCK_WIDTH, settings, save),
		),
		settingRow(
			'Viewer background',
			'Behind every viewer: Transparent shows the note; Color fills it with the colour picked here.',
			(row) => {
				row.addColorPicker((picker) =>
					picker.setValue(settings.backgroundColor).onChange(async (value) => {
						settings.backgroundColor = value;
						await save();
					}),
				);
				// Hidden, not removed, so the description doesn't rewrap.
				const pickerEl = row.controlEl.lastElementChild as HTMLElement | null;
				pickerEl?.toggleVisibility(settings.background === 'color');
				row.addDropdown((dropdown) =>
					dropdown
						.addOptions({ transparent: 'Transparent', color: 'Color' })
						.setValue(settings.background)
						.onChange(async (value) => {
							settings.background = value as MacromoleculeViewerSettings['background'];
							pickerEl?.toggleVisibility(value === 'color');
							await save();
						}),
				);
			},
		),
		settingRow(
			`Hold ${Platform.isMacOS ? 'Cmd' : 'Ctrl'} to zoom`,
			`Over a viewer, the scroll wheel scrolls the page and zooms only while ${Platform.isMacOS ? 'Cmd or Ctrl' : 'Ctrl'} is held. A trackpad pinch still zooms.`,
			(row) =>
				row.addToggle((toggle) =>
					toggle.setValue(settings.holdToZoom).onChange(async (value) => {
						settings.holdToZoom = value;
						await save();
					}),
				),
		),
	];
}

/** A number box and a px/% dropdown for the size in `keys`. */
function addSizeControls(
	row: Setting,
	keys: SizeKeys,
	settings: MacromoleculeViewerSettings,
	save: () => Promise<void>,
): void {
	let removeBox = addSizeBox(row, keys, settings, save);
	row.addDropdown((dropdown) =>
			dropdown
				.addOptions({ px: 'px', '%': '%' })
				.setValue(settings[keys.unit])
				.onChange(async (value) => {
					settings[keys.unit] = value as SizeUnit;
					// Only this row's box and range line change, so the page keeps its scroll position.
					removeBox();
					removeBox = addSizeBox(row, keys, settings, save);
					await save();
				}),
		);
}

/** Add the number box for the current unit before the row's other controls; returns how to remove it. */
function addSizeBox(
	row: Setting,
	keys: SizeKeys,
	settings: MacromoleculeViewerSettings,
	save: () => Promise<void>,
): () => void {
	const unit = settings[keys.unit];
	const key = keys[unit];
	let box!: TextComponent;
	row.addText((text) => {
		box = text;
		setUpNumberInput(row, text, keys.ranges[unit], () => settings[key], async (value) => {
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
