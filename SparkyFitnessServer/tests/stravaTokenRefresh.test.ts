import { vi, beforeEach, describe, expect, it } from 'vitest';
import axios from 'axios';
import { getClient, getSystemClient } from '../db/poolManager.js';
import { encrypt, decrypt } from '../security/encryption.js';
import stravaService from '../integrations/strava/stravaService.js';

vi.mock('../config/logging.js', () => ({ log: vi.fn() }));
vi.mock('../utils/diagnosticLogger.js', () => ({ logRawResponse: vi.fn() }));
vi.mock('axios', () => ({ default: { post: vi.fn() } }));
vi.mock('../db/poolManager.js', () => ({
  getClient: vi.fn(),
  getSystemClient: vi.fn(),
}));
vi.mock('../security/encryption.js', () => ({
  ENCRYPTION_KEY: 'test-key',
  encrypt: vi.fn(),
  decrypt: vi.fn(),
}));

function mockClient() {
  const client = {
    // Values are irrelevant because decrypt is stubbed; only the row matters.
    query: vi.fn().mockResolvedValue({ rows: [{}], rowCount: 1 }),
    release: vi.fn(),
  };
  vi.mocked(getSystemClient).mockResolvedValue(
    client as unknown as Awaited<ReturnType<typeof getSystemClient>>
  );
  return client;
}

// First keyword of each statement the refresh sent, e.g. ['BEGIN', 'SELECT', 'COMMIT'].
function statements(client: ReturnType<typeof mockClient>) {
  return client.query.mock.calls.map(([sql]) => sql.trim().split(/\s+/)[0]);
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(decrypt).mockResolvedValue('decrypted-value');
  vi.mocked(encrypt).mockResolvedValue({
    encryptedText: 'enc',
    iv: 'iv',
    tag: 'tag',
  });
});

describe('Strava token refresh', () => {
  it('locks the provider row and saves the new tokens in one transaction', async () => {
    const client = mockClient();
    vi.mocked(axios.post).mockResolvedValue({
      data: {
        access_token: 'new-access',
        refresh_token: 'new-refresh',
        expires_at: 1790000000,
      },
    });

    await expect(stravaService.refreshAccessToken('user-1')).resolves.toBe(
      'new-access'
    );

    expect(statements(client)).toEqual(['BEGIN', 'SELECT', 'UPDATE', 'COMMIT']);
    expect(client.query.mock.calls[1][0]).toMatch(/FOR UPDATE/);
    expect(client.release).toHaveBeenCalled();
  });

  it('releases the lock when Strava rejects the refresh', async () => {
    const client = mockClient();
    vi.mocked(axios.post).mockRejectedValue(new Error('invalid_grant'));

    await expect(stravaService.refreshAccessToken('user-1')).rejects.toThrow(
      'invalid_grant'
    );

    expect(statements(client)).toEqual(['BEGIN', 'SELECT', 'COMMIT']);
    expect(client.release).toHaveBeenCalled();
  });
});

describe('Strava workout update consent', () => {
  it('only requests write permission when explicitly selected', async () => {
    const client = mockClient();
    client.query.mockResolvedValue({
      rows: [
        {
          id: 'id',
          encrypted_app_id: 'enc',
          app_id_iv: 'iv',
          app_id_tag: 'tag',
        },
      ],
      rowCount: 1,
    });
    const readOnly = new URL(
      await stravaService.getAuthorizationUrl('user-1', 'https://test/callback')
    );
    const write = new URL(
      await stravaService.getAuthorizationUrl(
        'user-1',
        'https://test/callback',
        true
      )
    );
    expect(readOnly.searchParams.get('scope')).not.toContain('activity:write');
    expect(write.searchParams.get('scope')).toContain('activity:write');
  });
  it('disables local write consent and invalidates pending OAuth state without clearing tokens', async () => {
    const client = mockClient();
    vi.mocked(getClient).mockResolvedValue(client);
    expect(await stravaService.disableWorkoutUpdates('user-1')).toEqual({
      workoutUpdatesEnabled: false,
    });
    expect(getClient).toHaveBeenCalledWith('user-1', 'user-1');
    const [sql, args] = client.query.mock.calls[0];
    expect(sql).toContain("'activity:write'");
    expect(sql).toContain('oauth_state = NULL');
    expect(sql).not.toContain('encrypted_access_token');
    expect(args).toEqual(['user-1']);
    expect(client.release).toHaveBeenCalled();
  });
});
