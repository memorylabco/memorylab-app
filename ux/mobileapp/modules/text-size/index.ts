import { requireOptionalNativeModule } from 'expo';

type TextSizeModule = {
  /** The size in points that text of a size is drawn at, which Android 14 and later grow by less the larger it is. */
  grown(size: number): number;
  /** The size that is drawn at so many points: the other way round. */
  sizeGrownTo(points: number): number;
};

// Only the Android app has this module.
export const TextSize = requireOptionalNativeModule<TextSizeModule>('TextSize');
