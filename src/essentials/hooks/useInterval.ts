import { useCallback, useEffect, useRef } from 'react';
import { Scheduler } from '../utils';

export type UseIntervalProps = {
  autoStart?: boolean;
  intervalInMilliSecs: number;
  onIntervalInvocation?: () => void | Promise<void>;
  onPreTrigger?: () => void | Promise<void>;
  onTrigger: () => void | Promise<void>;
  onPostTrigger?: () => void | Promise<void>;
};

export function useInterval(props: UseIntervalProps) {
  const intervalScheduleRef = useRef<Scheduler.Schedule | null>(null);
  // Read on every tick, so it runs the callbacks from the latest render.
  const propsRef = useRef(props);

  // Must stay above the autoStart effect, which reads the ref.
  useEffect(() => {
    propsRef.current = props;
  });

  const startInterval = useCallback(
    (
      prop?: Partial<
        Omit<UseIntervalProps, 'autoStart' | 'onIntervalInvocation'>
      >
    ) => {
      intervalScheduleRef.current?.stop();
      propsRef.current.onIntervalInvocation?.();
      intervalScheduleRef.current = new Scheduler.Schedule(
        async () => {
          await (prop?.onPreTrigger ?? propsRef.current.onPreTrigger)?.();
          await (prop?.onTrigger ?? propsRef.current.onTrigger)?.();
          await (prop?.onPostTrigger ?? propsRef.current.onPostTrigger)?.();
        },
        prop?.intervalInMilliSecs ||
          propsRef.current.intervalInMilliSecs ||
          5000
      );
      intervalScheduleRef.current.start();
    },
    []
  );

  const stopInterval = useCallback(() => {
    intervalScheduleRef.current?.stop();
  }, []);

  useEffect(() => {
    props.autoStart && startInterval();
    return () => {
      stopInterval();
    };
  }, [props.autoStart]);

  return { startInterval, stopInterval };
}
