import Capacitor
import CoreImage
import Vision

/// Finds the subject of a picture, as holding a finger on it in Photos does.
/// It happens on the phone; nothing is sent anywhere.
@objc(CutoutPlugin)
class CutoutPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "CutoutPlugin"
    let jsName = "Cutout"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "subject", returnType: CAPPluginReturnPromise)
    ]

    /// Gets a picture, and returns a PNG of the same size with the rest transparent.
    @objc func subject(_ call: CAPPluginCall) {
        guard let data = Data(base64Encoded: call.getString("data") ?? ""), let image = CIImage(data: data) else {
            call.reject("No picture")
            return
        }
        DispatchQueue.global(qos: .userInitiated).async {
            do {
                let handler = VNImageRequestHandler(ciImage: image)
                let request = VNGenerateForegroundInstanceMaskRequest()
                try handler.perform([request])
                guard let found = request.results?.first, !found.allInstances.isEmpty else {
                    call.reject("No subject")
                    return
                }
                let cut = CIImage(cvPixelBuffer: try found.generateMaskedImage(
                    ofInstances: found.allInstances, from: handler, croppedToInstancesExtent: false))
                guard let space = CGColorSpace(name: CGColorSpace.sRGB),
                      let png = CIContext().pngRepresentation(of: cut, format: .RGBA8, colorSpace: space) else {
                    call.reject("Cannot write the picture")
                    return
                }
                call.resolve(["data": png.base64EncodedString()])
            } catch {
                call.reject("Cannot find the subject", nil, error)
            }
        }
    }
}
