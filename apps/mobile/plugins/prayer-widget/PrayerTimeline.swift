// Keep the Expo entry and its URL intact. Drawing only strokes rules out a
// second timer label, including when iOS changes its progress view style.
struct PrayerRing: View {
  @Environment(\.widgetFamily) private var family
  let date: Date
  let props: [String: Any]?

  // The time the headline names, so that the ring closes at the end of Fajr too. A prayer that
  // has just begun has none; its ring starts over towards the next one.
  static func target(_ props: [String: Any]?) -> Double? {
    let hero = props?["hero"] as? [String: Any]
    return ((hero?["atMs"] ?? props?["nextAtMs"]) as? NSNumber)?.doubleValue
  }

  var body: some View {
    if family == .accessoryCircular,
       let from = (props?["previousAtMs"] as? NSNumber)?.doubleValue,
       let to = PrayerRing.target(props),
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

  private var target: Date? {
    PrayerRing.target(props).map { Date(timeIntervalSince1970: $0 / 1000) }
  }

  // Ask for the top of a Smart Stack for exactly what the headline says: a time that is near,
  // or a prayer that has just begun.
  var relevance: TimelineEntryRelevance? {
    let hero = props?["hero"] as? [String: Any]
    if hero?["kind"] as? String == "arrived", let start = instant("previousAtMs") {
      let left = 600 - date.timeIntervalSince(start)
      return left > 0 ? TimelineEntryRelevance(score: 70, duration: left) : nil
    }
    guard let target, target > date else { return nil }
    let remaining = target.timeIntervalSince(date)
    guard remaining <= 1800 else { return nil }
    return TimelineEntryRelevance(score: remaining <= 600 ? 100 : 50, duration: remaining)
  }

  // After the last entry only the app can write a new schedule, and doing so reloads the
  // widget. Asking again for the one that has run out would spend the day's reloads on nothing.
  static func policy(_ entries: [Self], now: Date) -> TimelineReloadPolicy {
    guard let last = entries.last else { return .never }
    if last.date > now { return .atEnd }
    // The reader may be back in the schedule's own zone before opening the app.
    return last.props?["status"] as? String == "zone" ? .after(now.addingTimeInterval(3600)) : .never
  }

  // Derive intermediate entries only in the extension. No extra storage,
  // network requests or app launches. Never cross a real schedule boundary.
  static func scheduled(_ stored: [Self], family: WidgetFamily, now: Date) -> [Self] {
    // Stop at the first entry made for another time zone, and say so instead of a wrong time.
    var entries = stored
    if let foreign = stored.firstIndex(where: { !PrayerZone.matches($0.props, at: max($0.date, now)) }) {
      let entry = stored[foreign]
      let notice = Self(date: max(entry.date, now), name: entry.name,
                        props: ["status": "zone", "rows": [Any](), "theme": entry.props?["theme"] ?? "system"],
                        entryIndex: nil, configuration: entry.configuration)
      entries = stored[..<foreign].filter { $0.date < notice.date } + [notice]
    }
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
      guard index + 1 < visible.count, let next = entry.target else { continue }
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
