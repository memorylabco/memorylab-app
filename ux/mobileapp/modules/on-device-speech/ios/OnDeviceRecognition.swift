import Foundation
import Speech

/// Resolves the locale as expo-speech-recognition's `start` does, so this answers for the recognizer `start` builds.
func recognizesOnDevice(_ localeIdentifier: String) -> Bool {
  let normalizedIdentifier = localeIdentifier.replacingOccurrences(of: "_", with: "-")
  let supportedLocales = SFSpeechRecognizer.supportedLocales()

  for identifier in [localeIdentifier, normalizedIdentifier]
  where supportedLocales.contains(where: { $0.identifier == identifier }) {
    return SFSpeechRecognizer(locale: Locale(identifier: identifier))?.supportsOnDeviceRecognition ?? false
  }
  return false
}
