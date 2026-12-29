/// Existing records can carry Web references even when the native app
/// doesn't retrieve manuals. Preserve those fields in exports.
public extension CareTask {
    var hasSavedReference: Bool {
        [sourceUrl, sourceNote, sourceFrequency].contains { !($0 ?? "").isEmpty }
    }
}
