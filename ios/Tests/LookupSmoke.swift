import Foundation
import OuchiCore

@main struct LookupSmoke {
    struct Reference: Decodable { let modelNumber: String }

    static func main() throws {
        let scan = ProductLookup.scannedModels
        precondition(scan("品番：ＫＩ ー ＲＸ７５ KI-RX75") == ["KI-RX75"])
        precondition(scan("製造番号 AB-678\nS/N AB-789\nuser123@example.org\nhttps://example.invalid/KI-RX75").isEmpty)
        precondition(scan("AB-O00 AB-000").count == 2)
        precondition(scan("A123 B456 C789 D012 E345 F678").count == 5)
        if let path = CommandLine.arguments.dropFirst().first {
            let records = try JSONDecoder().decode([Reference].self, from: Data(contentsOf: URL(fileURLWithPath: path)))
            precondition(!records.isEmpty)
            var eligible = 0
            for row in records {
                let model = row.modelNumber
                // The scanner only accepts complete label tokens, not arbitrary Web model strings.
                guard model.range(of: #"^[A-Z][A-Z0-9]*(-[A-Z0-9]+)*(\([A-Z0-9]\))?$"#, options: .regularExpression) != nil,
                      (4...40).contains(model.count), model.contains(where: \.isNumber) else { continue }
                precondition(scan("品番：" + model) == [model], "Unexpected label normalization")
                eligible += 1
            }
            precondition(eligible > 0)
            print("Checked \(eligible) supported label formats out of \(records.count) Web records locally.")
        }
        print("LookupSmoke PASS: local label extraction, deduplication, privacy exclusions and limits.")
    }
}
