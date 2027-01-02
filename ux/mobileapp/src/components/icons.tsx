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

function StrokeIcon({ color, size = 20, strokeWidth = 2, paths }: IconProps & { strokeWidth?: number; paths: string[] }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" stroke={color} {...stroke} strokeWidth={strokeWidth}>
      {paths.map((d) => (
        <Path key={d} d={d} />
      ))}
    </Svg>
  );
}

export const ChevronIcon = (props: IconProps) => <StrokeIcon size={16} paths={['M9 6l6 6-6 6']} {...props} />;
export const ChevronDownIcon = (props: IconProps) => <StrokeIcon size={14} strokeWidth={2.2} paths={['M6 9l6 6 6-6']} {...props} />;
export const OpensBrowserIcon = (props: IconProps) => (
  <StrokeIcon size={16} paths={['M14 4h6v6', 'M20 4l-9 9', 'M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5']} {...props} />
);
export const PencilIcon = (props: IconProps) => <StrokeIcon paths={['M4 20h4l10-10-4-4L4 16v4z', 'M13.5 6.5l4 4']} {...props} />;
export const FolderIcon = (props: IconProps) => (
  <StrokeIcon paths={['M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z']} {...props} />
);
export const ArchiveIcon = (props: IconProps) => (
  <StrokeIcon
    paths={[
      'M4.5 4h15A1.5 1.5 0 0 1 21 5.5v2A1.5 1.5 0 0 1 19.5 9h-15A1.5 1.5 0 0 1 3 7.5v-2A1.5 1.5 0 0 1 4.5 4z',
      'M5 9v9a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9',
      'M10 13h4',
    ]}
    {...props}
  />
);
export const DashIcon = (props: IconProps) => <StrokeIcon paths={['M5 12h14']} {...props} />;
export const NoteIcon = (props: IconProps) => <StrokeIcon size={18} paths={['M6 3h9l4 4v14H6z', 'M9 12h7M9 16h5']} {...props} />;
export const PageIcon = (props: IconProps) => <StrokeIcon size={18} paths={['M6 3h9l4 4v14H6z', 'M14 3v5h5']} {...props} />;
export const MergeIcon = (props: IconProps) => (
  <StrokeIcon paths={['M8 6l4-4 4 4', 'M12 2v10.3a4 4 0 0 1-1.2 2.9L4 22', 'M20 22l-5-5']} {...props} />
);
export const TagIcon = (props: IconProps) => <StrokeIcon paths={['M3 12V4h8l10 10-8 8z', 'M7.5 7.5h.01']} {...props} />;
export const TrashIcon = (props: IconProps) => (
  <StrokeIcon paths={['M4 7h16', 'M10 11v6M14 11v6', 'M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12', 'M9 7V4h6v3']} {...props} />
);

export const QuizIcon = (props: IconProps) => <StrokeIcon size={18} paths={['M4 5h16v11H10l-5 4v-4H4z']} {...props} />;
export const IdeaIcon = (props: IconProps) => (
  <StrokeIcon paths={['M9 18h6', 'M10 21.5h4', 'M12 2.5a6.5 6.5 0 0 0-4 11.6c.7.6 1 1.2 1 2h6c0-.8.3-1.4 1-2a6.5 6.5 0 0 0-4-11.6z']} {...props} />
);
export const AskIcon = (props: IconProps) => (
  <StrokeIcon
    paths={['M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z', 'M9.4 9.5a2.7 2.7 0 1 1 3.9 2.4c-.9.4-1.3.9-1.3 1.8', 'M12 16.8h.01']}
    {...props}
  />
);

export function SearchIcon({ color, size = 20 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" stroke={color} {...stroke}>
      <Circle cx="11" cy="11" r="7" />
      <Path d="M20 20l-4-4" />
    </Svg>
  );
}

export function StudyAiIcon({ color, size = 20 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" stroke={color} {...stroke}>
      <Path d="M4 5h16v11H10l-5 4v-4H4z" />
      <Path d="M8.5 10.5h.01M12 10.5h.01M15.5 10.5h.01" />
    </Svg>
  );
}

export function MoreIcon({ color, size = 20, vertical }: IconProps & { vertical?: boolean }) {
  const dots = vertical ? [[12, 5], [12, 12], [12, 19]] : [[5, 12], [12, 12], [19, 12]];
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill={color}>
      {dots.map(([cx, cy]) => (
        <Circle key={`${cx}-${cy}`} cx={cx} cy={cy} r={1.8} />
      ))}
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

export function WarningIcon({ color, size = 24 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" stroke={color} {...stroke}>
      <Path d="M12 9v4" />
      <Path d="M12 17h.01" />
      <Path d="M10.3 3.9L2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
    </Svg>
  );
}

export function KeyboardDownIcon({ color, size = 22 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" stroke={color} {...stroke} strokeWidth={1.8}>
      <Rect x="2.5" y="3" width="19" height="11" rx="2" />
      <Path d="M6 6.5h.01M9 6.5h.01M12 6.5h.01M15 6.5h.01M18 6.5h.01M7 10.5h10" />
      <Path d="M9 18l3 3 3-3" />
    </Svg>
  );
}

export function CheckIcon({ color, size = 16 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" stroke={color} {...stroke} strokeWidth={3}>
      <Path d="M5 12l5 5 9-10" />
    </Svg>
  );
}

export function StopIcon({ color, size = 14 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill={color}>
      <Rect x="5" y="5" width="14" height="14" rx="2" />
    </Svg>
  );
}

export function FlameIcon({ color, size = 14 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" stroke={color} {...stroke} strokeWidth={2.2}>
      <Path d="M12 3c1 3 5 5 5 10a5 5 0 0 1-10 0c0-3 2-4 2-6 1 1 2 2 2 3 1-2 1-5 1-7z" />
    </Svg>
  );
}

// Drawn in a 100 by 100 box.
export const logoPaths = (
  <>
    <Path d="M14 64 A36 36 0 0 1 86 58 Q86 76 76 88" />
    <Path d="M27 64 A23 23 0 0 1 73 60 Q73 76 76 88" />
    <Path d="M40 64 A10 10 0 0 1 60 62 Q62 76 76 88" />
  </>
);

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
        {logoPaths}
      </Svg>
    </View>
  );
}
