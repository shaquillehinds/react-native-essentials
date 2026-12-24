import { Platform, type AccessibilityActionEvent } from 'react-native';
import {
  getPressAccessibilityProps,
  splitPressableProps,
} from '../essentials/components/wrappers/pressAccessibility';

type Props = Parameters<typeof getPressAccessibilityProps>[0];
type Options = Parameters<typeof getPressAccessibilityProps>[1];

const setPlatform = (os: 'ios' | 'android') =>
  Object.defineProperty(Platform, 'OS', { value: os, configurable: true });

const setup = (props: Props, options: Partial<Options> = {}) => {
  const onPress = jest.fn();
  const result = getPressAccessibilityProps(props, {
    onPress,
    prevActivatedTime: { current: 0 },
    minInterval: 750,
    ...options,
  });
  return { onPress, result };
};

/** A 100 x 40 element whose top left corner is at 20, 300. */
const eventFor = (actionName?: string) =>
  ({
    nativeEvent: { actionName },
    currentTarget: {
      measure: (callback: (...args: number[]) => void) =>
        callback(0, 0, 100, 40, 20, 300),
    },
  }) as unknown as AccessibilityActionEvent;

const tap = (result: Props) =>
  (result.onAccessibilityTap as unknown as (e: unknown) => void)(eventFor());

const originalOS = Platform.OS as 'ios' | 'android';
afterEach(() => {
  setPlatform(originalOS);
  jest.useRealTimers();
});

describe('which press components become one accessible element', () => {
  it.each<[string, Props]>([
    ['accessible', { accessible: true }],
    ['a label', { accessibilityLabel: 'Close' }],
    ['an aria-label', { 'aria-label': 'Close' }],
    ['a role', { accessibilityRole: 'link' }],
    ['an ARIA role', { role: 'link' }],
  ])('does with %s', (_name, props) => {
    expect(setup(props).result.accessible).toBe(true);
  });

  it.each<[string, Props]>([
    ['nothing set, so nested content stays reachable', {}],
    ['accessible={false}', { accessible: false, accessibilityLabel: 'Close' }],
    ['the role "none"', { accessibilityRole: 'none' }],
  ])('does not with %s', (_name, props) => {
    expect(setup(props).result).toEqual({});
  });

  it('does not without a press handler', () => {
    const { result } = setup({ accessible: true }, { onPress: undefined });
    expect(result).toEqual({});
  });
});

describe('role and state', () => {
  it('defaults to an enabled button', () => {
    const { result } = setup({ accessible: true });
    expect(result.accessibilityRole).toBe('button');
    expect(result.accessibilityState).toEqual({ disabled: false });
  });

  it('leaves the role to the caller', () => {
    expect(
      setup({ accessibilityRole: 'link' }).result.accessibilityRole
    ).toBeUndefined();
    expect(setup({ role: 'link' }).result.accessibilityRole).toBeUndefined();
  });

  it('merges the state the caller set', () => {
    const { result } = setup(
      { accessible: true, accessibilityState: { selected: true } },
      { disabled: true }
    );
    expect(result.accessibilityState).toEqual({
      disabled: true,
      selected: true,
    });
  });

  it('cannot be activated while disabled', () => {
    setPlatform('android');
    const { result } = setup({ accessible: true }, { disabled: true });
    expect(result.onAccessibilityTap).toBeUndefined();
    expect(result.accessibilityActions).toBeUndefined();
  });
});

describe('activation', () => {
  it('calls onPress from the iOS event with the middle of the element', () => {
    setPlatform('ios');
    const { result, onPress } = setup({ accessible: true });
    tap(result);
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(onPress.mock.calls[0][0].nativeEvent).toMatchObject({
      pageX: 70,
      pageY: 320,
      locationX: 50,
      locationY: 20,
    });
    expect(result.accessibilityActions).toBeUndefined();
  });

  it('calls onPress from the Android action', () => {
    setPlatform('android');
    const { result, onPress } = setup({ accessible: true });
    expect(result.accessibilityActions).toEqual([{ name: 'activate' }]);
    result.onAccessibilityAction?.(eventFor('activate'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('still calls onPress when the element cannot be measured', () => {
    const { result, onPress } = setup({ accessible: true });
    (result.onAccessibilityTap as unknown as (e: unknown) => void)({
      nativeEvent: {},
    });
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('keeps the other actions of the caller', () => {
    setPlatform('android');
    const onAccessibilityAction = jest.fn();
    const { result, onPress } = setup({
      accessible: true,
      accessibilityActions: [{ name: 'delete' }],
      onAccessibilityAction,
    });
    expect(result.accessibilityActions).toEqual([
      { name: 'activate' },
      { name: 'delete' },
    ]);
    result.onAccessibilityAction?.(eventFor('delete'));
    expect(onAccessibilityAction).toHaveBeenCalledTimes(1);
    expect(onPress).not.toHaveBeenCalled();
  });

  it('leaves activation to the caller who handles it', () => {
    setPlatform('android');
    const { result } = setup({
      accessible: true,
      accessibilityActions: [{ name: 'activate' }],
      onAccessibilityAction: jest.fn(),
      onAccessibilityTap: jest.fn(),
    });
    expect(result.accessibilityActions).toBeUndefined();
    expect(result.onAccessibilityAction).toBeUndefined();
    expect(result.onAccessibilityTap).toBeUndefined();
  });

  it('shares the double tap protection of the touch handlers', () => {
    jest.useFakeTimers({ now: 10_000 });
    const prevActivatedTime = { current: 9_500 };
    const { result, onPress } = setup(
      { accessible: true },
      { prevActivatedTime }
    );
    tap(result);
    expect(onPress).not.toHaveBeenCalled();
    jest.setSystemTime(10_300);
    tap(result);
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(prevActivatedTime.current).toBe(10_300);
  });

  it('allows quick repeats when the protection is off', () => {
    const { result, onPress } = setup({ accessible: true }, { minInterval: 0 });
    tap(result);
    tap(result);
    expect(onPress).toHaveBeenCalledTimes(2);
  });
});

describe('splitPressableProps', () => {
  it('moves only the props that identify or describe the button', () => {
    const onAccessibilityAction = jest.fn();
    expect(
      splitPressableProps({
        'testID': 'save',
        'accessibilityLabel': 'Save',
        'aria-busy': true,
        'role': 'button',
        onAccessibilityAction,
        'numberOfLines': 1,
        'fontSize': 'bodyL',
        'allowFontScaling': false,
      })
    ).toEqual({
      pressable: {
        'testID': 'save',
        'accessibilityLabel': 'Save',
        'aria-busy': true,
        'role': 'button',
        onAccessibilityAction,
      },
      label: { numberOfLines: 1, fontSize: 'bodyL', allowFontScaling: false },
    });
  });
});
