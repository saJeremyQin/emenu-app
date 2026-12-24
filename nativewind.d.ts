// NativeWind type definitions for React Native components
// The generic parameters (T, S) must match React Native's own declarations for the
// interfaces to merge, so they stay even though they're unused here.
/* eslint-disable @typescript-eslint/no-unused-vars */
import 'react-native';

declare module 'react-native' {
  interface ViewProps {
    className?: string;
  }

  interface TextProps {
    className?: string;
  }

  interface ScrollViewProps {
    className?: string;
  }

  interface FlatListProps<T> {
    className?: string;
  }

  interface ImageProps {
    className?: string;
  }

  interface TouchableOpacityProps {
    className?: string;
  }

  interface TextInputProps {
    className?: string;
  }

  interface SectionListProps<T, S> {
    className?: string;
  }
}
