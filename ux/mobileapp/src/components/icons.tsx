import { type ColorValue, View } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

type IconProps = { color: ColorValue; size?: number };

const stroke = {
  fill: 'none',
  strokeWidth: 2,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const;

export function HomeIcon({ color, size = 22 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" stroke={color} {...stroke}>
      <Path d="M4 11l8-7 8 7v9a1 1 0 0 1-1 1h-5v-6h-4v6H5a1 1 0 0 1-1-1z" />
    </Svg>
  );
}

export function DecksIcon({ color, size = 22 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" stroke={color} {...stroke}>
      <Path d="M12 3l9 5-9 5-9-5z" />
      <Path d="M3 13l9 5 9-5" />
    </Svg>
  );
}

export function ReviseIcon({ color, size = 22 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" stroke={color} {...stroke}>
      <Rect x="4" y="7" width="12" height="14" rx="2" />
      <Path d="M8 3h10a2 2 0 0 1 2 2v12" />
    </Svg>
  );
}

export function ProfileIcon({ color, size = 22 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" stroke={color} {...stroke}>
      <Circle cx="12" cy="8" r="4" />
      <Path d="M4 20c1.5-4 4.5-6 8-6s6.5 2 8 6" />
    </Svg>
  );
}

export function PlusIcon({ color, size = 26 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" stroke={color} {...stroke} strokeWidth={2.4}>
      <Path d="M12 5v14M5 12h14" />
    </Svg>
  );
}

export function CloseIcon({ color, size = 22 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" stroke={color} {...stroke}>
      <Path d="M6 6l12 12M18 6L6 18" />
    </Svg>
  );
}

export function SearchIcon({ color, size = 20 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" stroke={color} {...stroke}>
      <Circle cx="11" cy="11" r="7" />
      <Path d="M20 20l-4-4" />
    </Svg>
  );
}

export function BackIcon({ color, size = 22 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" stroke={color} {...stroke} strokeWidth={2.2}>
      <Path d="M15 6l-6 6 6 6" />
    </Svg>
  );
}

export function LogoMark({ size = 32 }: { size?: number }) {
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size * 0.28,
        backgroundColor: '#FBA73B',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Svg
        width={size * 0.75}
        height={size * 0.75}
        viewBox="0 0 100 100"
        fill="none"
        stroke="#1C1A17"
        strokeWidth={10}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <Path d="M14 64 A36 36 0 0 1 86 58 Q86 76 76 88" />
        <Path d="M27 64 A23 23 0 0 1 73 60 Q73 76 76 88" />
        <Path d="M40 64 A10 10 0 0 1 60 62 Q62 76 76 88" />
      </Svg>
    </View>
  );
}
