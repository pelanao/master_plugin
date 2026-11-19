import type { Setting, SettingDefinition } from 'obsidian';

/**
 * A row for a declarative settings page (Obsidian 1.13+). Obsidian sets
 * the name and description, which settings search also finds, then
 * `build` adds the controls. `build` runs on every draw, so it should
 * read current values rather than ones captured earlier.
 */
export function settingRow(
	name: string,
	desc: string,
	build: (setting: Setting) => unknown,
): SettingDefinition {
	return {
		name,
		desc,
		render: (setting) => {
			build(setting);
		},
	};
}
