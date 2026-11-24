import ExpoModulesCore

public final class OnDeviceSpeechModule: Module {
  public func definition() -> ModuleDefinition {
    Name("OnDeviceSpeech")

    AsyncFunction("supportsOnDeviceRecognition") { (locale: String) -> Bool in
      recognizesOnDevice(locale)
    }
  }
}
