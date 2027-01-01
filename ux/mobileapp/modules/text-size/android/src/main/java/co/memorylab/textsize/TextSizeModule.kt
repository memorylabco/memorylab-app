package co.memorylab.textsize

import android.os.Build
import android.util.DisplayMetrics
import android.util.TypedValue
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class TextSizeModule : Module() {
  private val metrics: DisplayMetrics
    get() = (appContext.reactContext ?: throw Exceptions.ReactContextLost()).resources.displayMetrics

  override fun definition() = ModuleDefinition {
    Name("TextSize")

    Function("grown") { size: Float ->
      metrics.let { TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, size, it) / it.density }
    }

    Function("sizeGrownTo") { points: Float ->
      metrics.let {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
          TypedValue.deriveDimension(TypedValue.COMPLEX_UNIT_SP, points * it.density, it)
        } else {
          points / TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, 1f, it) * it.density
        }
      }
    }
  }
}
