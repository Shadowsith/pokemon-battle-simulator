import Foundation
import Network

/// Browses for hosts with their TXT records: the counterpart of Android's `LanDiscovery`.
/// Results are not resolved (see `LanEndpoints`). A service seen on several interfaces
/// is reported lost only when the last one is gone. Everything runs on the LAN queue.
final class LanDiscovery {
    private static let restartDelay: TimeInterval = 2

    private let queue: DispatchQueue
    private weak var events: LanEvents?
    private var browser: NWBrowser?
    private var running = false
    /// How many browse results (one per interface) currently carry each service name.
    private var seen: [String: Int] = [:]

    init(queue: DispatchQueue, events: LanEvents?) {
        self.queue = queue
        self.events = events
    }

    func start() {
        guard !running else { return }
        running = true
        openBrowser()
    }

    func stop() {
        guard running else { return }
        running = false
        browser?.cancel()
        browser = nil
        seen.removeAll()
    }

    /// Reopen the browser if the system dropped it while the app was in the background.
    func restartIfNeeded() {
        if running && browser == nil { openBrowser() }
    }

    private func openBrowser() {
        let next = NWBrowser(
            for: .bonjourWithTXTRecord(type: LanNetwork.serviceType, domain: nil),
            using: LanNetwork.browseParameters()
        )
        next.browseResultsChangedHandler = { [weak self, weak next] _, changes in
            guard let self, let next, next === self.browser else { return }
            for change in changes { self.apply(change) }
        }
        next.stateUpdateHandler = { [weak self, weak next] state in
            guard let self, let next else { return }
            self.handle(state, of: next)
        }
        browser = next
        next.start(queue: queue)
    }

    private func handle(_ state: NWBrowser.State, of source: NWBrowser) {
        guard source === browser else { return }
        switch state {
        case .ready:
            events?.onDiscoveryState("ready", reason: nil)
        case .waiting(let error):
            let denied = LanNetwork.isPolicyDenied(error)
            events?.onDiscoveryState(denied ? "denied" : "failed", reason: LanNetwork.describe(error))
        case .failed(let error):
            let denied = LanNetwork.isPolicyDenied(error)
            events?.onDiscoveryState(denied ? "denied" : "failed", reason: LanNetwork.describe(error))
            source.cancel()
            browser = nil
            // Every known service is gone with the browser; a new one reports them again.
            for name in seen.keys { events?.onServiceLost(serviceName: name) }
            seen.removeAll()
            queue.asyncAfter(deadline: .now() + Self.restartDelay) { [weak self] in self?.restartIfNeeded() }
        default:
            break
        }
    }

    private func apply(_ change: NWBrowser.Result.Change) {
        switch change {
        case .added(let result):
            guard let name = Self.serviceName(of: result) else { return }
            seen[name, default: 0] += 1
            report(result, name: name)
        case .removed(let result):
            guard let name = Self.serviceName(of: result), let count = seen[name] else { return }
            if count > 1 {
                seen[name] = count - 1
            } else {
                seen.removeValue(forKey: name)
                events?.onServiceLost(serviceName: name)
            }
        case .changed(old: _, new: let result, flags: let flags):
            // New TXT records (like Electron's txt-update) are reported as a new find.
            guard flags.contains(.metadataChanged), let name = Self.serviceName(of: result) else { return }
            report(result, name: name)
        case .identical:
            break
        @unknown default:
            break
        }
    }

    private func report(_ result: NWBrowser.Result, name: String) {
        var txt: [String: String] = [:]
        if case .bonjour(let record) = result.metadata { txt = record.dictionary }
        events?.onServiceFound(LanFoundService(
            serviceName: name,
            host: LanEndpoints.token(serviceName: name),
            port: 0,
            txt: txt
        ))
    }

    private static func serviceName(of result: NWBrowser.Result) -> String? {
        if case .service(let name, _, _, _) = result.endpoint { return name }
        return nil
    }
}
