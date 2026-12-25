import { describe, expect, it } from 'vitest';
import { textMenuTemplate } from '../../../src/main/shell/textMenu';

const editFlags = { canCut: false, canCopy: false, canPaste: true, canSelectAll: true };

describe('the menu of a right click on text (macOS)', () => {
  it('a text field: the four of the system, each only where it can do something', () => {
    const m = textMenuTemplate('zh-CN', { isEditable: true, selectionText: '', editFlags });
    expect(m.map((i) => i.role ?? i.type)).toEqual(['cut', 'copy', 'paste', 'separator', 'selectAll']);
    expect(m.map((i) => i.enabled)).toEqual([false, false, true, undefined, true]);
  });

  it('text that was selected can be copied; anywhere else there is no menu', () => {
    const at = { isEditable: false, editFlags: { ...editFlags, canCopy: true } };
    expect(textMenuTemplate('en', { ...at, selectionText: 'a word' }).map((i) => i.role)).toEqual(['copy']);
    expect(textMenuTemplate('en', { ...at, selectionText: ' \n' })).toEqual([]);
  });
});
