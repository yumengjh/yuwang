import Capacitor
import UIKit
import WebKit

/// The app's page on the whole screen, ending where the keyboard begins.
/// Following UIKit's keyboard guide keeps it in step with the keyboard.
class NotesViewController: UIViewController {
    private let web = WebViewController()

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(named: "Background")
        addChild(web)
        let page = web.view!
        page.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(page)
        view.keyboardLayoutGuide.usesBottomSafeArea = false
        NSLayoutConstraint.activate([
            page.topAnchor.constraint(equalTo: view.topAnchor),
            page.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            page.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            page.bottomAnchor.constraint(equalTo: view.keyboardLayoutGuide.topAnchor),
        ])
        web.didMove(toParent: self)
    }

    // The page chooses them, with the app's theme.
    override var childForStatusBarStyle: UIViewController? { web }
    override var childForStatusBarHidden: UIViewController? { web }
}

private class WebViewController: CAPBridgeViewController {
    private var paper: NSKeyValueObservation?

    override func webView(with frame: CGRect, configuration: WKWebViewConfiguration) -> WKWebView {
        let web = EditorWebView(frame: frame, configuration: configuration)
        // The page already ends at the keyboard. WebKit would make room for it a second time.
        for name in [
            UIResponder.keyboardWillShowNotification, UIResponder.keyboardDidShowNotification,
            UIResponder.keyboardWillHideNotification, UIResponder.keyboardDidHideNotification,
            UIResponder.keyboardWillChangeFrameNotification, UIResponder.keyboardDidChangeFrameNotification,
        ] {
            NotificationCenter.default.removeObserver(web, name: name, object: nil)
        }
        return web
    }

    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(ShareFilePlugin())
        bridge?.registerPluginInstance(CutoutPlugin())
        bridge?.registerPluginInstance(GlassPlugin())
        bridge?.registerPluginInstance(RemindersPlugin())
        if UIScreen.main.maximumFramesPerSecond > 60 {
            webView?.addGestureRecognizer(HighFrameRate())
        }
        // Lists and notes scroll inside the page; the page itself stays put.
        webView?.scrollView.bounces = false
        webView?.isOpaque = false
        let start = UIColor(named: "Background")
        webView?.backgroundColor = start
        webView?.scrollView.backgroundColor = start
        // While the keyboard moves, what is under the page shows: the page's own
        // color, also when the app's theme is not the phone's.
        paper = webView?.observe(\.underPageBackgroundColor, options: .new) { web, _ in
            let color = web.underPageBackgroundColor
            web.backgroundColor = color
            web.scrollView.backgroundColor = color
            web.superview?.backgroundColor = color
        }
    }
}

private class EditorWebView: WKWebView {
    /// No "previous / next / done" bar: the editor's own toolbar sits there.
    override var inputAccessoryView: UIView? { nil }
}

/// Asks for the screen's highest frame rate while a finger is down and for the
/// animation that follows. Left to itself the system plays the page's
/// animations at 80 to 100 frames. At rest it asks for nothing, to save power.
/// Needs CADisableMinimumFrameDurationOnPhone in Info.plist.
private class HighFrameRate: UIGestureRecognizer, UIGestureRecognizerDelegate {
    private static let after: TimeInterval = 1
    private var link: CADisplayLink?
    private var rest: Timer?

    init() {
        super.init(target: nil, action: nil)
        // It only watches: every touch goes on to the page.
        cancelsTouchesInView = false
        delaysTouchesEnded = false
        delegate = self
        let link = CADisplayLink(target: self, selector: #selector(frame))
        link.preferredFrameRateRange = CAFrameRateRange(minimum: 80, maximum: 120, preferred: 120)
        link.isPaused = true
        link.add(to: .main, forMode: .common)
        self.link = link
    }

    @objc private func frame() {}

    func start() {
        rest?.invalidate()
        link?.isPaused = false
    }

    func stopSoon() {
        rest?.invalidate()
        rest = Timer.scheduledTimer(withTimeInterval: Self.after, repeats: false) { [weak self] _ in
            self?.link?.isPaused = true
        }
    }

    override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) { start() }

    override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent) {
        if numberOfTouches <= touches.count { state = .failed }
    }

    override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent) { state = .failed }

    override func reset() {
        super.reset()
        stopSoon()
    }

    override func canPrevent(_ other: UIGestureRecognizer) -> Bool { false }
    override func canBePrevented(by other: UIGestureRecognizer) -> Bool { false }

    func gestureRecognizer(_ one: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool { true }
}
