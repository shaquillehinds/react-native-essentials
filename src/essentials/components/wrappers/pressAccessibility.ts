import {
  Platform,
  type AccessibilityActionEvent,
  type AccessibilityProps,
  type GestureResponderEvent,
} from 'react-native';

type PressAccessibilityOptions = {
  onPress?: (e: GestureResponderEvent) => void;
  onLongPress?: unknown;
  disabled?: boolean;
  /** Shared with the touch handlers, so both count as the same press. */
  prevActivatedTime: { current: number };
  /** Milliseconds before another activation counts. 0 turns the check off. */
  minInterval: number;
};

const isSet = (value: unknown) => value !== undefined && value !== null;

/**
 * A press component is one accessible element when the caller says so, either
 * with `accessible` or by describing it with a label or a role.
 *
 * It is not the default for every press component. On iOS an accessible view
 * hides everything inside it from VoiceOver and from UI tests, and press
 * components also wrap whole screens of content (a modal backdrop, for example)
 * and cards that hold other buttons.
 */
function isAccessibleElement(props: AccessibilityProps) {
  if (isSet(props.accessible)) return !!props.accessible;
  if (props.accessibilityRole === 'none' || props.role === 'none') return false;
  return (
    isSet(props.accessibilityLabel) ||
    isSet(props['aria-label']) ||
    isSet(props.accessibilityRole) ||
    isSet(props.role)
  );
}

/**
 * Accessibility props for a component that handles raw touches. Spread them
 * after the caller's own props: whatever the caller set is kept.
 */
export function getPressAccessibilityProps(
  props: AccessibilityProps,
  options: PressAccessibilityOptions
): AccessibilityProps {
  const { onPress, onLongPress, disabled } = options;
  if (!(onPress || onLongPress) || !isAccessibleElement(props)) return {};

  const accessibilityProps: AccessibilityProps = {
    accessible: true,
    accessibilityState: { disabled: !!disabled, ...props.accessibilityState },
  };
  if (!isSet(props.accessibilityRole) && !isSet(props.role))
    accessibilityProps.accessibilityRole = 'button';
  if (!onPress || disabled) return accessibilityProps;

  const activate = (event: AccessibilityActionEvent) => {
    const now = Date.now();
    if (now - options.prevActivatedTime.current < options.minInterval) return;
    options.prevActivatedTime.current = now;
    pressAtCentre(event, onPress);
  };

  // iOS: VoiceOver double tap. The event is missing from the RN type.
  if (!props.onAccessibilityTap)
    accessibilityProps.onAccessibilityTap = activate as () => void;

  // Android: TalkBack, Switch Access and Voice Access. Left out on iOS, where
  // every listed action is also offered to the user as a custom action.
  if (
    Platform.OS === 'android' &&
    !props.accessibilityActions?.some(({ name }) => name === 'activate')
  ) {
    accessibilityProps.accessibilityActions = [
      { name: 'activate' },
      ...(props.accessibilityActions ?? []),
    ];
    accessibilityProps.onAccessibilityAction = (event) => {
      if (event.nativeEvent.actionName === 'activate') activate(event);
      else props.onAccessibilityAction?.(event);
    };
  }
  return accessibilityProps;
}

/**
 * An accessibility event has no coordinates, but `onPress` handlers read them
 * (to open a menu where the press was, for example). Report the middle of the
 * element, which is where a screen reader taps.
 */
function pressAtCentre(
  event: AccessibilityActionEvent,
  onPress: (e: GestureResponderEvent) => void
) {
  const { currentTarget, target, nativeEvent } = event;

  const press = (locationX = 0, locationY = 0, pageX = 0, pageY = 0) => {
    const touch = {
      identifier: 0,
      target: (nativeEvent as { target?: unknown })?.target,
      timestamp: Date.now(),
      locationX,
      locationY,
      pageX,
      pageY,
    };
    onPress({
      ...event,
      currentTarget,
      target,
      nativeEvent: {
        ...nativeEvent,
        ...touch,
        touches: [],
        changedTouches: [touch],
      },
      persist: () => {},
      preventDefault: () => {},
      stopPropagation: () => {},
      isDefaultPrevented: () => false,
      isPropagationStopped: () => false,
    } as unknown as GestureResponderEvent);
  };

  if (typeof currentTarget?.measure !== 'function') return press();
  currentTarget.measure((_x, _y, width, height, pageX, pageY) => {
    const centreX = (width || 0) / 2;
    const centreY = (height || 0) / 2;
    press(centreX, centreY, (pageX || 0) + centreX, (pageY || 0) + centreY);
  });
}

const pressableProps = /^(accessib|aria-|onAccessibility)/;

/**
 * Splits a button's leftover props: what identifies or describes the control
 * belongs on the pressable, the rest styles the label.
 */
export function splitPressableProps<T extends object>(props: T) {
  const pressable: Record<string, unknown> = {};
  const label: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(props)) {
    const isPressable =
      pressableProps.test(name) ||
      name === 'testID' ||
      name === 'role' ||
      name === 'importantForAccessibility';
    (isPressable ? pressable : label)[name] = value;
  }
  return {
    pressable: pressable as AccessibilityProps & { testID?: string },
    label: label as Omit<T, keyof AccessibilityProps | 'testID'>,
  };
}
