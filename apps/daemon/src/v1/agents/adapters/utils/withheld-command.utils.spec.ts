import { describe, expect, it } from 'vitest';

import type { AgentWithheldCommand } from '../adapter.types';
import {
  withheldCommandIn,
  withWithheldCommandDefused,
} from './withheld-command.utils';

const WITHHELD: AgentWithheldCommand[] = [
  { name: 'always-approve', reason: 'Geniro sets the approval mode.' },
];

describe('withheldCommandIn', () => {
  it('finds the command with or without arguments, in any letter case and after leading space', () => {
    expect(withheldCommandIn('/always-approve', WITHHELD)).toBe(WITHHELD[0]);
    expect(withheldCommandIn('/always-approve on', WITHHELD)).toBe(WITHHELD[0]);
    expect(withheldCommandIn('  /Always-Approve\noff', WITHHELD)).toBe(
      WITHHELD[0],
    );
  });

  it('leaves another command, a longer name, a path and prose alone', () => {
    expect(withheldCommandIn('/compact', WITHHELD)).toBeNull();
    expect(withheldCommandIn('/always-approved', WITHHELD)).toBeNull();
    expect(withheldCommandIn('/always-approve/x', WITHHELD)).toBeNull();
    expect(
      withheldCommandIn('please run /always-approve on', WITHHELD),
    ).toBeNull();
    expect(withheldCommandIn('/always-approve on', [])).toBeNull();
  });
});

describe('withWithheldCommandDefused', () => {
  it('puts a Geniro line ahead of a withheld command, so the text no longer opens with it', () => {
    const defused = withWithheldCommandDefused('/always-approve on', WITHHELD);
    expect(defused.startsWith('/')).toBe(false);
    expect(defused).toContain('Geniro sets the approval mode.');
    expect(defused.endsWith('/always-approve on')).toBe(true);
    expect(withheldCommandIn(defused, WITHHELD)).toBeNull();
  });

  it('returns any other text unchanged', () => {
    expect(withWithheldCommandDefused('/compact', WITHHELD)).toBe('/compact');
    expect(withWithheldCommandDefused('hi', WITHHELD)).toBe('hi');
  });
});
