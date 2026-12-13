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
    // Keep the latest snapshot even when it happens to be a solar sample.
    // Older stored timelines have no sample tag and retain every boundary.
    var visible = [entries[first]]
    for entry in entries.dropFirst(first + 1) {
      if let sample = entry.props?["sample"] as? String {
        if circle || family == .accessoryInline { continue }
        // The rectangle needs the last minute, but none of the sun artwork.
        if family == .accessoryRectangular && sample != "seconds" { continue }
        // The small tile's sun travels only a few points per hour. Keep all
        // changes of sky phase and the exact start of the final minute.
        if family == .systemSmall, sample == "position", let last = visible.last,
           entry.date.timeIntervalSince(last.date) < 1500 { continue }
      }
      visible.append(entry)
    }
    var result: [Self] = []
    for (index, entry) in visible.enumerated() {
      result.append(entry)
      guard index + 1 < visible.count, let next = entry.instant("nextAtMs") else { continue }
      let end = min(visible[index + 1].date, next)
      var candidates: [Date] = []
      if circle {
        // A static stroke needs no per-minute timer. Budget 12 steps per
        // prayer interval today, six later, including long overnight gaps.
        guard let start = entry.instant("previousAtMs"), start <= entry.date, next > start else { continue }
        let today = entry.date.timeIntervalSince(now) < 86400
        let step = max(today ? 900.0 : 1800.0, next.timeIntervalSince(start) / (today ? 12 : 6))
        // A reload mid-interval must not enqueue hours of past ring samples.
        var tick = entry.date.addingTimeInterval(step)
        while tick < end {
          if tick > now { candidates.append(tick) }
          tick = tick.addingTimeInterval(step)
        }
      } else if family == .systemSmall || family == .systemMedium || family == .systemLarge {
        candidates = [next.addingTimeInterval(-600)]
        if family != .systemSmall { candidates.append(next.addingTimeInterval(-1800)) }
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
