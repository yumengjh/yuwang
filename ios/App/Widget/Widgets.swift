import SwiftUI
import WidgetKit

/// One tap from the Home Screen or the Lock Screen to where something is
/// written, with the keyboard up. They show nothing of the notes: those are the
/// page's, and a widget cannot read them. src/platform/index.ts takes the links.
@main
struct Widgets: WidgetBundle {
    var body: some Widget {
        WriteWidget()
        TodoWidget()
    }
}

struct WriteWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "write", provider: Always()) { _ in
            Shortcut(name: "写笔记", image: "Write", link: "yuwanglu://write")
        }
        .configurationDisplayName("写笔记")
        .description("点一下，直接开始写一篇新的。")
        .supportedFamilies([.systemSmall, .accessoryCircular])
    }
}

struct TodoWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "todo", provider: Always()) { _ in
            Shortcut(name: "添加待办", image: "Todo", link: "yuwanglu://todo")
        }
        .configurationDisplayName("添加待办")
        .description("点一下，直接写下要做的事。")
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

private struct Shortcut: View {
    let name: String
    let image: String
    let link: String
    @Environment(\.widgetFamily) private var family
    /// Only `fullColor` keeps the colors; tinted, clear and on the Lock Screen
    /// just how opaque things are counts.
    @Environment(\.widgetRenderingMode) private var mode

    var body: some View {
        Group {
            if family == .accessoryCircular { lockScreen } else { homeScreen }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(name)
        .containerBackground(Color("Paper"), for: .widget)
        .widgetURL(URL(string: link))
    }

    private var lockScreen: some View {
        ZStack {
            AccessoryWidgetBackground()
            icon(image, size: 30).widgetAccentable()
        }
    }

    private var homeScreen: some View {
        VStack(alignment: .leading) {
            icon("Fish", size: 38)
                .foregroundStyle(Color("Accent"))
                .widgetAccentable()
            Spacer()
            HStack(spacing: 0) {
                // On one line, on small phones and with large text as well.
                Text(name).font(.headline).lineLimit(1).minimumScaleFactor(0.6)
                Spacer(minLength: 6)
                icon(image, size: 24)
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

#Preview("写笔记，主屏幕", as: .systemSmall) { WriteWidget() } timeline: { Always.Entry() }
#Preview("写笔记，锁定屏幕", as: .accessoryCircular) { WriteWidget() } timeline: { Always.Entry() }
#Preview("添加待办，主屏幕", as: .systemSmall) { TodoWidget() } timeline: { Always.Entry() }
#Preview("添加待办，锁定屏幕", as: .accessoryCircular) { TodoWidget() } timeline: { Always.Entry() }
