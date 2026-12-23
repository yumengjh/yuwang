import Capacitor
import UIKit

/// Offers a file made by the page, or some text, to other apps.
@objc(ShareFilePlugin)
class ShareFilePlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "ShareFilePlugin"
    let jsName = "ShareFile"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "share", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "shareText", returnType: CAPPluginReturnPromise)
    ]

    @objc func share(_ call: CAPPluginCall) {
        guard let data = Data(base64Encoded: call.getString("data") ?? "") else {
            call.reject("No data")
            return
        }
        // Only the name: never a path out of the folder.
        let name = ((call.getString("name") ?? "file") as NSString).lastPathComponent
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent("shared")
        let file = folder.appendingPathComponent(name)
        do {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            try data.write(to: file)
        } catch {
            call.reject("Cannot share the file", nil, error)
            return
        }
        show(file, for: call)
    }

    @objc func shareText(_ call: CAPPluginCall) {
        show(call.getString("text") ?? "", for: call)
    }

    private func show(_ item: Any, for call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let screen = self.bridge?.viewController else {
                call.reject("No screen")
                return
            }
            let sheet = UIActivityViewController(activityItems: [item], applicationActivities: nil)
            // On an iPad it points at where it came from: "more", at the top right.
            sheet.popoverPresentationController?.sourceView = screen.view
            sheet.popoverPresentationController?.sourceRect = CGRect(x: screen.view.bounds.maxX - 40, y: 60, width: 1, height: 1)
            screen.present(sheet, animated: true) { call.resolve() }
        }
    }
}
