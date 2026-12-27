import { describe, expect, it } from 'vitest';

import { pluginFiles } from '../__tests__/plugin-files';
import {
  describePluginFiles,
  describePluginSites,
  pluginFileContent,
} from './plugin-review';

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00]);

describe('describePluginFiles', () => {
  it('lists every file against the approved copy, the changed ones first and plugin.yaml ahead of them', () => {
    const approved = pluginFiles({
      'plugin.yaml': 'name: A',
      'a.js': 'same',
      'gone.js': 'gone',
      'index.html': 'one',
    });
    const now = pluginFiles({
      'plugin.yaml': 'name: B',
      'a.js': 'same',
      'index.html': 'two!',
      'logo.png': PNG,
      'data.bin': PNG,
    });

    expect(
      describePluginFiles(approved, now).map(({ path, change, size, kind }) => [
        path,
        change,
        size,
        kind,
      ]),
    ).toEqual([
      ['plugin.yaml', 'changed', 7, 'text'],
      ['data.bin', 'new', 5, 'other'],
      ['gone.js', 'removed', 4, 'text'],
      ['index.html', 'changed', 4, 'text'],
      ['logo.png', 'new', 5, 'picture'],
      ['a.js', 'unchanged', 4, 'text'],
    ]);
  });

  it('names the hidden characters of a file about to be approved, once each, and of no other', () => {
    const trick = 'a();\t\u202Eb\u202E\u200B\n// 👩‍🚀 ok';
    const files = pluginFiles({
      'new.js': trick,
      'old.js': trick,
      'clean.js': 'a();\r\n',
    });

    const listed = describePluginFiles(pluginFiles({ 'old.js': trick }), files);

    expect(
      Object.fromEntries(listed.map(({ path, hidden }) => [path, hidden])),
    ).toEqual({
      'new.js': ['U+202E', 'U+200B'],
      'clean.js': [],
      'old.js': [],
    });
  });
});

it('marks each site the approved copy lacks, and each unencrypted one', () => {
  expect(
    describePluginSites(
      ['api.github.com'],
      ['api.github.com', 'http://plain.example.com'],
    ),
  ).toEqual([
    { site: 'api.github.com', isNew: false, plain: false },
    { site: 'http://plain.example.com', isNew: true, plain: true },
  ]);
});

describe('pluginFileContent', () => {
  it('gives a text file beside the approved one, a removed one included', () => {
    const approved = pluginFiles({ 'a.js': 'one', 'b.js': 'gone' });
    const now = pluginFiles({ 'a.js': 'two' });

    expect(pluginFileContent('a.js', approved, now)).toEqual({
      path: 'a.js',
      text: 'two',
      approvedText: 'one',
      picture: null,
      approvedPicture: null,
    });
    expect(pluginFileContent('b.js', approved, now)).toMatchObject({
      text: null,
      approvedText: 'gone',
    });
  });

  it('gives a picture as one, and neither for bytes that are no text', () => {
    const now = pluginFiles({ 'logo.png': PNG, 'data.bin': PNG });

    expect(pluginFileContent('logo.png', null, now)).toMatchObject({
      text: null,
      picture: `data:image/png;base64,${PNG.toString('base64')}`,
    });
    expect(pluginFileContent('data.bin', null, now)).toMatchObject({
      text: null,
      picture: null,
    });
  });

  it('knows only the files of the plugin, never a path out of it', () => {
    const now = pluginFiles({ 'a.js': 'one' });

    expect(pluginFileContent('../../settings.json', null, now)).toBeNull();
    expect(pluginFileContent('gone.js', null, now)).toBeNull();
  });
});
