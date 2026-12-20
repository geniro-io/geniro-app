import {
  ArtifactKindSchema,
  MAX_ARTIFACT_HTML_BYTES,
} from '../../../agents/chat.types';
import { UNREADABLE_CONTRAST } from '../../../browser/browser.types';

/**
 * `show_artifact`'s arguments. `share` is listed only while the user lets
 * agents share pages, so an agent is never offered a switch that refuses.
 */
export function showArtifactSchema(
  shareOffered: boolean,
): Record<string, unknown> {
  return {
    type: 'object',
    properties: {
      title: {
        type: 'string',
        description:
          'What the page IS, as its heading and its row in the panel — e.g. "Migration plan". Keep it short. ' +
          'Required with html; with edits, leave it out to keep the title the page has.',
      },
      html: {
        type: 'string',
        description:
          'The whole document — or leave it out and pass edits to change a page you already published. ' +
          'Built from the <g-*> components above; your own <style>, <script> and markup only inside <g-custom>, ' +
          'libraries only from the CDN URLs above, and no fetch of any kind. A picture on this machine goes in ' +
          'as its absolute path in <img src> inside <g-figure>, not as a data: URI. ' +
          `At most ${Math.floor(MAX_ARTIFACT_HTML_BYTES / 1024)}KB of HTML: a picture named by its path adds only ` +
          'the path, and an oversize page is REFUSED rather than cut short, so write a smaller one.',
      },
      artifact_id: {
        type: 'string',
        description:
          'A short lowercase slug naming this page — e.g. "migration-plan". Pass the SAME one again to ' +
          'revise that page in place; omit it for a page that has nothing to revise.',
      },
      edits: {
        type: 'array',
        description:
          'In place of html, to revise the page named by artifact_id: exact-text replacements applied in ' +
          'order to the HTML you last published for it, the way a file edit works. Each old_string must ' +
          'appear exactly once (unless replace_all), copied exactly, whitespace included; a picture is still ' +
          'named by the path you wrote. All or nothing: if one edit does not apply, nothing is published.',
        items: {
          type: 'object',
          properties: {
            old_string: {
              type: 'string',
              description: 'The exact text to replace.',
            },
            new_string: {
              type: 'string',
              description: 'The text to put in its place.',
            },
            replace_all: {
              type: 'boolean',
              description:
                'true to replace every occurrence of old_string rather than exactly one.',
            },
          },
          required: ['old_string', 'new_string'],
        },
      },
      base_version: {
        type: 'integer',
        description:
          'With edits: the version the last receipt for this page named. If the page has moved on since ' +
          '(another agent revised it), the edits are refused rather than applied to a page you have not seen.',
      },
      kind: {
        type: 'string',
        enum: [...ArtifactKindSchema.options],
        description:
          'What kind of page this is, which a card names it by: plan, report, acceptance (an acceptance report), review, comparison, prototype (a mockup of another product, the one kind drawn in its own look instead of the app’s house style) or other. Send it on the first publish; a revision that leaves it out keeps it.',
      },
      preview: {
        type: 'boolean',
        description:
          'true to SEE the page before publishing it: nothing is published, shown to the user or written as a version. ' +
          "The page (html, or edits to the latest version) is drawn in the frame the user's chat shows pages in, " +
          'with the house style, once in the light and once in the dark theme; the result carries both pictures ' +
          `and the texts it measures below ${UNREADABLE_CONTRAST}:1 against the ground behind them ` +
          '(text over a background image, a gradient, a picture, an overlay or a ::before/::after layer, and text a ' +
          'colour-changing filter, blend mode or backdrop filter recolours, is not scored: the result counts those texts, ' +
          'with examples — check them on the pictures). Then call again without preview to publish.',
      },
      summary: {
        type: 'string',
        description:
          'One line under the title in the panel. Optional — leave it out when the title already says it. ' +
          'Each call shows its own, edits included: send it again to keep it.',
      },
      ...(shareOffered
        ? {
            share: {
              type: 'boolean',
              description:
                'true to ALSO upload this page as an end-to-end-encrypted link anyone holding it can open. ' +
                'Only when the user or your instructions ask for the page to be shared. Passing it again ' +
                'when you revise a shared page updates what its link shows; the link stays the same.',
            },
          }
        : {}),
    },
  };
}
