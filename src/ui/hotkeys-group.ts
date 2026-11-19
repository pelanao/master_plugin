import type { SettingDefinitionGroup } from 'obsidian';
import type { HotkeyList, HotkeyRow } from './hotkey-list';

/** Rows for a hotkey list, or a message to show instead of the list. */
export type HotkeyRows = HotkeyRow[] | string;

/**
 * The **Hotkeys** section of a declarative settings page. Obsidian draws
 * it as one row; the hotkey list (filter bar, chips, rows) fills that row
 * in place of its name and controls (see styles.css). `rows` is read on
 * every draw, so the list follows what's on.
 */
export function hotkeysGroup(
	list: HotkeyList,
	rows: () => HotkeyRows,
): SettingDefinitionGroup {
	return {
		type: 'group',
		heading: 'Hotkeys',
		cls: 'master-plugin-hotkeys',
		items: [
			{
				name: '',
				searchable: false,
				render: (row) => {
					list.clear();
					const shown = rows();
					if (typeof shown === 'string') {
						row.setDesc(shown);
						return;
					}
					const listEl = row.settingEl.createDiv('master-plugin-hotkeys-list');
					row.settingEl.addClass('master-plugin-hotkeys-row');
					list.render(listEl, shown);
					// Runs before the row is drawn again and when the page closes.
					return () => {
						list.stop();
						listEl.remove();
						row.settingEl.removeClass('master-plugin-hotkeys-row');
					};
				},
			},
		],
	};
}
