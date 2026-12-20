import type { ContrastFinding } from './browser/browser-agent-wire';

/** What a contrast scan of one page answers: its worst texts first, and how many more there were. */
export interface ContrastScan {
  findings: ContrastFinding[];
  more: number;
}

/**
 * Every text of `doc` whose colour reads below `limit` against the ground drawn
 * behind it, worst first, at most `cap` of them.
 *
 * Runs INSIDE the framed page (`contrastScanScript`), so it is written as one
 * self-contained function: everything it calls is declared in its own body.
 * The ground behind a text is every background colour from its element up,
 * laid over `hostGround` — what the app paints behind the frame, since the
 * frame's own ground is transparent. CSS opacity is composited as the browser
 * does it: an element below 1 paints its own background and everything inside
 * it, the text included, as one group, which is then blended at that opacity
 * over what lies behind it; the text and the ground beside it are both read off
 * that result. A text over a background image or a
 * gradient is left out: no one colour is behind it. So is a text with anything
 * drawn under or over it that is not one of its own boxes (a picture, a canvas,
 * a positioned overlay), as the frame hit-tests the middle of its lines, and a
 * text a `filter`, `mix-blend-mode` or `backdrop-filter` on it or around it
 * repaints: neither is measured, and only the picture tells. So is a text
 * nobody is meant to see: transparent, or at opacity 0.
 */
export function scanContrast(
  doc: Document,
  hostGround: [number, number, number],
  limit: number,
  cap: number,
): ContrastScan {
  type Rgba = [number, number, number, number];
  const view = doc.defaultView;
  if (view === null || doc.body === null) {
    return { findings: [], more: 0 };
  }
  let paint: CanvasRenderingContext2D | null | undefined;
  const painter = (): CanvasRenderingContext2D | null => {
    if (paint === undefined) {
      try {
        paint = doc
          .createElement('canvas')
          .getContext('2d', { willReadFrequently: true });
      } catch {
        paint = null;
      }
    }
    return paint;
  };
  const channel = (raw: string, scale: number): number =>
    raw.endsWith('%') ? (parseFloat(raw) / 100) * scale : parseFloat(raw);
  const colourOf = (value: string): Rgba | null => {
    const text = value.trim().toLowerCase();
    if (text === 'transparent') {
      return [0, 0, 0, 0];
    }
    const fn =
      /^rgba?\(\s*([\d.]+%?)[\s,]+([\d.]+%?)[\s,]+([\d.]+%?)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/.exec(
        text,
      );
    if (fn !== null) {
      return [
        channel(fn[1] ?? '0', 255),
        channel(fn[2] ?? '0', 255),
        channel(fn[3] ?? '0', 255),
        fn[4] === undefined ? 1 : channel(fn[4], 1),
      ];
    }
    const hex = /^#([0-9a-f]{3,8})$/.exec(text);
    if (hex !== null && [3, 4, 6, 8].includes((hex[1] ?? '').length)) {
      const digits = hex[1] ?? '';
      const full =
        digits.length <= 4
          ? digits
              .split('')
              .map((digit) => digit + digit)
              .join('')
          : digits;
      const byte = (at: number): number => parseInt(full.slice(at, at + 2), 16);
      return [byte(0), byte(2), byte(4), full.length === 8 ? byte(6) / 255 : 1];
    }
    const canvas = painter();
    if (canvas === null) {
      return null;
    }
    canvas.clearRect(0, 0, 1, 1);
    canvas.fillStyle = 'rgba(0, 0, 0, 0)';
    canvas.fillStyle = value;
    canvas.fillRect(0, 0, 1, 1);
    const pixel = canvas.getImageData(0, 0, 1, 1).data;
    return [pixel[0] ?? 0, pixel[1] ?? 0, pixel[2] ?? 0, (pixel[3] ?? 0) / 255];
  };
  const luminance = (colour: Rgba): number => {
    const linear = (byte: number): number => {
      const unit = byte / 255;
      return unit <= 0.03928 ? unit / 12.92 : ((unit + 0.055) / 1.055) ** 2.4;
    };
    return (
      0.2126 * linear(colour[0]) +
      0.7152 * linear(colour[1]) +
      0.0722 * linear(colour[2])
    );
  };
  const contrast = (a: Rgba, b: Rgba): number => {
    const [light, dark] = [luminance(a), luminance(b)].sort(
      (x, y) => y - x,
    ) as [number, number];
    return (light + 0.05) / (dark + 0.05);
  };
  const hexOf = (colour: Rgba): string =>
    `#${colour
      .slice(0, 3)
      .map((byte) => Math.round(byte).toString(16).padStart(2, '0'))
      .join('')}`;
  const host: Rgba = [hostGround[0], hostGround[1], hostGround[2], 1];
  const opacityOf = (style: CSSStyleDeclaration): number => {
    const value = parseFloat(style.opacity);
    return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 1;
  };
  type Premultiplied = [number, number, number, number];
  const premultiplied = (colour: Rgba): Premultiplied => [
    colour[0] * colour[3],
    colour[1] * colour[3],
    colour[2] * colour[3],
    colour[3],
  ];
  const overPremultiplied = (
    top: Premultiplied,
    under: Premultiplied,
  ): Premultiplied => [
    top[0] + under[0] * (1 - top[3]),
    top[1] + under[1] * (1 - top[3]),
    top[2] + under[2] * (1 - top[3]),
    top[3] + under[3] * (1 - top[3]),
  ];
  const straight = (colour: Premultiplied): Rgba =>
    colour[3] === 0
      ? [0, 0, 0, 0]
      : [
          colour[0] / colour[3],
          colour[1] / colour[3],
          colour[2] / colour[3],
          colour[3],
        ];
  const unset = (value: string): boolean => value === '' || value === 'none';
  const repaints = (style: CSSStyleDeclaration): boolean =>
    !unset(style.filter) ||
    !unset(style.backdropFilter) ||
    (style.mixBlendMode !== '' && style.mixBlendMode !== 'normal');
  const paintOf = (
    element: Element,
    ink: Rgba,
  ): { ground: Rgba; text: Rgba } | null => {
    const chain: { fill: Rgba | null; opacity: number }[] = [];
    for (
      let node: Element | null = element;
      node !== null;
      node = node.parentElement
    ) {
      const style = view.getComputedStyle(node);
      if (repaints(style)) {
        return null;
      }
      const image =
        style.backgroundImage !== '' && style.backgroundImage !== 'none';
      chain.push({
        fill: image ? null : colourOf(style.backgroundColor || 'transparent'),
        opacity: opacityOf(style),
      });
    }
    if (chain.some((entry) => entry.opacity === 0)) {
      return null;
    }
    let cover = -1;
    let faded = false;
    for (let index = chain.length - 1; index >= 0; index -= 1) {
      const entry = chain[index];
      if (entry === undefined) {
        continue;
      }
      faded = faded || entry.opacity < 1;
      if (!faded && entry.fill !== null && entry.fill[3] >= 1) {
        cover = index;
      }
    }
    const layers = cover === -1 ? chain : chain.slice(0, cover + 1);
    if (layers.some((entry) => entry.fill === null)) {
      return null;
    }
    const paint = (withInk: boolean): Rgba => {
      const groups: { backdrop: Premultiplied; opacity: number }[] = [];
      let current = premultiplied(host);
      for (let index = layers.length - 1; index >= 0; index -= 1) {
        const entry = layers[index];
        if (entry === undefined) {
          continue;
        }
        if (entry.opacity < 1) {
          groups.push({ backdrop: current, opacity: entry.opacity });
          current = [0, 0, 0, 0];
        }
        if (entry.fill !== null && entry.fill[3] > 0) {
          current = overPremultiplied(premultiplied(entry.fill), current);
        }
      }
      if (withInk) {
        current = overPremultiplied(premultiplied(ink), current);
      }
      for (
        let group = groups.pop();
        group !== undefined;
        group = groups.pop()
      ) {
        const faded: Premultiplied = [
          current[0] * group.opacity,
          current[1] * group.opacity,
          current[2] * group.opacity,
          current[3] * group.opacity,
        ];
        current = overPremultiplied(faded, group.backdrop);
      }
      return straight(current);
    };
    return { ground: paint(false), text: paint(true) };
  };
  const drawnAlone = (text: Node, element: Element): boolean => {
    const range = doc.createRange();
    range.selectNodeContents(text);
    const lines = Array.from(range.getClientRects()).filter(
      (rect) => rect.width > 0 && rect.height > 0,
    );
    const probed = lines.filter(
      (_, index) =>
        index === 0 ||
        index === lines.length - 1 ||
        index === Math.floor(lines.length / 2),
    );
    return (
      probed.length > 0 &&
      probed.every((line) => {
        const stack = doc.elementsFromPoint(
          line.left + line.width / 2,
          line.top + line.height / 2,
        );
        return (
          stack.includes(element) &&
          stack.every((found) => found.contains(text))
        );
      })
    );
  };
  const placeOf = (element: Element): string => {
    const tag = element.tagName.toLowerCase();
    const custom = element.closest('g-custom');
    if (custom !== null) {
      const label = custom.getAttribute('label');
      return label === null || label === ''
        ? `<${tag}> in <g-custom>`
        : `<${tag}> in <g-custom label="${label.slice(0, 60)}">`;
    }
    let component: Element | null = element;
    while (component !== null && !component.tagName.startsWith('G-')) {
      component = component.parentElement;
    }
    return component === null || component === element
      ? `<${tag}>`
      : `<${tag}> in <${component.tagName.toLowerCase()}>`;
  };
  const skipped = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE']);
  const seen = new Set<Element>();
  const found: ContrastFinding[] = [];
  const walker = doc.createTreeWalker(doc.body, 4);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const element = node.parentElement;
    if (
      element === null ||
      seen.has(element) ||
      skipped.has(element.tagName) ||
      element.closest('svg') !== null ||
      (node.textContent ?? '').trim() === ''
    ) {
      continue;
    }
    seen.add(element);
    const visible = (
      element as Element & {
        checkVisibility?: (options: object) => boolean;
      }
    ).checkVisibility?.({ opacityProperty: true, visibilityProperty: true });
    if (visible === false) {
      continue;
    }
    const style = view.getComputedStyle(element);
    const ink = colourOf(
      style.getPropertyValue('-webkit-text-fill-color') || style.color,
    );
    if (ink === null || ink[3] === 0) {
      continue;
    }
    const painted = paintOf(element, ink);
    if (painted === null) {
      continue;
    }
    const { ground, text: seenInk } = painted;
    const ratio = contrast(seenInk, ground);
    if (ratio >= limit || !drawnAlone(node, element)) {
      continue;
    }
    found.push({
      text: Array.from(element.childNodes)
        .filter((child) => child.nodeType === 3)
        .map((child) => child.textContent ?? '')
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 80),
      color: hexOf(seenInk),
      ground: hexOf(ground),
      ratio: Math.round(ratio * 100) / 100,
      where: placeOf(element),
    });
  }
  found.sort((a, b) => a.ratio - b.ratio);
  return {
    findings: found.slice(0, cap),
    more: Math.max(0, found.length - cap),
  };
}

/** The script that runs {@link scanContrast} inside a framed page and answers its scan. */
export function contrastScanScript(
  hostGround: [number, number, number],
  limit: number,
  cap: number,
): string {
  return `(${scanContrast.toString()})(document, ${JSON.stringify(hostGround)}, ${limit}, ${cap})`;
}
