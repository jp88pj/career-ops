import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getCareerOpsRoot } from '../path-resolver.mjs';
import { parseExperienceEntries, buildMasterBlocks, buildMasterRegister, formTense } from '../lib/cv-experience-entries.mjs';

// The one reader for a CV's Experience entries.
//
// WHY THIS IS PINNED
// ------------------
// Two gates read the master through this module, and both were reading it
// wrong before it existed:
//
//   - the tense gate had its own parser, and its copy had already drifted
//     from the source gate's anchor matcher;
//   - the TITLE CHECK had a copy too, and that copy parsed ZERO entries out
//     of cv.md - because the master wrote an entry's title, location and
//     dates on one line, and the canonical boldLineText() accepts only a line
//     that is bold from end to end. So the title check had never run on any
//     tailored CV: every one reported "cv.md entries could not be parsed".
//
// A reader that cannot read the master is the failure these cases pin: the
// roles the master actually has, the shapes that are easy to miss (a second
// role under one employer, a nested entry, the trailing-parenthetical dates
// the 2026-12 rewrite introduced), and the documented shape that must keep
// working. Expectations below are read FROM cv.md (the 2026-12 rewrite):
// when the master changes, these change with it - a stale pin here is a test
// that fails for the wrong reason and teaches nothing.

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const cv = readFileSync(join(getCareerOpsRoot() ?? ROOT, 'cv.md'), 'utf-8');

test('the master yields all of its roles', () => {
  const entries = parseExperienceEntries(cv);
  const titles = entries.map((e) => e.title);

  // The roles the master declares, in order (reverse chronological by END
  // date, per cv.md's ordering rule).
  assert.equal(entries.length, 12, `expected 12 entries, got ${entries.length}`);
  for (const title of [
    'Urban Park Service Security',
    'Special Examiner, Physical Tests',
    'Test Administrator',
    'Curriculum Designer',
    'Mathematics Teacher',
    'Data Science Teacher',
    'Replay Operator',
    'Video Scouting Assistant',
    'Baseball Video Scout',
    'Staff Writer and News Desk Correspondent',
    'Summer Camp Counselor',
  ]) {
    assert.ok(titles.includes(title), `missing role: ${title}`);
  }
  // The parked entries (cv.md's 2026-12-04 notes; verbatim copies live in
  // data/cv-parked-entries.md) are NOT in the master, so the reader must not
  // conjure them back.
  for (const parked of ['TEFL Practicum', 'Counselor-in-Training', 'Freelance Writer']) {
    assert.ok(!titles.some((t) => t.includes(parked)), `parked role reappeared: ${parked}`);
  }
});

test('a second role under the same employer is its own entry', () => {
  const entries = parseExperienceEntries(cv);
  const dataScience = entries.find((e) => e.title === 'Data Science Teacher');
  assert.ok(dataScience, 'the Data Science Teacher entry is missing');
  // The Data Science Teacher line follows the Newark Public Schools heading
  // with no heading of its own.
  assert.equal(dataScience.company, 'Newark Public Schools');
  assert.equal(dataScience.dates, 'August 2021 - June 2022');
  assert.ok(dataScience.bullets.length > 0, 'the entry has no bullets of its own');
});

test('an entry reads the heading it actually has', () => {
  const entries = parseExperienceEntries(cv);
  const replay = entries.find((e) => e.title === 'Replay Operator');
  assert.ok(replay, 'the Replay Operator entry is missing');
  // The 2026-12 rewrite gave this role its own `### Major League Baseball`
  // heading (it used to be indented under Newark Public Schools) and ended
  // the date range in June 2022, not November.
  assert.equal(replay.company, 'Major League Baseball');
  assert.equal(replay.dates, 'March 2016 - June 2022');
});

test('a nested, indented entry is read', () => {
  // cv.md no longer nests an entry, so the SHAPE is pinned on a fixture:
  // an entry indented under its parent must still be read as its own entry,
  // with its own company, dates and bullets.
  const nested = [
    '## Work Experience',
    '### Newark Public Schools',
    '**Data Science Teacher (August 2021 - June 2022)**',
    'Newark, NJ',
    '- Taught data science',
    '',
    '  ### Major League Baseball',
    '  **Replay Operator (March 2016 - June 2022)**',
    '  New York, NY',
    '  - Operated live replay reviews',
    '',
  ].join('\n');
  const entries = parseExperienceEntries(nested);
  assert.equal(entries.length, 2, `expected 2 entries, got ${entries.length}`);
  const replay = entries.find((e) => e.title === 'Replay Operator');
  assert.ok(replay, 'the indented Replay Operator entry is missing');
  assert.equal(replay.company, 'Major League Baseball');
  assert.equal(replay.dates, 'March 2016 - June 2022');
  assert.deepEqual(replay.bullets, ['Operated live replay reviews']);
});

test('exactly one role is current, and it is the Parks one', () => {
  const entries = parseExperienceEntries(cv);
  const current = entries.filter((e) => e.current);
  assert.equal(current.length, 1, `expected one current role, got ${current.length}`);
  assert.equal(current[0].title, 'Urban Park Service Security');
});

test('an entry carries the role, the dates and the location', () => {
  const entries = parseExperienceEntries(cv);
  const parks = entries.find((e) => e.title === 'Urban Park Service Security');
  assert.equal(parks.company, 'City of New York Department of Parks & Recreation');
  // The 2026-12 shape: the dates ride in a parenthetical at the end of the
  // bold title, and the location sits on the line after it.
  assert.equal(parks.dates, 'December 2025 - Present');
  assert.equal(parks.location, 'New York, NY');
});

test("an entry's own bullets are its duties, not the master's annotations", () => {
  const entries = parseExperienceEntries(cv);
  const parks = entries.find((e) => e.title === 'Urban Park Service Security');
  assert.equal(parks.bullets.length, 3);
  assert.match(parks.bullets[0], /^Foster /);
  assert.match(parks.bullets[1], /^Preserve /);
  assert.match(parks.bullets[2], /^Observe /);
  // Not one annotation: the master's record for a role is a note to the
  // reader of cv.md, and none of it is a duty.
  for (const b of parks.bullets) {
    assert.doesNotMatch(b, /User-stated|CORRECTED|Provenance/i);
  }
});

test('the documented example shape still parses', () => {
  const example = readFileSync(join(ROOT, 'examples/cv-example.md'), 'utf-8');
  const entries = parseExperienceEntries(example);
  assert.equal(entries.length, 2);
  assert.equal(entries[0].company, 'TechFin Corp');
  assert.equal(entries[0].location, 'Austin, TX');
  assert.equal(entries[0].title, 'Senior ML Engineer / ML Platform Lead');
  assert.equal(entries[0].dates, '2020-2024');
  assert.equal(entries[0].bullets.length, 5);
  assert.equal(entries[1].company, 'DataStartup Inc');
  assert.equal(entries[1].location, 'Remote');
});

test('the master register derives the tense of a verb from the role', () => {
  const { verbTense } = buildMasterRegister(cv);
  // The master's current role is in the present...
  assert.equal(verbTense.get('Foster'), 'present');
  assert.equal(verbTense.get('Preserve'), 'present');
  assert.equal(verbTense.get('Observe'), 'present');
  // ...and its finished roles are in the past.
  assert.equal(verbTense.get('Oversaw'), 'past');
  assert.equal(verbTense.get('Delivered'), 'past');
  // A completed qualification OUTSIDE the Experience sections sanctions a
  // past verb by its own form - the register picks up "Certified Curriculum
  // Designer..." from Certifications and reads its -ed as past.
  assert.equal(verbTense.get('Certified'), 'past');
});

test('a master block is a duty at the top level and an annotation below it', () => {
  const blocks = buildMasterBlocks(cv);
  const foster = blocks.find((b) => b.text.startsWith('Foster a welcoming'));
  assert.ok(foster, 'the Parks duty is missing');
  assert.equal(foster.duty, true);

  // cv.md's rewrite left NO indented annotations in the master, so the
  // duty/annotation distinction is pinned on a fixture: the top-level item
  // is the work, the indented one is the record about the role.
  const fixture = [
    '- Operated live replay reviews for seven seasons',
    '  - **Operators are the FIRST RESPONDERS for ALL replay reviews across MLB games**',
    '',
  ].join('\n');
  const fx = buildMasterBlocks(fixture);
  assert.equal(fx.length, 2, `expected 2 blocks, got ${fx.length}`);
  assert.equal(fx[0].duty, true);
  assert.equal(fx[0].annotation, false);
  const radio = fx[1];
  assert.match(radio.text, /FIRST RESPONDERS/);
  assert.equal(radio.duty, false, 'a description of the role is not a duty');
  assert.equal(radio.annotation, true);
});

test('the morphological fallback is minimal', () => {
  assert.equal(formTense('Documented'), 'past');
  assert.equal(formTense('Documents'), 'present');
  assert.equal(formTense('Educate'), null, 'a bare form needs the explicit list');
  // The "-s" rule DOES read a plural noun as a verb. What keeps that from
  // mattering is WHERE it is applied: to a bullet's first word and to a
  // master duty block's first word, never searched through the master's
  // prose. The first version of the tense gate searched the prose, read
  // "Parks", "Mathematics" and "Texas" as verbs, and produced 52 false
  // positives on its first run.
});
