/*
 * Stand-in for the 'obsidian' package, which only exists inside the app.
 * Only covers what the plugin's code touches when loading and switching
 * modules; it renders no UI. Component mirrors Obsidian 1.15.1's: load()
 * runs onload once, then loads children; unload() unloads children
 * (newest first), runs every registered cleanup (newest first), then
 * onunload.
 */
import { StateField } from '@codemirror/state';
import { parse } from 'yaml';

export class Component {
	_loaded = false;
	_events: (() => void)[] = [];
	_children: Component[] = [];
	/** Test helpers: how often load()/unload() actually ran. */
	loads = 0;
	unloads = 0;

	load(): void {
		if (this._loaded) return;
		this._loaded = true;
		this.loads++;
		this.onload();
		for (const child of this._children.slice()) child.load();
	}

	unload(): void {
		if (!this._loaded) return;
		this._loaded = false;
		this.unloads++;
		while (this._children.length > 0) this._children.pop()?.unload();
		while (this._events.length > 0) this._events.pop()?.();
		this.onunload();
	}

	onload(): void {}
	onunload(): void {}
	addChild<T extends Component>(child: T): T {
		this._children.push(child);
		if (this._loaded) child.load();
		return child;
	}
	removeChild<T extends Component>(child: T): T {
		const i = this._children.indexOf(child);
		if (i >= 0) {
			this._children.splice(i, 1);
			child.unload();
		}
		return child;
	}
	register(cb: () => void): void {
		this._events.push(cb);
	}
	registerDomEvent(el: FakeElement, type: string, listener: (evt: unknown) => void): void {
		el.addEventListener(type, listener);
	}
	/** Like Obsidian: the event is detached on unload (here through the fake ref's `off`). */
	registerEvent(ref?: { off?(): void }): void {
		if (ref?.off) this.register(() => ref.off?.());
	}
}

export class Notice {
	static shown: string[] = [];
	static last: Notice | null = null;
	containerEl = new FakeElement();
	/** Shown until `hide`, as if it never timed out. */
	messageEl = { isConnected: true };
	constructor(message: string) {
		Notice.shown.push(message);
		Notice.last = this;
	}
	hide(): void {
		this.messageEl.isConnected = false;
	}
	get buttons(): { text: string; onClick: () => void }[] {
		return (this.containerEl.children[0]?.children ?? []).map((el) => ({ text: el.text, onClick: () => el.click({}) }));
	}
}

/**
 * An input box. Events are run by hand with `dispatch`. As a number
 * field it behaves like the browser's: text that isn't a plain number
 * reads as '' with `validity.badInput` set.
 */
export class FakeInput {
	value = '';
	type = 'text';
	min = '';
	max = '';
	step = '';
	inputMode = '';
	readonly classes = new Set<string>();
	readonly attributes: Record<string, string> = {};
	readonly validity = { badInput: false };
	visible = true;
	private readonly listeners: Record<string, ((evt: unknown) => void)[]> = {};

	toggleVisibility(visible: boolean): void {
		this.visible = visible;
	}

	addEventListener(type: string, listener: (evt: unknown) => void): void {
		(this.listeners[type] ??= []).push(listener);
	}
	dispatch(type: string, evt: object = {}): void {
		for (const listener of this.listeners[type] ?? []) listener(evt);
	}
	removed = false;
	remove(): void {
		this.removed = true;
	}
	addClass(cls: string): void {
		this.classes.add(cls);
	}
	removeClass(cls: string): void {
		this.classes.delete(cls);
	}
	toggleClass(cls: string, on: boolean): void {
		if (on) this.classes.add(cls);
		else this.classes.delete(cls);
	}
	setAttribute(name: string, value: string): void {
		this.attributes[name] = value;
	}
	blur(): void {
		this.dispatch('blur');
	}
	/** Press `key` in the box. Returns false if the box prevented its default action. */
	press(key: string): boolean {
		let prevented = false;
		this.dispatch('keydown', { key, preventDefault: () => (prevented = true) });
		return !prevented;
	}

	/** Type `text` over the box's contents, as a user would. Returns false if the box refused it. */
	typeIn(text: string): boolean {
		let refused = false;
		this.dispatch('beforeinput', { data: text, preventDefault: () => (refused = true) });
		if (refused) return false;
		this.setTyped(text);
		this.dispatch('input');
		return true;
	}

	/** Put `text` in the box without the typing checks (like pasting past them). */
	force(text: string): void {
		this.setTyped(text);
		this.dispatch('input');
	}

	private setTyped(text: string): void {
		const readable = this.type !== 'number' || /^-?(\d+\.?\d*|\.\d+)$/.test(text) || text === '';
		this.validity.badInput = !readable;
		this.value = readable ? text : '';
	}
}

export class TextComponent {
	inputEl = new FakeInput();
	changed: ((value: string) => unknown) | null = null;
	setValue(value: string): this {
		this.inputEl.value = value;
		return this;
	}
	setPlaceholder(): this {
		return this;
	}
	onChange(callback: (value: string) => unknown): this {
		this.changed = callback;
		return this;
	}
}

export class ToggleComponent {
	value = false;
	changed: ((value: boolean) => unknown) | null = null;
	setValue(value: boolean): this {
		this.value = value;
		return this;
	}
	onChange(callback: (value: boolean) => unknown): this {
		this.changed = callback;
		return this;
	}
}

export class DropdownComponent {
	options: Record<string, string> = {};
	value = '';
	/** Elements put just before the dropdown with `selectEl.before`, in order. */
	readonly placedBefore: unknown[] = [];
	readonly selectEl = { before: (el: unknown) => this.placedBefore.push(el) };
	addOptions(options: Record<string, string>): this {
		Object.assign(this.options, options);
		return this;
	}
	changed: ((value: string) => unknown) | null = null;
	setValue(value: string): this {
		this.value = value;
		return this;
	}
	onChange(callback: (value: string) => unknown): this {
		this.changed = callback;
		return this;
	}
}

/** Records each setting drawn: its name, description and controls. */
export class Setting {
	static drawn: Setting[] = [];
	name = '';
	desc = '';
	readonly texts: TextComponent[] = [];
	/** Lines added under the description with `descEl.createDiv`, and not removed since. */
	readonly descLines: string[] = [];
	readonly descEl = {
		lastElementChild: null as { remove(): void } | null,
		createDiv: ({ text = '' }: { text?: string }) => {
			this.descLines.push(text);
			const line = { remove: () => this.descLines.splice(this.descLines.indexOf(text), 1) };
			this.descEl.lastElementChild = line;
			return line;
		},
	};
	/** Inputs moved to the front of the controls with `controlEl.prepend`. */
	readonly prepended: unknown[] = [];
	readonly controlEl = {
		prepend: (el: unknown) => this.prepended.push(el),
		lastElementChild: null as unknown,
	};
	/** Classes added to the row with `settingEl.addClass`. */
	readonly classes = new Set<string>();
	readonly settingEl = { addClass: (cls: string) => this.classes.add(cls) };
	constructor(public containerEl: unknown) {
		Setting.drawn.push(this);
	}
	setName(name: string): this {
		this.name = name;
		return this;
	}
	setDesc(desc: string): this {
		this.desc = desc;
		return this;
	}
	setHeading(): this {
		return this;
	}
	addText(build: (text: TextComponent) => unknown): this {
		const text = new TextComponent();
		this.texts.push(text);
		build(text);
		return this;
	}
	addTextArea(build: (text: TextComponent) => unknown): this {
		build(new TextComponent());
		return this;
	}
	readonly toggles: ToggleComponent[] = [];
	addToggle(build: (toggle: ToggleComponent) => unknown): this {
		const toggle = new ToggleComponent();
		this.toggles.push(toggle);
		build(toggle);
		return this;
	}
	readonly colorPickers: { value: string; changed?: (value: string) => unknown; visible: boolean }[] = [];
	addColorPicker(build: (picker: unknown) => unknown): this {
		const picker = {
			value: '',
			changed: undefined as ((value: string) => unknown) | undefined,
			visible: true,
			setValue(value: string) {
				picker.value = value;
				return picker;
			},
			onChange(callback: (value: string) => unknown) {
				picker.changed = callback;
				return picker;
			},
		};
		this.colorPickers.push(picker);
		this.controlEl.lastElementChild = { toggleVisibility: (on: boolean) => (picker.visible = on) };
		build(picker);
		return this;
	}
	readonly dropdowns: DropdownComponent[] = [];
	addDropdown(build: (dropdown: DropdownComponent) => unknown): this {
		const dropdown = new DropdownComponent();
		this.dropdowns.push(dropdown);
		build(dropdown);
		return this;
	}
}
/**
 * An element with the Obsidian DOM helpers the code uses. Records its
 * children, text and classes; `click()` runs its click listeners.
 */
export class FakeElement {
	children: FakeElement[] = [];
	text = '';
	readonly classes = new Set<string>();
	hidden = false;
	/** Its window and document, for listeners only. */
	readonly win = { addEventListener() {} };
	readonly doc = { addEventListener() {} };
	parent: FakeElement | null = null;
	/** Laid out at a fixed size unless a test changes it. */
	offsetWidth = 600;
	offsetHeight = 400;
	clientHeight = 800;
	/** CSS properties set with setCssProps. */
	readonly style: Record<string, string> = {};
	contentEditable = 'inherit';
	spellcheck = true;
	readonly attrs: Record<string, string> = {};
	/** The top of a page: an element is connected while one is among its ancestors. */
	isPageRoot = false;
	private readonly listeners: Record<string, ((evt: unknown) => void)[]> = {};
	private readonly clicks: ((evt: unknown) => void)[] = [];
	constructor(cls = '') {
		for (const c of cls.split(' ').filter(Boolean)) this.classes.add(c);
	}
	private child(opts?: string | { cls?: string; text?: string; attr?: Record<string, string> }): FakeElement {
		const el = new FakeElement(typeof opts === 'string' ? opts : (opts?.cls ?? ''));
		el.text = typeof opts === 'string' ? '' : (opts?.text ?? '');
		if (typeof opts === 'object') Object.assign(el.attrs, opts.attr);
		el.parent = this;
		this.children.push(el);
		return el;
	}
	createDiv(opts?: string | { cls?: string; text?: string }): FakeElement {
		return this.child(opts);
	}
	createSpan(opts?: string | { cls?: string; text?: string }): FakeElement {
		return this.child(opts);
	}
	createEl(_tag: string, opts?: string | { cls?: string; text?: string }): FakeElement {
		return this.child(opts);
	}
	ariaDisabled: string | null = null;
	get parentElement(): FakeElement | null {
		return this.parent;
	}
	appendText(text: string): void {
		this.child({ text });
	}
	setText(text: string): void {
		this.text = text;
	}
	empty(): void {
		this.children = [];
	}
	remove(): void {
		if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this);
		this.parent = null;
	}
	prepend(...els: FakeElement[]): void {
		for (const el of els) el.remove();
		for (const el of els) el.parent = this;
		this.children.unshift(...els);
	}
	getBoundingClientRect(): { x: number; y: number; bottom: number; width: number } {
		return { x: 0, y: 0, bottom: 0, width: 0 };
	}
	/** The nearest of itself and its ancestors with one of the classes in `selector` (".a, .b"). */
	closest(selector: string): FakeElement | null {
		const names = selector.split(',').map((s) => s.trim().replace(/^\./, ''));
		return names.some((n) => this.classes.has(n)) ? this : (this.parent?.closest(selector) ?? null);
	}
	get isConnected(): boolean {
		return this.parent ? this.parent.isConnected : this.isPageRoot;
	}
	setAttribute(name: string, value: string): void {
		this.attrs[name] = value;
	}
	getAttribute(name: string): string | null {
		return this.attrs[name] ?? null;
	}
	addClass(...cls: string[]): void {
		for (const c of cls) this.classes.add(c);
	}
	removeClass(...cls: string[]): void {
		for (const c of cls) this.classes.delete(c);
	}
	hasClass(cls: string): boolean {
		return this.classes.has(cls);
	}
	toggleClass(cls: string, on: boolean): void {
		if (on) this.classes.add(cls);
		else this.classes.delete(cls);
	}
	toggle(show: boolean): void {
		this.hidden = !show;
	}
	toggleVisibility(visible: boolean): void {
		this.style.visibility = visible ? '' : 'hidden';
	}
	setCssProps(props: Record<string, string>): void {
		Object.assign(this.style, props);
	}
	addEventListener(type: string, listener: (evt: unknown) => void): void {
		if (type === 'click') this.clicks.push(listener);
		(this.listeners[type] ??= []).push(listener);
	}
	getText(): string {
		return this.text;
	}
	/** Leaving the element runs its blur listeners. */
	blur(): void {
		for (const listener of this.listeners.blur ?? []) listener({});
	}
	click(evt: unknown = {}): void {
		for (const listener of this.clicks) listener(evt);
	}
	dispatch(type: string, evt: object = {}): void {
		for (const listener of this.listeners[type] ?? []) listener(evt);
	}
	/** All text inside, in order. */
	get textContent(): string {
		return this.text + this.children.map((c) => c.textContent).join('');
	}
	/** Descendants with class `cls` (a leading "." is ignored). */
	findAll(cls: string): FakeElement[] {
		const name = cls.replace(/^\./, '');
		return this.children.flatMap((c) => [...(c.classes.has(name) ? [c] : []), ...c.findAll(name)]);
	}
	find(selector: string): FakeElement | null {
		return this.findAll(selector.replace(/^\./, ''))[0] ?? null;
	}
}

/** Closed by its leaf: in Obsidian, leaf.detach() calls view.close(). */
export class FileView extends Component {
	contentEl = new FakeElement();
	/** ItemView's: the title in the tab's header. */
	titleEl = new FakeElement('view-header-title');
	file: unknown = null;
	/** Like Obsidian: the view's app is its leaf's. */
	app: unknown;
	constructor(public leaf: { app?: unknown }) {
		super();
		this.app = leaf.app;
	}
	async close(): Promise<void> {
		this.unload();
		await this.onClose();
	}
	async onClose(): Promise<void> {}
	async onRename(): Promise<void> {}
	getEphemeralState(): Record<string, unknown> {
		return {};
	}
	setEphemeralState(_state: unknown): void {}
}
export class EditableFileView extends FileView {
	async onOpen(): Promise<void> {}
	onPaneMenu(): void {}
}
/** Like Obsidian 1.16.2's: `data` is the text last loaded or typed. */
export class TextFileView extends EditableFileView {
	data = '';
	saveRequests = 0;
	requestSave = (): void => void this.saveRequests++;
	async setState(): Promise<void> {}
	getState(): Record<string, unknown> {
		return { file: 'x' };
	}
	async onRename(): Promise<void> {}
}
export class MarkdownRenderChild extends Component {
	constructor(public containerEl: unknown) {
		super();
	}
}
type CodeBlockHandler = (source: string, el: unknown, ctx: unknown) => unknown;
/** Records the post processors and code block handlers registered, like Obsidian 1.15.1. */
export class MarkdownPreviewRenderer {
	static postProcessors = new Set<unknown>();
	static codeBlockPostProcessors: Record<string, CodeBlockHandler> = {};
	static createCodeBlockPostProcessor(language: string, handler: CodeBlockHandler): unknown {
		return { language, handler };
	}
	static registerPostProcessor(postProcessor: unknown): void {
		this.postProcessors.add(postProcessor);
	}
	static unregisterPostProcessor(postProcessor: unknown): void {
		this.postProcessors.delete(postProcessor);
	}
	static registerCodeBlockPostProcessor(language: string, handler: CodeBlockHandler): void {
		if (Object.hasOwn(this.codeBlockPostProcessors, language)) {
			throw new Error(`Code block postprocessor for language ${language} is already registered`);
		}
		this.codeBlockPostProcessors[language] = handler;
	}
	static unregisterCodeBlockPostProcessor(language: string): void {
		delete this.codeBlockPostProcessors[language];
	}
}
export class MarkdownView {}
export class TAbstractFile {
	constructor(public path = '') {}
}
export class TFile extends TAbstractFile {
	stat = { ctime: 0, mtime: 0, size: 0 };
	get extension(): string {
		return this.path.split('.').pop() ?? '';
	}
	get name(): string {
		return this.path.split('/').pop() ?? '';
	}
	get basename(): string {
		return this.name.replace(/\.[^.]*$/, '');
	}
}
export class PluginSettingTab {}
// The yaml package (already installed for linting) stands in for Obsidian's YAML parser.
export const parseYaml = (text: string): unknown => parse(text);
/** Like Obsidian's: frontmatter is a leading block between two `---` lines. */
export function getFrontMatterInfo(content: string) {
	const match = /^---\r?\n(?:([\s\S]*?)\r?\n)?---(?:\r?\n|$)/.exec(content);
	if (!match) return { exists: false, frontmatter: '', from: 0, to: 0, contentStart: 0 };
	const frontmatter = match[1] ?? '';
	return { exists: true, frontmatter, from: 4, to: 4 + frontmatter.length, contentStart: match[0].length };
}
/** Records its items and where it was shown. */
export class Menu {
	static last: Menu | null = null;
	parentEl: unknown = null;
	shownAt: unknown = null;
	items: { title?: string; checked?: boolean; disabled?: boolean; onClick?: () => void }[] = [];
	constructor() {
		Menu.last = this;
	}
	addItem(make: (item: unknown) => void): this {
		const record: Menu['items'][number] = {};
		const item = {
			setTitle: (title: string) => ((record.title = title), item),
			setChecked: (checked: boolean) => ((record.checked = checked), item),
			setDisabled: (disabled: boolean) => ((record.disabled = disabled), item),
			onClick: (onClick: () => void) => ((record.onClick = onClick), item),
		};
		make(item);
		this.items.push(record);
		return this;
	}
	setParentElement(el: unknown): this {
		this.parentEl = el;
		return this;
	}
	showAtPosition(position: unknown): this {
		this.shownAt = position;
		return this;
	}
}
export function setIcon(): void {}
export function setTooltip(el: { tooltip?: string }, text: string): void {
	el.tooltip = text;
}
/** Like Obsidian's: the link without its #heading or #^block part. */
/** What the code reads the editor's file from. */
export const editorInfoField = { name: 'editorInfoField' };
/** Whether the editor is in Live Preview; tests set `livePreview.on`. */
export const livePreview = { on: false };
export const editorLivePreviewField = StateField.define<boolean>({ create: () => livePreview.on, update: (on) => on });
export async function loadMathJax(): Promise<void> {}
export function renderMath(): HTMLElement {
	throw new Error('No MathJax in tests');
}
export async function finishRenderMath(): Promise<void> {}
export function getLinkpath(link: string): string {
	return link.replace(/#.*$/, '');
}
export const Keymap = {
	isModEvent: (evt?: { metaKey?: boolean }) => Boolean(evt?.metaKey),
	/** As on macOS, where Mod is Cmd. */
	isModifier: (evt: { metaKey?: boolean; ctrlKey?: boolean }, modifier: string) =>
		Boolean(modifier === 'Mod' || modifier === 'Meta' ? evt.metaKey : modifier === 'Ctrl' && evt.ctrlKey),
};
/** Runs at once, so tests needn't wait; `cancel` is there for cleanup. */
export function debounce<T extends unknown[]>(fn: (...args: T) => unknown) {
	return Object.assign((...args: T) => void fn(...args), { cancel() {} });
}
type KeyHandler = (evt: KeyboardEvent, ctx: unknown) => unknown;

/** Keeps its handlers, so tests can simulate key presses. */
export class Scope {
	handlers: { modifiers: string[] | null; key: string | null; func: KeyHandler }[] = [];
	register(modifiers: string[] | null, key: string | null, func: KeyHandler): unknown {
		const handler = { modifiers, key, func };
		this.handlers.push(handler);
		return handler;
	}
	unregister(handler: unknown): void {
		this.handlers = this.handlers.filter((h) => h !== handler);
	}
}
/** Tests run as if on desktop macOS. */
export const Platform = {
	isDesktop: true,
	isDesktopApp: true,
	isMobile: false,
	isMobileApp: false,
	isMacOS: true,
	isWin: false,
	isLinux: false,
};
/**
 * Pages `requestUrl` serves, by address, and the requests it got
 * ("GET https://…", "HEAD https://…"). Addresses without a page get an
 * empty 200 answer.
 */
export const fakeWeb = {
	pages: {} as Record<string, { status: number; type: string; html: string }>,
	requests: [] as string[],
};

export async function requestUrl(req?: { url: string; method?: string }): Promise<unknown> {
	if (!req) return { status: 200, headers: {}, text: '' };
	fakeWeb.requests.push(`${req.method ?? 'GET'} ${req.url}`);
	const page = fakeWeb.pages[req.url];
	if (!page) return { status: 200, headers: {}, text: '' };
	return {
		status: page.status,
		headers: { 'Content-Type': page.type },
		text: req.method === 'HEAD' ? '' : page.html,
	};
}
export class SearchComponent {}
export function prepareSimpleSearch(): () => null {
	return () => null;
}
