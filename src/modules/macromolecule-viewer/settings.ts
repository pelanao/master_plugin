import { Platform, Setting, SettingDefinitionItem, setTooltip, TextComponent } from 'obsidian';
import { NumberRange, setUpNumberInput } from '../../ui/number-input';
import { settingRow } from '../../ui/setting-definitions';
import { LOOK_NAMES, ViewerLook } from './looks';
import { CENTRE_NAMES, RENDERERS, RendererId, STYLE_NAMES, StructureCentre, StructureStyle } from './renderer';

export type SizeUnit = 'px' | '%';

/** The settings holding one size: its unit (which sizes can share) and a value per unit, so switching units loses nothing. */
export interface SizeKeys {
	name: 'Width' | 'Height';
	unit: 'heightUnit';
	px: 'height' | 'width';
	'%': 'heightPercent' | 'widthPercent';
	ranges: Record<SizeUnit, NumberRange>;
}

const HEIGHT_RANGES: Record<SizeUnit, NumberRange> = {
	px: { min: 50, max: 1000, decimals: 0, digits: 4 },
	'%': { min: 10, max: 100, decimals: 0, digits: 3 },
};

export const BLOCK_HEIGHT: SizeKeys = {
	name: 'Height',
	unit: 'heightUnit',
	px: 'height',
	'%': 'heightPercent',
	ranges: HEIGHT_RANGES,
};
export const BLOCK_WIDTH: SizeKeys = {
	name: 'Width',
	unit: 'heightUnit',
	px: 'width',
	'%': 'widthPercent',
	ranges: { px: { min: 50, max: 2000, decimals: 0, digits: 4 }, '%': HEIGHT_RANGES['%'] },
};

const OPACITY_RANGE: NumberRange = { min: 0, max: 100, decimals: 0, digits: 3 };

export interface MacromoleculeViewerSettings {
	/** Library that draws the structures. */
	renderer: RendererId;
	/** How structures are drawn. */
	style: StructureStyle;
	/** What a structure is centred on and rotates around. */
	centre: StructureCentre;
	/** Unit of a viewer's width and height in a note. */
	heightUnit: SizeUnit;
	/** Viewer height in pixels, while `heightUnit` is px. */
	height: number;
	/** Viewer height in % of the visible height of the note's pane, while `heightUnit` is %. */
	heightPercent: number;
	/** Like the height, for a viewer's width in a note; in % of the width of the note's text. */
	width: number;
	widthPercent: number;
	/** Open structure files from the file list in a 3D viewer tab. */
	openFiles: boolean;
	/** `![[file.pdb]]` embeds draw a viewer. */
	embeds: boolean;
	/** Behind every viewer: the note showing through, or `backgroundColor`. */
	background: 'transparent' | 'color';
	backgroundColor: string;
	/** In %, for `backgroundColor`. */
	backgroundOpacity: number;
	/** The scroll wheel over a viewer scrolls the page unless Cmd/Ctrl is held. */
	holdToZoom: boolean;
	/** Prototype: which of Obsidian's file views the viewers imitate. */
	look: ViewerLook;
}

export const DEFAULT_MACROMOLECULE_VIEWER_SETTINGS: MacromoleculeViewerSettings = {
	renderer: '3dmol',
	style: 'cartoon',
	centre: 'atoms',
	heightUnit: 'px',
	height: 400,
	heightPercent: 50,
	// Obsidian's default readable line width.
	width: 700,
	widthPercent: 100,
	openFiles: false,
	embeds: false,
	background: 'transparent',
	backgroundColor: '#ffffff',
	backgroundOpacity: 100,
	holdToZoom: false,
	look: 'pdf',
};

/** The height in `keys` in pixels, in a pane whose visible height is `paneHeight`. */
export function viewerHeight(settings: MacromoleculeViewerSettings, keys: SizeKeys, paneHeight: number): number {
	const unit = settings[keys.unit];
	const value = settings[keys[unit]];
	return unit === 'px' ? value : Math.round((paneHeight * value) / 100);
}

/** The width in `keys` as CSS: pixels, or % of the element it's in. */
export function cssWidth(settings: MacromoleculeViewerSettings, keys: SizeKeys): string {
	const unit = settings[keys.unit];
	return `${settings[keys[unit]]}${unit}`;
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
			'How structures are drawn. Cartoon: chains as cartoon, ligands and small molecules as sticks, no water.',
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
			'Centre',
			'The point structures are centred on and rotate around.',
			(row) =>
				row.addDropdown((dropdown) =>
					dropdown
						.addOptions(CENTRE_NAMES)
						.setValue(settings.centre)
						.onChange(async (value) => {
							settings.centre = value as StructureCentre;
							await save();
						}),
				),
		),
		settingRow(
			'Show embedded structure files',
			'Show embeds like ![[file.pdb]] of .pdb, .ent, .cif, .mmcif, .bcif and .sdf files as viewers, using the settings here.',
			(row) =>
				row.addToggle((toggle) =>
					toggle.setValue(settings.embeds).onChange(async (value) => {
						settings.embeds = value;
						await save();
					}),
				),
		),
		settingRow(
			'Enable structure tab',
			'Open .pdb, .ent, .cif, .mmcif, .bcif and .sdf files in a 3D viewer tab. Types another plugin opens are left to it.',
			(row) =>
				row.addToggle((toggle) =>
					toggle.setValue(settings.openFiles).onChange(async (value) => {
						settings.openFiles = value;
						await save();
					}),
				),
		),
		settingRow(
			'Viewer size',
			'Width and height of viewers in notes, in px or %. % is of the note\'s text width and the pane\'s visible height (below the file name in the Note look\'s tab).',
			(row) => addSizeControls(row, [BLOCK_WIDTH, BLOCK_HEIGHT], settings, save),
		),
		settingRow(
			'Background',
			'Off: transparent. On: the colour and opacity (%) set here.',
			(row) => {
				row.addColorPicker((picker) =>
					picker.setValue(settings.backgroundColor).onChange(async (value) => {
						settings.backgroundColor = value;
						await save();
					}),
				);
				const pickerEl = row.controlEl.lastElementChild as HTMLElement | null;
				let opacityEl: HTMLElement | null = null;
				row.addText((text) => {
					opacityEl = text.inputEl;
					setUpNumberInput(row, text, OPACITY_RANGE, () => settings.backgroundOpacity, async (value) => {
						settings.backgroundOpacity = value;
						await save();
					});
					setTooltip(text.inputEl, 'Opacity');
				});
				// Hidden, not removed, so the description doesn't rewrap.
				const showColor = (on: boolean) => {
					pickerEl?.toggleVisibility(on);
					opacityEl?.toggleVisibility(on);
				};
				showColor(settings.background === 'color');
				row.addToggle((toggle) =>
					toggle.setValue(settings.background === 'color').onChange(async (on) => {
						settings.background = on ? 'color' : 'transparent';
						showColor(on);
						await save();
					}),
				);
			},
		),
		settingRow(
			'Viewer look',
			'How the structure tab looks. Viewers in notes always look like PDF.',
			(row) =>
				row.addDropdown((dropdown) =>
					dropdown
						.addOptions(LOOK_NAMES)
						.setValue(settings.look)
						.onChange(async (value) => {
							settings.look = value as ViewerLook;
							await save();
						}),
				),
		),
		settingRow(
			`Hold ${Platform.isMacOS ? 'Cmd' : 'Ctrl'} to zoom`,
			`The scroll wheel scrolls the page and zooms only while ${Platform.isMacOS ? 'Cmd or Ctrl' : 'Ctrl'} is held. Trackpad pinch still zooms.`,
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

/** A number box for each size in `sizes`, in order, then one px/% dropdown: the unit they share. */
function addSizeControls(
	row: Setting,
	sizes: SizeKeys[],
	settings: MacromoleculeViewerSettings,
	save: () => Promise<void>,
): void {
	const unit = sizes[0]?.unit ?? 'heightUnit';
	let removeBoxes = (): void => {};
	row.addDropdown((dropdown) => {
		// All of the row's boxes are redrawn on a unit change, so their range lines keep their order.
		const addBoxes = () => {
			const removers = sizes.map((keys) => addSizeBox(row, keys, settings, save, dropdown.selectEl, sizes.length > 1));
			removeBoxes = () => removers.forEach((remove) => remove());
		};
		dropdown
			.addOptions({ px: 'px', '%': '%' })
			.setValue(settings[unit])
			.onChange(async (value) => {
				settings[unit] = value as SizeUnit;
				// Only this row's boxes and range lines change, so the page keeps its scroll position.
				removeBoxes();
				addBoxes();
				await save();
			});
		addBoxes();
	});
}

/** Add the number box for the size's current unit before `dropdownEl`; returns how to remove it. */
function addSizeBox(
	row: Setting,
	keys: SizeKeys,
	settings: MacromoleculeViewerSettings,
	save: () => Promise<void>,
	dropdownEl: HTMLElement | undefined,
	labelRange: boolean,
): () => void {
	const unit = settings[keys.unit];
	const key = keys[unit];
	let box!: TextComponent;
	row.addText((text) => {
		box = text;
		const saveValue = async (value: number) => {
			settings[key] = value;
			await save();
		};
		setUpNumberInput(row, text, keys.ranges[unit], () => settings[key], saveValue, labelRange ? keys.name : undefined);
	});
	setTooltip(box.inputEl, keys.name);
	const rangeLine = row.descEl.lastElementChild;
	dropdownEl?.before(box.inputEl);
	return () => {
		box.inputEl.remove();
		rangeLine?.remove();
	};
}
