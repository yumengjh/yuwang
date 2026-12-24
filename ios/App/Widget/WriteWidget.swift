import SwiftUI
import WidgetKit

/// One tap from the Home Screen or the Lock Screen to an empty note with the
/// keyboard up. It shows nothing of the notes: those are the page's, and a
/// widget cannot read them.
@main
struct WriteWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "write", provider: Always()) { _ in
            WriteView()
                // src/platform/index.ts takes it from here.
                .widgetURL(URL(string: "yuwanglu://write"))
        }
        .configurationDisplayName("写笔记")
        .description("点一下，直接开始写一篇新的。")
        .supportedFamilies([.systemSmall, .accessoryCircular])
    }
}

/// It never changes.
private struct Always: TimelineProvider {
    struct Entry: TimelineEntry { let date = Date() }

    func placeholder(in context: Context) -> Entry { Entry() }
    func getSnapshot(in context: Context, completion: @escaping (Entry) -> Void) { completion(Entry()) }
    func getTimeline(in context: Context, completion: @escaping (Timeline<Entry>) -> Void) {
        completion(Timeline(entries: [Entry()], policy: .never))
    }
}

private struct WriteView: View {
    @Environment(\.widgetFamily) private var family
    /// Only `fullColor` keeps the colors; tinted, clear and on the Lock Screen
    /// just how opaque things are counts.
    @Environment(\.widgetRenderingMode) private var mode

    var body: some View {
        Group {
            if family == .accessoryCircular { lockScreen } else { homeScreen }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("写笔记")
        .containerBackground(Color("Paper"), for: .widget)
    }

    private var lockScreen: some View {
        ZStack {
            AccessoryWidgetBackground()
            icon("Write", size: 30).widgetAccentable()
        }
    }

    private var homeScreen: some View {
        VStack(alignment: .leading) {
            icon("Fish", size: 38)
                .foregroundStyle(Color("Accent"))
                .widgetAccentable()
            Spacer()
            HStack {
                Text("写笔记").font(.headline)
                Spacer()
                icon("Write", size: 24)
                    .foregroundStyle(.white)
                    .frame(width: 44, height: 44)
                    .background(Color("Accent").opacity(mode == .fullColor ? 1 : 0.25), in: .circle)
            }
        }
    }

    private func icon(_ name: String, size: CGFloat) -> some View {
        Image(name).resizable().scaledToFit().frame(width: size, height: size)
    }
}

#Preview("主屏幕", as: .systemSmall) { WriteWidget() } timeline: { Always.Entry() }
#Preview("锁定屏幕", as: .accessoryCircular) { WriteWidget() } timeline: { Always.Entry() }
