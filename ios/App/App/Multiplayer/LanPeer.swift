import Foundation
import Network

/// One TCP connection, the counterpart of Android's `LanPeer`. Received chunks are
/// forwarded as they are (framing lives in JS); Network.framework keeps the order
/// of writes. Everything runs on the LAN queue.
final class LanPeer {
    let id: String
    /// Called once when the connection is gone (removes it from its owner).
    var onClosed: ((LanPeer) -> Void)?

    private let connection: NWConnection
    private let queue: DispatchQueue
    private weak var events: LanEvents?
    /// Only a peer that was reported `connected` is later reported `lost`.
    private var announced = false
    private var closed = false
    /// Guest side: answers once whether the connection came up.
    private var pendingReady: ((Result<Void, LanError>) -> Void)?

    init(id: String, connection: NWConnection, queue: DispatchQueue, events: LanEvents?) {
        self.id = id
        self.connection = connection
        self.queue = queue
        self.events = events
    }

    /// Start the connection. `ready` (guest side) is answered once: success when the
    /// socket is up, failure when it fails or can't reach the host right now.
    func start(ready: ((Result<Void, LanError>) -> Void)? = nil) {
        pendingReady = ready
        connection.stateUpdateHandler = { [weak self] state in self?.handle(state) }
        connection.start(queue: queue)
        receive()
    }

    /// Report the peer as `connected` (host: on accept; guest: once it is up).
    func announce() {
        guard !closed, !announced else { return }
        announced = true
        events?.onPeer(peer: id, connected: true)
    }

    func send(_ data: Data) {
        guard !closed else { return }
        connection.send(content: data, completion: .contentProcessed { [weak self] error in
            if error != nil { self?.close() }
        })
    }

    func close() {
        guard !closed else { return }
        closed = true
        connection.stateUpdateHandler = nil
        connection.cancel()
        answerReady(.failure(LanError(message: "Verbindung geschlossen")))
        onClosed?(self)
        onClosed = nil
        if announced { events?.onPeer(peer: id, connected: false) }
    }

    private func handle(_ state: NWConnection.State) {
        switch state {
        case .ready:
            answerReady(.success(()))
        case .waiting(let error):
            // Not reachable right now (refused, no route, permission). A connect attempt
            // fails at once, as on Android; an open connection waits for keepalive.
            if pendingReady != nil {
                answerReady(.failure(LanError(message: LanNetwork.describe(error))))
                close()
            }
        case .failed(let error):
            answerReady(.failure(LanError(message: LanNetwork.describe(error))))
            close()
        case .cancelled:
            close()
        default:
            break
        }
    }

    private func answerReady(_ result: Result<Void, LanError>) {
        guard let ready = pendingReady else { return }
        pendingReady = nil
        ready(result)
    }

    private func receive() {
        connection.receive(minimumIncompleteLength: 1, maximumLength: LanNetwork.readChunk) {
            [weak self] data, _, isComplete, error in
            guard let self, !self.closed else { return }
            if let data, !data.isEmpty { self.events?.onData(peer: self.id, data: data) }
            if isComplete || error != nil {
                self.close()
                return
            }
            self.receive()
        }
    }
}
