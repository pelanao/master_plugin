import { App, Setting } from 'obsidian';
import type { HotkeyCommand } from '../modules/feature-module';
import { CommandHotkeys } from './command-hotkeys';
import { keepScroll } from './keep-scroll';
import { openHotkeys } from './open-settings';

/** A row in a hotkey list. */
export interface HotkeyRow {
	command: HotkeyCommand;
	/** Optional text under the name, e.g. which feature the command is for. */
	desc?: string;
}

/**
 * Rows of commands with hotkey controls, like Obsidian's Hotkeys page.
 * A hotkey change only redraws the hotkey controls, like Obsidian's own
 * page, so the rest of the settings page stays put.
 */
export class HotkeyList {
	private readonly hotkeys: CommandHotkeys;
	/** Each row's control area and command, by command ID. */
	private readonly rows = new Map<string, { controlEl: HTMLElement; command: HotkeyCommand }>();

	/** `scrollEl` is the settings page, whose scroll position is kept. */
	constructor(
		private readonly app: App,
		private readonly scrollEl: HTMLElement,
	) {
		this.hotkeys = new CommandHotkeys(app, () => this.redraw());
	}

	/** Forget rows from an earlier draw. Call when the page is emptied. */
	clear(): void {
		this.rows.clear();
	}

	/** Add a row per command to `containerEl`. */
	render(containerEl: HTMLElement, rows: HotkeyRow[]): void {
		for (const { command, desc } of rows) {
			const row = new Setting(containerEl).setName(command.name);
			if (desc) row.setDesc(desc);
			if (this.hotkeys.available) {
				this.rows.set(command.id, { controlEl: row.controlEl, command });
				this.hotkeys.render(row.controlEl, command.id, command.defaultHotkeys);
			} else {
				row.addExtraButton((button) =>
					button
						.setIcon('plus-circle')
						.setTooltip('Customize this command')
						.onClick(() => openHotkeys(this.app, command.searchName)),
				);
			}
		}
	}

	/** Stop recording a hotkey. Call when the page closes. */
	stop(): void {
		this.hotkeys.stop();
	}

	private redraw(): void {
		keepScroll(this.scrollEl, () => {
			for (const [id, { controlEl, command }] of this.rows) {
				controlEl.empty();
				this.hotkeys.render(controlEl, id, command.defaultHotkeys);
			}
		});
	}
}
