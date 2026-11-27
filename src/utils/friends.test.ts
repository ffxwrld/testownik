import { describe, it, expect, vi, beforeEach } from 'vitest';

const ilikeMock = vi.fn();
const neqMock = vi.fn();
const limitMock = vi.fn();
const selectMock = vi.fn();

vi.mock('../lib/supabase', () => ({
  supabase: {
    auth: {
      getSession: vi.fn(async () => ({
        data: { session: { user: { id: 'user-self' } } },
      })),
    },
    from: vi.fn(() => ({
      select: selectMock,
    })),
  },
}));

import { escapeLikePattern, searchUsers } from './friends';

describe('friends.ts search hardening', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    limitMock.mockResolvedValue({ data: [], error: null });
    neqMock.mockReturnValue({ limit: limitMock });
    ilikeMock.mockReturnValue({ neq: neqMock });
    selectMock.mockReturnValue({ ilike: ilikeMock });
  });

  it('escapes %, _, and \\ characters in LIKE patterns', () => {
    expect(escapeLikePattern('100%_admin\\test')).toBe('100\\%\\_admin\\\\test');
    expect(escapeLikePattern('jan_kowalski')).toBe('jan\\_kowalski');
    expect(escapeLikePattern('normalUser123')).toBe('normalUser123');
  });

  it('passes escaped wildcard pattern to supabase .ilike() and skips empty queries', async () => {
    expect(await searchUsers('   ')).toEqual([]);
    expect(ilikeMock).not.toHaveBeenCalled();

    await searchUsers('  %a_b\\c%  ');
    expect(ilikeMock).toHaveBeenCalledWith('username', '%\\%a\\_b\\\\c\\%%');
    expect(neqMock).toHaveBeenCalledWith('id', 'user-self');
  });
});
