import Foundation

public struct ManualInspection: Decodable, Sendable {
    public let maker: String
    public let name: String
    public let pageCount: Int
    public let manualUrl: String
    public let suggestions: [MaintenanceSuggestion]

    public func applies(toMaker input: String, category: String) -> Bool {
        guard category == "air-purifier" else { return false }
        let normalized = input.precomposedStringWithCompatibilityMapping
            .trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
        switch maker {
        case "SHARP": return ["SHARP", "シャープ"].contains(normalized)
        case "Panasonic": return ["PANASONIC", "パナソニック"].contains(normalized)
        default: return false
        }
    }
}

/// Explicit consent and review remain necessary; extracted text is not AI evidence.
public struct ManualLookup: Sendable {
    private let transport: HouseholdAPI.Transport
    public init(transport: HouseholdAPI.Transport? = nil) {
        self.transport = transport ?? LookupTransport.send
    }

    public static func supportedURL(_ input: String) -> URL? {
        guard let url = ProductLookup.officialURL(input), url.port == nil,
              url.query == nil, let components = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return nil }
        guard let path = components.percentEncodedPath.removingPercentEncoding else { return nil }
        let sharp = url.host == "jp.sharp" && components.percentEncodedPath == path && path.range(of: #"^/(?:restricted/support/manual/air_purifier|support/air_purifier/doc)/[a-zA-Z0-9_-]+\.pdf$"#, options: .regularExpression) != nil
        let panasonic = url.host == "panasonic.jp" && path.range(of: #"^/content/dam/panasonic/jp/ja/pim-assets/support/manual/(?:[0-9]+/)+[\p{L}\p{N}_ .()-]{1,180}\.pdf$"#, options: .regularExpression) != nil
        guard sharp || panasonic else { return nil }
        var cleaned = components; cleaned.fragment = nil
        return cleaned.url
    }

    /// Open the manufacturer's terms for this model, not the raw document.
    /// Presence of a link does not establish permission for the operator.
    public static func termsURL(model input: String, manualURL: String) -> URL? {
        let model = ProductLookup.normalize(input)
        guard model.range(of: #"^[A-Z0-9][A-Z0-9-]{1,79}$"#, options: .regularExpression) != nil,
              let document = supportedURL(manualURL) else { return nil }
        switch document.host {
        case "jp.sharp":
            return URL(string: "https://cs.sharp.co.jp/select/download?productId=\(model)")
        case "panasonic.jp":
            guard model.range(of: #"^F-[PV][A-Z0-9]{2,7}$"#, options: .regularExpression) != nil else {
                return URL(string: "https://panasonic.jp/support/manual.html")
            }
            return URL(string: "https://panasonic.jp/airrich/products/\(model)/support.html")
        default:
            return nil
        }
    }

    public func inspect(model input: String, url inputURL: String, consentConfirmed: Bool) async throws -> ManualInspection {
        let model = ProductLookup.normalize(input)
        guard consentConfirmed, model.range(of: #"^[A-Z0-9][A-Z0-9-]{1,79}$"#, options: .regularExpression) != nil,
              let manual = Self.supportedURL(inputURL) else { throw CloudError.invalidInput }
        let request = try LookupTransport.request(path: "manual-suggestions", timeout: 70,
            body: ["model": model, "url": manual.absoluteString, "manualConsentConfirmed": true])
        let (data, response) = try await transport(request)
        guard response.url == request.url, response.statusCode == 200, data.count <= 2_000_000 else { throw CloudError.malformedResponse }
        let result = try JSONDecoder().decode(ManualInspection.self, from: data)
        guard result.manualUrl == manual.absoluteString, (1...100).contains(result.pageCount),
              result.maker == (manual.host == "jp.sharp" ? "SHARP" : "Panasonic"),
              !result.name.isEmpty, result.name.count <= 200, result.suggestions.count <= 100 else { throw CloudError.malformedResponse }
        for suggestion in result.suggestions {
            guard suggestion.sourceKind == "取扱説明書", let source = suggestion.sourceUrl,
                  let sourceURL = URL(string: source), Self.supportedURL(source) == manual,
                  let fragment = sourceURL.fragment, fragment.hasPrefix("page="),
                  let page = Int(fragment.dropFirst(5)), (1...result.pageCount).contains(page),
                  !suggestion.frequency.isEmpty, !suggestion.conditions.isEmpty else { throw CloudError.malformedResponse }
            _ = try suggestion.task(productID: UUID().uuidString)
        }
        return result
    }
}
