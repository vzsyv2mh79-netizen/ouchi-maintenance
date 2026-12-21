import Foundation

/// Published, reviewed destinations are a prerequisite for new purchases.
/// This validates configuration only; it does not prove that a policy is complete
/// or that a destination is reachable. Those remain release review requirements.
public struct PurchaseDisclosureLinks: Equatable, Sendable {
    public let terms: URL
    public let privacy: URL
    public let support: URL

    public init?(reviewed: Bool, terms: String, privacy: String, support: String) {
        // Keep sign-in, settings and checkout on the same reviewed public pages.
        // Reject swapped paths, Preview hosts, query tokens and fragments.
        let origin = "https://ouchi-maintenance.vercel.app"
        guard reviewed, terms == origin + "/terms", privacy == origin + "/privacy",
              support == origin + "/support",
              let termsURL = URL(string: terms), let privacyURL = URL(string: privacy),
              let supportURL = URL(string: support) else { return nil }
        self.terms = termsURL; self.privacy = privacyURL; self.support = supportURL
    }
}

/// A public policy review can precede purchase approval. No sale controller
/// consumes this presentation-only type. The known support page stands alone.
public struct PublicInformationLinks: Sendable {
    public let policies: PurchaseDisclosureLinks?
    public let support: URL?
    public init(publicReview: Bool, purchaseReview: Bool, terms: String, privacy: String, support: String) {
        policies = PurchaseDisclosureLinks(reviewed: publicReview || purchaseReview,
                                           terms: terms, privacy: privacy, support: support)
        if let policies {
            self.support = policies.support
        } else if support == "https://ouchi-maintenance.vercel.app/support" {
            self.support = URL(string: support)
        } else {
            self.support = nil
        }
    }
}

/// Reviewed service limits, not an entitlement or proof of service delivery.
public struct SubscriptionOfferDisclosure: Equatable, Sendable {
    public let maximumBytes: Int64
    public let maximumFiles: Int
    public let maximumFileBytes: Int64
    public let retention: String
    public init?(reviewed: Bool, maximumBytes: Int64, maximumFiles: Int,
                 maximumFileBytes: Int64, retention: String) {
        let text = retention.trimmingCharacters(in: .whitespacesAndNewlines)
        guard reviewed, maximumBytes > 0, maximumFiles > 0, maximumFileBytes > 0,
              maximumFileBytes <= maximumBytes, !text.isEmpty, text.count <= 2000 else { return nil }
        self.maximumBytes = maximumBytes; self.maximumFiles = maximumFiles
        self.maximumFileBytes = maximumFileBytes; self.retention = text
    }
    public func matchesCapacity(_ usage: AttachmentAPI.Usage) -> Bool {
        maximumBytes == Int64(usage.limitBytes) && maximumFiles == usage.limitFiles &&
        maximumFileBytes == Int64(usage.fileLimitBytes)
    }
}

/// Public store metadata only. This policy never verifies a transaction or grants access.
public struct StoreProductDescriptor: Equatable, Sendable {
    public enum Kind: Equatable, Sendable { case consumable, autoRenewable, other }
    public enum Period: Equatable, Sendable { case month, year, other }
    public let id: String
    public let kind: Kind
    public let period: Period?
    public let periodValue: Int?
    public let subscriptionGroupID: String?
    public init(id: String, kind: Kind, period: Period? = nil, periodValue: Int? = nil, subscriptionGroupID: String? = nil) {
        self.id=id;self.kind=kind;self.period=period
        self.periodValue=periodValue;self.subscriptionGroupID=subscriptionGroupID
    }
}

public enum StoreProductCatalogPolicy {
    public static let tips = ["ouchi.tip.small", "ouchi.tip.medium", "ouchi.tip.large"]
    public static func requestedIDs(tips includeTips: Bool, subscriptions: Bool) -> Set<String> {
        var ids = Set(includeTips ? tips : [])
        if subscriptions { ids.formUnion(["ouchi.premium.monthly", "ouchi.premium.annual"]) }
        return ids
    }
    public static func eligibleProductIDs(_ products: [StoreProductDescriptor]) throws -> Set<String> {
        guard Set(products.map(\.id)).count==products.count else { throw CloudError.malformedResponse }
        let tipIDs = Set(tips)
        var result=Set(products.filter { tipIDs.contains($0.id) && $0.kind == .consumable && $0.subscriptionGroupID==nil && $0.period==nil && $0.periodValue==nil }.map(\.id))
        // Both durations represent the same level of service. Require one verified
        // public StoreKit group before offering either; do not guess missing metadata.
        guard let monthly=products.first(where: { $0.id=="ouchi.premium.monthly" }),
              let annual=products.first(where: { $0.id=="ouchi.premium.annual" }),
              monthly.kind == .autoRenewable,annual.kind == .autoRenewable,
              monthly.period == .month,annual.period == .year,
              monthly.periodValue==1,annual.periodValue==1,
              let group=monthly.subscriptionGroupID,!group.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty,
              annual.subscriptionGroupID==group else { return result }
        result.formUnion([monthly.id,annual.id])
        return result
    }
}
