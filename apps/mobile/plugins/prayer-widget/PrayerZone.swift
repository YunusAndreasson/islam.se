// The schedule holds finished clock times, so it is only right in the time zone it was made
// for. Compare what the clock says rather than the names: Stockholm and Paris agree, and two
// spellings of one zone do too. Ask at the moment shown and at the time it counts down to;
// a zone can agree today and not after its neighbour has changed to summer time.
enum PrayerZone {
  static func matches(_ props: [String: Any]?, at date: Date) -> Bool {
    // Only an expired or sample entry has no zone, and neither shows a prayer time.
    guard let name = props?["timeZone"] as? String else { return true }
    guard let saved = TimeZone(identifier: name) else { return false }
    let hero = props?["hero"] as? [String: Any]
    var instants = [date]
    if let target = (hero?["atMs"] ?? props?["nextAtMs"]) as? NSNumber {
      instants.append(Date(timeIntervalSince1970: target.doubleValue / 1000))
    }
    let current = TimeZone.autoupdatingCurrent
    return instants.allSatisfy { saved.secondsFromGMT(for: $0) == current.secondsFromGMT(for: $0) }
  }
}
