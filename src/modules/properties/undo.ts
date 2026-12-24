import { EditorView } from '@codemirror/view';
import { App, Component, Editor, getFrontMatterInfo, Keymap, MarkdownView, Platform } from 'obsidian';

/** Obsidian internals; not in its public API (checked against 1.16.2). */
interface PropertiesView {
	metadataEditor?: { containerEl: HTMLElement };
}

const TEXT_BOX = '[contenteditable="true"], input[type="text"], input[type="number"]';
const textOf = (el: HTMLElement) => ('value' in el ? el.value : el.textContent);

/**
 * Undo and redo in a note's properties, which Obsidian only has in its text.
 * Property changes are in the note's history too, so this runs that. Typing
 * not saved yet isn't, so while a box holds some, undo stays the box's own.
 */
export class PropertiesUndo extends Component {
	/** The box last focused, and its text then. */
	private focused: { el: HTMLElement; text: unknown } | null = null;

	constructor(private readonly app: App) {
		super();
	}

	onload(): void {
		const open = this.app.workspace.getLeavesOfType('markdown').map((leaf) => leaf.view.containerEl.doc);
		for (const doc of new Set([document, ...open])) this.listen(doc);
		this.registerEvent(this.app.workspace.on('window-open', ({ doc }) => this.listen(doc)));
	}

	private listen(doc: Document): void {
		this.registerDomEvent(doc, 'focusin', ({ target }) => {
			const el = target as HTMLElement;
			this.focused = el.matches(TEXT_BOX) ? { el, text: textOf(el) } : null;
		});
		this.registerDomEvent(doc, 'keydown', (evt) => this.run(evt));
	}

	private run(evt: KeyboardEvent): void {
		const action = actionOf(evt);
		const view = action && this.app.workspace.getActiveViewOfType(MarkdownView);
		const containerEl = (view as PropertiesView | null)?.metadataEditor?.containerEl;
		const target = evt.target as HTMLElement;
		// In reading view the editor, which holds the history, isn't up to date.
		if (!action || !view || view.getMode() !== 'source' || !containerEl?.contains(target)) return;
		if (this.focused?.el === target && textOf(target) !== this.focused.text) return;
		evt.preventDefault();
		// Leaves the box, which would otherwise save its old text over the change when left later.
		containerEl.focus({ preventScroll: true });
		runInPlace(view.editor, action);
	}
}

function actionOf(evt: KeyboardEvent): 'undo' | 'redo' | null {
	if (evt.defaultPrevented || evt.isComposing || evt.altKey || !Keymap.isModifier(evt, 'Mod')) return null;
	const key = evt.key.toLowerCase();
	if (key === 'z') return evt.shiftKey ? 'redo' : 'undo';
	return key === 'y' && !evt.shiftKey && !Platform.isMacOS ? 'redo' : null;
}

/** Undo scrolls to the cursor; put the scroll back if it changed the properties, not the text. */
function runInPlace(editor: Editor, action: 'undo' | 'redo'): void {
	const { cm } = editor as Editor & { cm: EditorView };
	const properties = () => getFrontMatterInfo(editor.getValue()).frontmatter;
	const before = properties();
	const scroll = cm.scrollSnapshot();
	editor[action]();
	if (properties() !== before) cm.dispatch({ effects: scroll });
}
