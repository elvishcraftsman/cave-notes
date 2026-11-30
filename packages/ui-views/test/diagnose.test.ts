import { describe, expect, it } from 'vitest';
import { applyFix, closestName, explainEmpty } from '../src/diagnose';

const props = ['status', 'due', 'priority', 'assignee'];

describe('did you mean', () => {
  it('finds a likely slip, and only that', () => {
    expect(closestName('staus', props)).toBe('status');
    expect(closestName('priorty', props)).toBe('priority');
    expect(closestName('du', props)).toBe('due');
    expect(closestName('completely', props)).toBeNull();
    expect(closestName('dxx', props)).toBeNull(); // a short name allows one change only
  });
});

describe('an empty view', () => {
  it('says that a page without sub-pages has nothing under it, and offers to add one', () => {
    const e = explainEmpty('under:$this', props);
    expect(e.message).toContain('has no sub-pages yet');
    expect(e.message).toContain('under:$this');
    expect(e.fixes.map((f) => f.kind)).toEqual(['add-page', 'edit-filters']);
  });
  it('knows $self and children: too, and the sort does not count as a filter', () => {
    expect(explainEmpty('children:$self sort:title', props).message).toContain('has no sub-pages yet');
  });
  it('names the other filters when under:$this has some', () => {
    const e = explainEmpty('under:$this status:todo', props);
    expect(e.message).toContain('No sub-page of this page matches “status:todo”');
  });
  it('offers the fix for a misspelt property, which keeps the value and the minus sign', () => {
    const own = 'under:$this -staus:done';
    const e = explainEmpty(own, props);
    expect(e.message).toContain('Did you mean “status”?');
    const fix = e.fixes[0]!;
    expect(fix.kind).toBe('rename-key');
    expect(applyFix(own, fix)).toBe('under:$this -status:done');
    expect(applyFix(own, e.fixes[1]!)).toBe('under:$this');
  });
  it('knows a built-in key from a property, and does not mind capitals', () => {
    expect(explainEmpty('under:$this linked-from:Home', props).message).not.toContain('did you mean');
    expect(explainEmpty('Status:todo', props).message).toBe('No pages match. Add a page, or change the filter.');
  });
  it('says so plainly when a property is simply not there', () => {
    const e = explainEmpty('zzzzzz:1', props);
    expect(e.message).toContain('No page has a property called “zzzzzz”');
    expect(e.fixes[0]!.kind).toBe('remove-filter');
  });
  it('leaves out adding when the view cannot add', () => {
    expect(explainEmpty('status:todo', props, { canAdd: false }).fixes.map((f) => f.kind)).toEqual(['edit-filters']);
  });
});
