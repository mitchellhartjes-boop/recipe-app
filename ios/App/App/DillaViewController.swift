import UIKit
import Capacitor

// Capacitor 8 does NOT auto-discover custom plugins that live in the app
// target — they must be registered on the bridge explicitly, from a
// CAPBridgeViewController subclass that the storyboard instantiates. Without
// this, SharedStore and DillaBrowser exist as compiled classes the JS bridge
// has never heard of: every call rejects with "plugin is not implemented on
// iOS". That silent failure is what broke the Share Extension key handoff
// (masked for weeks by the since-removed owner-token fallback).
class DillaViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(SharedStorePlugin())
        bridge?.registerPluginInstance(DillaBrowserPlugin())
        bridge?.registerPluginInstance(DillaReviewPlugin())

        NotificationCenter.default.addObserver(
            self,
            selector: #selector(appWillEnterForeground),
            name: UIApplication.willEnterForegroundNotification,
            object: nil
        )
    }

    // iOS reclaims memory from backgrounded apps by killing the web view's
    // content process. Capacitor reloads the page when that happens — but it
    // reloads immediately, while the app is still suspended, and that reload
    // can stall. Reported 2026-10-26: leave the app on a recipe, come back to
    // a blank white page that only a force-close fixes.
    //
    // So on every return to the foreground, ask the page whether the app is
    // actually on screen. If the page can't answer (its process is gone) or
    // React's root is empty, load the app again — same route, so the user
    // lands back where they were.
    //
    // willEnterForeground, not didBecomeActive: didBecomeActive also fires at
    // cold launch, mid-boot, when the root is legitimately still empty — and
    // checking then would reload a healthy app that hadn't finished starting.
    @objc private func appWillEnterForeground() {
        // Let any in-flight load (including Capacitor's own) finish first.
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { [weak self] in
            self?.recoverIfBlank()
        }
    }

    private func recoverIfBlank() {
        guard let webView = webView else { return }
        let probe = "(function(){var r=document.getElementById('root');return r?r.childElementCount:-1})()"
        webView.evaluateJavaScript(probe) { [weak self] result, error in
            let mounted = (result as? NSNumber)?.intValue ?? 0
            if error == nil && mounted > 0 { return }
            CAPLog.print("⚡️  Dilla: blank web view on resume — reloading")
            if webView.url != nil {
                webView.reload()
            } else if let start = self?.bridge?.config.appStartServerURL {
                webView.load(URLRequest(url: start))
            }
        }
    }
}
