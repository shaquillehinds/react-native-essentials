import {
  useDebounce,
  type UseDebounceProps,
} from '../essentials/hooks/useDebounce';
import {
  useInterval,
  type UseIntervalProps,
} from '../essentials/hooks/useInterval';

jest.mock('../essentials/utils', () => ({
  Scheduler: jest.requireActual('../essentials/utils/Scheduler'),
}));

/** The repo has no React renderer, so this keeps hook values between renders. */
const mockHooks = { index: 0, slots: [] as any[] };

jest.mock('react', () => {
  const remember = (create: () => unknown, deps?: unknown[]) => {
    const i = mockHooks.index++;
    const last = mockHooks.slots[i];
    const same =
      last && deps && deps.every((dep, d) => Object.is(dep, last.deps[d]));
    if (!same) mockHooks.slots[i] = { value: create(), deps };
    return mockHooks.slots[i].value;
  };
  const cleanUp = (slot?: { value: unknown }) => {
    if (typeof slot?.value === 'function') slot.value();
  };
  return {
    ...jest.requireActual('react'),
    useRef: (value: unknown) => remember(() => ({ current: value }), []),
    useCallback: (fn: unknown, deps: unknown[]) => remember(() => fn, deps),
    useEffect: (effect: () => unknown, deps?: unknown[]) => {
      const last = mockHooks.slots[mockHooks.index];
      remember(() => {
        cleanUp(last);
        return effect();
      }, deps);
    },
  };
});

const wait = (ms: number) => jest.advanceTimersByTimeAsync(ms);

beforeEach(() => {
  jest.useFakeTimers();
  mockHooks.slots = [];
});
afterEach(() => jest.useRealTimers());

describe('useDebounce', () => {
  const render = (props: Partial<UseDebounceProps>) => {
    mockHooks.index = 0;
    return useDebounce({
      delayInMilliSecs: 100,
      onTrigger: jest.fn(),
      ...props,
    });
  };

  it('runs once, after the last call', async () => {
    const onTrigger = jest.fn();
    const { debounce } = render({ onTrigger });
    debounce();
    await wait(60);
    debounce();
    await wait(60);
    expect(onTrigger).not.toHaveBeenCalled();
    await wait(40);
    expect(onTrigger).toHaveBeenCalledTimes(1);
  });

  it('runs the callbacks from the latest render', async () => {
    const calls: string[] = [];
    const log = (call: string) => () => {
      calls.push(call);
    };
    const callbacks = (name: string) => ({
      onDebounceInvocation: log(`invoke ${name}`),
      onPreTrigger: log(`pre ${name}`),
      onTrigger: log(`trigger ${name}`),
      onPostTrigger: log(`post ${name}`),
    });
    const first = render(callbacks('first'));
    render(callbacks('second'));
    first.debounce();
    render(callbacks('third'));
    await wait(100);
    expect(calls).toEqual([
      'invoke second',
      'pre third',
      'trigger third',
      'post third',
    ]);
  });

  it('uses the latest delay', async () => {
    const onTrigger = jest.fn();
    render({ onTrigger });
    const { debounce } = render({ onTrigger, delayInMilliSecs: 500 });
    debounce();
    await wait(499);
    expect(onTrigger).not.toHaveBeenCalled();
    await wait(1);
    expect(onTrigger).toHaveBeenCalledTimes(1);
  });

  it('uses overrides for that call only', async () => {
    const onTrigger = jest.fn();
    const override = jest.fn();
    const { debounce } = render({ onTrigger });
    debounce({ onTrigger: override, delayInMilliSecs: 10 });
    await wait(10);
    expect(override).toHaveBeenCalledTimes(1);
    expect(onTrigger).not.toHaveBeenCalled();
    debounce();
    await wait(100);
    expect(override).toHaveBeenCalledTimes(1);
    expect(onTrigger).toHaveBeenCalledTimes(1);
  });

  it('does not run after cancelDebounce', async () => {
    const onTrigger = jest.fn();
    const { debounce, cancelDebounce } = render({ onTrigger });
    debounce();
    cancelDebounce();
    await wait(1000);
    expect(onTrigger).not.toHaveBeenCalled();
  });
});

describe('useInterval', () => {
  const render = (props: Partial<UseIntervalProps>) => {
    mockHooks.index = 0;
    return useInterval({
      intervalInMilliSecs: 100,
      onTrigger: jest.fn(),
      ...props,
    });
  };

  it('runs on every interval until stopped', async () => {
    const onTrigger = jest.fn();
    const { startInterval, stopInterval } = render({ onTrigger });
    await wait(300);
    expect(onTrigger).not.toHaveBeenCalled();
    startInterval();
    await wait(300);
    expect(onTrigger).toHaveBeenCalledTimes(3);
    stopInterval();
    await wait(300);
    expect(onTrigger).toHaveBeenCalledTimes(3);
  });

  it('runs the callbacks from the latest render', async () => {
    const calls: string[] = [];
    const log = (call: string) => () => {
      calls.push(call);
    };
    const callbacks = (name: string) => ({
      onIntervalInvocation: log(`invoke ${name}`),
      onPreTrigger: log(`pre ${name}`),
      onTrigger: log(`trigger ${name}`),
      onPostTrigger: log(`post ${name}`),
    });
    const first = render(callbacks('first'));
    render(callbacks('second'));
    first.startInterval();
    await wait(100);
    render(callbacks('third'));
    await wait(100);
    expect(calls).toEqual([
      'invoke second',
      'pre second',
      'trigger second',
      'post second',
      'pre third',
      'trigger third',
      'post third',
    ]);
  });

  it('uses the latest interval when it starts', async () => {
    const onTrigger = jest.fn();
    render({ onTrigger });
    const { startInterval } = render({ onTrigger, intervalInMilliSecs: 500 });
    startInterval();
    await wait(499);
    expect(onTrigger).not.toHaveBeenCalled();
    await wait(1);
    expect(onTrigger).toHaveBeenCalledTimes(1);
  });

  it('starts with overrides and uses them until the next start', async () => {
    const onTrigger = jest.fn();
    const override = jest.fn();
    const { startInterval } = render({ onTrigger });
    startInterval({ onTrigger: override, intervalInMilliSecs: 10 });
    await wait(30);
    expect(override).toHaveBeenCalledTimes(3);
    expect(onTrigger).not.toHaveBeenCalled();
    startInterval();
    await wait(100);
    expect(override).toHaveBeenCalledTimes(3);
    expect(onTrigger).toHaveBeenCalledTimes(1);
  });

  it('follows autoStart', async () => {
    const onTrigger = jest.fn();
    render({ onTrigger, autoStart: true });
    await wait(200);
    expect(onTrigger).toHaveBeenCalledTimes(2);
    render({ onTrigger, autoStart: false });
    await wait(200);
    expect(onTrigger).toHaveBeenCalledTimes(2);
  });

  it('runs the first render callbacks when it starts on mount', async () => {
    const onIntervalInvocation = jest.fn();
    render({ onIntervalInvocation, autoStart: true });
    expect(onIntervalInvocation).toHaveBeenCalledTimes(1);
  });
});
