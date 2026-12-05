import test from 'node:test';
import assert from 'node:assert/strict';
import { DiscordClient } from '../src/discord.ts';
import { PendingReads } from '../src/pending-reads.ts';
import { forEachConcurrent } from '../src/concurrent.ts';
import { loadEmojiMedia } from '../src/emoji-archive.ts';

const tick = () => new Promise(resolve => setImmediate(resolve));

test('24 emoji previews load in six bounded batches instead of 24 serial requests', async () => {
  const releases = [];
  let active = 0, peak = 0, completed = 0;
  const transport = async () => {
    active++; peak = Math.max(peak, active);
    await new Promise(resolve => releases.push(resolve));
    active--;
    return new Response(new Uint8Array([137,80,78,71,13,10,26,10]));
  };
  const stop = new AbortController();
  const work = forEachConcurrent(Array.from({length:24}, (_, i) => ({id:String(i+1), name:'emoji'})), 4, stop.signal, async emoji => {
    await loadEmojiMedia(emoji, stop.signal, transport); completed++;
  });
  for (let batch = 0; batch < 6; batch++) {
    assert.equal(releases.length, 4);
    releases.splice(0).forEach(release => release());
    await tick();
  }
  await work;
  assert.equal(completed, 24);
  assert.equal(peak, 4);
});

test('Cancelling a preview page stops new downloads and suppresses late results', async () => {
  const stop = new AbortController(), releases = [];
  let calls = 0, loaded = 0;
  const work = forEachConcurrent(Array.from({length:24}, (_, i) => ({id:String(i+1),name:'emoji'})), 4, stop.signal, async emoji => {
    try {
      await loadEmojiMedia(emoji, stop.signal, async () => {
        calls++;
        await new Promise(resolve => releases.push(resolve));
        return new Response(new Uint8Array([137,80,78,71,13,10,26,10]));
      });
      stop.signal.throwIfAborted();
      loaded++;
    } catch (error) { if (!stop.signal.aborted) throw error; }
  });
  assert.equal(calls, 4);
  stop.abort(); releases.splice(0).forEach(release => release());
  await work;
  assert.equal(calls, 4);
  assert.equal(loaded, 0);
});

test('Concurrent metadata reads use one request and return independent results; refresh stays fresh', async () => {
  let calls = 0, release;
  const api = new DiscordClient('fixture', async () => {
    calls++;
    await new Promise(resolve => { release = resolve; });
    return Response.json([{id: '10', name: 'original'}]);
  });
  const first = api.get('/guilds/10/channels');
  const second = api.get('/guilds/10/channels');
  await tick();
  assert.equal(calls, 1);
  release();
  const [a, b] = await Promise.all([first, second]);
  a[0].name = 'edited';
  assert.equal(b[0].name, 'original');
  const refresh = api.get('/guilds/10/channels');
  await tick();
  assert.equal(calls, 2);
  release();
  await refresh;
});

test('A read after a write is queued after that write and does not reuse the older read', async () => {
  let release;
  const methods = [];
  const api = new DiscordClient('fixture', async (_url, options) => {
    methods.push(options.method);
    if (methods.length === 1) await new Promise(resolve => { release = resolve; });
    return options.method === 'DELETE'
      ? new Response(null, {status: 204})
      : Response.json({id: '10', name: methods.length === 1 ? 'before' : 'after'});
  });
  const before = api.get('/guilds/10/channels');
  const write = api.leaveGuild('10', new AbortController().signal);
  const after = api.get('/guilds/10/channels');
  await tick(); release();
  const [old, , fresh] = await Promise.all([before, write, after]);
  assert.deepEqual(methods, ['GET', 'DELETE', 'GET']);
  assert.equal(old.name, 'before');
  assert.equal(fresh.name, 'after');
});

test('Failed shared reads can be retried, and reads from separate accounts never share results', async () => {
  let calls = 0;
  const api = new DiscordClient('first-account', async () => {
    if (++calls === 1) return Response.json({}, {status: 503});
    return Response.json({id: '10'});
  });
  const failures = await Promise.allSettled([api.get('/users/@me'), api.get('/users/@me')]);
  assert.ok(failures.every(result => result.status === 'rejected'));
  assert.equal(calls, 1);
  assert.equal((await api.get('/users/@me')).id, '10');
  const other = new DiscordClient('second-account', async () => Response.json({id: '20'}));
  assert.equal((await other.get('/users/@me')).id, '20');
});

test('Workspace scans share only active work; a completed scan is repeated on refresh', async () => {
  const reads = new PendingReads();
  let calls = 0, release;
  const scan = () => { calls++; return new Promise(resolve => { release = resolve; }); };
  const first = reads.run('equicord', scan);
  const second = reads.run('equicord', scan);
  assert.equal(calls, 1);
  release({valid: true});
  await Promise.all([first, second]);
  const next = reads.run('equicord', scan);
  assert.equal(calls, 2);
  release({valid: false});
  assert.deepEqual(await next, {valid: false});
});

test('Old read completion cannot clear a newer read after a write boundary', async () => {
  const reads = new PendingReads();
  let finishOld, finishNew;
  const old = reads.run('same', () => new Promise(resolve => { finishOld = resolve; }));
  reads.clear();
  const current = reads.run('same', () => new Promise(resolve => { finishNew = resolve; }));
  finishOld('old'); await old;
  const duplicate = reads.run('same', () => { throw Error('Should share the newer read'); });
  finishNew('new');
  assert.deepEqual(await Promise.all([current, duplicate]), ['new', 'new']);
});
