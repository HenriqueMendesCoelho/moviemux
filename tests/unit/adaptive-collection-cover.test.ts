import { flushPromises, mount } from '@vue/test-utils';
import { reactive } from 'vue';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import ResourceCoverImage from '../../src/core/media-cover/ResourceCoverImage.vue';
import { desktopCoverEligible, resampleCoverBicubic } from '../../src/core/media-cover/enhance';
import { readFileSync } from 'node:fs';

const id = '11111111-1111-4111-8111-111111111111';
const other = '22222222-2222-4222-8222-222222222222';
const mocks = vi.hoisted(() => ({ user: null as any }));
vi.mock('~/core/stores/UserStore', () => ({ useUserStore: () => mocks.user }));
const jpeg = (value = 1) =>
  new Response(new Uint8Array([255, 216, 255, value, 255, 217]), {
    headers: { 'content-type': 'image/jpeg' },
  });
const deferred = <T>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
};
let visible = true;
const visibility = (value: boolean) => {
  visible = value;
  document.dispatchEvent(new Event('visibilitychange'));
};
beforeEach(() => {
  mocks.user = reactive({ user: { id, generation: 'one', isLoged: true } });
  visible = true;
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() =>
    visible ? 'visible' : 'hidden',
  );
  vi.stubGlobal('useRuntimeConfig', () => ({ public: { coverImagesEnabled: true } }));
  vi.stubGlobal('fetch', vi.fn());
  let count = 0;
  vi.spyOn(URL, 'createObjectURL').mockImplementation(() => 'blob:cover-' + ++count);
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  vi.stubGlobal(
    'Image',
    class {
      src = '';
      async decode() {}
    },
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
test('retains a cover across hidden and pending visible refresh, does not duplicate or reset on identical bytes', async () => {
  const pending = deferred<Response>();
  vi.mocked(fetch).mockResolvedValueOnce(jpeg()).mockReturnValueOnce(pending.promise);
  const w = mount(ResourceCoverImage, { props: { kind: 'collection', resourceId: id } });
  await flushPromises();
  expect(w.get('img').attributes('src')).toBe('blob:cover-1');
  visibility(false);
  visibility(true);
  visibility(true);
  await flushPromises();
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(w.get('img').attributes('src')).toBe('blob:cover-1');
  expect(URL.revokeObjectURL).not.toHaveBeenCalled();
  pending.resolve(jpeg());
  await flushPromises();
  expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
  expect(w.get('img').attributes('src')).toBe('blob:cover-1');
  w.unmount();
});
test('transient failure retains current image, definitive missing clears it', async () => {
  vi.mocked(fetch)
    .mockResolvedValueOnce(jpeg())
    .mockResolvedValueOnce(new Response('', { status: 503 }))
    .mockResolvedValueOnce(new Response('', { status: 404 }));
  const w = mount(ResourceCoverImage, { props: { kind: 'collection', resourceId: id } });
  await flushPromises();
  visibility(false);
  visibility(true);
  await flushPromises();
  expect(w.get('img').attributes('src')).toBe('blob:cover-1');
  visibility(false);
  visibility(true);
  await flushPromises();
  expect(w.find('img').exists()).toBe(false);
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:cover-1');
  w.unmount();
});
test('scope changes revoke old URLs, discard a late response, then immediately clear on logout', async () => {
  const stale = deferred<Response>();
  vi.mocked(fetch)
    .mockResolvedValueOnce(jpeg())
    .mockReturnValueOnce(stale.promise)
    .mockResolvedValueOnce(jpeg(2));
  const w = mount(ResourceCoverImage, { props: { kind: 'collection', resourceId: id } });
  await flushPromises();
  visibility(false);
  visibility(true);
  await w.setProps({ resourceId: other });
  await flushPromises();
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:cover-1');
  expect(w.get('img').attributes('src')).toBe('blob:cover-2');
  stale.resolve(jpeg(3));
  await flushPromises();
  expect(w.get('img').attributes('src')).toBe('blob:cover-2');
  mocks.user.user.isLoged = false;
  await flushPromises();
  expect(w.find('img').exists()).toBe(false);
  expect(fetch).toHaveBeenCalledTimes(3);
  w.unmount();
});
test('retains one fixed card ratio and integrated original hero without image-dependent geometry', () => {
  const cover = readFileSync('src/modules/ranking/components/CollectionCover.vue', 'utf8');
  expect(cover).toContain('aspect-ratio: 16/9');
  expect(cover).not.toContain('custom-ready');
  const home = readFileSync('src/modules/ranking/views/CollectionHomeView.vue', 'utf8');
  expect(home).toMatch(/<header class="mm-collection-heading"[\s\S]*?<ResourceCoverImage/);
  expect(home).toContain('enhance');
});
test('enhancement skips mobile and constrained devices, produces bounded cubic output', () => {
  expect(desktopCoverEligible({ desktop: false })).toBe(false);
  expect(desktopCoverEligible({ desktop: true, saveData: true })).toBe(false);
  expect(desktopCoverEligible({ desktop: true, deviceMemory: 2 })).toBe(false);
  expect(desktopCoverEligible({ desktop: true, deviceMemory: 4 })).toBe(true);
  const pixels = new Uint8ClampedArray(2 * 2 * 4);
  for (let i = 0; i < pixels.length; i += 4) pixels.set([100, 50, 12, 255], i);
  const flat = resampleCoverBicubic(pixels, 2, 2, 3, 3)!;
  expect(flat.length).toBe(3 * 3 * 4);
  for (let i = 0; i < flat.length; i += 4)
    expect(Array.from(flat.slice(i, i + 4))).toEqual([100, 50, 12, 255]);
  expect(resampleCoverBicubic(pixels, 2, 2, 1441, 810)).toBeUndefined();
  expect(resampleCoverBicubic(pixels, 2, 2, 3, 2.5)).toBeUndefined();
  expect(resampleCoverBicubic(pixels, 3, 2, 4, 3)).toBeUndefined();
  pixels.set([180, 160, 100, 255], 4);
  const gradient = resampleCoverBicubic(pixels, 2, 2, 4, 4)!;
  expect(gradient[0]).toBeLessThan(gradient[8]!);
  expect(gradient[11]).toBe(255);
});
test('desktop worker keeps original visible, rejects stale completion on scope change, revokes derivative', async () => {
  class FakeWorker {
    static instances: FakeWorker[] = [];
    onmessage: ((event: { data: Blob }) => void) | undefined;
    terminate = vi.fn();
    postMessage = vi.fn();
    constructor() {
      FakeWorker.instances.push(this);
    }
  }
  vi.stubGlobal('Worker', FakeWorker);
  vi.spyOn(window, 'matchMedia').mockReturnValue({
    matches: true,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  } as unknown as MediaQueryList);
  vi.mocked(fetch).mockResolvedValueOnce(jpeg()).mockResolvedValueOnce(jpeg(2));
  const w = mount(ResourceCoverImage, {
    props: { kind: 'collection', resourceId: id, enhance: true },
  });
  await flushPromises();
  expect(w.get('img').attributes('src')).toBe('blob:cover-1');
  const task = FakeWorker.instances[0]!;
  expect(task.postMessage).toHaveBeenCalledOnce();
  task.onmessage?.({ data: new Blob(['synthetic'], { type: 'image/png' }) });
  await flushPromises();
  expect(w.findAll('img')).toHaveLength(2);
  expect(w.get('.mm-cover-enhanced').classes()).not.toContain('mm-cover-enhanced-ready');
  await w.get('.mm-cover-enhanced').trigger('load');
  expect(w.get('.mm-cover-enhanced').classes()).toContain('mm-cover-enhanced-ready');
  expect(fetch).toHaveBeenCalledOnce();
  await w.setProps({ resourceId: other });
  await flushPromises();
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:cover-2');
  task.onmessage?.({ data: new Blob(['stale'], { type: 'image/png' }) });
  await flushPromises();
  expect(w.findAll('img')).toHaveLength(1);
  expect(w.get('img').attributes('src')).toBe('blob:cover-3');
  expect(fetch).toHaveBeenCalledTimes(2);
  w.unmount();
  expect(FakeWorker.instances[1]?.terminate).toHaveBeenCalled();
});
