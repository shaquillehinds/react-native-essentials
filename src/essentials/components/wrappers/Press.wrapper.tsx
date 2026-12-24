import { useRef } from 'react';
import {
  TouchableOpacity,
  type GestureResponderEvent,
  type ViewProps,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  withSpring,
  useSharedValue,
} from 'react-native-reanimated';
import {
  snapShotGestureResponderEvent,
  wait,
  type GestureResponderNativeEventSnapshot,
} from '../../utils';
import { getPressAccessibilityProps } from './pressAccessibility';

export interface PressProps extends ViewProps {
  disableAnimation?: boolean;
  onPress?: (e: GestureResponderEvent) => void;
  onLongPress?: (
    nativeEventSnapshot: GestureResponderNativeEventSnapshot
  ) => void;
  longPressDuration?: number;
  disabled?: boolean;
  activationDelay?: number;
  activeOpacity?: number;
  stopPropagation?: boolean;
  preventDefault?: boolean;
  persist?: boolean;
  enableRapidPress?: boolean;
  disableDoubleTapProtection?: boolean;
  minDoubleTapProtectionDuration?: number;
}

export function Press({
  style,
  disabled,
  onPress,
  onLongPress,
  activeOpacity,
  disableAnimation,
  longPressDuration,
  activationDelay,
  stopPropagation,
  preventDefault,
  persist,
  enableRapidPress,
  disableDoubleTapProtection,
  minDoubleTapProtectionDuration,
  ...props
}: PressProps) {
  const activateRef = useRef(false);
  const moveCancelledRef = useRef(false);

  const scale = useSharedValue(1);
  const opacity = useSharedValue(1);

  const touchStartPosition = useRef({ x: 0, y: 0 });
  const prevActivatedTime = useRef(0);
  const longPressTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const minDurationToActivateAgain = minDoubleTapProtectionDuration || 750;

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
    opacity: disabled ? 0.5 : opacity.value,
  }));

  const resetPress = () => {
    setTimeout(() => {
      scale.value = withSpring(1);
      opacity.value = withSpring(1);
      activateRef.current = false;
    }, 50);
  };

  if (enableRapidPress) {
    return (
      <TouchableOpacity
        {...props}
        style={style}
        disabled={disabled}
        activeOpacity={activeOpacity}
        onPress={onPress}
        //@ts-ignore
        onLongPress={onLongPress}
        accessibilityRole={
          props.accessibilityRole ?? (props.role ? undefined : 'button')
        }
      />
    );
  }

  return (
    <Animated.View
      {...props}
      {...getPressAccessibilityProps(props, {
        onPress,
        onLongPress,
        disabled,
        prevActivatedTime,
        minInterval: disableDoubleTapProtection
          ? 0
          : minDurationToActivateAgain,
      })}
      style={[style, disableAnimation ? {} : animatedStyle]}
      onTouchStart={(e) => {
        // A new gesture starts clean. Without this, a flick that ended inside a
        // descendant calling stopPropagation() leaves moveCancelledRef set and
        // the next tap is dropped. Guarded so a second finger joining an active
        // drag does not clear the cancellation.
        if ((e.nativeEvent.touches?.length ?? 1) <= 1)
          moveCancelledRef.current = false;
        stopPropagation && e.stopPropagation();
        preventDefault && e.preventDefault();
        persist && e.persist();
        if (
          disabled ||
          (!disableDoubleTapProtection &&
            Date.now() - prevActivatedTime.current < minDurationToActivateAgain)
        ) {
          activateRef.current = false;
          return;
        }
        if (longPressTimeoutRef.current)
          clearTimeout(longPressTimeoutRef.current);
        activateRef.current = true;
        scale.value = withSpring(0.95);
        opacity.value = withSpring(activeOpacity || 0.9);
        touchStartPosition.current = {
          x: e.nativeEvent.pageX,
          y: e.nativeEvent.pageY,
        };
        const snapshot = snapShotGestureResponderEvent(e);
        longPressTimeoutRef.current = setTimeout(() => {
          if (!activateRef.current) return;
          scale.value = withSpring(1);
          opacity.value = withSpring(1);
          activateRef.current = false;
          onLongPress?.(snapshot);
        }, longPressDuration || 800);
      }}
      onTouchEnd={async (e) => {
        stopPropagation && e.stopPropagation();
        preventDefault && e.preventDefault();
        e.persist();
        if (!activateRef.current) {
          moveCancelledRef.current = false;
          return;
        }
        await wait(activationDelay || 50);
        if (moveCancelledRef.current) {
          moveCancelledRef.current = false;
          return;
        }
        onPress?.(e);
        prevActivatedTime.current = Date.now();
      }}
      onTouchEndCapture={resetPress}
      onTouchCancel={resetPress}
      onTouchMove={(e) => {
        if (!activateRef.current) {
          moveCancelledRef.current = false;
          return;
        }
        const maxDistance = 10;
        const isDisabled =
          Math.abs(e.nativeEvent.pageX - touchStartPosition.current.x) >
            maxDistance ||
          Math.abs(e.nativeEvent.pageY - touchStartPosition.current.y) >
            maxDistance;
        if (isDisabled) {
          moveCancelledRef.current = true;
          resetPress();
        }
      }}
    />
  );
}
