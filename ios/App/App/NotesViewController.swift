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
        // Lists and notes scroll inside the page; the page itself stays put.
        webView?.scrollView.bounces = false
        webView?.isOpaque = false
        webView?.backgroundColor = UIColor(named: "Background")
    }
}

private class EditorWebView: WKWebView {
    /// No "previous / next / done" bar: the editor's own toolbar sits there.
    override var inputAccessoryView: UIView? { nil }
}
