import Capacitor
import UIKit

/// The app's bridge view controller: registers the plugins that live in the app
/// target (Capacitor only auto-registers plugins from npm packages).
class MainViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(LocalMultiplayerPlugin())
    }
}
