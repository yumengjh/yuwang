import Capacitor
import UIKit
import WebKit

/// What a menu needs of the system: a picture of the page, which cannot see
/// itself, for the glass that bends it; and a tick for the finger that goes on
/// to another item. The picture never leaves the page.
@objc(GlassPlugin)
class GlassPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "GlassPlugin"
    let jsName = "Glass"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "picture", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "tick", returnType: CAPPluginReturnNone)
    ]
    private var ticks: UISelectionFeedbackGenerator?

    /// The page as it is on the screen now, as a JPEG with half of the screen's
    /// pixels: seen through frosted glass, more would not be noticed.
    @objc func picture(_ call: CAPPluginCall) {
        DispatchQueue.main.async { [weak self] in
            guard let web = self?.webView else { return call.reject("No page") }
            // A finger is on the button of a menu: it may soon go over the items.
            let ticks = UISelectionFeedbackGenerator()
            ticks.prepare()
            self?.ticks = ticks
            let options = WKSnapshotConfiguration()
            options.snapshotWidth = NSNumber(value: Double(web.bounds.width / 2))
            // Not the next picture, in which the menu would be already.
            options.afterScreenUpdates = false
            web.takeSnapshot(with: options) { image, error in
                DispatchQueue.global(qos: .userInteractive).async {
                    guard let data = image?.jpegData(compressionQuality: 0.7) else {
                        return call.reject("No picture", nil, error)
                    }
                    call.resolve(["data": data.base64EncodedString()])
                }
            }
        }
    }

    @objc func tick(_ call: CAPPluginCall) {
        DispatchQueue.main.async { [weak self] in
            let ticks = self?.ticks ?? UISelectionFeedbackGenerator()
            ticks.selectionChanged()
            ticks.prepare()
            self?.ticks = ticks
        }
    }
}
