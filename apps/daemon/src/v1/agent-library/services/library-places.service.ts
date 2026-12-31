import { Injectable } from '@nestjs/common';
import { ConflictException } from '@packages/common';

import type { LibraryPlace } from '../agent-library.types';
import { namesOf } from '../utils/library-scope';

/** What is asked for: a saved agent or a team, by its file's name. */
export interface LibrarySubject {
  kind: 'agent' | 'team';
  id: string;
}

/** Everything of one kind that names the subject. */
export type PlaceSource = (subject: LibrarySubject) => Promise<LibraryPlace[]>;

/**
 * Where a saved agent or a team is used. Each module that can name one adds
 * its own source when it starts, so this one imports none of them.
 */
@Injectable()
export class LibraryPlacesService {
  private readonly sources: PlaceSource[] = [];

  addSource(source: PlaceSource): void {
    this.sources.push(source);
  }

  async of(subject: LibrarySubject): Promise<LibraryPlace[]> {
    const found = await Promise.all(
      this.sources.map((source) => source(subject)),
    );
    return found.flat();
  }

  /** Refuse `LIBRARY_IN_USE` while something names it; `within` = a project whose own places do not count. */
  async refuseInUse(
    subject: LibrarySubject & { name: string },
    act: string,
    within: string | null = null,
  ): Promise<void> {
    const places = (await this.of(subject)).filter(
      (place) => within === null || place.projectId !== within,
    );
    if (places.length === 0) {
      return;
    }
    const named = [
      ...new Map(places.map((place) => [place.name, place])).values(),
    ];
    const shown = named.slice(0, SHOWN_PLACES);
    const more = named.length - shown.length;
    const list = more === 0 ? shown : [...shown, { name: `${more} more` }];
    throw new ConflictException(
      'LIBRARY_IN_USE',
      `${subject.name} cannot be ${act} while it is used by ${namesOf(list)}`,
    );
  }
}

const SHOWN_PLACES = 5;
