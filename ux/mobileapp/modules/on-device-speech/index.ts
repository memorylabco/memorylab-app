import { requireOptionalNativeModule } from 'expo';

type OnDeviceSpeechModule = {
  supportsOnDeviceRecognition(locale: string): Promise<boolean>;
};

// Only the iOS app has this module.
export const OnDeviceSpeech = requireOptionalNativeModule<OnDeviceSpeechModule>('OnDeviceSpeech');
