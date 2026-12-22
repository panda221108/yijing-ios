import UIKit
import WebKit

final class ClosetViewController: UIViewController, WKNavigationDelegate {
    private let browser: WKWebView = {
        let config = WKWebViewConfiguration()
        // Keep the same WebKit store and origin across launches and app upgrades.
        config.websiteDataStore = .default()
        config.setURLSchemeHandler(WebAssets(), forURLScheme: WebAssets.scheme)
        let view = WKWebView(frame: .zero, configuration: config)
        view.isOpaque = false
        view.backgroundColor = .clear
        view.scrollView.backgroundColor = .clear
        view.scrollView.contentInsetAdjustmentBehavior = .never
        view.scrollView.bounces = false
        view.allowsLinkPreview = false
        return view
    }()

    private let retry = UIButton(type: .system)

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(named: "Paper") ?? .systemBackground
        browser.navigationDelegate = self
        browser.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(browser)

        retry.setTitle("衣橱未能打开，轻点重试", for: .normal)
        retry.titleLabel?.font = .preferredFont(forTextStyle: .headline)
        retry.titleLabel?.adjustsFontForContentSizeCategory = true
        retry.tintColor = UIColor(red: 0.53, green: 0.24, blue: 0.30, alpha: 1)
        retry.addTarget(self, action: #selector(openCloset), for: .touchUpInside)
        retry.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(retry)

        // mobile.css applies safe-area-inset-* with viewport-fit=cover.
        let safe = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            browser.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            browser.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            browser.topAnchor.constraint(equalTo: view.topAnchor),
            browser.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            retry.centerXAnchor.constraint(equalTo: safe.centerXAnchor),
            retry.centerYAnchor.constraint(equalTo: safe.centerYAnchor),
            retry.heightAnchor.constraint(greaterThanOrEqualToConstant: 48)
        ])
        openCloset()
    }

    @objc private func openCloset() {
        retry.isHidden = true
        browser.isHidden = false
        browser.load(URLRequest(url: WebAssets.index))
    }

    private func showRetry() {
        browser.isHidden = true
        retry.isHidden = false
    }

    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationAction: WKNavigationAction
    ) async -> WKNavigationActionPolicy {
        guard navigationAction.targetFrame?.isMainFrame == true,
              navigationAction.request.url == WebAssets.index else { return .cancel }
        return .allow
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        if (error as NSError).code != NSURLErrorCancelled { showRetry() }
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        if (error as NSError).code != NSURLErrorCancelled { showRetry() }
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        showRetry()
    }

    #if DEBUG && targetEnvironment(simulator)
    // The CI simulator is disposable. Report only a fixed status, never wardrobe content.
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        guard ProcessInfo.processInfo.arguments.contains("-YijingSmoke") else { return }
        let status = FileManager.default.temporaryDirectory.appendingPathComponent("closet-ready.txt")
        let check = """
            (() => {
              if (document.querySelector('.session-warning')) return 'storage-unavailable';
              if (document.querySelector('#screen > .void')) return 'startup-failed';
              const photos = Array.from(document.querySelectorAll('#room .fabric, #room .shelf-item'));
              if (document.querySelectorAll('#nav button').length !== 5 || photos.length !== 6) return 'waiting';
              if (photos.some(p => !p.complete)) return 'waiting';
              return photos.every(p => p.naturalWidth > 0) ? 'ready' : 'image-failed';
            })()
            """
        Task { @MainActor in
            for _ in 0..<100 {
                let value = try? await webView.evaluateJavaScript(check)
                if let result = value as? String, result != "waiting" {
                    try? result.write(to: status, atomically: true, encoding: .utf8)
                    return
                }
                try? await Task.sleep(nanoseconds: 300_000_000)
            }
            try? "timeout".write(to: status, atomically: true, encoding: .utf8)
        }
    }
    #endif
}
