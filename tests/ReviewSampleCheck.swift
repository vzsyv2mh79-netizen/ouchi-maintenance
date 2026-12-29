import Foundation

// Test-only decoding of isolated database output. Never shipped in the iPhone app.
@main
struct ReviewSampleCheck {
    static func main() throws {
        let decoder = JSONDecoder()
        let data = FileHandle.standardInput.readDataToEndOfFile()
        let pair = try decoder.decode([Household].self, from: data)
        precondition(pair.count == 2)
        for (step, household) in pair.enumerated() {
            precondition(household.homes.count == 1)
            let home = household.homes[0]
            precondition(home.role == "owner" && home.name == "わが家")
            let products = household.products(in: home.id)
            precondition(products.count == 1 && products[0].name == "空気清浄機（サンプル）")
            let tasks = household.tasks(in: home.id)
            let history = household.history(in: home.id)
            precondition(tasks.count == 2 && history.count == 1 + step)
            guard let task = tasks.first(where: { $0.name == "フィルターの確認" }) else {
                fatalError("Review task missing")
            }
            if step == 0 {
                precondition(task.lastCompletedAt == nil)
            } else {
                let dates = DateFormatter()
                dates.locale = Locale(identifier: "en_US_POSIX")
                dates.timeZone = TimeZone(secondsFromGMT: 0)
                dates.dateFormat = "yyyy-MM-dd"
                guard let completed = task.lastCompletedAt, let date = dates.date(from: completed) else {
                    fatalError("Completion missing")
                }
                precondition(task.nextDueAt == dates.string(from: date.addingTimeInterval(14 * 86400)))
                precondition(history.filter { $0.taskId == task.id && $0.completedAt == completed }.count == 1)
            }
            let original = try household.export()
            let restored = try decoder.decode(Household.self, from: original)
            let reexported = try restored.export()
            precondition(original == reexported)
        }
    }
}
