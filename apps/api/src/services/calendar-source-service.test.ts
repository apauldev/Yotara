import { randomBytes, randomUUID } from 'node:crypto';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { eq } from 'drizzle-orm';

const dbFile = join(tmpdir(), `yotara-calendar-source-service-${randomUUID()}.db`);
const calendarSecret = randomBytes(32).toString('hex');
process.env['DATABASE_URL'] = dbFile;
process.env['CALENDAR_ENCRYPTION_KEY'] = calendarSecret;

const { db, sqlite } = await import('../db/client.js');
const { calendarSources, users } = await import('../db/schema.js');
const { decryptUrl, hashUrl } = await import('../lib/calendar-encryption.js');
const { ConflictError, UnprocessableEntityError } = await import('../lib/app-error.js');
const {
  createCalendarSourceForOwner,
  deleteCalendarSourceForOwner,
  getCalendarSourceForOwnerSync,
  updateCalendarSourceForOwner,
} = await import('./calendar-source-service.js');
const { calendarIngestWindow } = await import('./calendar-event-service.js');

after(() => {
  sqlite.close();
  rmSync(dbFile, { force: true });
  delete process.env['DATABASE_URL'];
  delete process.env['CALENDAR_ENCRYPTION_KEY'];
});

test('connecting with a webcal URL normalizes and stores the HTTPS feed URL', async () => {
  const ownerId = randomUUID();
  await db.insert(users).values({
    id: ownerId,
    name: 'Test User',
    email: `${ownerId}@example.com`,
    emailVerified: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  const webcalUrl = 'webcal://calendar.example.test/private/feed.ics';
  const httpsUrl = 'https://calendar.example.test/private/feed.ics';
  const fetchedUrls: string[] = [];
  const source = await createCalendarSourceForOwner(
    ownerId,
    { url: webcalUrl, name: 'Work', color: 'teal' },
    {
      fetchFeed: async (url) => {
        fetchedUrls.push(url);
        return {
          body: 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n',
          notModified: false,
          status: 200,
          etag: null,
          lastModified: null,
        };
      },
    },
  );

  assert.deepEqual(fetchedUrls, [httpsUrl]);
  assert.equal(source.host, 'calendar.example.test');

  const stored = db.select().from(calendarSources).where(eq(calendarSources.id, source.id)).get();
  assert.ok(stored);
  assert.equal(decryptUrl(stored.urlCiphertext), httpsUrl);
  assert.equal(stored.urlHash, hashUrl(httpsUrl));

  await assert.rejects(
    createCalendarSourceForOwner(
      ownerId,
      { url: httpsUrl },
      { fetchFeed: async () => assert.fail() },
    ),
    ConflictError,
    'the normalized URL should participate in duplicate detection',
  );

  assert.equal(
    db.select({ id: calendarSources.id }).from(calendarSources).all().length,
    1,
    'a second source should not be stored for the same HTTPS feed',
  );
});

test('connecting syncs > 1,927 events and leaves no orphan source on bad feeds (DATA-1)', async () => {
  const ownerId = randomUUID();
  await db.insert(users).values({
    id: ownerId,
    name: 'Bulk Calendar User',
    email: `${ownerId}@example.com`,
    emailVerified: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  const sourcesBeforeFail = db
    .select({ id: calendarSources.id })
    .from(calendarSources)
    .all().length;
  await assert.rejects(
    createCalendarSourceForOwner(
      ownerId,
      { url: 'https://calendar.example.test/not-ical.ics' },
      {
        fetchFeed: async () => ({
          body: '<html>not a calendar</html>',
          notModified: false,
          status: 200,
          etag: null,
          lastModified: null,
        }),
      },
    ),
    UnprocessableEntityError,
  );
  assert.equal(
    db.select({ id: calendarSources.id }).from(calendarSources).all().length,
    sourcesBeforeFail,
    'failed initial sync must never leave an orphaned calendar_sources row',
  );

  // Build >1,927 valid VEVENT entries inside the current ingest window.
  const window = calendarIngestWindow();
  const dtStamp = window.start.slice(0, 10).replaceAll('-', '') + 'T120000Z';
  const startDate = new Date(Date.parse(window.start) + 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10)
    .replaceAll('-', '');
  const vevents = Array.from({ length: 2100 }, (_, i) => [
    'BEGIN:VEVENT',
    `UID:bulk-${i}@example.test`,
    `DTSTAMP:${dtStamp}`,
    `DTSTART:${startDate}T090000Z`,
    `DTEND:${startDate}T093000Z`,
    `SUMMARY:Event ${i}`,
    'END:VEVENT',
  ]).flat();
  const largeFeed = ['BEGIN:VCALENDAR', 'VERSION:2.0', ...vevents, 'END:VCALENDAR', ''].join(
    '\r\n',
  );

  const created = await createCalendarSourceForOwner(
    ownerId,
    { url: 'https://calendar.example.test/large.ics', name: 'Large Feed' },
    {
      fetchFeed: async () => ({
        body: largeFeed,
        notModified: false,
        status: 200,
        etag: null,
        lastModified: null,
      }),
    },
  );

  assert.equal(created.eventCount, 2100);
});

test('calendar mutations keep owner predicates inside the write transaction (DATA-5)', async () => {
  const ownerId = randomUUID();
  const otherOwnerId = randomUUID();
  for (const [id, email] of [
    [ownerId, `${ownerId}@example.com`],
    [otherOwnerId, `${otherOwnerId}@example.com`],
  ]) {
    await db.insert(users).values({
      id,
      name: 'Owner Check User',
      email,
      emailVerified: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
  }

  const source = await createCalendarSourceForOwner(
    ownerId,
    { url: 'https://calendar.example.test/owner-check.ics' },
    {
      fetchFeed: async () => ({
        body: 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n',
        notModified: false,
        status: 200,
        etag: null,
        lastModified: null,
      }),
    },
  );

  assert.equal(
    await updateCalendarSourceForOwner(otherOwnerId, source.id, { name: 'Hacked' }),
    null,
  );
  assert.equal(await deleteCalendarSourceForOwner(otherOwnerId, source.id), false);
  assert.equal(getCalendarSourceForOwnerSync(source.id, ownerId)?.name, 'calendar.example.test');

  const updated = await updateCalendarSourceForOwner(ownerId, source.id, { name: 'Renamed' });
  assert.equal(updated?.name, 'Renamed');
  assert.equal(await deleteCalendarSourceForOwner(ownerId, source.id), true);
  assert.equal(getCalendarSourceForOwnerSync(source.id, ownerId), undefined);
});
