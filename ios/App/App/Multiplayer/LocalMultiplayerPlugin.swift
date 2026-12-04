import Capacitor
import Foundation
import UIKit

/// iOS back end of the `LocalMultiplayer` plugin (docs/ios-multiplayer-concept.md), the
/// same API as Android (android/…/multiplayer/LocalMultiplayerPlugin.java) and Electron
/// (plugins/local-multiplayer/): Bonjour `_pbsim._tcp` for discovery, a TCP server on
/// the host, one TCP connection per guest. Bytes cross the bridge as base64; framing
/// and the protocol live in JS (lan-transport.ts), so all three talk to each other.
/// Events: `data`, `peer`, `serviceFound`, `serviceLost`, `discoveryState`.
/// Registered by `MainViewController` (local plugins are not auto-registered on iOS).
@objc(LocalMultiplayerPlugin)
public class LocalMultiplayerPlugin: CAPPlugin, CAPBridgedPlugin, LanEvents {
    public let identifier = "LocalMultiplayerPlugin"
    public let jsName = "LocalMultiplayer"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "advertise", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "startDiscovery", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stopDiscovery", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "connect", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "send", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "close", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openSettings", returnType: CAPPluginReturnPromise),
    ]

    private var lanService: LanService?
    private var foregroundObserver: NSObjectProtocol?

    override public func load() {
        foregroundObserver = NotificationCenter.default.addObserver(
            forName: UIApplication.willEnterForegroundNotification,
            object: nil,
            queue: nil
        ) { [weak self] _ in
            self?.lanService?.resume()
        }
    }

    deinit {
        if let observer = foregroundObserver { NotificationCenter.default.removeObserver(observer) }
        lanService?.close()
    }

    /// Created on first use (never in deinit: a weak reference to a deallocating object traps).
    private var lan: LanService {
        if let service = lanService { return service }
        let service = LanService(events: self)
        lanService = service
        return service
    }

    @objc func advertise(_ call: CAPPluginCall) {
        guard let serviceName = call.getString("serviceName"), !serviceName.isEmpty else {
            call.reject("serviceName fehlt")
            return
        }
        let txt = Self.stringMap(call.getObject("txt") ?? [:])
        lan.advertise(serviceName: serviceName, txt: txt) { result in
            switch result {
            case .success(let port): call.resolve(["port": port])
            case .failure(let error): call.reject(error.message)
            }
        }
    }

    @objc func startDiscovery(_ call: CAPPluginCall) {
        lan.startDiscovery()
        call.resolve()
    }

    @objc func stopDiscovery(_ call: CAPPluginCall) {
        lan.stopDiscovery()
        call.resolve()
    }

    @objc func connect(_ call: CAPPluginCall) {
        guard let host = call.getString("host"), let port = call.getInt("port") else {
            call.reject("host / port fehlen")
            return
        }
        lan.connect(host: host, port: port) { result in
            switch result {
            case .success(let peer): call.resolve(["peer": peer])
            case .failure(let error): call.reject(error.message)
            }
        }
    }

    @objc func send(_ call: CAPPluginCall) {
        guard let peer = call.getString("peer"), let encoded = call.getString("data") else {
            call.reject("peer / data fehlen")
            return
        }
        guard let data = Data(base64Encoded: encoded) else {
            call.reject("data ist kein Base64")
            return
        }
        lan.send(peer: peer, data: data)
        call.resolve()
    }

    @objc func close(_ call: CAPPluginCall) {
        lan.close { call.resolve() }
    }

    /// Opens the app's page in the Settings app (to turn local network access back on).
    @objc func openSettings(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let url = URL(string: UIApplication.openSettingsURLString) else {
                call.reject("Einstellungen nicht verfügbar")
                return
            }
            UIApplication.shared.open(url)
            call.resolve()
        }
    }

    // MARK: LanEvents

    func onData(peer: String, data: Data) {
        notifyListeners("data", data: ["peer": peer, "data": data.base64EncodedString()])
    }

    func onPeer(peer: String, connected: Bool) {
        notifyListeners("peer", data: ["peer": peer, "state": connected ? "connected" : "lost"])
    }

    func onServiceFound(_ service: LanFoundService) {
        var txt = JSObject()
        for (key, value) in service.txt { txt[key] = value }
        notifyListeners("serviceFound", data: [
            "serviceName": service.serviceName,
            "host": service.host,
            "port": service.port,
            "txt": txt,
        ])
    }

    func onServiceLost(serviceName: String) {
        notifyListeners("serviceLost", data: ["serviceName": serviceName])
    }

    func onDiscoveryState(_ state: String, reason: String?) {
        var event: JSObject = ["state": state]
        if let reason { event["reason"] = reason }
        notifyListeners("discoveryState", data: event)
    }

    /// TXT values arrive as JS values; DNS-SD only carries strings.
    private static func stringMap(_ object: JSObject) -> [String: String] {
        var map: [String: String] = [:]
        for (key, value) in object {
            if let text = value as? String {
                map[key] = text
            } else if value is NSNull {
                map[key] = ""
            } else {
                map[key] = "\(value)"
            }
        }
        return map
    }
}
