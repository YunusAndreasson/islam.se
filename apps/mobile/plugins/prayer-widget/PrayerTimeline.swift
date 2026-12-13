// Keep the Expo entry and its URL intact. Drawing only strokes rules out a
// second timer label, including when iOS changes its progress view style.
struct PrayerRing: View {
  @Environment(\.widgetFamily) private var family
  let date: Date
  let props: [String: Any]?

  var body: some View {
    if family == .accessoryCircular,
       let from = (props?["previousAtMs"] as? NSNumber)?.doubleValue,
       let to = (props?["nextAtMs"] as? NSNumber)?.doubleValue,
       from <= date.timeIntervalSince1970 * 1000, date.timeIntervalSince1970 * 1000 < to {
      let fraction = (date.timeIntervalSince1970 * 1000 - from) / (to - from)
      ZStack {
        Circle().stroke(lineWidth: 2).opacity(0.18)
        Circle().trim(from: 0, to: CGFloat(fraction))
          .stroke(style: StrokeStyle(lineWidth: 2, lineCap: .round))
          .rotationEffect(.degrees(-90))
      }
      .foregroundStyle(.primary)
      .padding(1.5)
      .accessibilityHidden(true)
      .allowsHitTesting(false)
    }
  }
}

@available(iOS 17.0, *)
extension PrayerTimesWidgetTimelineEntry {
  private func instant(_ field: String) -> Date? {
    guard let ms = props?[field] as? NSNumber else { return nil }
    return Date(timeIntervalSince1970: ms.doubleValue / 1000)
  }

  var relevance: TimelineEntryRelevance? {
    guard let next = instant("nextAtMs"), next > date else { return nil }
    let remaining = next.timeIntervalSince(date)
    if remaining <= 1800 {
      return TimelineEntryRelevance(score: remaining <= 600 ? 100 : 50, duration: remaining)
    }
    if let dawn = instant("fajrEndMs"), dawn > date, dawn.timeIntervalSince(date) <= 600 {
      return TimelineEntryRelevance(score: 90, duration: dawn.timeIntervalSince(date))
    }
    if let start = instant("previousAtMs"), date >= start, date.timeIntervalSince(start) < 300,
       let rows = props?["rows"] as? [[String: Any]], rows.contains(where: { $0["isCurrent"] as? Bool == true }) {
      return TimelineEntryRelevance(score: 70, duration: 300 - date.timeIntervalSince(start))
    }
    return nil
  }

  // Derive intermediate entries only in the extension. No extra storage,
  // network requests or app launches. Never cross a real schedule boundary.
  static func scheduled(_ entries: [Self], family: WidgetFamily, now: Date) -> [Self] {
    guard let first = entries.lastIndex(where: { $0.date <= now }) else { return entries }
    let circle = family == .accessoryCircular
    var result: [Self] = []
    for index in first..<entries.count {
      let entry = entries[index]
      result.append(entry)
      guard index + 1 < entries.count, let next = entry.instant("nextAtMs") else { continue }
      let end = min(entries[index + 1].date, next)
      var candidates: [Date] = []
      if circle {
        // More detail today. Retain the full offline horizon even if the
        // operating system defers its next opportunity to refresh.
        let step: TimeInterval = entry.date.timeIntervalSince(now) < 86400 ? 600 : 1800
        var tick = entry.date.addingTimeInterval(step)
        while tick < end {
          candidates.append(tick)
          tick = tick.addingTimeInterval(step)
        }
      } else if family == .systemSmall || family == .systemMedium || family == .systemLarge {
        candidates = [next.addingTimeInterval(-1800), next.addingTimeInterval(-600)]
        if let dawn = entry.instant("fajrEndMs") {
          candidates.append(dawn.addingTimeInterval(-600))
        }
      }
      var last = entry.date
      for tick in candidates.sorted() where tick.timeIntervalSince(last) >= 300 && end.timeIntervalSince(tick) >= 300 {
        result.append(Self(date: tick, name: entry.name, props: entry.props,
                           entryIndex: entry.entryIndex, configuration: entry.configuration))
        last = tick
      }
    }
    return result
  }
}
