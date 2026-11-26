import { Setting, type SettingDefinitionItem, type SettingGroup } from 'obsidian';

/**
 * Draw a declarative settings page the way Obsidian 1.15.1 does, as far
 * as the tests need: each row gets a Setting with the row's name and
 * description, then the row's `render` adds its controls. Rows inside
 * groups are drawn in order; sub-pages aren't opened.
 */
export function drawDefinitions(items: SettingDefinitionItem[]): void {
	for (const item of items) {
		if ('type' in item) {
			if (item.type !== 'page') drawDefinitions(item.items ?? []);
			continue;
		}
		if (item.visible && !item.visible()) continue;
		const setting = new Setting({}) as unknown as Setting;
		setting.setName(item.name);
		if (typeof item.desc === 'string') setting.setDesc(item.desc);
		item.render?.(setting, {} as SettingGroup);
	}
}
