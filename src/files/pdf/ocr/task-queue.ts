type Task = () => Promise<void>;
type IsUrgent = () => boolean;
type Cancel = () => void;

interface QueuedTask {
  run: Task;
  isUrgent: IsUrgent;
}

interface TaskQueue {
  /** Queue a task. Urgent tasks run before the others. Returns a function that removes the task if it has not started. */
  enqueue: (run: Task, isUrgent: IsUrgent) => Cancel;
}

/** A queue that runs one task at a time, oldest urgent task first, then oldest task. */
export const createTaskQueue = (): TaskQueue => {
  const tasks: QueuedTask[] = [];
  let running = false;

  const takeNext = (): QueuedTask | undefined => {
    const urgentIndex = tasks.findIndex((task) => task.isUrgent());

    return tasks.splice(urgentIndex === -1 ? 0 : urgentIndex, 1)[0];
  };

  const runAll = async (): Promise<void> => {
    running = true;

    while (tasks.length > 0) {
      const task = takeNext();

      try {
        await task?.run();
      } catch (error) {
        console.warn('Queued task failed', error);
      }
    }

    running = false;
  };

  const enqueue = (run: Task, isUrgent: IsUrgent): Cancel => {
    const task: QueuedTask = { run, isUrgent };
    tasks.push(task);

    if (!running) {
      void runAll();
    }

    return () => {
      const index = tasks.indexOf(task);

      if (index !== -1) {
        tasks.splice(index, 1);
      }
    };
  };

  return { enqueue };
};

/** All OCR shares one Tesseract worker, so all OCR work goes through one queue. */
export const ocrQueue = createTaskQueue();
