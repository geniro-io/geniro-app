import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';

import { renderPlan } from '../brand/render.mjs';
import {
  clipBox,
  parseClipSelector,
  pickShots,
  unionBox,
} from '../brand/shoot.mjs';
import { ALWAYS_MOCKED, SHOTS } from '../brand/shots.mjs';

const REPO = join(import.meta.dirname, '..', '..');
const spec = JSON.parse(
  readFileSync(join(REPO, 'docs/brand/linkedin/slides.json'), 'utf8'),
);

describe('pickShots', () => {
  const shots = [{ name: 'a' }, { name: 'b' }, { name: 'c' }];

  it('takes every shot when none is named', () => {
    assert.deepEqual(pickShots(shots, []), shots);
  });

  it('keeps list order, not the order the names were given in', () => {
    assert.deepEqual(
      pickShots(shots, ['c', 'a']).map((shot) => shot.name),
      ['a', 'c'],
    );
  });

  it('refuses a name no shot has', () => {
    assert.throws(() => pickShots(shots, ['a', 'nope']), /no shot named nope/);
  });
});

describe('clipBox', () => {
  const view = { width: 1000, height: 800 };

  it('grows a box by one padding on every side, in whole pixels', () => {
    assert.deepEqual(
      clipBox({ x: 100.4, y: 50.6, width: 200.2, height: 100 }, 10, view),
      {
        x: 90,
        y: 40,
        width: 221,
        height: 121,
      },
    );
  });

  it('takes the padding as top, right, bottom, left', () => {
    assert.deepEqual(
      clipBox({ x: 100, y: 100, width: 100, height: 100 }, [1, 2, 3, 4], view),
      {
        x: 96,
        y: 99,
        width: 106,
        height: 104,
      },
    );
  });

  it('stays inside the viewport', () => {
    assert.deepEqual(
      clipBox({ x: 5, y: 790, width: 1000, height: 50 }, 16, view),
      {
        x: 0,
        y: 774,
        width: 1000,
        height: 26,
      },
    );
  });

  it('cuts the padded box to the size limit, keeping its top left corner', () => {
    assert.deepEqual(
      clipBox({ x: 100, y: 100, width: 600, height: 500 }, 10, view, {
        width: 384,
      }),
      {
        x: 90,
        y: 90,
        width: 384,
        height: 520,
      },
    );
  });
});

describe('parseClipSelector', () => {
  it('reads a trailing @n as the n-th visible match', () => {
    assert.deepEqual(parseClipSelector('[data-slot="kpi-tile"]@1'), {
      css: '[data-slot="kpi-tile"]',
      nth: 1,
    });
  });

  it('leaves a plain selector to the smallest match', () => {
    assert.deepEqual(parseClipSelector('[data-slot="tasks-view"]'), {
      css: '[data-slot="tasks-view"]',
      nth: null,
    });
  });
});

describe('unionBox', () => {
  it('holds every box', () => {
    assert.deepEqual(
      unionBox([
        { x: 10, y: 40, width: 20, height: 10 },
        { x: 50, y: 5, width: 5, height: 100 },
      ]),
      { x: 10, y: 5, width: 45, height: 100 },
    );
  });
});

describe('renderPlan', () => {
  const plan = renderPlan(
    {
      carousel: [
        { shot: 'team' },
        { kind: 'phone', shot: 'phone' },
        { kind: 'cta' },
      ],
      covers: [{ name: 'cover-wide' }],
    },
    '/out',
  );

  it('names one numbered PNG per carousel slide, after its shot or else its kind', () => {
    assert.deepEqual(
      plan.slides.map((slide) => slide.file),
      [
        '/out/slides/01-team.png',
        '/out/slides/02-phone.png',
        '/out/slides/03-cta.png',
      ],
    );
  });

  it('writes the carousel PDF and each cover beside the slides', () => {
    assert.equal(plan.pdf, '/out/geniro-carousel.pdf');
    assert.deepEqual(
      plan.covers.map((entry) => entry.file),
      ['/out/cover-wide.png'],
    );
  });
});

describe('the health mocks', () => {
  const [teamHealth, memberHealth] = ALWAYS_MOCKED;
  const problem = {
    level: 'warning',
    code: 'mcp-needs-auth',
    message: 'claude.ai n8n needs you to sign in',
    poolMember: null,
    configDir: '/Users/someone/.claude-work',
    server: 'claude.ai n8n',
    model: null,
  };
  const member = (memberId) => ({
    memberId,
    seats: [{ agent: 'claude', configDir: null, poolMember: null }],
    status: 'warning',
    checking: true,
    problems: [problem],
    mcpCheckedAt: null,
  });

  it('answer every team and member health route, and nothing else', () => {
    const matches = (mock, path) => new RegExp(mock.url).test(path);
    assert.ok(matches(teamHealth, '/v1/teams/dev-team/health'));
    assert.ok(matches(teamHealth, '/v1/teams/dev-team/health?fresh=1'));
    assert.ok(matches(memberHealth, '/v1/teams/dev-team/members/ada/health'));
    assert.ok(!matches(teamHealth, '/v1/teams/dev-team'));
    assert.ok(!matches(teamHealth, '/v1/teams/dev-team/members/ada/health'));
    assert.ok(!matches(memberHealth, '/v1/teams/dev-team/health'));
  });

  it("leave none of this Mac's logins or MCP servers in a team's answer", () => {
    const answer = teamHealth.body({
      slug: 'dev-team',
      checkedAt: '2026-12-10T10:00:00.000Z',
      blocking: true,
      team: [problem],
      members: [member('ada'), member('linus')],
    });
    assert.equal(answer.blocking, false);
    assert.deepEqual(answer.team, []);
    assert.deepEqual(
      answer.members.map((entry) => [
        entry.memberId,
        entry.status,
        entry.checking,
        entry.problems,
      ]),
      [
        ['ada', 'ok', false, []],
        ['linus', 'ok', false, []],
      ],
    );
    assert.doesNotMatch(JSON.stringify(answer), /n8n|claude-work/);
  });

  it("leave none of them in a member's answer", () => {
    const answer = memberHealth.body(member('ada'));
    assert.equal(answer.status, 'ok');
    assert.doesNotMatch(JSON.stringify(answer), /n8n|claude-work/);
  });
});

describe('the shot list', () => {
  it('gives every shot its own name and its own file', () => {
    assert.equal(new Set(SHOTS.map((shot) => shot.name)).size, SHOTS.length);
    assert.equal(new Set(SHOTS.map((shot) => shot.out)).size, SHOTS.length);
  });

  it('shoots every picture a slide or cover shows', () => {
    const shot = new Set(SHOTS.map((entry) => entry.out));
    const wanted = [...spec.carousel, ...spec.covers]
      .filter((slide) => slide.shot)
      .map((slide) => slide.shot);
    for (const name of wanted)
      assert.ok(shot.has(`docs/brand/linkedin/shots/${name}.png`), name);
  });

  it('shoots every slide picture at the scale the slides are drawn from', () => {
    const slides = SHOTS.filter((entry) =>
      entry.out.startsWith('docs/brand/linkedin/shots/'),
    );
    assert.ok(slides.length > 0);
    for (const entry of slides)
      assert.equal(entry.view.scale, spec.shotScale, entry.name);
  });

  it('takes the practice last, since its sample threads stay counted in Stats', () => {
    assert.equal(SHOTS.at(-1).name, 'practice');
  });
});
