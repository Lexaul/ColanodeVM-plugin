import { describe, expect, it } from 'vitest';

import { ColanodePluginClient } from '../src/colanode-client.js';
import { aggregateWorkspaceTasks, extractTasksFromText } from '../src/tasks.js';

describe('extractTasksFromText', () => {
  it('parses unchecked and checked markdown/colanode task lines', () => {
    const text = [
      'Weekly notes',
      '[ ] Buy milk and eggs',
      '[x] Pay electricity bill',
      '- [ ] Check MikroTik backup',
      '  * [X] Upgrade server firmware',
      '[ ]   ',
      'Normal paragraph',
    ].join('\n');

    const tasks = extractTasksFromText(text);
    expect(tasks).toHaveLength(4);
    expect(tasks[0]).toEqual({ checked: false, text: 'Buy milk and eggs', lineIndex: 1 });
    expect(tasks[1]).toEqual({ checked: true, text: 'Pay electricity bill', lineIndex: 2 });
    expect(tasks[2]).toEqual({ checked: false, text: 'Check MikroTik backup', lineIndex: 3 });
    expect(tasks[3]).toEqual({ checked: true, text: 'Upgrade server firmware', lineIndex: 4 });
  });
});

describe('aggregateWorkspaceTasks', () => {
  it('aggregates across Spaces, sorts open first, and gracefully handles 404 /spaces', async () => {
    const mockFetch: typeof fetch = async (input) => {
      const url = new URL(typeof input === 'string' ? input : input.toString());
      if (url.pathname === '/plugin-api/v1/spaces') {
        return new Response('Not found', { status: 404 });
      }
      if (url.pathname === '/plugin-api/v1/pages') {
        return Response.json({
          pages: [
            {
              id: 'p1',
              title: 'Todo List',
              spaceId: 'sp1',
              spaceName: 'Home',
              parentId: 'sp1',
              createdAt: '2026-01-01T00:00:00.000Z',
              updatedAt: '2026-01-02T00:00:00.000Z',
            },
            {
              id: 'p2',
              title: 'Security Checklist',
              spaceId: 'sp2',
              spaceName: 'Safe Zone',
              parentId: 'sp2',
              createdAt: '2026-01-01T00:00:00.000Z',
              updatedAt: '2026-01-03T00:00:00.000Z',
            },
          ],
          nextCursor: null,
        });
      }
      if (url.pathname === '/plugin-api/v1/pages/p1') {
        return Response.json({
          id: 'p1',
          title: 'Todo List',
          spaceId: 'sp1',
          spaceName: 'Home',
          parentId: 'sp1',
          text: '[x] Old done task\n[ ] Renew domain',
          childPageIds: [],
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-02T00:00:00.000Z',
        });
      }
      if (url.pathname === '/plugin-api/v1/pages/p2') {
        return Response.json({
          id: 'p2',
          title: 'Security Checklist',
          spaceId: 'sp2',
          spaceName: 'Safe Zone',
          parentId: 'sp2',
          text: '[ ] Rotate SSH keys',
          childPageIds: [],
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-03T00:00:00.000Z',
        });
      }
      return new Response('Not found', { status: 404 });
    };

    const client = new ColanodePluginClient({
      apiUrl: 'http://server:3000/plugin-api/v1',
      token: 'cnp_test',
      fetchFn: mockFetch,
    });

    const res = await aggregateWorkspaceTasks({
      client,
      scope: 'workspace',
      maxPages: 50,
      fetchConcurrency: 4,
    });

    expect(res.scannedPages).toBe(2);
    expect(res.pagesWithTasks).toBe(2);
    expect(res.stats).toEqual({ total: 3, open: 2, completed: 1 });
    expect(res.tasks[0]?.text).toBe('Rotate SSH keys');
    expect(res.tasks[1]?.text).toBe('Renew domain');
    expect(res.tasks[2]?.checked).toBe(true);
  });
});
