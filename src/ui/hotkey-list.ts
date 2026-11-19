import {
	App,
	Command,
	Hotkey,
	prepareSimpleSearch,
	Scope,
	SearchComponent,
	setIcon,
	Setting,
} from 'obsidian';
import type { HotkeyCommand } from '../modules/feature-module';
import { CommandHotkeys, formatHotkey, pressedHotkey } from './command-hotkeys';
import {
	CommandState,
	commandsByHotkey,
	conflictingIds,
	isShown,
	STATUS_FILTERS,
	StatusFilter,
} from './hotkey-filter';
import { keepScroll } from './keep-scroll';
import { openHotkeys } from './open-settings';

/** A row in a hotkey list. */
export interface HotkeyRow {
	command: HotkeyCommand;
	/** Optional text under the name, e.g. which feature the command is for. */
	desc?: string;
}

/** Obsidian's registered commands; not in the public typings. */
interface AppCommands {
	commands?: { commands?: Record<string, Command | undefined> };
}

/** The parts of the list that are redrawn after a change. */
interface ListEls {
	listEl: HTMLElement;
	/** Empty space under the list that keeps the page from scrolling when it shrinks. */
	spacerEl: HTMLElement;
	search: SearchComponent;
	decoratorEl: HTMLElement;
	waitingEl: HTMLElement;
	chips: Record<StatusFilter, HTMLElement>;
}

/**
 * Rows of commands with hotkey controls, built like Obsidian's Hotkeys
 * page (same elements and CSS classes, checked against Obsidian 1.15.1):
 * a **Filter...** box with a ⌨ button to find a hotkey by pressing it,
 * status chips (Conflicts, All, Assigned, Assigned by me, Unassigned),
 * then the rows. A change only redraws the rows, so the rest of the
 * settings page stays put.
 */
export class HotkeyList {
	private readonly hotkeys: CommandHotkeys;
	private rows: HotkeyRow[] = [];
	private els: ListEls | null = null;
	private status: StatusFilter = 'show-all';
	private hotkeyFilter: Hotkey | null = null;
	/** Rows (by command ID) with a hotkey another command also has. */
	private conflicting = new Set<string>();
	/** Listens for the hotkey to filter by, after ⌨ is selected. */
	private readonly filterScope = new Scope();
	private filtering = false;

	/** `scrollEl` is the settings page, whose scroll position is kept. */
	constructor(
		private readonly app: App,
		private readonly scrollEl: HTMLElement,
	) {
		this.hotkeys = new CommandHotkeys(app, () => this.onHotkeysChanged());
		this.hotkeys.onConflictClick = (hotkey) => {
			if (this.els) this.els.search.setValue('');
			this.setHotkeyFilter(hotkey);
		};

		this.filterScope.register([], 'Escape', () => {
			this.stopFiltering();
			this.setHotkeyFilter(null);
			return false;
		});
		this.filterScope.register(null, null, (evt, ctx) => {
			this.stopFiltering();
			this.setHotkeyFilter(pressedHotkey(ctx));
			evt.preventDefault();
			evt.stopPropagation();
		});
	}

	/** Forget an earlier draw. Call when the page is emptied. */
	clear(): void {
		this.stopFiltering();
		this.rows = [];
		this.els = null;
		this.status = 'show-all';
		this.hotkeyFilter = null;
	}

	/** Add the filter bar and a row per command to `containerEl`. */
	render(containerEl: HTMLElement, rows: HotkeyRow[]): void {
		if (!this.hotkeys.available) {
			this.renderLinks(containerEl, rows);
			return;
		}
		this.rows = rows;
		for (const { command } of rows) {
			this.hotkeys.setFallbackDefaults(command.id, command.defaultHotkeys);
		}

		const groupEl = containerEl.createDiv('setting-group mod-list mod-hotkeys');
		const searchEl = groupEl.createDiv({
			cls: 'setting-group-search',
			attr: { tabIndex: -1 },
		});
		const search = new SearchComponent(searchEl)
			.setPlaceholder('Filter...')
			.onChange(() => this.renderRows());
		const inputContainerEl = search.inputEl.parentElement ?? searchEl;
		inputContainerEl.addClass('mod-hotkey');

		const decoratorEl = inputContainerEl.createDiv('input-right-decorator');
		decoratorEl.addEventListener('click', (evt) => {
			if (!evt.defaultPrevented) this.startFiltering();
		});
		const waitingEl = createSpan({
			cls: 'setting-hotkey mod-active input-right-decorator',
			text: 'Press hotkey...',
		});
		waitingEl.addEventListener('click', (evt) => {
			evt.preventDefault();
			this.stopFiltering();
		});

		const filtersEl = searchEl
			.createDiv('setting-group-search-control')
			.createDiv('setting-group-filters');
		const chips = {} as Record<StatusFilter, HTMLElement>;
		for (const status of Object.keys(STATUS_FILTERS) as StatusFilter[]) {
			const chip = filtersEl.createDiv({
				cls: 'setting-group-filter',
				text: STATUS_FILTERS[status],
				attr: { tabIndex: 0 },
			});
			if (status === 'show-conflicts') chip.addClass('mod-error');
			chip.toggleClass('is-active', status === this.status);
			chip.addEventListener('click', () => this.setStatus(status));
			chip.addEventListener('keydown', (evt) => {
				if (evt.key === 'Enter' || evt.key === ' ') this.setStatus(status);
			});
			chips[status] = chip;
		}

		const listEl = groupEl.createDiv('setting-items');
		const spacerEl = containerEl.createDiv('master-plugin-scroll-spacer');
		this.els = { listEl, spacerEl, search, decoratorEl, waitingEl, chips };
		this.renderDecorator();
		this.onHotkeysChanged();
	}

	/** Stop recording or waiting for a hotkey. Call when the page closes. */
	stop(): void {
		this.hotkeys.stop();
		this.stopFiltering();
	}

	private onHotkeysChanged(): void {
		this.updateConflicts();
		this.renderRows();
	}

	/**
	 * Which rows share a hotkey with any command (these rows, or any
	 * registered command), and the Conflicts chip's count. Like
	 * Obsidian, the chip only shows while there are conflicts.
	 */
	private updateConflicts(): void {
		const states = new Map<string, CommandState>();
		const registered = (this.app as App & AppCommands).commands?.commands ?? {};
		for (const command of Object.values(registered)) {
			if (command) states.set(command.id, this.stateOf(command.id, command.name));
		}
		for (const { command } of this.rows) {
			states.set(command.id, this.stateOf(command.id, command.name));
		}
		const byHotkey = commandsByHotkey([...states.values()]);
		this.hotkeys.conflictsOf = (id, hotkey) =>
			(byHotkey.get(hotkey) ?? []).filter((c) => c.id !== id).map((c) => c.name);

		const all = conflictingIds(byHotkey);
		this.conflicting = new Set(
			this.rows.map((r) => r.command.id).filter((id) => all.has(id)),
		);

		if (!this.els) return;
		const chip = this.els.chips['show-conflicts'];
		chip.toggle(this.conflicting.size > 0);
		chip.empty();
		chip.createSpan({ text: STATUS_FILTERS['show-conflicts'] });
		chip.createSpan({
			cls: 'setting-group-filter-badge',
			text: String(this.conflicting.size),
		});
		if (this.conflicting.size === 0 && this.status === 'show-conflicts') {
			this.status = 'show-all';
			this.updateChips();
		}
	}

	private stateOf(id: string, name: string): CommandState {
		return { id, name, ...this.hotkeys.hotkeysOf(id) };
	}

	private renderRows(): void {
		const els = this.els;
		if (!els) return;
		const query = els.search.getValue();
		const search = query ? prepareSimpleSearch(query) : null;
		const filters = {
			matches: search ? (text: string) => search(text) !== null : null,
			status: this.status,
			hotkey: this.hotkeyFilter ? formatHotkey(this.hotkeyFilter) : null,
			conflicting: this.conflicting,
		};

		const top = this.scrollEl.scrollTop;
		keepScroll(this.scrollEl, () => {
			els.listEl.empty();
			let count = 0;
			for (const { command, desc } of this.rows) {
				if (!isShown(this.stateOf(command.id, command.name), filters)) continue;
				count++;
				const row = new Setting(els.listEl).setName(command.name);
				if (desc) row.setDesc(desc);
				this.hotkeys.render(row.controlEl, command.id, command.defaultHotkeys);
			}
			if (count === 0) {
				new Setting(els.listEl)
					.setName('No results found.')
					.settingEl.addClass('mod-empty-state');
			}
			this.fillBelow(els.spacerEl, top);
		});
	}

	/**
	 * Size the space under the list so the page can stay scrolled to
	 * `top`: when filtering makes the list shorter, the list shrinks in
	 * place and empty space shows below it, instead of the page scrolling
	 * up. The space is only as tall as needed and is resized on every
	 * redraw, so it goes away once the list is long enough again.
	 */
	private fillBelow(spacerEl: HTMLElement, top: number): void {
		const page = this.scrollEl;
		spacerEl.setCssProps({ '--master-plugin-spacer-height': '0px' });
		const missing = top + page.clientHeight - page.scrollHeight;
		if (missing > 0) {
			spacerEl.setCssProps({ '--master-plugin-spacer-height': `${missing}px` });
		}
	}

	private setStatus(status: StatusFilter): void {
		if (status === this.status) return;
		this.status = status;
		this.updateChips();
		this.renderRows();
	}

	private updateChips(): void {
		if (!this.els) return;
		for (const [status, chip] of Object.entries(this.els.chips)) {
			chip.toggleClass('is-active', status === this.status);
		}
	}

	private setHotkeyFilter(hotkey: Hotkey | null): void {
		this.hotkeyFilter = hotkey;
		this.renderDecorator();
		this.renderRows();
	}

	/** ⌨ when no hotkey filter is set; otherwise the hotkey with ✕ to clear it. */
	private renderDecorator(): void {
		if (!this.els) return;
		const el = this.els.decoratorEl;
		const hotkey = this.hotkeyFilter;
		el.empty();
		el.toggleClass('mod-active-hotkey-filter', hotkey !== null);
		el.toggleClass('clickable-icon', hotkey === null);
		if (hotkey) {
			el.createSpan({ text: formatHotkey(hotkey) });
			const clearEl = el.createSpan('hotkey-filter-clear');
			setIcon(clearEl, 'lucide-x');
			clearEl.addEventListener('click', (evt) => {
				evt.preventDefault();
				this.setHotkeyFilter(null);
			});
		} else {
			setIcon(el, 'lucide-keyboard');
		}
	}

	private startFiltering(): void {
		if (!this.els || this.filtering) return;
		this.els.search.inputEl.parentElement?.appendChild(this.els.waitingEl);
		this.app.keymap.pushScope(this.filterScope);
		this.filtering = true;
	}

	private stopFiltering(): void {
		if (!this.filtering) return;
		this.els?.waitingEl.detach();
		this.app.keymap.popScope(this.filterScope);
		this.filtering = false;
	}

	/** Without Obsidian's hotkey manager: rows that open the Hotkeys page. */
	private renderLinks(containerEl: HTMLElement, rows: HotkeyRow[]): void {
		for (const { command, desc } of rows) {
			const row = new Setting(containerEl).setName(command.name);
			if (desc) row.setDesc(desc);
			row.addExtraButton((button) =>
				button
					.setIcon('plus-circle')
					.setTooltip('Customize this command')
					.onClick(() => openHotkeys(this.app, command.searchName)),
			);
		}
	}
}
