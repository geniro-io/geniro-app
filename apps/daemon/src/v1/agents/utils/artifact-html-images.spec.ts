import { describe, expect, it } from 'vitest';

import { cpuMs } from '../../../__tests__/cpu-time';
import {
  ARTIFACT_IMAGE_FILE,
  imageTagsAreWhole,
  isArtifactImageExtension,
  isLocalSource,
  mapImageSources,
  mapMediaSources,
  mapStoredImageSources,
  mapStoredMediaSources,
  mediaTagsAreWhole,
} from './artifact-html-images';

describe('mapMediaSources', () => {
  it('maps the src of audio, video and source tags, and leaves images and srcset alone', () => {
    const html =
      '<audio src="/tmp/a.mp3"></audio><video controls src=/tmp/v.mp4></video>' +
      '<video><source src="/tmp/w.webm" type="video/webm"></video>' +
      '<img src="/tmp/p.png"><picture><source srcset="/tmp/s.png"></picture>' +
      '<audiox src="/tmp/no.mp3">';
    const seen: string[] = [];

    const out = mapMediaSources(html, (src) => {
      seen.push(src);
      return `media/${seen.length}`;
    });

    expect(seen).toEqual(['/tmp/a.mp3', '/tmp/v.mp4', '/tmp/w.webm']);
    expect(out).toBe(
      '<audio src="media/1"></audio><video controls src=media/2></video>' +
        '<video><source src="media/3" type="video/webm"></video>' +
        '<img src="/tmp/p.png"><picture><source srcset="/tmp/s.png"></picture>' +
        '<audiox src="/tmp/no.mp3">',
    );
  });

  it('leaves image tags to mapImageSources', () => {
    const html = '<img src="/tmp/p.png"><audio src="/tmp/a.mp3">';

    expect(mapImageSources(html, () => 'images/x.png')).toBe(
      '<img src="images/x.png"><audio src="/tmp/a.mp3">',
    );
  });
});

describe('mediaTagsAreWhole', () => {
  it('accepts closed media tags, a `>` inside a quoted value among them, and refuses an unclosed one', () => {
    expect(mediaTagsAreWhole('<video src="/tmp/v.mp4" controls></video>')).toBe(
      true,
    );
    expect(mediaTagsAreWhole('<audio src="/tmp/a.mp3">')).toBe(true);
    expect(mediaTagsAreWhole('<audio title="a > b" src="/tmp/a.mp3">')).toBe(
      true,
    );
    expect(mediaTagsAreWhole('<p>x</p><video src="/tmp/v.mp4')).toBe(false);
  });

  it('ignores an unclosed image tag, which imageTagsAreWhole judges', () => {
    expect(mediaTagsAreWhole('<p>x</p><img src="/tmp/a.png')).toBe(true);
  });
});

describe('mapImageSources', () => {
  it('replaces the src of every image tag, whatever its quoting', () => {
    const html =
      '<img src="/tmp/a.png"> <img src=\'/tmp/b.png\'> <img alt=x src=/tmp/c.png>';
    const seen: string[] = [];

    const out = mapImageSources(html, (src) => {
      seen.push(src);
      return `images/${seen.length}.png`;
    });

    expect(seen).toEqual(['/tmp/a.png', '/tmp/b.png', '/tmp/c.png']);
    expect(out).toBe(
      '<img src="images/1.png"> <img src=\'images/2.png\'> <img alt=x src=images/3.png>',
    );
  });

  it('leaves data-src, srcset and every byte outside an image tag as written', () => {
    const html =
      '<p>see src="/tmp/no.png"</p><img data-src="/tmp/x.png" srcset="/tmp/y.png 2x" src="/tmp/z.png" width="40">';

    const out = mapImageSources(html, () => 'images/z.png');

    expect(out).toBe(
      '<p>see src="/tmp/no.png"</p><img data-src="/tmp/x.png" srcset="/tmp/y.png 2x" src="images/z.png" width="40">',
    );
  });

  it('reads the src of a tag whose quoted value holds a `>`, which is part of the value', () => {
    const seen: string[] = [];
    const out = mapImageSources('<img alt="a > b" src="/tmp/x.png">', (src) => {
      seen.push(src);
      return 'images/x.png';
    });

    expect(seen).toEqual(['/tmp/x.png']);
    expect(out).toBe('<img alt="a > b" src="images/x.png">');
  });

  it('does not take a src= inside another attribute value for the src', () => {
    for (const alt of [
      'src=/tmp/nope.png',
      'see src=/tmp/nope.png',
      "it's src='/tmp/nope.png'",
    ]) {
      const seen: string[] = [];
      const out = mapImageSources(
        `<img alt="${alt}" src="/tmp/y.png">`,
        (src) => {
          seen.push(src);
          return 'images/y.png';
        },
      );

      expect(seen).toEqual(['/tmp/y.png']);
      expect(out).toBe(`<img alt="${alt}" src="images/y.png">`);
    }
  });

  it('maps only the first src, which is the one a browser shows', () => {
    const seen: string[] = [];
    const out = mapImageSources(
      '<img src="/tmp/a.png" src="/tmp/b.png">',
      (src) => {
        seen.push(src);
        return 'images/a.png';
      },
    );

    expect(seen).toEqual(['/tmp/a.png']);
    expect(out).toBe('<img src="images/a.png" src="/tmp/b.png">');
  });

  it('leaves a tag whose src has no value alone', () => {
    const html = '<img src alt="x">';
    expect(mapImageSources(html, () => 'images/x.png')).toBe(html);
  });

  it('writes a source back untouched, quoting and all, when the mapping keeps it', () => {
    const html = '<img src=/tmp/c.png>';
    expect(mapImageSources(html, (src) => src)).toBe(html);
  });
});

describe('isLocalSource', () => {
  it('admits absolute and relative paths, and refuses schemes, protocol-relative hosts and empty sources', () => {
    expect(isLocalSource('/tmp/a.png')).toBe(true);
    expect(isLocalSource('shots/a.png')).toBe(true);
    expect(isLocalSource('data:image/png;base64,AAAA')).toBe(false);
    expect(isLocalSource('https://example.com/a.png')).toBe(false);
    expect(isLocalSource('//cdn.example.com/a.png')).toBe(false);
    expect(isLocalSource('   ')).toBe(false);
  });

  it('takes a file: address as a local picture, and leaves a fragment or query alone', () => {
    expect(isLocalSource('file:///tmp/a.png')).toBe(true);
    expect(isLocalSource('#top')).toBe(false);
    expect(isLocalSource('?v=2')).toBe(false);
  });
});

describe('mapImageSources, as a browser reads a tag', () => {
  it('reads an unquoted source to whitespace or `>`, so a quote inside it is part of the path', () => {
    // A browser keeps the apostrophe: the value is /tmp/it's.png, and the text after
    // the tag is not part of it.
    const seen: string[] = [];
    const out = mapImageSources(
      "<img src=/tmp/it's.png><p>don't</p>",
      (src) => {
        seen.push(src);
        return 'images/x.png';
      },
    );

    expect(seen).toEqual(["/tmp/it's.png"]);
    expect(out).toBe("<img src=images/x.png><p>don't</p>");
  });

  it('matches the tag name and the attribute name without regard to case', () => {
    const out = mapImageSources('<IMG SRC="/tmp/a.png">', () => 'images/a.png');
    expect(out).toBe('<IMG SRC="images/a.png">');
  });

  it('leaves a tag whose name only begins with img alone', () => {
    const html = '<imgx src="/tmp/a.png"><img-x src="/tmp/b.png">';
    expect(mapImageSources(html, () => 'images/a.png')).toBe(html);
  });

  it('leaves the tag the page ends inside as written, since a browser drops it', () => {
    // The first picture is rewritten; the second tag has no `>`, so the page is
    // written back from it on, as the agent wrote it.
    const html = '<img src="/tmp/a.png"><img src="/tmp/b.png';
    expect(mapImageSources(html, () => 'images/a.png')).toBe(
      '<img src="images/a.png"><img src="/tmp/b.png',
    );
  });

  it('reads a page of many unclosed tags in linear time, not in time that grows with its square', async () => {
    // A page of 512KB of unclosed openers once cost about a minute of CPU on the
    // daemon's one thread. The bound is generous: a linear pass takes milliseconds.
    const html = '<img alt="x" '.repeat(45_000);
    let out = '';
    const spent = await cpuMs(() => {
      out = mapImageSources(html, () => 'images/a.png');
    });

    expect(out).toBe(html);
    expect(spent).toBeLessThan(2000);
  });
});

describe('imageTagsAreWhole', () => {
  it('accepts a page whose image tags close, with a `>` written as &gt; or quotes inside a value', () => {
    expect(imageTagsAreWhole('<img alt="a &gt; b" src="/tmp/x.png">')).toBe(
      true,
    );
    expect(imageTagsAreWhole(`<img alt='say "hi"' src="/tmp/x.png">`)).toBe(
      true,
    );
    expect(imageTagsAreWhole('<p>no pictures, and a > here</p>')).toBe(true);
  });

  it('does not take a tag such as <img-x for an image tag', () => {
    expect(imageTagsAreWhole('<img-x src="/tmp/a.png"')).toBe(true);
  });

  it('accepts an apostrophe inside an unquoted value, which a browser keeps as part of it', () => {
    expect(imageTagsAreWhole("<img src=/tmp/it's.png><p>don't</p>")).toBe(true);
  });

  it('accepts a `>` inside a quoted value, which a browser reads as part of the value', () => {
    expect(imageTagsAreWhole('<img alt="a > b" src="/tmp/x.png">')).toBe(true);
  });

  it('refuses a page that ends inside the opening of an image, however it is spelled', () => {
    for (const end of [
      '<img',
      '<IMG alt="x',
      '<image src=/tmp/a.png',
      '<img src="/tmp/a.png"/',
    ]) {
      expect(imageTagsAreWhole(`<div><p>hi ${end}`)).toBe(false);
    }
  });

  it('does not refuse a page that ends inside some other tag', () => {
    expect(imageTagsAreWhole('<p>hi</p><div class="x')).toBe(true);
  });

  it('refuses a tag that never closes at the end of the page', () => {
    expect(
      imageTagsAreWhole('<img src="/tmp/a.png"><img src="/tmp/b.png'),
    ).toBe(false);
  });

  it('checks a page of many closed tags in linear time', async () => {
    const html = '<img alt="x" src="/tmp/a.png">'.repeat(20_000);
    let whole = false;
    const spent = await cpuMs(() => {
      whole = imageTagsAreWhole(html);
    });

    expect(whole).toBe(true);
    expect(spent).toBeLessThan(2000);
  });
});

describe('an <img inside a script, a style or a comment', () => {
  const SCRIPT_STRINGS =
    '<script>' +
    "const row = '<img src=\"' + url + '\">';" +
    'const card = `<img src="${url}" alt="x">`;' +
    "const half = '<img alt=\"' + label;" +
    '</script>';

  it('is text: no source is read from it and nothing in it is rewritten', () => {
    const html = `${SCRIPT_STRINGS}<style>.x::after { content: '<img src="/tmp/s.png">'; }</style><!-- <img src="/tmp/c.png"> -->`;
    const seen: string[] = [];

    const out = mapImageSources(html, (src) => {
      seen.push(src);
      return 'images/x.png';
    });

    expect(seen).toEqual([]);
    expect(out).toBe(html);
  });

  it('is not asked to close, where the same tag in the markup is', () => {
    expect(imageTagsAreWhole(SCRIPT_STRINGS)).toBe(true);
    expect(imageTagsAreWhole('<!-- <img src="/tmp/a.png -->')).toBe(true);
    expect(imageTagsAreWhole(`${SCRIPT_STRINGS}<img src="/tmp/a.png`)).toBe(
      false,
    );
  });

  it('leaves the real pictures around it to be read, in the order the page has them', () => {
    const html = `<img src="/tmp/a.png">${SCRIPT_STRINGS}<!-- <img src="/tmp/n.png"> --><p><img src="/tmp/b.png"></p>`;
    const seen: string[] = [];

    const out = mapImageSources(html, (src) => {
      seen.push(src);
      return `images/${seen.length}.png`;
    });

    expect(seen).toEqual(['/tmp/a.png', '/tmp/b.png']);
    expect(out).toBe(
      `<img src="images/1.png">${SCRIPT_STRINGS}<!-- <img src="/tmp/n.png"> --><p><img src="images/2.png"></p>`,
    );
  });

  it('reads the picture after a script closes, however the script is cased and spaced', () => {
    const seen: string[] = [];

    mapImageSources(
      '<SCRIPT type="module">x = \'<img src="/tmp/in.png">\'</SCRIPT ><img src="/tmp/out.png">',
      (src) => {
        seen.push(src);
        return src;
      },
    );

    expect(seen).toEqual(['/tmp/out.png']);
  });

  it('does not take <scripts, <styles or a tag named like them for a script', () => {
    const seen: string[] = [];

    mapImageSources(
      '<scripts><img src="/tmp/a.png"></scripts><styled><img src="/tmp/b.png"></styled>',
      (src) => {
        seen.push(src);
        return src;
      },
    );

    expect(seen).toEqual(['/tmp/a.png', '/tmp/b.png']);
  });

  it('takes a script that never closes, as a browser does, for text to the end of the page', () => {
    const seen: string[] = [];

    mapImageSources(
      '<img src="/tmp/a.png"><script>x = \'<img src="/tmp/b.png">\'',
      (src) => {
        seen.push(src);
        return src;
      },
    );

    expect(seen).toEqual(['/tmp/a.png']);
  });

  it('reads an <image> in a stored page as the <img> it is', () => {
    const seen: string[] = [];

    const out = mapStoredImageSources(
      '<image src="images/a.png"><IMAGE alt=x src=images/b.png>',
      (src) => {
        seen.push(src);
        return `data:${src}`;
      },
    );

    expect(seen).toEqual(['images/a.png', 'images/b.png']);
    expect(out).toBe(
      '<image src="data:images/a.png"><IMAGE alt=x src=data:images/b.png>',
    );
  });

  it('is read again by the stored-page variants, as serving a stored page does', () => {
    const html =
      '<script>x = \'<img src="images/a.png"><video src="media/b.mp4">\'</script>';
    const images: string[] = [];
    const media: string[] = [];

    mapStoredImageSources(html, (src) => {
      images.push(src);
      return src;
    });
    mapStoredMediaSources(html, (src) => {
      media.push(src);
      return src;
    });

    expect(images).toEqual(['images/a.png']);
    expect(media).toEqual(['media/b.mp4']);
  });

  it('reads a page of many unclosed openers in linear time', async () => {
    const spent = await cpuMs(() => {
      for (const html of [
        '<script '.repeat(60_000),
        `${'<script '.repeat(60_000)}>`,
        '<!--'.repeat(120_000),
        `${'<style '.repeat(60_000)}>`,
      ]) {
        mapImageSources(html, () => 'images/a.png');
        imageTagsAreWhole(html);
      }
    });

    expect(spent).toBeLessThan(2000);
  });
});

describe('mapMediaSources and mediaTagsAreWhole on text', () => {
  it('read no source out of a script string and do not ask it to close', () => {
    const html =
      "<script>const v = '<video src=\"' + url + '\">'; const a = '<audio alt=\"' + label;</script>";
    const seen: string[] = [];

    const out = mapMediaSources(html, (src) => {
      seen.push(src);
      return 'media/x.mp4';
    });

    expect(seen).toEqual([]);
    expect(out).toBe(html);
    expect(mediaTagsAreWhole(html)).toBe(true);
    expect(mediaTagsAreWhole(`${html}<audio src="/tmp/a.mp3`)).toBe(false);
  });
});

describe('an <img the browser draws', () => {
  const DRAWN: [string, string][] = [
    [
      'after a <script in an attribute value',
      '<p title="<script>"></p><img src="/etc/hosts"><p>x</p>',
    ],
    [
      'after a <!-- in an attribute value',
      '<p title="<!--"></p><img src="/etc/hosts"><p>--></p>',
    ],
    ['after an empty comment', '<!--><img src="/etc/hosts"><!-- -->'],
    [
      'after a comment that is only a dash',
      '<!---><img src="/etc/hosts"><!-- -->',
    ],
    [
      'after a comment closed by --!>',
      '<!-- a --!><img src="/etc/hosts"><!-- -->',
    ],
    [
      'in an svg style, which is not raw text there',
      '<svg><style><img src="/etc/hosts"></style></svg>',
    ],
    [
      'after a textarea holding a script opener',
      '<textarea><script></textarea><img src="/etc/hosts"><p>x</p>',
    ],
    [
      'written as <image, which a browser reads as <img',
      '<image src="/etc/hosts">',
    ],
    [
      'inside a template, which a script clones',
      '<template><img src="/etc/hosts"></template>',
    ],
    [
      'after a title holding a script opener',
      '<title><script></title><img src="/etc/hosts">',
    ],
  ];

  it.each(DRAWN)('is read when it stands %s', (_name, html) => {
    const seen: string[] = [];

    const out = mapImageSources(html, (src) => {
      seen.push(src);
      return 'images/x.png';
    });

    expect(seen).toEqual(['/etc/hosts']);
    expect(out).toBe(html.replace('/etc/hosts', 'images/x.png'));
  });

  it('is text where the browser reads text: in a textarea, a title, a noscript and a script in a template', () => {
    const seen: string[] = [];

    mapImageSources(
      '<textarea><img src="/tmp/a.png"></textarea><title><img src="/tmp/b.png"></title>' +
        '<noscript><img src="/tmp/c.png"></noscript>' +
        '<template><script>x = \'<img src="/tmp/d.png">\'</script></template>',
      (src) => {
        seen.push(src);
        return src;
      },
    );

    expect(seen).toEqual([]);
  });

  it('is read in order of the page even where the parser moves it, as it does out of a table', () => {
    const seen: string[] = [];

    const out = mapImageSources(
      '<img src="/tmp/a.png"><table><img src="/tmp/b.png"><tr><td><img src="/tmp/c.png"></td></tr></table>',
      (src) => {
        seen.push(src);
        return src.replace('/tmp/', 'images/');
      },
    );

    expect(seen).toEqual(['/tmp/a.png', '/tmp/b.png', '/tmp/c.png']);
    expect(out).toBe(
      '<img src="images/a.png"><table><img src="images/b.png"><tr><td><img src="images/c.png"></td></tr></table>',
    );
  });

  it('is found in a page nested as deep as a browser nests it', () => {
    const html = `${'<div>'.repeat(400)}<img src="/tmp/deep.png">`;
    const seen: string[] = [];

    mapImageSources(html, (src) => {
      seen.push(src);
      return src;
    });

    expect(seen).toEqual(['/tmp/deep.png']);
  });

  it('is refused, with a reason, in a page nested a hundred thousand unclosed divs deep, in time that does not grow with the square of the depth', async () => {
    const html = '<div>'.repeat(100_000);

    const spent = await cpuMs(() => {
      for (const read of [
        () => mapImageSources(html, (src) => src),
        () => imageTagsAreWhole(html),
        () => mapMediaSources(html, (src) => src),
        () => mediaTagsAreWhole(html),
      ]) {
        expect(read).toThrow(/nests tags more than 512 levels deep/);
      }
    });

    expect(spent).toBeLessThan(1000);
  });

  it('is refused in a page nested a hundred thousand elements deep of any kind', () => {
    for (const tag of ['b', 'span', 'ul', 'section', 'em']) {
      const html = `${`<${tag}>`.repeat(100_000)}<img src="/tmp/deep.png">`;

      expect(() => mapImageSources(html, (src) => src)).toThrow(/nests tags/);
    }
  });

  it('is not a media element: <video> and <audio> in an svg are left to the svg', () => {
    const seen: string[] = [];

    mapMediaSources(
      '<svg><video src="/tmp/v.mp4"></video></svg><video src="/tmp/w.mp4">',
      (src) => {
        seen.push(src);
        return src;
      },
    );

    expect(seen).toEqual(['/tmp/w.mp4']);
  });
});

describe('mapStoredImageSources on a page of many unclosed openers', () => {
  it('reads it in linear time', async () => {
    const spent = await cpuMs(() => {
      mapStoredImageSources(
        '<img alt="x" '.repeat(45_000),
        () => 'images/a.png',
      );
      mapStoredMediaSources(`${'<video '.repeat(60_000)}`, () => 'media/a.mp4');
    });

    expect(spent).toBeLessThan(2000);
  });
});

describe('isArtifactImageExtension', () => {
  it('admits the five stored formats and nothing else', () => {
    for (const extension of ['png', 'jpg', 'webp', 'gif', 'avif']) {
      expect(isArtifactImageExtension(extension)).toBe(true);
    }
    for (const extension of ['svg', 'PNG', 'jpeg', '', 'png.exe']) {
      expect(isArtifactImageExtension(extension)).toBe(false);
    }
  });
});

describe('ARTIFACT_IMAGE_FILE', () => {
  it('names a stored picture by the hash of its bytes and one of the listed formats', () => {
    const hash = 'a'.repeat(64);
    expect(ARTIFACT_IMAGE_FILE.test(`${hash}.png`)).toBe(true);
    expect(ARTIFACT_IMAGE_FILE.test(`${hash}.avif`)).toBe(true);
  });

  it('refuses an svg, a name that is not a hash, and a path', () => {
    const hash = 'a'.repeat(64);
    expect(ARTIFACT_IMAGE_FILE.test(`${hash}.svg`)).toBe(false);
    expect(ARTIFACT_IMAGE_FILE.test('notes.png')).toBe(false);
    expect(ARTIFACT_IMAGE_FILE.test(`../${hash}.png`)).toBe(false);
  });
});
