import { describe, expect, it } from 'vitest';
import { resolveStatus } from '@/server/services/poll-service';

const base = {
  status: 'ACTIVE' as const,
  closedAt: null,
  closesAt: null,
};

describe('有效状态判定（架构 4.6）', () => {
  const now = new Date('2026-12-20T10:00:00.000Z');

  it('未到截止时间为 active', () => {
    expect(
      resolveStatus({ ...base, closesAt: new Date('2026-12-20T10:00:01.000Z') }, now),
    ).toBe('active');
  });

  it('到达截止时间即为 closed（惰性判定）', () => {
    expect(resolveStatus({ ...base, closesAt: new Date('2026-12-20T10:00:00.000Z') }, now)).toBe(
      'closed',
    );
  });

  it('提前截止（closedAt 非空）优先于 closesAt', () => {
    expect(
      resolveStatus(
        {
          status: 'ACTIVE',
          closedAt: new Date('2026-12-18T00:00:00.000Z'),
          closesAt: new Date('2026-12-30T00:00:00.000Z'),
        },
        now,
      ),
    ).toBe('closed');
  });

  it('DB 状态 CLOSED 视为 closed', () => {
    expect(resolveStatus({ ...base, status: 'CLOSED' }, now)).toBe('closed');
  });

  it('DELETED 优先级最高', () => {
    expect(
      resolveStatus(
        {
          status: 'DELETED',
          closedAt: new Date('2026-12-18T00:00:00.000Z'),
          closesAt: new Date('2026-12-18T00:00:00.000Z'),
        },
        now,
      ),
    ).toBe('deleted');
  });
});
