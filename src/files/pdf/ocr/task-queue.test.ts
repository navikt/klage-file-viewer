import { describe, expect, it } from 'bun:test';
import { createTaskQueue } from '@/files/pdf/ocr/task-queue';

describe('createTaskQueue', () => {
  it('runs urgent tasks first, one at a time, and skips cancelled tasks', async () => {
    const { enqueue } = createTaskQueue();
    const order: string[] = [];
    const urgent = new Set(['c']);

    const { promise: firstDone, resolve: finishFirst } = Promise.withResolvers<void>();
    const { promise: allDone, resolve: finishAll } = Promise.withResolvers<void>();

    const task = (name: string, done?: Promise<void>) => async () => {
      order.push(`start ${name}`);
      await done;
      order.push(`end ${name}`);

      if (name === 'b') {
        finishAll();
      }
    };

    enqueue(task('a', firstDone), () => false);
    enqueue(task('b'), () => false);
    const cancelD = enqueue(task('d'), () => urgent.has('d'));
    enqueue(task('c'), () => urgent.has('c'));
    cancelD();

    finishFirst();
    await allDone;

    expect(order).toEqual(['start a', 'end a', 'start c', 'end c', 'start b', 'end b']);
  });
});
