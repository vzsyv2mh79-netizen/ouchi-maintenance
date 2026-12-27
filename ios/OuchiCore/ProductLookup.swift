import Foundation

public enum ProductLookup {
    /// Only propose tokens from a tapped line. No search, persistence or O/0 substitutions.
    public static func scannedModels(_ text: String) -> [String] {
        var found = [String]()
        for line in text.prefix(512).split(whereSeparator: \.isNewline) {
            let upper = String(line).precomposedStringWithCompatibilityMapping.uppercased()
            guard !["製造番号", "シリアル", "SERIAL", "S/N", "@", "://"].contains(where: upper.contains) else { continue }
            let compact = upper.replacingOccurrences(of: #"\s*[‐‑‒–—−ー-]\s*"#, with: "-", options: .regularExpression)
            for word in compact.components(separatedBy: CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-()").inverted) {
                guard (4...40).contains(word.count),
                      word.range(of: #"^[A-Z][A-Z0-9]*(-[A-Z0-9]+)*(\([A-Z0-9]\))?$"#, options: .regularExpression) != nil,
                      word.contains(where: \.isNumber), !found.contains(word) else { continue }
                found.append(word)
                if found.count == 5 { return found }
            }
        }
        return found
    }
}
