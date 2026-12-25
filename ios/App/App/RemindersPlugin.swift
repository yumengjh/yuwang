import Capacitor
import UserNotifications

/// Notifications at a time. What they say and what they are about is the page's
/// business (src/app/notices.ts); here they are sent, and what is answered is
/// kept until the page has seen to it: it may not be running.
final class ReminderCenter: NSObject, UNUserNotificationCenterDelegate {
    static let shared = ReminderCenter()
    static let answered = Notification.Name("ReminderAnswered")
    /// In front of the id of one that comes again.
    static let again = "again "
    private static let key = "reminders.answers"
    private let center = UNUserNotificationCenter.current()

    /// Before the app has launched, or the answer that starts it is lost.
    func start() { center.delegate = self }

    var answers: [[String: String]] {
        UserDefaults.standard.array(forKey: Self.key) as? [[String: String]] ?? []
    }

    func handled(_ count: Int) {
        UserDefaults.standard.set(Array(answers.dropFirst(count)), forKey: Self.key)
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification,
                                withCompletionHandler done: @escaping (UNNotificationPresentationOptions) -> Void) {
        done([.banner, .list, .sound])
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
                                withCompletionHandler done: @escaping () -> Void) {
        let content = response.notification.request.content
        let action = response.actionIdentifier
        guard let id = content.userInfo["id"] as? String, action != UNNotificationDismissActionIdentifier else {
            done()
            return
        }
        if let minutes = (content.userInfo["again"] as? [String: Int])?[action] {
            let trigger = UNTimeIntervalNotificationTrigger(timeInterval: Double(minutes) * 60, repeats: false)
            center.add(UNNotificationRequest(identifier: Self.again + id, content: content, trigger: trigger)) { _ in done() }
            return
        }
        let answer = ["id": id, "action": action == UNNotificationDefaultActionIdentifier ? "open" : action]
        DispatchQueue.main.async {
            UserDefaults.standard.set(self.answers + [answer], forKey: Self.key)
            NotificationCenter.default.post(name: Self.answered, object: nil)
            done()
        }
    }
}

@objc(RemindersPlugin)
class RemindersPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "RemindersPlugin"
    let jsName = "Reminders"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "set", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "permission", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "ask", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openSettings", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "answers", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "handled", returnType: CAPPluginReturnPromise)
    ]
    private let center = UNUserNotificationCenter.current()
    private var watching: NSObjectProtocol?

    override func load() {
        watching = NotificationCenter.default.addObserver(
            forName: ReminderCenter.answered, object: nil, queue: .main) { [weak self] _ in
            self?.notifyListeners("answer", data: [:])
        }
    }

    deinit {
        if let watching { NotificationCenter.default.removeObserver(watching) }
    }

    /// These, in place of all there were. Those that come again in an hour stay
    /// as long as they are among the `known`; so do the ones already shown.
    @objc func set(_ call: CAPPluginCall) {
        let known = Set((call.getArray("known") ?? []).compactMap { $0 as? String })
        var categories: [String: UNNotificationCategory] = [:]
        var requests: [UNNotificationRequest] = []
        for case let item as JSObject in call.getArray("items") ?? [] {
            guard let id = item["id"] as? String, let trigger = trigger(for: item) else { continue }
            let content = UNMutableNotificationContent()
            content.title = item["title"] as? String ?? ""
            content.body = item["body"] as? String ?? ""
            content.sound = .default
            var again: [String: Int] = [:]
            var actions: [UNNotificationAction] = []
            for case let button as JSObject in item["buttons"] as? JSArray ?? [] {
                guard let name = button["id"] as? String, let label = button["label"] as? String else { continue }
                if let minutes = button["again"] as? NSNumber { again[name] = minutes.intValue }
                let unlocked = button["unlocked"] as? Bool ?? false
                actions.append(UNNotificationAction(identifier: name, title: label, options: unlocked ? .authenticationRequired : []))
            }
            content.userInfo = ["id": id, "again": again]
            // The buttons belong to a kind of notification, not to a single one.
            let kind = actions.map(\.identifier).joined(separator: " ")
            content.categoryIdentifier = kind
            categories[kind] = UNNotificationCategory(identifier: kind, actions: actions, intentIdentifiers: [])
            requests.append(UNNotificationRequest(identifier: id, content: content, trigger: trigger))
        }
        let center = self.center
        center.getNotificationCategories { old in
            // One that was shown before still needs its own.
            center.setNotificationCategories(old.filter { categories[$0.identifier] == nil }.union(categories.values))
            center.getPendingNotificationRequests { pending in
                let wanted = Set(requests.map(\.identifier))
                center.removePendingNotificationRequests(withIdentifiers: pending.map(\.identifier).filter { id in
                    id.hasPrefix(ReminderCenter.again)
                        ? !known.contains(String(id.dropFirst(ReminderCenter.again.count)))
                        : !wanted.contains(id)
                })
                for request in requests { center.add(request) }
                center.getDeliveredNotifications { shown in
                    center.removeDeliveredNotifications(withIdentifiers: shown.map(\.request).filter { request in
                        guard let id = request.content.userInfo["id"] as? String else { return false }
                        return !known.contains(id)
                    }.map(\.identifier))
                    call.resolve()
                }
            }
        }
    }

    /// By the clock wherever the phone is: once at "2026-12-30T09:30", or at
    /// "09:30" every day or on one day of the week (0 for Sunday).
    private func trigger(for item: JSObject) -> UNNotificationTrigger? {
        var when = DateComponents()
        if let at = item["at"] as? String {
            let parts = at.split(whereSeparator: { "-T:".contains($0) }).compactMap { Int($0) }
            guard parts.count >= 5 else { return nil }
            (when.year, when.month, when.day, when.hour, when.minute) = (parts[0], parts[1], parts[2], parts[3], parts[4])
            return UNCalendarNotificationTrigger(dateMatching: when, repeats: false)
        }
        let parts = (item["time"] as? String ?? "").split(separator: ":").compactMap { Int($0) }
        guard parts.count == 2 else { return nil }
        (when.hour, when.minute) = (parts[0], parts[1])
        if let weekday = item["weekday"] as? NSNumber { when.weekday = weekday.intValue + 1 }
        return UNCalendarNotificationTrigger(dateMatching: when, repeats: true)
    }

    @objc func permission(_ call: CAPPluginCall) {
        center.getNotificationSettings { settings in
            let state = switch settings.authorizationStatus {
            case .notDetermined: "ask"
            case .denied: "denied"
            default: "granted"
            }
            call.resolve(["state": state])
        }
    }

    @objc func ask(_ call: CAPPluginCall) {
        center.requestAuthorization(options: [.alert, .sound]) { granted, _ in
            call.resolve(["state": granted ? "granted" : "denied"])
        }
    }

    @objc func openSettings(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            if let url = URL(string: UIApplication.openNotificationSettingsURLString) { UIApplication.shared.open(url) }
            call.resolve()
        }
    }

    @objc func answers(_ call: CAPPluginCall) {
        DispatchQueue.main.async { call.resolve(["answers": ReminderCenter.shared.answers]) }
    }

    @objc func handled(_ call: CAPPluginCall) {
        let count = call.getInt("count") ?? 0
        DispatchQueue.main.async {
            ReminderCenter.shared.handled(count)
            call.resolve()
        }
    }
}
