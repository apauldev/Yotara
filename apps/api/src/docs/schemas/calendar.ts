export const calendarSourceSchema = {
  $id: 'CalendarSource',
  type: 'object',
  required: [
    'id',
    'name',
    'color',
    'enabled',
    'host',
    'eventCount',
    'lastFetchedAt',
    'lastSuccessAt',
    'lastError',
    'createdAt',
    'updatedAt',
  ],
  properties: {
    id: { type: 'string', format: 'uuid' },
    name: { type: 'string' },
    color: { $ref: 'ProjectColor#' },
    enabled: { type: 'boolean' },
    host: {
      type: 'string',
      description:
        'The host of the feed URL. The URL itself is a credential and is never returned.',
    },
    eventCount: { type: 'integer', minimum: 0 },
    lastFetchedAt: { type: ['string', 'null'], format: 'date-time' },
    lastSuccessAt: { type: ['string', 'null'], format: 'date-time' },
    lastError: {
      type: ['string', 'null'],
      description: 'A short description of the last failure. Never contains the URL.',
    },
    createdAt: { type: 'string', format: 'date-time' },
    updatedAt: { type: 'string', format: 'date-time' },
  },
} as const;

export const createCalendarSourceSchema = {
  $id: 'CreateCalendarSource',
  type: 'object',
  required: ['url'],
  properties: {
    url: {
      type: 'string',
      description: 'The ICS feed URL. It is stored encrypted, never returned, and never logged.',
    },
    name: { type: 'string', description: 'A label for the source. Defaults to the host.' },
    color: { $ref: 'ProjectColor#' },
  },
} as const;

export const updateCalendarSourceSchema = {
  $id: 'UpdateCalendarSource',
  type: 'object',
  properties: {
    name: { type: 'string' },
    color: { $ref: 'ProjectColor#' },
    enabled: { type: 'boolean' },
  },
} as const;

export const calendarEventSchema = {
  $id: 'CalendarEvent',
  type: 'object',
  required: [
    'id',
    'sourceId',
    'sourceName',
    'sourceColor',
    'summary',
    'description',
    'location',
    'allDay',
    'dayKeys',
    'startTime',
    'endTime',
    'floating',
    'timezone',
    'status',
  ],
  properties: {
    id: { type: 'string' },
    sourceId: { type: 'string', format: 'uuid' },
    sourceName: { type: 'string' },
    sourceColor: { $ref: 'ProjectColor#' },
    summary: { type: 'string' },
    description: { type: ['string', 'null'] },
    location: { type: ['string', 'null'] },
    allDay: { type: 'boolean' },
    dayKeys: {
      type: 'array',
      items: { type: 'string', format: 'date' },
      description: 'The reader-local days this event occupies.',
    },
    startTime: {
      type: ['string', 'null'],
      description: 'Reader-local start time (HH:mm). Null for an all-day event.',
    },
    endTime: {
      type: ['string', 'null'],
      description: 'Reader-local end time (HH:mm). Null for an all-day event.',
    },
    floating: {
      type: 'boolean',
      description: 'True when the feed gave no zone: the times are the source’s own wall clock.',
    },
    timezone: { type: ['string', 'null'] },
    status: { type: ['string', 'null'] },
  },
} as const;

export const calendarSyncStatusSchema = {
  $id: 'CalendarSyncStatus',
  type: 'object',
  required: ['sourceId', 'eventCount', 'lastFetchedAt', 'lastSuccessAt', 'lastError', 'truncated'],
  properties: {
    sourceId: { type: 'string', format: 'uuid' },
    eventCount: { type: 'integer', minimum: 0 },
    lastFetchedAt: { type: ['string', 'null'], format: 'date-time' },
    lastSuccessAt: { type: ['string', 'null'], format: 'date-time' },
    lastError: { type: ['string', 'null'] },
    truncated: {
      type: 'boolean',
      description: 'True when a limit cut the stored set short.',
    },
  },
} as const;
