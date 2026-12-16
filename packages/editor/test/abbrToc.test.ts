import { EditorSelection, EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { describe as suite, expect, it } from 'vitest';
import { abbreviationsIn, computeDecorations, fullRender, linkAt, livePreview, markAbbreviations, markdownSupport, toc } from '../src/index';
import { describe } from './helpers';

const open = (doc: string, cursor = 0): EditorView => new EditorView({ parent: document.body, state: EditorState.create({ doc, selection: EditorSelection.cursor(cursor), extensions: [markdownSupport(), livePreview({}), toc()] }) });

suite('abbreviations', () => {
  const MD = '# HTML\n\nAn HTML page, `HTML`, [x](HTML.md), XHTML.\n\n*[HTML]: HyperText Markup Language\n‸';
  it('are marked wherever the word is text, with the meaning as tooltip', () => {
    const d = describe(MD);
    expect(d.marks.filter((m) => m.startsWith('cm-abbr:'))).toEqual(['cm-abbr:HTML', 'cm-abbr:HTML']);
    expect(d.lines).toContain('5:cm-abbr-def');
    const titles: string[] = [];
    computeDecorations(d.state, [{ from: 0, to: d.state.doc.length }]).between(0, d.state.doc.length, (_a, _b, v) => void (v.spec.class === 'cm-abbr' && titles.push(v.spec.attributes.title)));
    expect(titles).toEqual(['HyperText Markup Language', 'HyperText Markup Language']);
  });
  it('are found when the definition is out of sight', () => {
    const d = describe(MD);
    let n = 0;
    computeDecorations(d.state, [{ from: 8, to: 20 }]).between(0, d.state.doc.length, (_a, _b, v) => void (v.spec.class === 'cm-abbr' && n++));
    expect(n).toBe(1);
  });
  it('a page shown fully rendered leaves the definitions out', () => {
    const state = EditorState.create({ doc: 'HTML\n\n*[HTML]: x', extensions: [markdownSupport(), fullRender.of(true)] });
    const cls: string[] = [];
    computeDecorations(state, [{ from: 0, to: state.doc.length }]).between(0, state.doc.length, (_a, _b, v) => void cls.push(String(v.spec.class)));
    expect(cls).toContain('cm-fence-hidden');
  });
  it('are marked in a table, and follow a change of the definition', () => {
    const view = open('| A |\n|---|\n| HTML `HTML` |\n\n*[HTML]: one\n', 40);
    const tip = (): string[] => [...view.dom.querySelectorAll<HTMLElement>('.cm-table-cell abbr')].map((a) => a.title);
    expect(tip()).toEqual(['one']);
    const at = view.state.doc.toString().indexOf('one');
    view.dispatch({ changes: { from: at, to: at + 3, insert: 'two' } });
    expect(tip()).toEqual(['two']);
    view.dispatch({ changes: { from: view.state.doc.toString().indexOf('*['), to: view.state.doc.length } });
    expect(tip()).toEqual([]);
    expect(view.dom.querySelector('.cm-table-cell:not(th)')).toBeTruthy();
    view.destroy();
  });
  it('marking twice changes nothing', () => {
    const el = document.createElement('div');
    el.innerHTML = 'a HTML <code>HTML</code>';
    const m = abbreviationsIn(EditorState.create({ doc: '*[HTML]: <b>' }).doc).matcher;
    markAbbreviations(el, m);
    const once = el.innerHTML;
    markAbbreviations(el, m);
    expect(el.innerHTML).toBe(once);
    expect(el.querySelectorAll('abbr')).toHaveLength(1);
    expect(el.querySelector('abbr')!.title).toBe('<b>');
  });
});

suite('${toc()}', () => {
  const MD = 'x\n\n# Title\n\n## Contents\n\n${toc()}\n\n## One\n\n### In\n\n## Two\n\n```\n${toc()}\n```\n';
  const rows = (v: EditorView): string[] => [...v.dom.querySelectorAll<HTMLElement>('.cm-toc-row')].map((r) => `${r.style.paddingLeft} ${r.textContent}`);
  it('lists the headings, follows them as they change, and goes to one', () => {
    const view = open(MD);
    expect(view.dom.querySelectorAll('.cm-toc')).toHaveLength(1); // not the one in code
    expect(rows(view)).toEqual(['0em One', '1.4em In', '0em Two']);
    const at = MD.indexOf('Two');
    view.dispatch({ changes: { from: at, to: at + 3, insert: 'Three' } });
    expect(rows(view)[2]).toBe('0em Three');
    (view.dom.querySelectorAll<HTMLElement>('.cm-toc-link')[2]!).click();
    expect(view.state.doc.lineAt(view.state.selection.main.head).text).toBe('## Three');
    view.destroy();
  });
  it('is shown as written with the cursor on it', () => {
    const view = open(MD, MD.indexOf('${toc()}') + 3);
    expect(view.dom.querySelector('.cm-toc')).toBeNull();
    expect(linkAt(view.state, MD.indexOf('${toc()}') + 3)).toBeNull();
    view.destroy();
  });
  it('${toc(n)} lists only n levels; [[toc]] is a link to a page called toc', () => {
    let view = open('[[toc]]\n');
    expect(view.dom.querySelector('.cm-toc')).toBeNull();
    expect(linkAt(view.state, 3)).not.toBeNull();
    view.destroy();
    view = open(MD.replace('${toc()}', '${toc(1)}'));
    expect(rows(view)).toEqual(['0em One', '0em Two']);
    view.destroy();
    view = open('see ${toc()} here\n\n## A\n');
    expect(view.dom.querySelector('.cm-toc')).toBeNull(); // in a sentence it is not one
    view.destroy();
  });
  it('says so when there is nothing to list', () => {
    const view = open('\n${TOC()}\n');
    expect(view.dom.querySelector('.cm-toc')!.textContent).toContain('headings');
    view.destroy();
  });
});
