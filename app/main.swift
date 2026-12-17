// Claude Office app shell: launches the Node server and hosts the WKWebView window, menu bar item, notifications, and settings menu.
import Cocoa
import WebKit
import UserNotifications
import ServiceManagement
import JavaScriptCore

// Use the Korean text when the system language is Korean, and the English text otherwise.
let isKorean = (Locale.preferredLanguages.first ?? "en").hasPrefix("ko")
func L(_ ko: String, _ en: String) -> String { isKorean ? ko : en }

let log = (NSHomeDirectory() as NSString).appendingPathComponent("Library/Logs/Claude Office.log")
let maxLogBytes = 1_000_000
func writeLog(_ s: String) {
    // Keep one previous log: when the file grows past the limit, it becomes "<name>.1" and a new file starts.
    if let size = (try? FileManager.default.attributesOfItem(atPath: log))?[.size] as? Int, size > maxLogBytes {
        let old = log + ".1"
        try? FileManager.default.removeItem(atPath: old)
        try? FileManager.default.moveItem(atPath: log, toPath: old)
    }
    let line = "\(Date()) \(s)\n"
    if let h = FileHandle(forWritingAtPath: log) { h.seekToEndOfFile(); h.write(line.data(using: .utf8)!); try? h.close() }
    else { try? line.write(toFile: log, atomically: true, encoding: .utf8) }
}

struct Session: Decodable {
    let sessionId: String
    let name: String
    let status: String
    let parentId: String?
    let kind: String?
    let workedMs: Double?
    let statusUpdatedAt: Double?
}

// Collects process output from a readability handler, which runs on a background queue.
final class OutputBox {
    private var data = Data()
    private let lock = NSLock()
    func append(_ d: Data) { lock.lock(); data.append(d); lock.unlock() }
    func text() -> String { lock.lock(); defer { lock.unlock() }; return String(data: data, encoding: .utf8) ?? "" }
}

// A transparent view placed over the web view just for dragging. WKWebView's inner views receive mouse events first, so a subclass cannot catch them.
final class DragStrip: NSView {
    override var mouseDownCanMoveWindow: Bool { true }
    override func mouseDown(with event: NSEvent) {
        if event.clickCount == 2 { window?.performZoom(nil) } else { window?.performDrag(with: event) }
    }
}

// Why a usage fetch failed. The decisions below read these values directly, so rewording a log message cannot change what the app does.
enum UsageError: Error {
    case http(status: Int, step: String, msg: String)   // the usage script got an answer; step is "organizations", "usage", or "fetch"
    case other(String)                                   // the page did not load, the script threw, or the answer was unreadable

    // Only a refused login (401, or 403 on the organization list) means logging in again would help.
    var needsLogin: Bool {
        switch self {
        case .http(401, _, _), .http(403, "organizations", _): return true
        default: return false
        }
    }
    // A 403 on the usage request comes from a valid login whose organizations do not allow it: logging in worked, but usage stays unavailable.
    var loginAccepted: Bool {
        if case .http(403, "usage", _) = self { return true }
        return false
    }
    var message: String {
        switch self {
        case let .http(status, step, msg): return "HTTP \(status) \(step) \(msg)"
        case let .other(m): return m
        }
    }
}

// Fetches usage with the claude.ai login cookie (WKWebsiteDataStore.default). The app never handles the password; the user logs in on the claude.ai page.
// The usage API is not a public spec, so the raw JSON response is passed straight to the UI, and panel.js interprets it loosely.
final class UsageFetcher: NSObject, WKNavigationDelegate {
    let web = WKWebView(frame: NSRect(x: 0, y: 0, width: 10, height: 10), configuration: WKWebViewConfiguration())
    private var ready = false, loading = false
    private var lastNote = ""           // which organization answered last time, logged only when it changes
    private var pending: [(Result<String, UsageError>) -> Void] = []
    // For testing the failure handling: CLAUDE_OFFICE_USAGE_ORIGIN=http://127.0.0.1:<port> sends the usage requests to a local stand-in
    // for claude.ai. Only loopback addresses are accepted, so the login cookie can never be sent to another host this way.
    static let origin: String = {
        if let o = ProcessInfo.processInfo.environment["CLAUDE_OFFICE_USAGE_ORIGIN"], let u = URL(string: o), u.scheme == "http", ["127.0.0.1", "localhost"].contains(u.host ?? "") {
            writeLog("usage requests go to \(o) (CLAUDE_OFFICE_USAGE_ORIGIN)")
            return o
        }
        return "https://claude.ai"
    }()
    override init() { super.init(); web.navigationDelegate = self }

    func fetch(_ done: @escaping (Result<String, UsageError>) -> Void) {
        if ready { run(done); return }
        pending.append(done)
        if !loading { loading = true; web.load(URLRequest(url: URL(string: UsageFetcher.origin + "/favicon.ico")!)) }
    }
    func webView(_ w: WKWebView, didFinish n: WKNavigation!) { ready = true; loading = false; let p = pending; pending = []; p.forEach { run($0) } }
    func webView(_ w: WKWebView, didFail n: WKNavigation!, withError e: Error) { fail(e) }
    func webView(_ w: WKWebView, didFailProvisionalNavigation n: WKNavigation!, withError e: Error) { fail(e) }
    private func fail(_ e: Error) { loading = false; ready = false; let p = pending; pending = []; p.forEach { $0(.failure(.other("page load failed: \(e.localizedDescription)"))) } }

    private func run(_ done: @escaping (Result<String, UsageError>) -> Void) {
        // Return JSON that carries the status code instead of throwing. (A thrown exception only shows a generic message in Swift, so the cause is lost.)
        let js = """
        const get = async (u) => { const r = await fetch(u, { credentials: 'include' }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch (e) {} return { status: r.status, json: j }; };
        const why = (x) => (x.json && x.json.error && x.json.error.message) || '';
        try {
          const o = await get('/api/organizations');
          if (o.status !== 200) return JSON.stringify({ status: o.status, step: 'organizations', msg: why(o) });
          const orgs = (Array.isArray(o.json) ? o.json : []).filter((x) => x && x.uuid);
          if (!orgs.length) return JSON.stringify({ status: 401, step: 'organizations', msg: 'no-org' });
          // An account can belong to several organizations, and some of them (a team or enterprise seat, for example) refuse the usage request.
          // Try the organization claude.ai last had open first (its lastActiveOrg cookie), then the others, and use the first one that answers.
          const active = (document.cookie.match(/(?:^|;\\s*)lastActiveOrg=([^;]+)/) || [])[1] || '';
          orgs.sort((a, b) => (b.uuid === active) - (a.uuid === active));
          const tried = [];
          let last = null;
          for (const org of orgs) {
            last = await get('/api/organizations/' + org.uuid + '/usage');
            if (last.status === 200) return JSON.stringify({ status: 200, data: last.json, note: 'org ' + (tried.length + 1) + '/' + orgs.length + (org.uuid === active ? ' (active)' : '') });
            tried.push(last.status + (why(last) ? ' ' + why(last) : ''));
          }
          return JSON.stringify({ status: last.status, step: 'usage', msg: orgs.length + ' org(s), active cookie ' + (active ? 'found' : 'missing') + ': ' + tried.join('; ') });
        } catch (e) { return JSON.stringify({ status: 0, step: 'fetch', msg: String(e) }); }
        """
        web.callAsyncJavaScript(js, arguments: [:], in: nil, in: .page) { r in
            switch r {
            case .success(let v):
                guard let s = v as? String, let d = s.data(using: .utf8), let o = try? JSONSerialization.jsonObject(with: d) as? [String: Any] else { done(.failure(.other("empty response"))); return }
                let status = o["status"] as? Int ?? 0
                if status == 200, let data = o["data"], let out = try? JSONSerialization.data(withJSONObject: data), let text = String(data: out, encoding: .utf8) {
                    if let note = o["note"] as? String, note != self.lastNote { self.lastNote = note; writeLog("usage read from \(note)") }
                    done(.success(text))
                }
                else { done(.failure(.http(status: status, step: o["step"] as? String ?? "", msg: o["msg"] as? String ?? ""))) }
            case .failure(let e):
                let m = (e as NSError).userInfo["WKJavaScriptExceptionMessage"] as? String ?? e.localizedDescription
                done(.failure(.other("JS exception: \(m)")))
            }
        }
    }
}

final class AppDelegate: NSObject, NSApplicationDelegate, WKNavigationDelegate, NSWindowDelegate, WKScriptMessageHandler, UNUserNotificationCenterDelegate {
    var statusItem: NSStatusItem!
    var window: NSWindow!
    var web: WKWebView!
    var server: Process?
    var baseURL: URL?
    var lastStatus: [String: String] = [:]
    var busySince: [String: Date] = [:]     // start of the current working stretch
    var busyTotal: [String: TimeInterval] = [:] // working stretches of the current turn that already ended (cut by approvals)
    var timer: Timer?
    let fetcher = UsageFetcher()
    var usageState = "login"            // ok, login, error
    var lastUsageJSON: String?
    var lastUsageAt: Double = 0         // when lastUsageJSON was read, in milliseconds since 1970
    var loginWin: NSWindow?
    var loginTimer: Timer?
    var usageTimer: Timer?
    var usageFailures = 0
    var usageNextTry = Date.distantPast
    var lastUsageError = ""
    var usageGen = 0                    // bumped on logout, so results of fetches started before it are ignored
    let d = UserDefaults.standard

    // Server supervision: the server is restarted with a growing delay when it exits unexpectedly.
    var nodeInfo: (String, String)?     // node path and PATH, found once and reused for restarts
    var serverDown = false
    var quitting = false
    // Every request to the server carries this token, so other accounts on this Mac cannot read the sessions through the local port.
    let serverToken: String = { var g = SystemRandomNumberGenerator(); return (0..<4).map { _ in String(format: "%016llx", g.next() as UInt64) }.joined() }()
    var serverGen = 0                   // identifies the current server process, so output and exits of old ones are ignored
    var serverStartedAt = Date()
    var restartDelay = 1.0

    // Notifications
    // A finished turn notifies only after this many seconds of work, so quick replies stay silent. Subagents need to work longer.
    let minWorkSecs = 30
    let minSubagentSecs = 120
    var notifyEnabled: Bool { d.object(forKey: "notify") as? Bool ?? true }
    // Quiet hours as "startHour-endHour" (24-hour clock, may cross midnight), or "off".
    var quietHours: String { d.string(forKey: "quiet") ?? "off" }

    var theme: String { d.string(forKey: "theme") ?? "office" }
    var zoom: String { d.string(forKey: "zoom") ?? "normal" }
    // City used for the weather and sunrise/sunset outside the window. The key must match CITIES in server.mjs.
    var city: String { d.string(forKey: "city") ?? "seoul" }
    // Hours a session may rest before it leaves the office (0 = never). Only the office hides it; the session itself keeps running.
    var autoLeave: Int { d.integer(forKey: "autoLeave") }
    // The caffeine-rush threshold (thousands of weighted tokens per minute) is fixed at 120.
    let threshold = 120

    func applicationDidFinishLaunching(_ n: Notification) {
        NSApp.setActivationPolicy(.regular)
        UNUserNotificationCenter.current().delegate = self
        UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound]) { _, _ in }
        statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        // Menu bar icon: a pixel mascot in the app icon's colors. A 32px image shown at 16pt stays crisp on Retina screens.
        if let path = Bundle.main.path(forResource: "StatusIcon", ofType: "png"), let img = NSImage(contentsOfFile: path) {
            img.size = NSSize(width: 16, height: 16)
            statusItem.button?.image = img
            statusItem.button?.imagePosition = .imageLeft
        } else { statusItem.button?.title = "🏢" }
        buildMenu()
        buildWindow()
        startServer()
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ app: NSApplication) -> Bool { false }
    func applicationShouldHandleReopen(_ app: NSApplication, hasVisibleWindows: Bool) -> Bool { showWindow(); return true }
    func applicationWillTerminate(_ n: Notification) { quitting = true; server?.terminate() }
    func applicationDockMenu(_ sender: NSApplication) -> NSMenu? {
        let m = NSMenu(); m.addItem(withTitle: L("사무실 열기", "Open Office"), action: #selector(showWindow), keyEquivalent: ""); return m
    }

    // MARK: Menu
    func buildMenu() {
        let m = NSMenu()
        m.addItem(withTitle: L("사무실 열기", "Open Office"), action: #selector(showWindow), keyEquivalent: "o")
        m.addItem(.separator())
        let t = NSMenuItem(title: L("테마", "Theme"), action: nil, keyEquivalent: ""); let ts = NSMenu()
        for (k, v) in [("office", L("사무실", "Office")), ("mine", L("탄광", "Mine")), ("xmas", L("크리스마스", "Christmas"))] { let i = NSMenuItem(title: v, action: #selector(pickTheme(_:)), keyEquivalent: ""); i.representedObject = k; i.state = theme == k ? .on : .off; ts.addItem(i) }
        t.submenu = ts; m.addItem(t)
        let z = NSMenuItem(title: L("사무실 크기", "Office Size"), action: nil, keyEquivalent: ""); let zs = NSMenu()
        for (k, v) in [("small", L("작게", "Small")), ("normal", L("보통", "Medium")), ("large", L("크게", "Large"))] { let i = NSMenuItem(title: v, action: #selector(pickZoom(_:)), keyEquivalent: ""); i.representedObject = k; i.state = zoom == k ? .on : .off; zs.addItem(i) }
        z.submenu = zs; m.addItem(z)
        let c = NSMenuItem(title: L("날씨 위치", "Weather Location"), action: nil, keyEquivalent: ""); let cs = NSMenu()
        for (k, v) in [("seoul", L("서울", "Seoul")), ("tokyo", L("도쿄", "Tokyo")), ("newyork", L("뉴욕", "New York")), ("london", L("런던", "London")), ("sydney", L("시드니", "Sydney"))] { let i = NSMenuItem(title: v, action: #selector(pickCity(_:)), keyEquivalent: ""); i.representedObject = k; i.state = city == k ? .on : .off; cs.addItem(i) }
        c.submenu = cs; m.addItem(c)
        let al = NSMenuItem(title: L("자동 퇴근", "Auto Clock-Out"), action: nil, keyEquivalent: ""); let als = NSMenu()
        for (h, v) in [(0, L("사용 안 함", "Off")), (2, L("2시간 대기 후", "After 2 hours idle")), (4, L("4시간 대기 후", "After 4 hours idle")), (8, L("8시간 대기 후", "After 8 hours idle"))] { let i = NSMenuItem(title: v, action: #selector(pickAutoLeave(_:)), keyEquivalent: ""); i.representedObject = h; i.state = autoLeave == h ? .on : .off; als.addItem(i) }
        al.submenu = als; m.addItem(al)
        let nt = NSMenuItem(title: L("알림", "Notifications"), action: nil, keyEquivalent: ""); let ns = NSMenu()
        let on = NSMenuItem(title: L("알림 받기", "Show Notifications"), action: #selector(toggleNotify(_:)), keyEquivalent: ""); on.state = notifyEnabled ? .on : .off; ns.addItem(on)
        ns.addItem(.separator())
        let qh = NSMenuItem(title: L("방해 금지 시간", "Quiet Hours"), action: nil, keyEquivalent: ""); qh.isEnabled = false; ns.addItem(qh)
        for (k, v) in [("off", L("사용 안 함", "Off")), ("22-8", "22:00 – 08:00"), ("0-8", "00:00 – 08:00")] { let i = NSMenuItem(title: v, action: #selector(pickQuiet(_:)), keyEquivalent: ""); i.representedObject = k; i.state = quietHours == k ? .on : .off; ns.addItem(i) }
        nt.submenu = ns; m.addItem(nt)
        let login = NSMenuItem(title: L("로그인할 때 열기", "Open at Login"), action: #selector(toggleLogin(_:)), keyEquivalent: "")
        login.state = SMAppService.mainApp.status == .enabled ? .on : .off; m.addItem(login)
        m.addItem(.separator())
        // claude.ai account used for the usage meters: log in when there is no valid login, log out otherwise.
        if usageState == "login" { m.addItem(withTitle: L("claude.ai 로그인…", "Log In to claude.ai…"), action: #selector(openLogin), keyEquivalent: "") }
        else { m.addItem(withTitle: L("claude.ai 로그아웃", "Log Out of claude.ai"), action: #selector(logoutClaude), keyEquivalent: "") }
        m.addItem(.separator())
        m.addItem(withTitle: L("종료", "Quit"), action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        statusItem.menu = m
        NSApp.mainMenu = { let mm = NSMenu(); let it = NSMenuItem(); mm.addItem(it); let sub = NSMenu(); sub.addItem(withTitle: L("종료", "Quit"), action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q"); it.submenu = sub; return mm }()
    }
    @objc func pickTheme(_ s: NSMenuItem) { d.set(s.representedObject as? String, forKey: "theme"); buildMenu(); pushSettings() }
    @objc func pickCity(_ s: NSMenuItem) { d.set(s.representedObject as? String, forKey: "city"); buildMenu(); pushSettings() }
    @objc func pickAutoLeave(_ s: NSMenuItem) { d.set(s.representedObject as? Int ?? 0, forKey: "autoLeave"); buildMenu(); pushSettings(); tick() }
    @objc func pickZoom(_ s: NSMenuItem) { d.set(s.representedObject as? String, forKey: "zoom"); buildMenu(); pushSettings() }
    @objc func toggleNotify(_ s: NSMenuItem) { d.set(!notifyEnabled, forKey: "notify"); buildMenu() }
    @objc func pickQuiet(_ s: NSMenuItem) { d.set(s.representedObject as? String, forKey: "quiet"); buildMenu() }
    @objc func toggleLogin(_ s: NSMenuItem) {
        do { if SMAppService.mainApp.status == .enabled { try SMAppService.mainApp.unregister() } else { try SMAppService.mainApp.register() } } catch { writeLog("login item: \(error)") }
        buildMenu()
    }

    // MARK: Window
    func buildWindow() {
        let cfg = WKWebViewConfiguration()
        cfg.userContentController.add(self, name: "office")
        web = WKWebView(frame: .zero, configuration: cfg)
        web.navigationDelegate = self
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1280, height: 860), styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView], backing: .buffered, defer: false)
        window.titlebarAppearsTransparent = true; window.titleVisibility = .hidden
        // Fill the container with the web view and place the drag view over the left of the header (excluding the right-hand controls).
        let box = NSView(frame: NSRect(x: 0, y: 0, width: 1280, height: 860))
        web.frame = box.bounds; web.autoresizingMask = [.width, .height]; box.addSubview(web)
        let strip = DragStrip(frame: NSRect(x: 0, y: box.bounds.height - 44, width: box.bounds.width - 440, height: 44))
        strip.autoresizingMask = [.width, .minYMargin]; box.addSubview(strip, positioned: .above, relativeTo: web)
        window.contentView = box; window.center(); window.delegate = self
        window.isReleasedWhenClosed = false
        web.loadHTMLString(loadingHTML(), baseURL: nil)
        window.makeKeyAndOrderFront(nil)
    }
    func loadingHTML() -> String {
        let msg = ["office": L("사무실 문 여는 중", "Opening the office"), "mine": L("탄광으로 들어가는 중", "Heading into the mine"), "xmas": L("선물 작업실 문 여는 중", "Opening the workshop")][theme] ?? L("문 여는 중", "Opening")
        return "<body style='background:#1d1f27;color:#e8e9ee;font:15px -apple-system;display:flex;align-items:center;justify-content:center;height:100vh'>\(msg)…</body>"
    }
    @objc func showWindow() { NSApp.activate(ignoringOtherApps: true); window.makeKeyAndOrderFront(nil) }
    func pushSettings() {
        let js = "window.setTheme&&setTheme('\(theme)');window.setZoom&&setZoom('\(zoom)');window.setFireThreshold&&setFireThreshold(\(threshold));window.setCity&&setCity('\(city)');window.setAutoLeave&&setAutoLeave(\(autoLeave));"
        web.evaluateJavaScript(js, completionHandler: nil)
    }
    func webView(_ w: WKWebView, didFinish n: WKNavigation!) { if baseURL != nil { pushSettings(); pushUsage() } }

    // MARK: claude.ai usage (login, fetching, handing it to the UI)
    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) {
        guard let body = m.body as? String else { return }
        if body == "login" { openLogin() } else if body.hasPrefix("log:") { writeLog(String(body.dropFirst(4))) }
    }
    // After a failure the periodic fetch waits longer each time (45s, 90s, ... up to 10 minutes). The login window's own retries are not delayed.
    func noteUsageFailure() {
        usageFailures += 1
        let wait = min(45.0 * pow(2.0, Double(usageFailures - 1)), 600)
        usageNextTry = Date().addingTimeInterval(wait)
    }
    func refreshUsage(fromLogin: Bool = false) {
        if !fromLogin, Date() < usageNextTry { return }
        let gen = usageGen
        fetcher.fetch { [weak self] r in
            DispatchQueue.main.async {
                // A fetch that started before a logout must not bring back the old login state.
                guard let self, gen == self.usageGen else { return }
                switch r {
                case .success(let json):
                    // Parse the raw response once and serialize it again, so only clean JSON reaches the UI.
                    guard let data = json.data(using: .utf8), let obj = try? JSONSerialization.jsonObject(with: data),
                          let clean = try? JSONSerialization.data(withJSONObject: obj), let text = String(data: clean, encoding: .utf8) else { self.noteUsageFailure(); self.usageState = "error"; self.pushUsage(); return }
                    self.usageFailures = 0; self.usageNextTry = .distantPast; self.lastUsageError = ""
                    self.lastUsageJSON = text; self.lastUsageAt = Date().timeIntervalSince1970 * 1000
                    if self.usageState != "ok" { self.usageState = "ok"; self.buildMenu() }
                    self.pushUsage(); self.refreshTitle()
                    if fromLogin { self.loginWin?.close() }
                case .failure(let e):
                    let m = e.message
                    let needLogin = e.needsLogin
                    let next = needLogin ? "login" : "error"
                    self.noteUsageFailure()
                    // The login window retries every 3 seconds with the same error, so there a message is logged only when it changes.
                    // Periodic attempts are already spaced out by the backoff, so each one is logged with the wait before the next.
                    if !fromLogin || m != self.lastUsageError { writeLog("usage fetch failed (#\(self.usageFailures), next try in \(Int(self.usageNextTry.timeIntervalSinceNow.rounded()))s): \(m) -> \(next)") }
                    self.lastUsageError = m
                    if self.usageState != next { self.usageState = next; self.buildMenu() }
                    if needLogin { self.lastUsageJSON = nil }
                    // The usage request got past the organization list, so the login itself worked: close the login window instead of retrying forever.
                    if fromLogin, e.loginAccepted { self.loginWin?.close() }
                    self.pushUsage(); self.refreshTitle()
                }
            }
        }
    }
    func pushUsage() {
        guard web != nil, baseURL != nil else { return }
        var js = ""
        if usageState == "ok", let j = lastUsageJSON { js += "window.setAppUsage&&setAppUsage(\(j));" }
        js += "window.setAppUsageState&&setAppUsageState('\(usageState)');"
        web.evaluateJavaScript(js, completionHandler: nil)
    }
    @objc func openLogin() {
        if let w = loginWin { NSApp.activate(ignoringOtherApps: true); w.makeKeyAndOrderFront(nil); return }
        let wv = WKWebView(frame: .zero, configuration: WKWebViewConfiguration())
        wv.load(URLRequest(url: URL(string: "https://claude.ai/login")!))
        let w = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 520, height: 720), styleMask: [.titled, .closable, .resizable], backing: .buffered, defer: false)
        w.title = L("claude.ai 로그인", "claude.ai Login"); w.contentView = wv; w.center(); w.isReleasedWhenClosed = false; w.delegate = self
        loginWin = w
        NSApp.activate(ignoringOtherApps: true); w.makeKeyAndOrderFront(nil)
        // Once login completes the usage request succeeds, so retry every 3 seconds while the window is open and close it on success.
        loginTimer = Timer.scheduledTimer(withTimeInterval: 3, repeats: true) { [weak self] _ in self?.refreshUsage(fromLogin: true) }
    }
    // Removes the claude.ai and anthropic.com cookies and site data from the shared web data store, which logs the usage fetcher out.
    @objc func logoutClaude() {
        usageGen += 1
        let store = WKWebsiteDataStore.default(), types = WKWebsiteDataStore.allWebsiteDataTypes()
        store.fetchDataRecords(ofTypes: types) { [weak self] recs in
            let mine = recs.filter { $0.displayName.contains("claude.ai") || $0.displayName.contains("anthropic.com") }
            store.removeData(ofTypes: types, for: mine) { [weak self] in
                DispatchQueue.main.async {
                    guard let self else { return }
                    writeLog("logged out of claude.ai (\(mine.count) site data records removed)")
                    self.usageGen += 1 // also drop fetches that started while the data was being removed
                    self.usageState = "login"; self.lastUsageJSON = nil
                    self.usageFailures = 0; self.usageNextTry = .distantPast; self.lastUsageError = ""
                    self.buildMenu(); self.pushUsage(); self.refreshTitle()
                }
            }
        }
    }
    func windowWillClose(_ n: Notification) {
        if (n.object as? NSWindow) === loginWin { loginTimer?.invalidate(); loginTimer = nil; loginWin = nil }
    }

    // MARK: Node server
    // Asks a login shell for node and PATH (version managers set them in the shell profile). It runs off the main thread with no input
    // and a time limit, because an interactive shell can wait on a profile that prompts or attaches to tmux.
    func nodeFromLoginShell() -> (String, String)? {
        let p = Process(); p.executableURL = URL(fileURLWithPath: "/bin/zsh")
        p.arguments = ["-lic", "command -v node; echo $PATH"]
        let out = Pipe(), box = OutputBox(), done = DispatchSemaphore(value: 0)
        p.standardInput = FileHandle.nullDevice; p.standardOutput = out; p.standardError = FileHandle.nullDevice
        out.fileHandleForReading.readabilityHandler = { h in let d = h.availableData; if d.isEmpty { h.readabilityHandler = nil } else { box.append(d) } }
        p.terminationHandler = { _ in done.signal() }
        do { try p.run() } catch { return nil }
        if done.wait(timeout: .now() + 8) == .timedOut { p.terminate(); out.fileHandleForReading.readabilityHandler = nil; writeLog("login shell timed out while looking for node"); return nil }
        Thread.sleep(forTimeInterval: 0.15) // let output that is still in the pipe arrive
        out.fileHandleForReading.readabilityHandler = nil
        let lines = box.text().split(separator: "\n").map(String.init)
        guard lines.count >= 2, lines[lines.count - 2].hasPrefix("/"), FileManager.default.isExecutableFile(atPath: lines[lines.count - 2]) else { return nil }
        return (lines[lines.count - 2], lines[lines.count - 1])
    }
    // Falls back to common install locations when the login shell does not answer.
    func findNode() -> (String, String)? {
        if let found = nodeFromLoginShell() { return found }
        let basePath = ProcessInfo.processInfo.environment["PATH"] ?? "/usr/bin:/bin"
        for c in ["/opt/homebrew/bin/node", "/usr/local/bin/node", NSHomeDirectory() + "/.volta/bin/node"] where FileManager.default.isExecutableFile(atPath: c) {
            writeLog("using node at \(c)")
            return (c, (c as NSString).deletingLastPathComponent + ":" + basePath)
        }
        return nil
    }
    func startServer() {
        if let n = nodeInfo { launchServer(n.0, n.1); return }
        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            let found = self?.findNode()
            DispatchQueue.main.async {
                guard let self else { return }
                guard let n = found else {
                    self.serverDown = true; self.refreshTitle()
                    let a = NSAlert(); a.messageText = L("Node.js를 찾지 못했습니다", "Node.js not found"); a.informativeText = L("Node.js 18 이상을 설치한 뒤 앱을 다시 실행하세요.", "Install Node.js 18 or later and relaunch the app."); a.runModal(); return
                }
                self.nodeInfo = n
                self.launchServer(n.0, n.1)
            }
        }
    }
    func launchServer(_ node: String, _ path: String) {
        guard !quitting, let res = Bundle.main.resourcePath else { return }
        serverGen += 1
        let gen = serverGen
        let script = (res as NSString).appendingPathComponent("server/server.mjs")
        let p = Process(); p.executableURL = URL(fileURLWithPath: node); p.arguments = [script]
        var env = ProcessInfo.processInfo.environment; env["PORT"] = "0"; env["PATH"] = path; env["CLAUDE_OFFICE_THEME"] = theme; env["CLAUDE_OFFICE_EXIT_WITH_PARENT"] = "1"; env["CLAUDE_OFFICE_TOKEN"] = serverToken; p.environment = env
        let out = Pipe(); p.standardOutput = out
        let err = Pipe(); p.standardError = err
        err.fileHandleForReading.readabilityHandler = { h in if let s = String(data: h.availableData, encoding: .utf8), !s.isEmpty { writeLog("server: \(s)") } }
        out.fileHandleForReading.readabilityHandler = { [weak self] h in
            guard let s = String(data: h.availableData, encoding: .utf8), !s.isEmpty else { return }
            writeLog("server: \(s)")
            if let r = s.range(of: #"http://localhost:\d+"#, options: .regularExpression), let url = URL(string: String(s[r])) {
                DispatchQueue.main.async { if self?.serverGen == gen { self?.serverReady(url) } }
            }
        }
        p.terminationHandler = { [weak self] proc in DispatchQueue.main.async { self?.serverExited(gen, status: proc.terminationStatus) } }
        do { try p.run(); server = p; serverStartedAt = Date() } catch { writeLog("launch failed: \(error)"); serverExited(gen, status: -1) }
    }
    // Restarts the server after an unexpected exit. The delay doubles up to 30 seconds, and starts over once a server ran for a minute.
    func serverExited(_ gen: Int, status: Int32) {
        guard !quitting, gen == serverGen else { return }
        serverDown = true; baseURL = nil
        if Date().timeIntervalSince(serverStartedAt) > 60 { restartDelay = 1 }
        let delay = restartDelay
        restartDelay = min(restartDelay * 2, 30)
        writeLog("server exited (status \(status)); restarting in \(Int(delay))s")
        refreshTitle()
        web.loadHTMLString(loadingHTML(), baseURL: nil)
        DispatchQueue.main.asyncAfter(deadline: .now() + delay) { [weak self] in
            guard let self, !self.quitting, self.serverDown else { return }
            self.startServer()
        }
    }
    func serverReady(_ url: URL) {
        guard baseURL == nil else { return }
        baseURL = url; serverDown = false
        // The server answers with a cookie and sends the page on to the address without the token.
        web.load(URLRequest(url: URL(string: url.absoluteString + "/?token=" + serverToken)!))
        if timer == nil {
            timer = Timer.scheduledTimer(withTimeInterval: 2, repeats: true) { [weak self] _ in self?.tick() }
            refreshUsage()
            usageTimer = Timer.scheduledTimer(withTimeInterval: 45, repeats: true) { [weak self] _ in self?.refreshUsage() }
        }
        refreshTitle()
    }

    // MARK: Menu bar and notifications
    func serverRequest(_ base: URL, _ path: String) -> URLRequest {
        var r = URLRequest(url: base.appendingPathComponent(path))
        r.setValue("Bearer " + serverToken, forHTTPHeaderField: "Authorization")
        return r
    }
    func tick() {
        guard let base = baseURL else { return }
        URLSession.shared.dataTask(with: serverRequest(base, "api/sessions")) { [weak self] data, _, _ in
            guard let self, let data, let list = try? JSONDecoder().decode([Session].self, from: data) else { return }
            let raw = String(data: data, encoding: .utf8) ?? "[]"
            DispatchQueue.main.async { self.handle(list, raw: raw) }
        }.resume()
        URLSession.shared.dataTask(with: serverRequest(base, "api/usage")) { [weak self] data, _, _ in
            guard let self, let data, let text = String(data: data, encoding: .utf8) else { return }
            DispatchQueue.main.async { self.fileUsageJSON = text; self.refreshTitle() }
        }.resume()
    }
    var fileUsageJSON = ""              // the last answer of /api/usage (the status line file)
    var count = 0
    var lastAllCount = -1
    func refreshTitle() {
        if serverDown { statusItem.button?.title = "⚠️"; return }
        var t = statusItem.button?.image == nil ? "🏢 \(count)" : " \(count)"
        if let left = fiveHourLeft() { t += " · \(left)% \(L("남음", "left"))" }
        statusItem.button?.title = t
    }
    // Rules shared with the office view. Running the same files here in JavaScriptCore keeps the menu bar equal to the window,
    // without a second copy of a rule that could drift apart.
    func loadRules(_ file: String, adding extra: String = "") -> JSContext? {
        guard let res = Bundle.main.resourcePath,
              let src = try? String(contentsOfFile: (res as NSString).appendingPathComponent("server/public/" + file), encoding: .utf8),
              let ctx = JSContext() else { writeLog("\(file) not loaded"); return nil }
        ctx.evaluateScript(src)
        ctx.evaluateScript(extra)
        if let e = ctx.exception { writeLog("\(file) failed: \(e)"); return nil }
        return ctx
    }
    // Auto clock-out (autoleave.js). Without it the menu bar counts every session.
    lazy var leaveJS: JSContext? = loadRules("autoleave.js", adding: "function presentParents(json, hours) { return splitGone(JSON.parse(json), hours).present.filter(function (s) { return !s.parentId; }).length; }")
    // How long a usage value can be shown (usagefresh.js). Without it the menu bar shows no usage.
    lazy var usageJS: JSContext? = loadRules("usagefresh.js")
    // Percentage left of the 5-hour limit, or nil when it is unknown or too old to say anything.
    func fiveHourLeft() -> Int? {
        guard let ctx = usageJS, let f = ctx.objectForKeyedSubscript("menuFiveHourLeft") else { return nil }
        let v = f.call(withArguments: [lastUsageJSON ?? "", lastUsageAt, fileUsageJSON])
        if let e = ctx.exception { ctx.exception = nil; writeLog("usage for the menu bar failed: \(e)"); return nil }
        guard let v, v.isNumber, v.toInt32() >= 0 else { return nil }
        return Int(v.toInt32())
    }
    // Sessions still in the office (not clocked out). Falls back to every top-level session when the script cannot run.
    func officeCount(_ list: [Session], raw: String) -> Int {
        let all = list.filter { $0.parentId == nil }.count
        guard autoLeave > 0, let ctx = leaveJS, let f = ctx.objectForKeyedSubscript("presentParents") else { return all }
        let v = f.call(withArguments: [raw, autoLeave])
        if let e = ctx.exception { ctx.exception = nil; writeLog("autoleave count failed: \(e)"); return all }
        guard let v, v.isNumber else { return all }
        return Int(v.toInt32())
    }
    func handle(_ list: [Session], raw: String) {
        let n = officeCount(list, raw: raw)
        let all = list.filter { $0.parentId == nil }.count
        // Logged only when it changes, so the log shows what the menu bar says and how many sessions auto clock-out sent home.
        if n != count || all != lastAllCount { writeLog("menu bar count \(n) (\(all - n) of \(all) clocked out, auto clock-out \(autoLeave)h)"); lastAllCount = all }
        count = n; refreshTitle()
        let now = Date()
        for s in list {
            let id = s.sessionId, prev = lastStatus[id]
            if s.status == "busy", busySince[id] == nil {
                // Start from the time the session reported busy, so a session already working when the app launched is not under-counted.
                var since = now
                if let ms = s.statusUpdatedAt, ms > 0 { let t = Date(timeIntervalSince1970: ms / 1000); if t < since { since = t } }
                busySince[id] = since
            }
            // A turn can stop for approval and then go on working. Only the working stretches are added up, so the time spent
            // waiting for the user is not reported as work, and the work before the approval is not lost either.
            if s.status != "busy", let since = busySince[id] { busyTotal[id, default: 0] += now.timeIntervalSince(since); busySince[id] = nil }
            if let prev, prev != s.status {
                if s.status == "waiting" { notify(L("승인 요청", "Approval needed"), L("\(s.name): 확인이 필요합니다.", "\(s.name): needs your attention."), sessionId: id, kind: "waiting") }
                // The approval was answered (or the turn ended), so its notification no longer asks for anything.
                if prev == "waiting" { clearApproval(id, reason: "\(s.name) is \(s.status)") }
                if s.status == "idle", prev == "busy" {
                    let secs = Int(busyTotal[id] ?? 0)
                    if secs >= (s.parentId == nil ? minWorkSecs : minSubagentSecs) { notify(L("작업 완료", "Work finished"), L("\(s.name): \(secs / 60)분 \(secs % 60)초 동안 일했습니다.", "\(s.name): worked for \(secs / 60)m \(secs % 60)s."), sessionId: id, kind: "done") }
                }
            }
            if s.status == "idle" { busyTotal[id] = nil }
            lastStatus[id] = s.status
        }
        let ids = Set(list.map { $0.sessionId })
        // A session that ended while it was waiting leaves no one to answer its approval notification.
        for (id, st) in lastStatus where st == "waiting" && !ids.contains(id) { clearApproval(id, reason: "session \(id) ended") }
        lastStatus = lastStatus.filter { ids.contains($0.key) }; busySince = busySince.filter { ids.contains($0.key) }; busyTotal = busyTotal.filter { ids.contains($0.key) }
    }
    // True when the current hour is inside the chosen quiet hours.
    func inQuietHours(_ now: Date = Date()) -> Bool {
        let parts = quietHours.split(separator: "-").compactMap { Int($0) }
        guard parts.count == 2 else { return false }
        let h = Calendar.current.component(.hour, from: now), a = parts[0], b = parts[1]
        return a <= b ? (h >= a && h < b) : (h >= a || h < b)
    }
    // Each session keeps at most one notification of each kind ("waiting" or "done"): a new one with the same identifier replaces
    // the old one instead of piling up, and the session's notifications are grouped together in Notification Center.
    func notify(_ title: String, _ body: String, sessionId: String, kind: String) {
        guard notifyEnabled else { writeLog("notification skipped (off): \(title)"); return }
        guard !inQuietHours() else { writeLog("notification skipped (quiet hours \(quietHours)): \(title)"); return }
        writeLog("notification sent: \(title) / \(body)")
        let c = UNMutableNotificationContent(); c.title = title; c.body = body; c.sound = .default
        c.userInfo = ["sessionId": sessionId]
        c.threadIdentifier = sessionId
        UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: "\(kind):\(sessionId)", content: c, trigger: nil)) { [weak self] e in
            if let e { writeLog("notification failed: \(e.localizedDescription)") } else { self?.logDelivered(sessionId, after: "sent \(kind)") }
        }
    }
    func clearApproval(_ sessionId: String, reason: String) {
        UNUserNotificationCenter.current().removeDeliveredNotifications(withIdentifiers: ["waiting:\(sessionId)"])
        logDelivered(sessionId, after: "approval cleared (\(reason))")
    }
    // Logs which notifications of the session are still in Notification Center. Removal finishes asynchronously, so it looks a moment later.
    func logDelivered(_ sessionId: String, after what: String) {
        DispatchQueue.main.asyncAfter(deadline: .now() + 1) {
            UNUserNotificationCenter.current().getDeliveredNotifications { list in
                let mine = list.filter { $0.request.content.threadIdentifier == sessionId }.map { $0.request.identifier.components(separatedBy: ":").first ?? "" }
                writeLog("notifications for \(sessionId) after \(what): [\(mine.joined(separator: ", "))]")
            }
        }
    }
    // Show banners even while the app is in front, and jump to the session's terminal when a notification is clicked.
    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification, withCompletionHandler done: @escaping (UNNotificationPresentationOptions) -> Void) {
        done([.banner, .sound])
    }
    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse, withCompletionHandler done: @escaping () -> Void) {
        if let id = response.notification.request.content.userInfo["sessionId"] as? String { focusSession(id) }
        done()
    }
    // Same request the UI sends. The server accepts POST only with an Origin equal to its own address.
    func focusSession(_ id: String) {
        guard let base = baseURL else { return }
        var req = serverRequest(base, "api/focus"); req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "content-type")
        req.setValue(base.absoluteString, forHTTPHeaderField: "Origin")
        req.httpBody = try? JSONSerialization.data(withJSONObject: ["sessionId": id])
        URLSession.shared.dataTask(with: req) { data, resp, err in
            let code = (resp as? HTTPURLResponse)?.statusCode ?? -1
            writeLog("focus request for \(id): HTTP \(code) \(data.flatMap { String(data: $0, encoding: .utf8) } ?? "") \(err.map { "\($0)" } ?? "")")
        }.resume()
    }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.run()
