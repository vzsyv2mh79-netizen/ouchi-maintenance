// Standalone macOS integration client. Never compiled into the app.
import Foundation
import OuchiCore

private final class LocalOnly: NSObject, URLSessionTaskDelegate, Sendable {
    func urlSession(_ session: URLSession, task: URLSessionTask,
                    willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest,
                    completionHandler: @escaping (URLRequest?) -> Void) { completionHandler(nil) }
}

@main struct FamilyHTTP {
    enum Failure: Error { case invalidInput, wrongResult, wrongRoute }
    static func main() async {
        do { try await run() }
        catch {
            // Keep tokens and response bodies out of integration logs.
            print("FAIL native family HTTP", error as? CloudError as Any, error as? Failure as Any)
            exit(1)
        }
    }

    static func run() async throws {
        guard let value = readLine(), let port = UInt16(value), port > 1024,
              let input = readLine(), let scenario = readLine() else { throw Failure.invalidInput }
        let config = try CloudConfiguration(url: URL(string: "http://127.0.0.1:54321")!,
                                            publishableKey: "sb_publishable_synthetic_only", isolatedDevelopment: true)
        let settings = URLSessionConfiguration.ephemeral
        settings.connectionProxyDictionary = [:]
        let session = URLSession(configuration: settings, delegate: LocalOnly(), delegateQueue: nil)
        defer { session.invalidateAndCancel() }
        let api = HouseholdAPI(config: config) { request in
            let prefix = scenario == "login" ? "/auth/v1" : "/rest/v1"
            guard let url = request.url, url.host == "127.0.0.1", url.path.hasPrefix(prefix + "/"),
                  var parts = URLComponents(url: url, resolvingAgainstBaseURL: false) else { throw Failure.wrongRoute }
            // Bare PostgREST has no Supabase gateway prefix.
            parts.port = Int(port)
            parts.path = String(parts.path.dropFirst(prefix.count))
            var local = request
            local.url = parts.url
            let (data, response) = try await session.data(for: local)
            guard let http = response as? HTTPURLResponse, response.url == local.url,
                  let routed = HTTPURLResponse(url: url, statusCode: http.statusCode, httpVersion: nil,
                                               headerFields: nil) else { throw Failure.wrongRoute }
            // Drop only a successful acknowledgement after the real commit.
            if scenario == "lost", url.path.hasSuffix("/rpc/edit_maintenance_task"), http.statusCode == 200 {
                throw URLError(.networkConnectionLost)
            }
            return (data, routed)
        }
        if scenario == "enroll" {
            guard let account = UUID(uuidString: readLine() ?? ""), let password = readLine(),
                  let expected = UUID(uuidString: readLine() ?? "") else { throw Failure.invalidInput }
            let registration = AccountEnrollmentAPI(isolatedDevelopment: true, loopbackPort: port) { request in
                guard let url = request.url, url.scheme == "http", url.host == "127.0.0.1",
                      url.port == Int(port), url.path == "/api/account/enrollment" else { throw Failure.wrongRoute }
                let (data, response) = try await session.data(for: request)
                guard let result = response as? HTTPURLResponse else { throw Failure.wrongRoute }
                return (data, result)
            }
            let before = try await registration.load(account: account, token: input)
            guard !before.enrolled else { throw Failure.wrongResult }
            do {
                _ = try await registration.register(account: account, token: input, password: password, requestID: UUID())
                throw Failure.wrongResult
            } catch CloudError.rejected(503) {}
            let recovered = try await registration.load(account: account, token: input)
            guard recovered.epochID == expected, recovered.sessionID == before.sessionID else { throw Failure.wrongResult }
            print("PASS native enroll")
            return
        }
        if scenario == "login" {
            guard let email = readLine(), email.hasSuffix("@fixture.invalid") else { throw Failure.invalidInput }
            let credentials = try await api.signIn(email: email, password: input)
            guard credentials.user.email == email else { throw Failure.wrongResult }
            // Return only this temporary local token via an anonymous pipe.
            print(credentials.access_token)
            return
        }
        let token = input
        if scenario == "denied" {
            do {
                _ = try await api.load(token: token)
                throw Failure.wrongResult
            } catch HouseholdAPI.RecordAccessError.closedOrUnregistered {}
            print("PASS native denied")
            return
        }
        let current = try await api.load(token: token)
        guard let task = current.tasks.first, current.tasks.count == 1 else { throw Failure.wrongResult }
        func rename(_ original: CareTask, _ name: String) -> CareTask {
            CareTask(id: original.id, productId: original.productId, name: name, kind: original.kind,
                     intervalDays: original.intervalDays, lastCompletedAt: original.lastCompletedAt,
                     nextDueAt: original.nextDueAt, sourceKind: original.sourceKind, sourceUrl: nil,
                     sourceNote: original.sourceNote, sourceFrequency: nil)
        }
        switch scenario {
        case "edit":
            guard task.name == "Web更新", task.sourceNote == "片面ずつ" else { throw Failure.wrongResult }
            try await api.saveTask(rename(task, "iPhone更新"), creating: false, original: task, token: token)
            do {
                try await api.saveTask(rename(task, "古い名前"), creating: false, original: task, token: token)
                throw Failure.wrongResult
            } catch HouseholdAPI.TaskEditError.changed {}
            let fresh = try await api.load(token: token)
            guard fresh.tasks.first?.name == "iPhone更新" else { throw Failure.wrongResult }
            try await api.complete(task: task.id, token: token)
            let completed = try await api.load(token: token)
            guard completed.history.count == 2, completed.history.first?.activity?.canUndo == true,
                  completed.history.first?.activity?.person == "自分" else { throw Failure.wrongResult }
        case "undo":
            guard let entry = current.history.first, entry.activity?.canUndo == true else { throw Failure.wrongResult }
            try await api.undoCompletion(historyID: entry.id, token: token)
            let fresh = try await api.load(token: token)
            guard fresh.history.count == 1, fresh.tasks.first?.lastCompletedAt == nil else { throw Failure.wrongResult }
            let added = CareTask(id: UUID().uuidString, productId: task.productId, name: "換気扇", kind: "掃除",
                                 intervalDays: 7, lastCompletedAt: nil, nextDueAt: "2030-01-31",
                                 sourceKind: "ユーザー設定", sourceUrl: nil, sourceNote: nil, sourceFrequency: nil)
            try await api.saveTask(added, creating: true, token: token)
            try await api.deleteRecord(.task, id: added.id, token: token)
        case "lost":
            let proposal = rename(task, "応答前に保存")
            do {
                try await api.saveTask(proposal, creating: false, original: task, token: token)
                throw Failure.wrongResult
            } catch let error as URLError where error.code == .networkConnectionLost {}
            let fresh = try await api.load(token: token)
            guard fresh.tasks.first?.name == proposal.name else { throw Failure.wrongResult }
            do {
                try await api.saveTask(proposal, creating: false, original: task, token: token)
                throw Failure.wrongResult
            } catch HouseholdAPI.TaskEditError.changed {}
        case "other":
            guard let entry = current.history.first, entry.activity?.canUndo == false,
                  entry.activity?.person == "管理者" else { throw Failure.wrongResult }
            do {
                try await api.undoCompletion(historyID: entry.id, token: token)
                throw Failure.wrongResult
            } catch CloudError.rejected(400) {}
            let backup = try current.export()
            guard !String(decoding: backup, as: UTF8.self).contains("activity") else { throw Failure.wrongResult }
        default: throw Failure.invalidInput
        }
        print("PASS native " + scenario)
    }
}
