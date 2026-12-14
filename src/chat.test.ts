import { describe, expect, it } from 'vitest';
import { mergeMessages, validateMessage, type Message } from './chat';
describe('message validation', () => {
  it('rejects blank and oversized content', () => { expect(validateMessage(' \n ')).toBeTruthy(); expect(validateMessage('x'.repeat(2001))).toBeTruthy(); });
  it('counts unicode consistently with PostgreSQL', () => { expect(validateMessage('😀'.repeat(2000))).toBeNull(); expect(validateMessage('😀'.repeat(2001))).toBeTruthy(); });
  it('accepts plain text including markup', () => { expect(validateMessage('<script>alert(1)</script>')).toBeNull(); });
});
describe('history reconciliation', () => {
  const m = (id: number): Message => ({ id, body: `message ${id}`, submission_id: `s${id}`, created_at: '2026-12-14T00:00:00Z' });
  it('deduplicates overlapping history and live events in stable order', () => { expect(mergeMessages([m(3), m(1)], [m(2), m(3)]).map(m => m.id)).toEqual([1, 2, 3]); });
  it('handles repeated reconnect snapshots', () => { expect(mergeMessages([m(1)], [m(1)])).toHaveLength(1); });
});
