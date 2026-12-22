import Foundation
import WebKit

/// A read-only origin for the files in the app's Web folder. No local server or JS bridge.
@MainActor
final class WebAssets: NSObject, WKURLSchemeHandler {
    static let scheme = "yijing"
    static let index = URL(string: "\(scheme)://localhost/index.html")!

    private let root = Bundle.main.resourceURL?
        .appendingPathComponent("Web", isDirectory: true)
        .resolvingSymlinksInPath()
    private var pending: [ObjectIdentifier: Task<Void, Never>] = [:]

    private static let types = [
        "html": "text/html; charset=utf-8",
        "css": "text/css; charset=utf-8",
        "js": "text/javascript; charset=utf-8",
        "wasm": "application/wasm",
        "onnx": "application/octet-stream",
        "txt": "text/plain; charset=utf-8",
        "json": "application/json",
        "webmanifest": "application/manifest+json",
        "glb": "model/gltf-binary",
        "svg": "image/svg+xml",
        "png": "image/png",
        "webp": "image/webp",
        "jpeg": "image/jpeg",
        "jpg": "image/jpeg"
    ]

    private func asset(for url: URL) -> URL? {
        let path = url.path(percentEncoded: false)
        guard url.scheme == Self.scheme, url.host == Self.index.host,
              url.user == nil, url.password == nil, url.port == nil,
              let root, !path.contains("\0"), !path.contains("\\") else { return nil }

        let parts = path.split(separator: "/")
        guard !parts.isEmpty, !parts.contains(where: { $0.hasPrefix(".") }) else { return nil }
        let file = parts.reduce(root) { $0.appendingPathComponent(String($1)) }
            .standardizedFileURL.resolvingSymlinksInPath()
        guard file.path.hasPrefix(root.path + "/") else { return nil }
        return file
    }

    private nonisolated static func read(_ file: URL) async throws -> Data {
        try Data(contentsOf: file, options: .mappedIfSafe)
    }

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard task.request.httpMethod == "GET",
              let url = task.request.url,
              let file = asset(for: url),
              let type = Self.types[file.pathExtension.lowercased()] else {
            task.didFailWithError(URLError(.unsupportedURL))
            return
        }

        let id = ObjectIdentifier(task)
        pending[id] = Task { [weak self] in
            defer { self?.pending[id] = nil }
            do {
                let data = try await Self.read(file)
                try Task.checkCancellation()
                var headers = [
                    "Content-Type": type,
                    "Content-Length": String(data.count),
                    "X-Content-Type-Options": "nosniff"
                ]
                if url == Self.index {
                    headers["Content-Security-Policy"] = [
                        "default-src 'none'", "manifest-src 'self'", "script-src 'self' 'wasm-unsafe-eval'",
                        "worker-src 'self'", "style-src 'self' 'unsafe-inline'",
                        "img-src 'self' blob: data:", "connect-src 'self' blob: data:",
                        "base-uri 'none'", "form-action 'none'"
                    ].joined(separator: "; ")
                }
                // fetch() checks response.ok before it decodes a GLB file.
                guard let response = HTTPURLResponse(
                    url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: headers
                ) else { throw URLError(.badServerResponse) }
                task.didReceive(response)
                guard !Task.isCancelled else { return }
                task.didReceive(data)
                guard !Task.isCancelled else { return }
                task.didFinish()
            } catch {
                if !Task.isCancelled { task.didFailWithError(error) }
            }
        }
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {
        pending.removeValue(forKey: ObjectIdentifier(task))?.cancel()
    }
}
