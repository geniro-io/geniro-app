import { describe, expect, it } from 'vitest';

import {
  DEFAULT_COMMIT_ADDRESS_TEMPLATE,
  DEFAULT_COMMIT_NAME_TEMPLATE,
} from '../../shared/commit-identity';
import {
  addressTemplateProblem,
  nameTemplateProblem,
} from './commit-templates';

describe('nameTemplateProblem', () => {
  it('accepts the default and a template with no placeholder', () => {
    expect(nameTemplateProblem(DEFAULT_COMMIT_NAME_TEMPLATE)).toBeNull();
    expect(nameTemplateProblem('Geniro agent')).toBeNull();
  });

  it('refuses an empty or blank template', () => {
    expect(nameTemplateProblem('')).not.toBeNull();
    expect(nameTemplateProblem('   ')).not.toBeNull();
  });

  it('counts the trimmed text against the 200-character limit', () => {
    expect(nameTemplateProblem(`  ${'a'.repeat(200)}  `)).toBeNull();
    expect(nameTemplateProblem('a'.repeat(201))).toContain('201');
  });

  it('refuses a control character', () => {
    expect(nameTemplateProblem('{name}\u0007')).not.toBeNull();
    expect(nameTemplateProblem('{name}\n{team}')).not.toBeNull();
  });
});

describe('addressTemplateProblem', () => {
  it('accepts the default and a template on the user’s own domain', () => {
    expect(addressTemplateProblem(DEFAULT_COMMIT_ADDRESS_TEMPLATE)).toBeNull();
    expect(addressTemplateProblem('agents+{member}@example.com')).toBeNull();
  });

  it('refuses a template without {member}, which would give every member one address', () => {
    expect(addressTemplateProblem('agents@example.com')).toContain('{member}');
    expect(addressTemplateProblem('{team}@bots.example.com')).toContain(
      '{member}',
    );
  });

  it('refuses a template that builds no address', () => {
    expect(addressTemplateProblem('{member}.{team}')).toContain(
      'does not make an email address',
    );
    expect(
      addressTemplateProblem('{member} {team}@example.com'),
    ).not.toBeNull();
    expect(addressTemplateProblem('@example.com')).not.toBeNull();
  });

  it('keeps every refusal to one short line, so the row under the field never grows', () => {
    const refusals = [
      addressTemplateProblem(''),
      addressTemplateProblem(`${'a'.repeat(2000)}@example.com`),
      addressTemplateProblem('{member}@example.com\u0007'),
      addressTemplateProblem('{team}@bots.example.com'),
      addressTemplateProblem('{member}.{team}'),
      nameTemplateProblem('a'.repeat(2000)),
    ];
    for (const refusal of refusals) {
      expect(refusal).not.toBeNull();
      expect(refusal!.length).toBeLessThanOrEqual(44);
    }
  });

  it('refuses an empty template, a long one and a control character', () => {
    expect(addressTemplateProblem('')).not.toBeNull();
    expect(addressTemplateProblem(`${'a'.repeat(250)}@example.com`)).toContain(
      'At most 254',
    );
    expect(addressTemplateProblem('{member}@example.com\u0000')).not.toBeNull();
  });
});
