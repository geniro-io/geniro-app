import { withSynonymProperties } from '../../../../utils/tool-arg-synonyms';
import { toolInputSchema } from '../tool-args';
import {
  BROWSER_OPEN_SYNONYMS,
  BrowserOpenArgsSchema,
} from './browser-open.reader';

/** `browser_open`'s arguments — generated from the schema they are parsed with. */
export function browserOpenSchema(): Record<string, unknown> {
  return withSynonymProperties(
    toolInputSchema(BrowserOpenArgsSchema),
    BROWSER_OPEN_SYNONYMS,
  );
}
