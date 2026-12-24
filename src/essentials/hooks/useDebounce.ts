import { useCallback, useEffect, useRef } from 'react';
import { Scheduler } from '../utils';

export type UseDebounceProps = {
  delayInMilliSecs: number;
  onTrigger: () => void | Promise<void>;
  onPreTrigger?: () => void | Promise<void>;
  onPostTrigger?: () => void | Promise<void>;
  onDebounceInvocation?: () => void | Promise<void>;
};

export function useDebounce(props: UseDebounceProps) {
  const debounceTimerRef = useRef<Scheduler.Timer | null>(null);
  // Read when the timer fires, so it runs the callbacks from the latest render.
  const propsRef = useRef(props);

  useEffect(() => {
    propsRef.current = props;
  });

  const debounce = useCallback(
    (prop?: Partial<Omit<UseDebounceProps, 'onDebounceInvocation'>>) => {
      debounceTimerRef.current?.stop();
      propsRef.current.onDebounceInvocation?.();
      debounceTimerRef.current = new Scheduler.Timer(
        async () => {
          await (prop?.onPreTrigger ?? propsRef.current.onPreTrigger)?.();
          await (prop?.onTrigger ?? propsRef.current.onTrigger)?.();
          await (prop?.onPostTrigger ?? propsRef.current.onPostTrigger)?.();
        },
        prop?.delayInMilliSecs || propsRef.current.delayInMilliSecs || 5000
      );
      debounceTimerRef.current.start();
    },
    []
  );

  const cancelDebounce = useCallback(() => {
    debounceTimerRef.current?.stop();
  }, []);

  return { debounce, cancelDebounce };
}
