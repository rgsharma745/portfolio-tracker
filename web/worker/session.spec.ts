import { expect, it } from 'vitest';
import { callOwnerApi } from './session';

it('calls fetch on its own, because the Workers runtime rejects it as a method of an object', async () => {
  const receivers: unknown[] = [];
  function doFetch(this: unknown): Promise<Response> {
    receivers.push(this);
    return Promise.resolve(new Response('[]'));
  }
  const api = {
    area: 'test',
    url: 'https://db.example.test',
    anonKey: 'anon-key',
    token: 'user-token',
    doFetch,
  };
  await callOwnerApi(api, 'kite_accounts');
  await callOwnerApi(api, 'rpc/example', {});
  expect(receivers).toEqual([undefined, undefined]);
});
