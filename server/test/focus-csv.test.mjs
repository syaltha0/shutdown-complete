import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { focusSessionsRows, focusSessionsCsv } from '../../client/src/lib/export.ts';

const HEADERS = {
  date: 'Date',
  start: 'Start',
  end: 'End',
  minutes: 'Minutes',
  label: 'Title',
  subject: 'Subject',
  task: 'Task',
  source: 'Source',
  reason: 'Reason',
};

describe('focusSessionsRows & focusSessionsCsv', () => {
  const docs = [
    {
      key: 'day:2026-12-09',
      value: {
        focus: {
          active: null,
          sessions: [
            {
              id: 's0',
              blockId: 'b0',
              label: 'Before range',
              kind: 'deep',
              start: '08:00',
              end: '08:30',
              minutes: 30,
            },
          ],
        },
      },
    },
    {
      key: 'day:2026-12-10',
      value: {
        focus: {
          active: null,
          sessions: [
            {
              id: 's1',
              blockId: 'b1',
              label: 'Deep work, part 1\nline 2',
              kind: 'deep',
              subject: 'Maths',
              taskText: 'Solve problem set',
              start: '09:00',
              end: '09:45',
              minutes: 45,
              note: 'Private note omitted',
            },
            {
              id: 's2',
              blockId: 'b2',
              label: '=SUM(A1:A2)',
              kind: 'shallow',
              subject: '  +Admin',
              taskText: '@mention',
              start: '2026-12-10T14:00:00.000Z',
              end: '2026-12-10T14:00:00.000Z',
              minutes: 25,
              source: 'manual',
              reason: 'interrupted',
            },
          ],
        },
      },
    },
    {
      key: 'day:2026-12-12',
      value: {
        focus: {
          active: null,
          sessions: [
            {
              id: 's3',
              blockId: 'b3',
              label: 'After range',
              kind: 'deep',
              start: '10:00',
              end: '10:50',
              minutes: 50,
            },
          ],
        },
      },
    },
    { key: 'week:2026-W50', value: { items: [] } },
  ];

  it('filters inclusively by date range and ignores non-day docs', () => {
    const rows = focusSessionsRows(docs, { from: '2026-12-10', to: '2026-12-11' }, HEADERS);
    assert.equal(rows.length, 3);
    assert.deepEqual(rows[0], ['Date', 'Start', 'End', 'Minutes', 'Title', 'Subject', 'Task', 'Source', 'Reason']);
    assert.deepEqual(rows[1], ['2026-12-10', '09:00', '09:45', 45, 'Deep work, part 1\nline 2', 'Maths', 'Solve problem set', 'timer', '']);
    assert.deepEqual(rows[2], ['2026-12-10', '', '', 25, '=SUM(A1:A2)', '  +Admin', '@mention', 'manual', 'interrupted']);
  });

  it('includes boundary dates when from/to match exactly', () => {
    const rows = focusSessionsRows(docs, { from: '2026-12-09', to: '2026-12-12' }, HEADERS);
    assert.equal(rows.length, 5);
    assert.equal(rows[1][0], '2026-12-09');
    assert.equal(rows[4][0], '2026-12-12');
  });

  it('neutralizes spreadsheet formulas, preserves commas/newlines, and omits session notes', () => {
    const out = focusSessionsCsv(docs, { from: '2026-12-10', to: '2026-12-10' }, { publication: HEADERS });
    assert.ok(out.startsWith('﻿"Date","Start","End","Minutes","Title","Subject","Task","Source","Reason"\r\n'));
    assert.ok(out.includes('"\'=SUM(A1:A2)"'));
    assert.ok(out.includes('"\'  +Admin"'));
    assert.ok(out.includes('"\'@mention"'));
    assert.ok(out.includes('"Deep work, part 1\nline 2"'));
    assert.ok(!out.includes('Private note omitted'));
  });
});
