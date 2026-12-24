import { Feature, SwitchesModule } from '../switches-module';
import { CodeBlockKey, codeBlockTab, enterKey } from './code-block-keys';
import { CodeComments } from './code-comments';

export interface CodeBlocksSettings {
	codeBlockTab: boolean;
	bracesAutoIndent: boolean;
	codeComments: boolean;
}

/** Typing in code blocks as in a code editor, each feature with its own switch. */
export class CodeBlocksModule extends SwitchesModule<CodeBlocksSettings> {
	readonly id = 'code-blocks';
	readonly name = 'Code blocks';
	readonly icon = 'code';
	readonly description = 'Type in code blocks as in a code editor, each feature switched on below.';
	readonly splitFrom = 'commands';
	readonly defaultSettings: CodeBlocksSettings = { codeBlockTab: false, bracesAutoIndent: false, codeComments: false };
	protected readonly features: Feature<keyof CodeBlocksSettings>[] = [
		{
			key: 'codeBlockTab',
			name: 'Tab in code blocks',
			desc: 'In code blocks, Tab indents at the cursor, not the whole line. Selected lines indent as usual.',
			start: ({ app, addExtension }) =>
				new CodeBlockKey(app, addExtension, 'Tab', (view, unit) => codeBlockTab(view.state, unit)),
		},
		{
			key: 'bracesAutoIndent',
			name: 'Braces auto indent',
			desc: 'In code blocks, Enter keeps the indent and adds one after {, ( or [, like VS Code. In other text, Enter between a pair of brackets does the same, except in lists, quotes, tables and properties.',
			start: ({ app, addExtension }) => new CodeBlockKey(app, addExtension, 'Enter', enterKey),
		},
		{
			key: 'codeComments',
			name: 'Comments in code blocks',
			desc: 'In code blocks, Toggle comment uses the block\'s language (//, #, <!-- -->). Unknown languages keep %%.',
			start: ({ app }) => new CodeComments(app),
		},
	];
}
