import Foundation
import OuchiCore

@main struct ManualSmoke {
    static func main() throws {
        let fixture = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
            .appendingPathComponent("Fixtures/web-backup.json")
        let original = try Backup.decode(Data(contentsOf: fixture))
        let backup = try Backup.decode(Backup.encode(original))
        let exported = try JSONDecoder().decode(Household.self, from: original.export())
        for copy in [original, backup, exported] {
            precondition(copy.tasks.count == 1 && copy.tasks[0].hasSavedReference)
            let task = copy.tasks[0]
            precondition(task.sourceNote == "原文とユーザー設定を区別")
            precondition(task.sourceUrl == "https://example.com/manual.pdf")
            precondition(task.sourceKind == "取扱説明書" && task.intervalDays == 7)
            precondition(copy.products.first?.modelNumber == "ABC/1")
            precondition(copy.history.count == 1)
        }
        print("ManualSmoke PASS: existing Web sources survive native backup and export without fetching a manual.")
    }
}
